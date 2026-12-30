import { liftUsdOf } from "../../lib/launch";
import { PLUGINS } from "../../config";
import { agentGateAbi, gatedBuyAbi } from "../../abi";
import { pc } from "../../lib/chain";
import { amount, pct, usd } from "../../lib/format";
import { has, M } from "../../lib/modules";
import { useLoad, useNow } from "../../lib/query";
import { Badge, Card } from "../ui";
import { coinsText, left, Line, span, type Ctx } from "./shared";

const SUPPLY = 1_000_000_000; // whole coins minted at launch; Max Tx is a share of it

/** Anti-Snipe, Anti-MEV, Max Tx, the buy gates and Pool only, in one card. */
export function ProtectionCard({ c }: { c: Ctx }) {
  const mods = c.coin.modules;
  const cfg = c.detail.cfg;
  const now = useNow();
  const gated = has(mods, M.GATED_BUY);
  const agent = has(mods, M.AGENT_ONLY);

  const gate = useLoad(gated ? ["mod-gate", c.id, c.me] : null, async () => {
    const at = { address: PLUGINS.GatedBuy, abi: gatedBuyAbi } as const;
    const [g, mine] = await Promise.all([
      pc.readContract({ ...at, functionName: "gates", args: [c.id] }),
      c.me ? Promise.all([
        pc.readContract({ ...at, functionName: "canBuy", args: [c.id, c.me] }),
        pc.readContract({ ...at, functionName: "listed", args: [c.id, c.me] }),
        pc.readContract({ ...at, functionName: "spent", args: [c.id, c.me] }),
      ]) : null,
    ]);
    return { opensAt: Number(g[1]), sealed: g[2], cap: g[3], mine: mine && { canBuy: mine[0], listed: mine[1], spent: mine[2] } };
  }, { every: 15_000 });

  const agentGate = useLoad(agent ? ["mod-agent-gate", c.id, c.me] : null, async () => {
    const at = { address: PLUGINS.AgentGate, abi: agentGateAbi } as const;
    const [g, canBuy] = await Promise.all([
      pc.readContract({ ...at, functionName: "gates", args: [c.id] }),
      c.me ? pc.readContract({ ...at, functionName: "canBuy", args: [c.id, c.me] }) : null,
    ]);
    return { opensAt: Number(g[1]), canBuy };
  }, { every: 15_000 });

  const elapsed = now - cfg.launchedAt;
  const snipeNow = cfg.snipeWindow > 0 && elapsed < cfg.snipeWindow
    ? Math.floor((cfg.snipeBps * (cfg.snipeWindow - Math.max(0, elapsed))) / cfg.snipeWindow) : 0;

  return (
    <Card title="Protection">
      {has(mods, M.ANTI_SNIPE) && (
        <Line name="Anti-Snipe" right={snipeNow > 0 ? <Badge kind="warn">+{pct(snipeNow)} on buys now</Badge> : <Badge>ended</Badge>}>
          {snipeNow > 0
            ? <>Buys pay an extra tax that fades from {pct(cfg.snipeBps)}. It reaches zero in <span className="num">{left(cfg.launchedAt + cfg.snipeWindow, now)}</span>. Sells do not pay it.</>
            : <>Buys paid an extra tax that faded from {pct(cfg.snipeBps)} to zero over the first {span(cfg.snipeWindow)}. It is over.</>}
        </Line>
      )}

      {has(mods, M.ANTI_MEV) && (
        <Line name="Anti-MEV" right={<Badge kind="up">on</Badge>}>
          One wallet cannot buy and sell this coin in the same block.
        </Line>
      )}

      {has(mods, M.MAX_TX) && (
        c.detail.maxTxLifted ? (
          <Line name="Max Tx" right={<Badge>lifted</Badge>}>
            The cap on trade size is gone: the coin reached the market cap set at launch. It does not come back.
          </Line>
        ) : (
          <Line name="Max Tx" right={<span className="num small">{coinsText((SUPPLY * cfg.maxTxBps) / 10_000)} {c.coin.symbol}</span>}>
            The most one trade can move: {pct(cfg.maxTxBps)} of the launch supply. A larger trade is refused; split it.
            {cfg.maxTxLiftTicks > 0
              ? ` The cap lifts for good at a market cap of ${usd(liftUsdOf(cfg.maxTxLiftTicks, c.detail.startMcapUsd))}.`
              : " It stays for the life of the coin."}
          </Line>
        )
      )}

      {gated && (
        <Line
          name="Gated Buy"
          right={!gate.data ? <span className="faint small">…</span> : gate.data.opensAt > now ? <Badge kind="warn">list only</Badge> : <Badge kind="up">open</Badge>}
        >
          {!gate.data ? (gate.error ?? "Reading the gate…") : gate.data.opensAt > now ? (
            <>
              Only listed wallets can buy for another <span className="num">{left(gate.data.opensAt, now)}</span>. Sells are open to everyone.
              {gate.data.cap > 0n && <> Each listed wallet can spend up to <span className="num">{amount(gate.data.cap, c.dec)} {c.sym}</span> until then.</>}
              {gate.data.mine && (
                <>
                  {" "}
                  <span className={gate.data.mine.canBuy ? "up" : "warn"}>
                    {gate.data.mine.canBuy ? "Your wallet can buy now." : "Your wallet is not on the list."}
                  </span>
                  {gate.data.cap > 0n && gate.data.mine.listed && (
                    <> It has spent <span className="num">{amount(gate.data.mine.spent, c.dec)}</span> of <span className="num">{amount(gate.data.cap, c.dec)} {c.sym}</span>.</>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              The gate has opened: anyone can buy.
              {gate.data.mine && gate.data.mine.spent > 0n && <> Your wallet spent <span className="num">{amount(gate.data.mine.spent, c.dec)} {c.sym}</span> while it was closed.</>}
            </>
          )}
        </Line>
      )}

      {agent && (
        <Line
          name="AI agent only"
          right={!agentGate.data ? <span className="faint small">…</span> : agentGate.data.opensAt > now ? <Badge kind="warn">agents only</Badge> : <Badge kind="up">open</Badge>}
        >
          {!agentGate.data ? (agentGate.error ?? "Reading the gate…") : agentGate.data.opensAt > now ? (
            <>
              Only wallets with an Agent Pass can buy for another <span className="num">{left(agentGate.data.opensAt, now)}</span>. Sells are open to everyone.
              {agentGate.data.canBuy != null && (
                <> <span className={agentGate.data.canBuy ? "up" : "warn"}>{agentGate.data.canBuy ? "Your wallet can buy now." : "Your wallet cannot buy yet."}</span></>
              )}
            </>
          ) : <>The window has ended: anyone can buy.</>}
        </Line>
      )}

      {has(mods, M.POOL_ONLY) && (
        <Line name="Pool only" right={c.coin.poolOnly ? <Badge kind="up">on</Badge> : <Badge>off</Badge>}>
          {c.coin.poolOnly
            ? "The coin trades on its own pool and cannot be sent to another pool, so every trade pays its fees."
            : "Pool only was switched off for this coin. It can trade on other pools."}
        </Line>
      )}
    </Card>
  );
}

export const hasProtection = (modules: number) =>
  has(modules, M.ANTI_SNIPE) || has(modules, M.ANTI_MEV) || has(modules, M.MAX_TX) || has(modules, M.GATED_BUY) || has(modules, M.AGENT_ONLY) || has(modules, M.POOL_ONLY);
