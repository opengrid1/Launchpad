import { BRAND, chain } from "../config";

const SDK_USE = `import { createOrigink } from "origink-sdk";

// read only
const ori = createOrigink();
const { coins } = await ori.coins({ limit: 20 });
const quote = await ori.quote("buy", { coin: coins[0].address, amount: "0.01" });

// with a wallet
const me = createOrigink({ account: "0x…private key" });
await me.buy({ coin: coins[0].address, amount: "0.01" });

const made = await me.launch({
  name: "My Coin", symbol: "MINE",
  antiSnipe: true, snipePct: "20", snipeSeconds: "120",
  feeMode: "fixed", fixedPct: "3", burnPct: "60", deepenPct: "40",
});
console.log(made.coin);`;

const MCP_SETUP = `{
  "mcpServers": {
    "origink": {
      "command": "node",
      "args": ["/path/to/pad-mcp/dist/server.js"],
      "env": { "ORIGINK_PRIVATE_KEY": "0x…", "ORIGINK_MAX_ETH": "0.05" }
    }
  }
}`;

const SDK_CALLS: [string, string][] = [
  ["hooks()", "The hooks a coin can be launched with"],
  ["terms()", "Pair assets, the launch fee, the opening market cap"],
  ["coins(), coin(address)", "Coins, newest first, and one coin in full"],
  ["holdings(wallet)", "Every coin a wallet holds"],
  ["quote(side, trade)", "What a buy or sell returns now, after fees"],
  ["buy(trade), sell(trade)", "Send the trade"],
  ["checkLaunch(settings)", "The reasons a launch would fail"],
  ["launch(settings)", "Launch, and get the new coin's address"],
  ["prepare.buy / sell / launch", "The same as unsigned transactions"],
];
const MCP_TOOLS: [string, string][] = [
  ["launchpad_info", "The chain, the server's wallet and limit, pair assets"],
  ["list_hooks", "The hooks a coin can be launched with"],
  ["list_coins, get_coin", "Coins, and one coin in full"],
  ["get_holdings", "What a wallet holds"],
  ["quote_trade", "What a buy or sell returns now"],
  ["buy_coin, sell_coin", "Trade"],
  ["check_launch", "Whether launch settings would pass"],
  ["launch_coin", "Launch a coin"],
];

function Table({ rows, head }: { rows: [string, string][]; head: [string, string] }) {
  return (
    <div className="card flush" style={{ margin: "14px 0" }}>
      <div className="table"><table>
        <thead><tr><th>{head[0]}</th><th>{head[1]}</th></tr></thead>
        <tbody>{rows.map(([a, b]) => <tr key={a}><td className="mono">{a}</td><td>{b}</td></tr>)}</tbody>
      </table></div>
    </div>
  );
}

export function Build() {
  return (
    <main className="page narrow legal">
      <h1 className="title">Build</h1>
      <p className="sub dsub">Two ways to use {BRAND.name} from code: a TypeScript SDK, and an MCP server for AI agents.</p>
      <p className="notice" style={{ marginTop: 14 }}>
        Both are tested against a test chain. They are not on npm yet, and they only work on {chain.name} once the contracts are deployed there.
      </p>

      <h2 id="sdk">SDK</h2>
      <p><span className="mono">origink-sdk</span> reads coins, quotes and sends trades, and launches coins. It is built on viem and uses the same launch rules as this website, so it accepts exactly what the launch form accepts.</p>
      <pre className="codeblock"><code>{SDK_USE}</code></pre>
      <Table rows={SDK_CALLS} head={["Call", "What it does"]} />
      <p>Amounts are decimal strings in whole units, or wei as a bigint. Mistakes the caller can fix come back as one readable line.</p>

      <h2 id="mcp">MCP server</h2>
      <p><span className="mono">origink-mcp</span> gives an AI agent the same abilities as tools. Add it to an MCP client such as Claude Desktop or Claude Code:</p>
      <pre className="codeblock"><code>{MCP_SETUP}</code></pre>
      <Table rows={MCP_TOOLS} head={["Tool", "What it does"]} />
      <ul>
        <li><b>Without a private key the server never sends anything.</b> The trade and launch tools return unsigned transactions for another signer.</li>
        <li>With a key, it refuses any transaction carrying more than <span className="mono">ORIGINK_MAX_ETH</span>. The default is 0.05 ETH.</li>
        <li>Use a wallet made for the agent, holding only what you are willing to let it spend.</li>
      </ul>
    </main>
  );
}
