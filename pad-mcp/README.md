# origink-mcp

An [MCP](https://modelcontextprotocol.io) server for the Origink launchpad on Ink. It lets an AI agent read coins, quote trades, buy, sell and launch.

> Not on npm yet. Build it from this folder: `npm run build` writes `dist/server.js`.

## Set up

Add it to your MCP client. For Claude Desktop or Claude Code:

```json
{
  "mcpServers": {
    "origink": {
      "command": "node",
      "args": ["/path/to/pad-mcp/dist/server.js"],
      "env": { "ORIGINK_PRIVATE_KEY": "0x…", "ORIGINK_MAX_ETH": "0.05" }
    }
  }
}
```

| Setting | What it is |
|---|---|
| `ORIGINK_PRIVATE_KEY` | A wallet for sending. **Leave it out and nothing is ever sent**: the trade and launch tools return unsigned transactions instead |
| `ORIGINK_MAX_ETH` | The most ETH one transaction may carry when the server signs. Default `0.05` |
| `ORIGINK_RPC_URL` | Overrides the RPC URL |
| `ORIGINK_DEPLOYMENT` | Path to a deployment file, for a chain other than Ink |

Use a wallet made for the agent, holding only what you are willing to let it spend. The key stays on your machine: the server talks to your MCP client over stdio and to the chain's RPC, and to nothing else.

## Tools

| Tool | What it does |
|---|---|
| `launchpad_info` | The chain, the server's wallet and limit, pair assets, the launch fee |
| `list_hooks` | The hooks a coin can be launched with |
| `list_coins` | Coins, newest first |
| `get_coin` | One coin in full |
| `get_holdings` | What a wallet holds |
| `quote_trade` | What a buy or sell returns now. Sends nothing |
| `buy_coin`, `sell_coin` | Trade |
| `check_launch` | Whether launch settings would pass. Sends nothing |
| `launch_coin` | Launch a coin |

`buy_coin`, `sell_coin` and `launch_coin` move real money and cannot be undone. They are marked as such for the client, so it can ask before running them.

## Test

With a local chain running and seeded (see `../pad-sdk/README.md`):

```bash
npm run build && npm test
```

## Know this

Liquidity is held by the launchpad contract. It is not locked: the platform admin can remove it.
