import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { formatUnits, parseEther, type Address, type Hex } from "viem";
import { z } from "zod";
import { OriginkError, createOrigink, type Coin, type Deployment, type LaunchInput, type Quote, type Step, type TradeInput } from "../../pad-sdk/src/index";

// ---------------------------------------------------------------------------
// Settings, all from the environment
//   ORIGINK_DEPLOYMENT   path to a deployment file; the launchpad on Ink when unset
//   ORIGINK_RPC_URL      overrides the deployment's RPC URL
//   ORIGINK_PRIVATE_KEY  a wallet for sending. Without it nothing is ever sent: the
//                        trade and launch tools return unsigned transactions instead
//   ORIGINK_MAX_ETH      the most ETH one transaction may carry when the server signs. Default 0.05
// ---------------------------------------------------------------------------

const env = process.env;
const deployment = env.ORIGINK_DEPLOYMENT ? (JSON.parse(readFileSync(env.ORIGINK_DEPLOYMENT, "utf8")) as Deployment) : undefined;
const key = env.ORIGINK_PRIVATE_KEY?.trim();
if (key && !/^0x[0-9a-fA-F]{64}$/.test(key)) { console.error("ORIGINK_PRIVATE_KEY must be 0x followed by 64 hex characters."); process.exit(1); }
const maxEth = parseEther(env.ORIGINK_MAX_ETH?.trim() || "0.05");
const ori = createOrigink({ deployment, rpcUrl: env.ORIGINK_RPC_URL || undefined, account: key ? (key as Hex) : undefined });
const canSend = !!ori.address;

// ---------------------------------------------------------------------------
// Shaping results
// ---------------------------------------------------------------------------

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2) }] });
const fail = (message: string) => ({ isError: true, content: [{ type: "text" as const, text: message }] });
const tool = <T>(fn: (args: T) => Promise<unknown>) => async (args: T) => {
  try { return json(await fn(args)); } catch (err) {
    if (err instanceof OriginkError) return fail(err.message);
    const e = err as { shortMessage?: string; message?: string };
    return fail(e.shortMessage ?? e.message ?? String(err));
  }
};

const coinLine = (c: Coin) => ({
  address: c.address, name: c.name, symbol: c.symbol, price_usd: c.priceUsd, market_cap_usd: Math.round(c.marketCapUsd * 100) / 100,
  hooks: c.hooks, pairs: c.markets.map((m) => m.pairSymbol), pool_only: c.poolOnly, created_at: new Date(c.createdAt * 1000).toISOString(),
});
const quoteLine = (q: Quote) => ({
  side: q.side, pays: `${formatUnits(q.amountIn, q.inDecimals)} ${q.inSymbol}`, receives: `${formatUnits(q.amountOut, q.outDecimals)} ${q.outSymbol}`,
  at_least: `${formatUnits(q.minOut, q.outDecimals)} ${q.outSymbol}`, pair: q.pair, settled_in: q.settle,
});
const stepsLine = (steps: Step[]) => steps.map((s) => ({ label: s.label, to: s.to, data: s.data, value: s.value.toString() }));
const unsignedNote = "Not sent: this server has no wallet. Sign and send these transactions in order from the `from` address.";

/** The server signs only up to the cap, so a mistaken amount cannot empty the wallet. */
function underCap(wei: bigint, what: string) {
  if (wei > maxEth) throw new OriginkError(`${what} would send ${formatUnits(wei, 18)} ETH, over this server's limit of ${formatUnits(maxEth, 18)} ETH a transaction. Raise ORIGINK_MAX_ETH to allow it.`);
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "an address: 0x and 40 hex characters");
const tradeShape = {
  coin: address.describe("The coin's address."),
  amount: z.string().describe("What goes in, in whole units as a decimal string. For a buy: ETH (or the pair asset when settle is \"pair\"). For a sell: coins."),
  pair: z.string().optional().describe("Which of the coin's pairs to trade on, by symbol or address. Defaults to its main pair."),
  settle: z.enum(["eth", "pair"]).optional().describe("Pay or be paid in ETH, or in the pair asset itself. Defaults to ETH when the pair has a route to it."),
  slippage_bps: z.number().int().min(0).max(5000).optional().describe("How far the price may move before the trade reverts, in basis points. Default 100 (1%)."),
  from: address.optional().describe("Only when this server has no wallet: the address that will sign the returned transactions."),
};
type TradeArgs = { coin: string; amount: string; pair?: string; settle?: "eth" | "pair"; slippage_bps?: number; from?: string };
const tradeOf = (a: TradeArgs): TradeInput => ({ coin: a.coin as Address, amount: a.amount, pair: a.pair, settle: a.settle, slippageBps: a.slippage_bps });

const pct = z.string().regex(/^\d+(\.\d{1,2})?$/, "a percent with at most two decimals, like \"2.5\"");
const launchShape = {
  name: z.string().describe("The coin's name, up to 32 characters. Fixed at launch."),
  symbol: z.string().describe("The ticker, up to 10 letters or digits. Fixed at launch."),
  description: z.string().optional(),
  image: z.string().optional().describe("A link to a square logo: https:// or ipfs://."),
  website: z.string().optional(), x: z.string().optional(), telegram: z.string().optional(),
  pair: z.string().optional().describe("The asset the coin trades against, by symbol or address. ETH when left out. See launchpad_info for the list."),
  dev_buy: z.string().optional().describe("An amount of the pair asset the creator buys inside the launch transaction, as a decimal string."),
  pool_only: z.boolean().optional().describe("The coin trades on its own pool and nowhere else."),
  anti_snipe: z.object({ start_pct: pct.describe("The extra tax on buys at the open."), seconds: z.number().int().describe("How long it takes to fade to zero, up to 3600.") }).optional(),
  anti_mev: z.boolean().optional().describe("One wallet cannot buy then sell in the same block."),
  max_tx: z.object({ pct: pct.describe("The largest trade, as a percent of the supply: 0.1 to 2.5."), lift_market_cap_usd: z.number().optional().describe("The market cap where the cap goes away for good. Leave out for 30000; 0 for never.") }).optional(),
  hook_tax_pct: pct.optional().describe("A fixed tax on every trade, 0 to 9 percent, on top of the 1% base fee. It fills the coin's pot. Needs `pot`."),
  pot: z.object({ burn_pct: pct.optional(), deepen_pct: pct.optional(), floor_pct: pct.optional(), airdrop_pct: pct.optional(), creator_pct: pct.optional() }).optional()
    .describe("Where the pot goes, as percents that add up to 100: buy back and burn, deeper liquidity, a backed floor, holder airdrops, the creator."),
  advanced: z.record(z.string(), z.unknown()).optional().describe("Any other launch setting, by its SDK name (see LaunchForm in origink-sdk). Applied last."),
  from: address.optional().describe("Only when this server has no wallet: the address that will sign the returned transactions."),
};
type LaunchArgs = {
  name: string; symbol: string; description?: string; image?: string; website?: string; x?: string; telegram?: string; pair?: string; dev_buy?: string;
  pool_only?: boolean; anti_snipe?: { start_pct: string; seconds: number }; anti_mev?: boolean; max_tx?: { pct: string; lift_market_cap_usd?: number };
  hook_tax_pct?: string; pot?: { burn_pct?: string; deepen_pct?: string; floor_pct?: string; airdrop_pct?: string; creator_pct?: string };
  advanced?: Record<string, unknown>; from?: string;
};
function launchOf(a: LaunchArgs): LaunchInput {
  const f: Record<string, unknown> = { name: a.name, symbol: a.symbol };
  for (const k of ["description", "image", "website", "x", "telegram"] as const) if (a[k] !== undefined) f[k] = a[k];
  if (a.pair !== undefined) f.quote = /^(eth|weth)$/i.test(a.pair.trim()) ? "" : a.pair;
  if (a.dev_buy !== undefined) f.devBuy = a.dev_buy;
  if (a.pool_only !== undefined) f.poolOnly = a.pool_only;
  if (a.anti_snipe) Object.assign(f, { antiSnipe: true, snipePct: a.anti_snipe.start_pct, snipeSeconds: String(a.anti_snipe.seconds) });
  if (a.anti_mev !== undefined) f.antiMev = a.anti_mev;
  if (a.max_tx) Object.assign(f, { maxTx: true, maxTxPct: a.max_tx.pct, ...(a.max_tx.lift_market_cap_usd !== undefined ? { maxTxLiftUsd: a.max_tx.lift_market_cap_usd === 0 ? "" : String(a.max_tx.lift_market_cap_usd) } : {}) });
  if (a.hook_tax_pct !== undefined) Object.assign(f, { feeMode: "fixed", fixedPct: a.hook_tax_pct });
  if (a.pot) Object.assign(f, { burnPct: a.pot.burn_pct ?? "", deepenPct: a.pot.deepen_pct ?? "", floorPct: a.pot.floor_pct ?? "", airdropPct: a.pot.airdrop_pct ?? "", creatorPct: a.pot.creator_pct ?? "" });
  return { ...f, ...(a.advanced ?? {}) } as LaunchInput;
}

// ---------------------------------------------------------------------------
// The server
// ---------------------------------------------------------------------------

const server = new McpServer(
  { name: "origink", version: "0.1.0" },
  {
    instructions: [
      `Origink is a coin launchpad on ${ori.deployment.chainName}. Every coin gets its own Uniswap v4 pool and a set of hooks chosen at launch.`,
      "Read tools are free. buy_coin, sell_coin and launch_coin move real money and cannot be undone: quote or check first, and confirm with the person you act for.",
      canSend ? `This server signs with ${ori.address} and refuses any transaction carrying more than ${formatUnits(maxEth, 18)} ETH.` : "This server has no wallet: the trade and launch tools return unsigned transactions for another signer.",
      "Liquidity is held by the launchpad contract. It is not locked: the platform admin can remove it.",
    ].join(" "),
  },
);
const readOnly = { readOnlyHint: true, openWorldHint: true } as const;
const moves = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } as const;

server.registerTool("launchpad_info", {
  title: "Launchpad info",
  description: "The chain, whether the launchpad is live, this server's wallet and spending limit, and what the factory allows right now: pair assets, the launch fee, the opening market cap.",
  inputSchema: {}, annotations: readOnly,
}, tool(async () => {
  const base = { chain: ori.deployment.chainName, chain_id: ori.deployment.chainId, live: ori.live, wallet: ori.address ?? null, max_eth_per_transaction: canSend ? formatUnits(maxEth, 18) : null };
  if (!ori.live) return { ...base, note: "The contracts are not deployed on this chain yet, so nothing else can be read." };
  const t = await ori.terms();
  return { ...base, launches_paused: t.paused, launch_fee_eth: formatUnits(t.launchFee, 18), opening_market_cap_usd: t.startMarketCapUsd, pair_assets: t.pairs.map((p) => ({ symbol: p.symbol, address: p.address, usd: p.usd, trades_with_eth: p.hasEthRoute })) };
}));

server.registerTool("list_hooks", {
  title: "List hooks",
  description: "The hooks a coin can be launched with: what each one does and which group it belongs to.",
  inputSchema: { group: z.enum(["Protection", "Tokenomics", "Rewards", "Trading fees", "Launch option"]).optional() }, annotations: { readOnlyHint: true },
}, tool(async ({ group }: { group?: string }) => ori.hooks().filter((h) => !group || h.group === group).map((h) => ({ key: h.key, name: h.name, group: h.group, what_it_does: h.blurb }))));

server.registerTool("list_coins", {
  title: "List coins",
  description: "Coins launched here, newest first, with price, market cap, hooks and pairs.",
  inputSchema: { offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(50).optional().describe("Default 20.") }, annotations: readOnly,
}, tool(async ({ offset, limit }: { offset?: number; limit?: number }) => {
  const page = await ori.coins({ offset: offset ?? 0, limit: limit ?? 20 });
  return { total: page.total, coins: page.coins.map(coinLine) };
}));

server.registerTool("get_coin", {
  title: "Get a coin",
  description: "One coin in full: description and links, each pair's price and tax, the trade cap, and where its pot goes.",
  inputSchema: { coin: address }, annotations: readOnly,
}, tool(async ({ coin }: { coin: string }) => {
  const c = await ori.coin(coin as Address);
  return {
    ...coinLine(c), creator: c.creator, description: c.description ?? null, image: c.image ?? null, website: c.website ?? null, x: c.x ?? null, telegram: c.telegram ?? null,
    total_supply: formatUnits(c.totalSupply, 18), max_trade_pct_of_supply: c.maxTxBps ? c.maxTxBps / 100 : null,
    pot: c.pot.map((p) => ({ goes_to: p.kind, pct: p.bps / 100 })),
    markets: c.markets.map((m) => ({ pair: m.pairSymbol, pair_address: m.pair, price_in_pair: m.price, price_usd: m.priceUsd, market_cap_usd: m.marketCapUsd, hook_tax_pct: m.hookTaxBps / 100, opening_tax_now_pct: m.snipeBpsNow / 100 })),
  };
}));

server.registerTool("get_holdings", {
  title: "Get holdings",
  description: "Every coin from this launchpad that a wallet holds. Defaults to this server's wallet.",
  inputSchema: { wallet: address.optional() }, annotations: readOnly,
}, tool(async ({ wallet }: { wallet?: string }) => {
  if (!wallet && !canSend) throw new OriginkError("Give a wallet address: this server has none of its own.");
  const list = await ori.holdings(wallet as Address | undefined);
  return { wallet: wallet ?? ori.address, holdings: list.map((h) => ({ coin: h.coin, balance: formatUnits(h.balance, 18) })) };
}));

server.registerTool("quote_trade", {
  title: "Quote a trade",
  description: "What a buy or a sell would return right now, after fees. Sends nothing.",
  inputSchema: { side: z.enum(["buy", "sell"]), ...tradeShape }, annotations: readOnly,
}, tool(async (a: TradeArgs & { side: "buy" | "sell" }) => quoteLine(await ori.quote(a.side, tradeOf(a)))));

async function trade(side: "buy" | "sell", a: TradeArgs) {
  const t = tradeOf(a);
  if (!canSend) {
    if (!a.from) throw new OriginkError("This server has no wallet. Give `from`, the address that will sign, to get unsigned transactions.");
    const { quote, steps } = await ori.prepare[side](t, a.from as Address);
    return { sent: false, note: unsignedNote, quote: quoteLine(quote), transactions: stepsLine(steps) };
  }
  // checked before anything is quoted, so an oversized amount is refused for that reason and no other
  if (side === "buy" && a.settle !== "pair") underCap(parseEther(a.amount.trim()), "This buy");
  const r = side === "buy" ? await ori.buy(t) : await ori.sell(t);
  return { sent: true, hash: r.hash, quote: quoteLine(r.quote) };
}
server.registerTool("buy_coin", {
  title: "Buy a coin",
  description: "Buys a coin with ETH (or with its pair asset). Sends a real transaction when this server has a wallet; otherwise returns unsigned transactions for `from`.",
  inputSchema: tradeShape, annotations: moves,
}, tool((a: TradeArgs) => trade("buy", a)));
server.registerTool("sell_coin", {
  title: "Sell a coin",
  description: "Sells coins for ETH (or for the pair asset), approving the router first when needed. Sends a real transaction when this server has a wallet; otherwise returns unsigned transactions for `from`.",
  inputSchema: tradeShape, annotations: moves,
}, tool((a: TradeArgs) => trade("sell", a)));

server.registerTool("check_launch", {
  title: "Check a launch",
  description: "Checks launch settings against the contracts' rules and says what would be sent. Sends nothing. Run this before launch_coin.",
  inputSchema: launchShape, annotations: readOnly,
}, tool(async (a: LaunchArgs) => {
  const c = await ori.checkLaunch(launchOf(a), a.from as Address | undefined);
  return { ok: c.problems.length === 0, problems: [...new Set(c.problems.map((p) => p.text))], hooks: c.hooks, eth_sent_with_launch: formatUnits(c.value, 18) };
}));

server.registerTool("launch_coin", {
  title: "Launch a coin",
  description: "Launches a coin in one transaction: creates it, opens its pool, switches on its hooks and makes the dev buy. The name, symbol and hooks cannot be changed afterwards. Sends a real transaction when this server has a wallet; otherwise returns unsigned transactions for `from`.",
  inputSchema: launchShape, annotations: moves,
}, tool(async (a: LaunchArgs) => {
  const input = launchOf(a);
  if (!canSend) {
    if (!a.from) throw new OriginkError("This server has no wallet. Give `from`, the address that will sign, to get unsigned transactions.");
    const { steps, check } = await ori.prepare.launch(input, a.from as Address);
    return { sent: false, note: unsignedNote, hooks: check.hooks, transactions: stepsLine(steps) };
  }
  const c = await ori.checkLaunch(input);
  if (c.problems.length === 0) underCap(c.value, "This launch");
  const r = await ori.launch(input);
  return { sent: true, hash: r.hash, coin: r.coin, hooks: r.hooks };
}));

await server.connect(new StdioServerTransport());
