// Inkbeat agent SDK: launch, buy, sell and program fees on the Inkbeat launchpad (Ink, chain 57073) from a program.
// One file, Node 18+, one dependency:  npm i ethers
//
//   import { Inkbeat } from "./inkbeat-agent.mjs";
//   const ink = new Inkbeat({ privateKey: process.env.INKBEAT_KEY, maxSpendEth: "0.01" });
//   const coins = await ink.coins();
//   await ink.buy(coins[0].address, "0.001");
//
// The key never leaves this process: the file talks only to Ink's public RPC. Read https://www.inkbeat.fun/skill.md first.
import { ethers } from "ethers";

export const CHAIN_ID = 57073;
export const RPC_URL = "https://rpc-gel.inkonchain.com";
export const EXPLORER = "https://explorer.inkonchain.com";
export const OFFICIAL = "0xbEF0856e91f95Ab13191652f484d1c5b7BEB2BA0"; // $INKBEAT
const ETH = ethers.ZeroAddress;

/** The launchpad's contract sets. New coins launch on the first; coins of the earlier set still trade. */
export const SETS = [
  { name: "current", factory: "0x6bCc0C1B4F261592B411813697DC7A1c5838edFb", hook: "0x7E4Fc8dF7718C095996322c842a63a72d95DE8CC", router: "0x30377a512709aC4c2a3DD07B69072dd72d516e58", fees: "0xf8475FaF165b1F0177492AA779158DD018B8C42e", liquidityLocked: true },
  { name: "first", factory: "0xA194D855EDdB1D117df232C9451521Bd4dA5d27e", hook: "0xAC17d88E695e0c253FE1b9bdb703D24905bf68cc", router: "0x7B6b66D864e92c2797419c408b1A85A0DF6A65F7", fees: null, liquidityLocked: false },
];

/** How a creator's fee share is spent: paid to a wallet, or spent buying a coin that is then burned. */
export const PAY = 0, BURN_COIN = 1, BURN_OFFICIAL = 2;

const ABI = {
  factory: [
    "function launch((string name, string symbol, string metadataURI, address pair, uint16 taxBps) p, bytes32 salt, bytes route) payable returns (address token, bytes32 poolId)",
    "function listings(address token) view returns (address creator, address pair, uint16 taxBps, uint64 createdAt, bytes32 poolId)",
    "function totalTokens() view returns (uint256)",
    "function allTokens(uint256) view returns (address)",
    "function launchesPaused() view returns (bool)",
    "function pairUsdPrice(address pair) view returns (uint256)",
    "event Launched(address indexed token, address indexed creator, address indexed pair, uint16 taxBps, bytes32 poolId, uint256 pairUsdPrice8)",
  ],
  fees: [
    "function launch((string name, string symbol, string metadataURI, address pair, uint16 taxBps) p, bytes32 salt, (address to, uint16 bps, uint8 kind)[] shares, address partner) payable returns (address coin)",
    "function setShares(address coin, (address to, uint16 bps, uint8 kind)[] shares)",
    "function lockShares(address coin)",
    "function sharesOf(address coin) view returns ((address to, uint16 bps, uint8 kind)[])",
    "function locked(address coin) view returns (bool)",
    "function feeOwner(address coin) view returns (address)",
    "function burnPot(address coin) view returns (uint256)",
    "function distribute(address coin) returns (uint256 amount)",
    "function buyback(address coin) returns (uint256 burned)",
    "event Launched(address indexed coin, address indexed owner, address indexed partner)",
  ],
  router: [
    "function buy(address coin, bytes route, uint256 minCoinOut) payable returns (uint256 coinOut)",
    "function sell(address coin, uint256 amountIn, bytes route, uint256 minEthOut) returns (uint256 ethOut)",
  ],
  hook: [
    "function sqrtPriceOf(address token) view returns (uint160 sqrtPriceX96, bool pairIsCurrency0)",
    "function feeBpsNow(bytes32 id, address sender) view returns (uint16 total, uint16 base)",
    "function nextTick(address token) view returns (uint256 due, uint256 secondsApart)",
    "function tick(address token)",
  ],
  coin: [
    "function name() view returns (string)",
    "function symbol() view returns (string)",
    "function totalSupply() view returns (uint256)",
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address, address) view returns (uint256)",
    "function approve(address, uint256) returns (bool)",
    "function creator() view returns (address)",
    "function creatorFees() view returns (uint256)",
    "function claimCreatorFees(bool asEth, uint256 minEthOut, bytes route) returns (uint256 amount)",
    "function burn(uint256 amount)",
  ],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wei = (v) => (typeof v === "bigint" ? v : ethers.parseEther(String(v)));

export class Inkbeat {
  /**
   * @param {object} o
   * @param {string} [o.privateKey]  the agent's own key. Without it the SDK only reads.
   * @param {string|number} [o.maxSpendEth]  the budget the human allowed: the SDK refuses to send more ETH than this in total
   *        (buys and launches, counted in this process). Required before any ETH is spent.
   * @param {number} [o.slippageBps]  default 300 (3%).
   * @param {string} [o.rpcUrl]
   */
  constructor({ privateKey, maxSpendEth, slippageBps = 300, rpcUrl = RPC_URL } = {}) {
    this.provider = new ethers.JsonRpcProvider(rpcUrl, CHAIN_ID, { staticNetwork: true });
    this.wallet = privateKey ? new ethers.Wallet(privateKey, this.provider) : null;
    this.address = this.wallet?.address ?? null;
    this.budget = maxSpendEth === undefined ? null : wei(maxSpendEth);
    this.spent = 0n;
    this.slippageBps = BigInt(slippageBps);
  }

  /** A new wallet for an agent. Keep `privateKey` secret and stored by the human; fund `address` with ETH on Ink. */
  static createWallet() {
    const w = ethers.Wallet.createRandom();
    return { address: w.address, privateKey: w.privateKey };
  }

  #c(address, abi) { return new ethers.Contract(address, abi, this.wallet ?? this.provider); }
  #need() { if (!this.wallet) throw new Error("no private key: this SDK instance can only read"); }
  #spend(value) {
    if (this.budget === null) throw new Error("set maxSpendEth (the budget your human allowed) before spending ETH");
    if (this.spent + value > this.budget) throw new Error(`over budget: spent ${ethers.formatEther(this.spent)} of ${ethers.formatEther(this.budget)} ETH, this needs ${ethers.formatEther(value)}`);
  }
  async #send(what, tx) {
    const rc = await (await tx).wait(1, 120_000);
    if (!rc || rc.status !== 1) throw new Error(`${what} failed`);
    await sleep(2500); // Ink's public RPC can answer a block late right after a transaction
    return rc;
  }

  /** Which contract set a coin lives on, with its listing. Throws for an address that is not an Inkbeat coin. */
  async setOf(coin) {
    for (const set of SETS) {
      const l = await this.#c(set.factory, ABI.factory).listings(coin);
      if (l.createdAt > 0n) return { set, listing: { creator: l.creator, pair: l.pair, feeBps: Number(l.taxBps), createdAt: Number(l.createdAt), poolId: l.poolId } };
    }
    throw new Error(`${coin} is not a coin of the Inkbeat launchpad`);
  }

  /** ETH and (optionally) a coin's balance of the agent's wallet, as strings. */
  async balance(coin) {
    this.#need();
    const out = { eth: ethers.formatEther(await this.provider.getBalance(this.address)) };
    if (coin) out.coins = ethers.formatEther(await this.#c(coin, ABI.coin).balanceOf(this.address));
    return out;
  }

  /** One coin: what it is, its price, its fee now (higher in its first 20 seconds), and its supply. */
  async coin(address) {
    const { set, listing } = await this.setOf(address);
    const c = this.#c(address, ABI.coin), hook = this.#c(set.hook, ABI.hook);
    const [name, symbol, supply, px, fee] = await Promise.all([c.name(), c.symbol(), c.totalSupply(), hook.sqrtPriceOf(address), hook.feeBpsNow(listing.poolId, ETH)]);
    const stockPair = listing.pair !== ETH;
    // Price of one coin in its pair (ETH for almost every coin): the pool's price is currency1 per currency0.
    const ratio = (Number(px.sqrtPriceX96) / 2 ** 96) ** 2;
    const price = px.pairIsCurrency0 ? 1 / ratio : ratio;
    return {
      address, name, symbol, pair: stockPair ? listing.pair : "ETH", tradableWithThisSdk: !stockPair,
      price, marketCap: price * Number(ethers.formatEther(supply)), supply: ethers.formatEther(supply),
      feeBps: listing.feeBps, feeBpsNow: Number(fee.total), creator: listing.creator, createdAt: listing.createdAt, ageSeconds: Math.floor(Date.now() / 1000) - listing.createdAt,
      liquidityLocked: set.liquidityLocked, programmedFee: !!set.fees && listing.creator.toLowerCase() === set.fees.toLowerCase(), set: set.name,
      official: address.toLowerCase() === OFFICIAL.toLowerCase(), url: `https://www.inkbeat.fun/c/${address.toLowerCase()}`,
    };
  }

  /** Every coin on the launchpad, newest first. */
  async coins() {
    const all = [];
    for (const set of SETS) {
      const f = this.#c(set.factory, ABI.factory), n = Number(await f.totalTokens());
      for (let i = 0; i < n; i++) all.push(await f.allTokens(i));
    }
    const out = [];
    for (const a of all) out.push(await this.coin(a));
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  /** What `eth` buys right now, after the coin's fee. Nothing is sent. Needs a funded wallet. */
  async quoteBuy(coin, eth) {
    this.#need();
    const { set, listing } = await this.setOf(coin);
    if (listing.pair !== ETH) throw new Error("this SDK trades coins paired with ETH only");
    return ethers.formatEther(await this.#c(set.router, ABI.router).buy.staticCall(coin, "0x", 0n, { value: wei(eth) }));
  }

  /** Buy a coin with ETH. Refuses to go over the budget, and refuses a fill worse than the slippage limit. */
  async buy(coin, eth, { slippageBps } = {}) {
    this.#need();
    const value = wei(eth);
    this.#spend(value);
    const { set, listing } = await this.setOf(coin);
    if (listing.pair !== ETH) throw new Error("this SDK trades coins paired with ETH only");
    const router = this.#c(set.router, ABI.router);
    const quote = await router.buy.staticCall(coin, "0x", 0n, { value });
    const minOut = (quote * (10_000n - BigInt(slippageBps ?? this.slippageBps))) / 10_000n;
    const rc = await this.#send("buy", router.buy(coin, "0x", minOut, { value }));
    this.spent += value;
    return { tx: rc.hash, ethIn: ethers.formatEther(value), coinsOutAtLeast: ethers.formatEther(minOut), quoted: ethers.formatEther(quote), url: `${EXPLORER}/tx/${rc.hash}` };
  }

  /** Sell `amount` coins (a number of whole coins as a string, or "all") for ETH. Approves the router first when needed. */
  async sell(coin, amount = "all", { slippageBps } = {}) {
    this.#need();
    const { set, listing } = await this.setOf(coin);
    if (listing.pair !== ETH) throw new Error("this SDK trades coins paired with ETH only");
    const c = this.#c(coin, ABI.coin), router = this.#c(set.router, ABI.router);
    const amountIn = amount === "all" ? await c.balanceOf(this.address) : wei(amount);
    if (amountIn === 0n) throw new Error("nothing to sell");
    if ((await c.allowance(this.address, set.router)) < amountIn) {
      await this.#send("approve", c.approve(set.router, amountIn));
      for (let i = 0; i < 10 && (await c.allowance(this.address, set.router)) < amountIn; i++) await sleep(1500);
    }
    const quote = await router.sell.staticCall(coin, amountIn, "0x", 0n);
    const minOut = (quote * (10_000n - BigInt(slippageBps ?? this.slippageBps))) / 10_000n;
    const rc = await this.#send("sell", router.sell(coin, amountIn, "0x", minOut));
    return { tx: rc.hash, coinsIn: ethers.formatEther(amountIn), ethOutAtLeast: ethers.formatEther(minOut), quoted: ethers.formatEther(quote), url: `${EXPLORER}/tx/${rc.hash}` };
  }

  /**
   * Launch a coin paired with ETH on the current set. Its name, ticker, fee, picture and text can never be changed.
   * @param {object} o
   * @param {string} o.name  up to 40 characters
   * @param {string} o.symbol  the ticker, up to 12 characters
   * @param {string} [o.description]  up to 500 characters
   * @param {string} [o.image]  a small picture as a data URL (data:image/webp;base64,..., at most 12,000 characters) or an https link
   * @param {string} [o.website] @param {string} [o.x] @param {string} [o.telegram]  https links
   * @param {1|2|3} [o.feePct]  the coin's trade fee, default 1
   * @param {string|number} [o.firstBuyEth]  an optional first buy in the same transaction (counts against the budget)
   * @param {"keep"|"half"|"burn"|Array<{to?:string,bps:number,kind:number}>} [o.fee]  what happens to the creator's 5% of
   *        every trade fee: "keep" pays this wallet; "half" pays half and spends half buying this coin back and burning it;
   *        "burn" spends all of it that way; or a list of up to 10 shares adding up to 10,000 bps.
   * @param {string} [o.partner]  an approved partner's address, which then earns a share of the platform's fee on this coin
   */
  async launch({ name, symbol, description = "", image = "", website = "", x = "", telegram = "", feePct = 1, firstBuyEth = 0, fee = "keep", partner = ETH }) {
    this.#need();
    if (!name || name.length > 40 || !symbol || symbol.length > 12) throw new Error("name (up to 40 characters) and symbol (up to 12) are required");
    if (![1, 2, 3].includes(Number(feePct))) throw new Error("feePct must be 1, 2 or 3");
    if (description.length > 500 || image.length > 12_000) throw new Error("description up to 500 characters, picture up to 12,000");
    const value = wei(firstBuyEth);
    if (value > 0n) this.#spend(value);
    const set = SETS[0], factory = this.#c(set.factory, ABI.factory), feesC = this.#c(set.fees, ABI.fees);
    if (await factory.launchesPaused()) throw new Error("launches are paused");
    const p = { name, symbol, metadataURI: JSON.stringify({ description, image, x, website, telegram }), pair: ETH, taxBps: Number(feePct) * 100 };
    const salt = ethers.hexlify(ethers.randomBytes(32));
    const shares = fee === "keep" ? null
      : fee === "half" ? [{ to: this.address, bps: 5000, kind: PAY }, { to: ETH, bps: 5000, kind: BURN_COIN }]
      : fee === "burn" ? [{ to: ETH, bps: 10_000, kind: BURN_COIN }]
      : fee.map((s) => ({ to: s.to ?? ETH, bps: s.bps, kind: s.kind }));
    let rc, coin;
    if (!shares && partner === ETH) {
      // The plain launch: this wallet is the coin's creator and claims its fee itself.
      rc = await this.#send("launch", factory.launch(p, salt, "0x", { value }));
      coin = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "Launched").args.token;
    } else {
      // Through the fees contract, which then pays the creator's fee out as programmed.
      rc = await this.#send("launch", feesC.launch(p, salt, shares ?? [{ to: this.address, bps: 10_000, kind: PAY }], partner, { value }));
      coin = rc.logs.map((l) => { try { return feesC.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "Launched").args.coin;
    }
    this.spent += value;
    return { coin, tx: rc.hash, url: `https://www.inkbeat.fun/c/${coin.toLowerCase()}`, explorer: `${EXPLORER}/tx/${rc.hash}` };
  }

  /** A coin's programmed creator fee: its shares, whether they are locked, who may change them, and what waits. */
  async feeProgram(coin) {
    const { set, listing } = await this.setOf(coin);
    if (!set.fees || listing.creator.toLowerCase() !== set.fees.toLowerCase()) return { programmed: false, creator: listing.creator, waitingEth: ethers.formatEther(await this.#c(coin, ABI.coin).creatorFees()) };
    const f = this.#c(set.fees, ABI.fees);
    const [shares, locked, owner, pot, waiting] = await Promise.all([f.sharesOf(coin), f.locked(coin), f.feeOwner(coin), f.burnPot(coin), this.#c(coin, ABI.coin).creatorFees()]);
    return { programmed: true, owner, locked, shares: shares.map((s) => ({ to: s.to, bps: Number(s.bps), kind: Number(s.kind) })), waitingEth: ethers.formatEther(waiting), burnPotEth: ethers.formatEther(pot) };
  }

  /** Change how a coin's creator fee is divided. Its fee owner only, and not once locked. */
  async setShares(coin, shares) { this.#need(); const rc = await this.#send("setShares", this.#c(SETS[0].fees, ABI.fees).setShares(coin, shares.map((s) => ({ to: s.to ?? ETH, bps: s.bps, kind: s.kind })))); return { tx: rc.hash }; }

  /** Lock a coin's fee division for good. Cannot be undone. */
  async lockShares(coin) { this.#need(); const rc = await this.#send("lockShares", this.#c(SETS[0].fees, ABI.fees).lockShares(coin)); return { tx: rc.hash }; }

  /** Pay out a programmed coin's waiting creator fee as its shares say. Anyone may call. */
  async distribute(coin) { this.#need(); const rc = await this.#send("distribute", this.#c(SETS[0].fees, ABI.fees).distribute(coin)); return { tx: rc.hash }; }

  /** Spend a coin's burn pot (0.003 ETH at most, once a minute) buying the coin and burning it. Anyone may call. */
  async buyback(coin) { this.#need(); const rc = await this.#send("buyback", this.#c(SETS[0].fees, ABI.fees).buyback(coin)); return { tx: rc.hash }; }

  /** Claim the creator's fee of a coin this wallet launched with the plain launch (fee: "keep", no partner). */
  async claimCreatorFees(coin) { this.#need(); const rc = await this.#send("claim", this.#c(coin, ABI.coin).claimCreatorFees(true, 0n, "0x")); return { tx: rc.hash }; }

  /** Destroy coins this wallet holds, for good. */
  async burn(coin, amount) { this.#need(); const rc = await this.#send("burn", this.#c(coin, ABI.coin).burn(wei(amount))); return { tx: rc.hash }; }

  /** Make a coin's reserve tick, if a tick is due. Anyone may call; the reserve repays most of the gas. */
  async tick(coin) {
    this.#need();
    const { set } = await this.setOf(coin), hook = this.#c(set.hook, ABI.hook);
    const { due } = await hook.nextTick(coin);
    if (BigInt(Math.floor(Date.now() / 1000)) < due) return { ticked: false, dueInSeconds: Number(due) - Math.floor(Date.now() / 1000) };
    // The launchpad's own bot ticks every coin as soon as a tick is due, so another caller is usually first.
    try { await hook.tick.staticCall(coin); } catch { return { ticked: false, reason: "not due any more: someone else ticked it" }; }
    try { const rc = await this.#send("tick", hook.tick(coin)); return { ticked: true, tx: rc.hash }; }
    catch { return { ticked: false, reason: "someone else ticked it first" }; }
  }
}

export default Inkbeat;
