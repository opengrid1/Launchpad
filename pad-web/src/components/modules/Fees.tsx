import type { ReactNode } from "react";
import { PLUGINS } from "../../config";
import { builderCodeAbi, feeForwardAbi, memoryHookAbi, nftStrategyAbi, velocityFeeAbi } from "../../abi";
import { pc } from "../../lib/chain";
import { amount, duration, pct } from "../../lib/format";
import { SINK_NAME } from "../../lib/modules";
import { useLoad, useNow } from "../../lib/query";
import { sendTx } from "../../lib/wallet";
import { Addr, Badge, Bar, KV, Notice } from "../ui";
import { Act, ClaimLine, isZero, left, Mine, Panel, priceTick, Q, signedPct, span, tickMove, Who, type Ctx } from "./shared";

const HALF_LIFE = 4 * 3600; // seconds: the average moves halfway to the price every 4 hours

/** Velocity Fee: sells far below the 4 h average pay a malus; dip buys earn hook tax back. */
export function VelocityCard({ c }: { c: Ctx }) {
  const now = useNow();
  const at = { address: PLUGINS.VelocityFee, abi: velocityFeeAbi } as const;
  const tick = priceTick(c.market);
  const state = useLoad(["mod-velocity", c.id, tick, c.me], async () => {
    const [s, q, mine] = await Promise.all([
      pc.readContract({ ...at, functionName: "states", args: [c.id] }),
      pc.readContract({ ...at, functionName: "quote", args: [c.id, tick] }),
      c.me ? pc.readContract({ ...at, functionName: "cashback", args: [c.id, c.me] }) : null,
    ]);
    return { started: s[1], last: Number(s[2]), maxBps: s[3], start: s[4], span: s[5], reserve: s[7], average: Number(q[0]), tick, mine };
  }, { every: 12_000 });

  return (
    <Panel title="Velocity Fee" state={state}>
      {(s) => {
        // The contract moves its average toward the price that held since the last trade,
        // then charges on the depth below it. Do the same for the time since that trade.
        const keep = s.started ? Math.pow(0.5, Math.max(0, now - s.last) / HALF_LIFE) : 0;
        const average = s.started ? s.tick + (s.average - s.tick) * keep : s.tick;
        const depth = average - s.tick; // ticks below the average
        const malus = !s.started || depth <= s.start ? 0 : depth - s.start >= s.span ? s.maxBps : Math.floor(((depth - s.start) * s.maxBps) / s.span);
        const against = tickMove(-depth);
        return (
          <>
            <div className="spread">
              <div>
                <div className="caps">A sell pays now</div>
                <div className={`mod-big ${malus > 0 ? "warn" : ""}`}>+{pct(malus)}</div>
              </div>
              <div className="right">
                <div className="caps">Price against the 4 h average</div>
                <div className={`mod-big ${against < 0 ? "down" : against > 0 ? "up" : ""}`}>{s.started ? signedPct(against) : "—"}</div>
              </div>
            </div>
            <div className="mt-s"><Bar value={s.maxBps ? malus / s.maxBps : 0} kind="down" /></div>
            <dl className="kv mod-kv">
              <dt>Malus starts at</dt><dd className="num">{signedPct(tickMove(-s.start))} against the average</dd>
              <dt>Full malus, +{pct(s.maxBps)}, at</dt><dd className="num">{signedPct(tickMove(-(s.start + s.span)))}</dd>
              <dt>Cashback reserve</dt><dd><Q c={c} v={s.reserve} /></dd>
            </dl>
            <p className="hint mt-s">
              {s.started ? "" : "The average starts with the first trade. "}
              The malus is added to the fee of a sell made well below the average and goes to the hook pot. A sell that moves the price pays the average malus over its path,
              so a large one can pay more than shown. A buy made below the average earns back the hook tax it paid on that part, as cashback. No trade is ever blocked.
            </p>

            <Mine ask="Connect a wallet to see its cashback.">
              <ClaimLine c={c} label="Your cashback" value={s.mine ?? 0n} action="Claim cashback"
                onClaim={() => sendTx("Claim cashback", { ...at, functionName: "claim", args: [c.id] })} />
            </Mine>
          </>
        );
      }}
    </Panel>
  );
}

const WHO = ["Anyone", "Friends", "Enemies", "Holders", "Flippers", "Anyone but enemies"];

/** Memory: the agent's rules, and where the connected wallet stands. */
export function MemoryCard({ c }: { c: Ctx }) {
  const now = useNow();
  const at = { address: PLUGINS.MemoryHook, abi: memoryHookAbi } as const;
  const state = useLoad(["mod-memory", c.id, c.me], async () => {
    const [cfg, rules, pendingAt, mine] = await Promise.all([
      pc.readContract({ ...at, functionName: "cfgs", args: [c.id] }),
      pc.readContract({ ...at, functionName: "rulesOf", args: [c.id] }),
      pc.readContract({ ...at, functionName: "pendingAt", args: [c.id] }),
      c.me ? Promise.all([
        pc.readContract({ ...at, functionName: "wallets", args: [c.id, c.me] }),
        pc.readContract({ ...at, functionName: "cashback", args: [c.id, c.me] }),
      ]) : null,
    ]);
    const activeUntil = await Promise.all(rules.map((r, i) => (r.when === 0 ? 0 : pc.readContract({ ...at, functionName: "activeUntil", args: [c.id, BigInt(i)] }))));
    return {
      capBps: cfg[1], reserveBps: cfg[2], routeKind: cfg[3], dailyLimit: cfg[4], reserve: cfg[5], pendingAt: Number(pendingAt),
      rules: rules.map((r, i) => ({ ...r, activeUntil: Number(activeUntil[i]) })),
      mine: mine && {
        enemyUntil: Number(mine[0][0]), friendUntil: Number(mine[0][1]), flipperUntil: Number(mine[0][2]), heldSince: Number(mine[0][3]),
        day: mine[0][5], tradesToday: mine[0][6], cashback: mine[1],
      },
    };
  }, { every: 12_000 });

  return (
    <Panel title="Memory" state={state} right={state.data && <Badge>{state.data.rules.length} {state.data.rules.length === 1 ? "rule" : "rules"}</Badge>}>
      {(m) => {
        const today = Math.floor(now / 86400);
        const trades = m.mine && m.mine.day === today ? m.mine.tradesToday : 0;
        const neutral = trades > m.dailyLimit;
        const status = !m.mine ? null
          : now < m.mine.enemyUntil ? <span className="down">Enemy for another <span className="num">{left(m.mine.enemyUntil, now)}</span></span>
          : now < m.mine.friendUntil ? <span className="up">Friend for another <span className="num">{left(m.mine.friendUntil, now)}</span></span>
          : <span>No status</span>;
        return (
          <>
            {m.rules.length === 0 && <p className="hint">The agent has no live rule. Trades pay the coin's normal fees.</p>}
            {m.rules.map((r, i) => {
              const moment = r.when !== 0;
              const on = !moment || now <= r.activeUntil;
              const who = r.who === 3 ? `Wallets that have held for ${span(r.holdSeconds)} or more` : WHO[r.who] ?? "Anyone";
              const when: ReactNode = r.when === 0 ? "Always"
                : r.when === 1 ? <>For {span(r.lastSeconds)} after a sell that drops the price about <span className="num">{pct(Math.round(-tickMove(-r.whenParam) * 1_000) * 10)}</span> or more</>
                : <>For {span(r.lastSeconds)} after a buy that puts <span className="num">{amount(BigInt(r.whenParam) * 10n ** 12n, c.dec)} {c.sym}</span> or more in the pool</>;
              return (
                <div key={i} className="mod-sub">
                  <div className="spread" style={{ marginBottom: 6 }}>
                    <b className="small">Rule {i + 1}</b>
                    {!moment ? <Badge kind="up">always on</Badge> : on ? <Badge kind="warn">on for {left(r.activeUntil, now)}</Badge> : <Badge>waiting for its moment</Badge>}
                  </div>
                  <KV rows={[
                    ["Who", who],
                    ["When", when],
                    r.feeBps > 0 && ["Extra fee", <span className="num warn">+{pct(r.feeBps)}</span>],
                    r.givebackBps > 0 && ["Give-back", <span className="num up">{pct(r.givebackBps)} of the trade</span>],
                    r.status !== 0 && [
                      "Marks",
                      <span>{moment ? "the wallet that sets it off" : "each wallet it applies to"} as {r.status === 1 ? "an enemy" : "a friend"} for <span className="num">{span(r.statusSeconds)}</span></span>,
                    ],
                    r.feeBps === 0 && r.givebackBps === 0 && r.status === 0 && ["Effect", "none"],
                  ]} />
                </div>
              );
            })}

            {m.pendingAt > 0 && (
              <div className="mt">
                <Notice kind="warn">
                  The agent announced new rules that raise the extra fee. {now < m.pendingAt ? <>They can go live in <span className="num">{left(m.pendingAt, now)}</span>.</> : "The notice has run: anyone can make them live."}
                  {now >= m.pendingAt && (
                    <div className="mt-s">
                      <Act small onClick={() => sendTx("Apply the new rules", { ...at, functionName: "applyRules", args: [c.id] })}>Apply the new rules</Act>
                    </div>
                  )}
                </Notice>
              </div>
            )}

            <dl className="kv mod-kv">
              <dt>Extra fee, all rules together</dt><dd className="num">{pct(m.capBps)} at most</dd>
              <dt>Give-back reserve</dt><dd><Q c={c} v={m.reserve} /></dd>
              <dt>Memory's share of the pot</dt><dd><span className="num">{pct(m.reserveBps)}</span> kept for give-backs{m.reserveBps < 10_000 && <>, the rest to {SINK_NAME[m.routeKind]?.toLowerCase() ?? "the pot"}</>}</dd>
              <dt>Daily limit</dt><dd><span className="num">{m.dailyLimit}</span> trades per wallet</dd>
            </dl>
            <p className="hint mt-s">
              An AI agent writes these rules; they apply on every trade without it. Memory only moves fees: it never blocks a trade.
              A wallet over the daily limit gets no status and no give-back. Enemies and flippers never get a give-back.
            </p>

            <Mine ask="Connect a wallet to see how the rules treat it.">
              {m.mine && (
                <>
                  <KV rows={[
                    ["Status", status],
                    now < m.mine.flipperUntil && ["Flipper", <span className="warn">for another <span className="num">{left(m.mine.flipperUntil, now)}</span></span>],
                    m.mine.heldSince > 0 && ["Holding for", <span className="num">{duration(now - m.mine.heldSince)}</span>],
                    ["Trades today", <span className={`num ${neutral ? "warn" : ""}`}>{trades} of {m.dailyLimit}{neutral ? " · over the limit" : ""}</span>],
                  ]} />
                  <div className="mt-s">
                    <ClaimLine c={c} label="Your give-backs" value={m.mine.cashback} action="Claim give-backs"
                      onClaim={() => sendTx("Claim give-backs", { ...at, functionName: "claim", args: [c.id] })} />
                  </div>
                </>
              )}
            </Mine>
          </>
        );
      }}
    </Panel>
  );
}

/** Fee Forward: a share of the pot booked to addresses fixed at launch. */
export function ForwardCard({ c }: { c: Ctx }) {
  const at = { address: PLUGINS.FeeForward, abi: feeForwardAbi } as const;
  const state = useLoad(["mod-forward", c.id], async () => {
    const [targets, asset] = await Promise.all([
      pc.readContract({ ...at, functionName: "targetsOf", args: [c.id] }),
      pc.readContract({ ...at, functionName: "quoteOf", args: [c.id] }),
    ]);
    const booked = await Promise.all(targets.map((t) => pc.readContract({ ...at, functionName: "booked", args: [t.to, asset] })));
    return { asset, targets: targets.map((t, i) => ({ to: t.to, bps: t.bps, booked: booked[i] })) };
  }, { every: 12_000 });

  return (
    <Panel title="Fee Forward" state={state}>
      {(f) => (
        <>
          {f.targets.map((t, i) => (
            <div key={i} className="mod-sub">
              <div className="spread">
                <Who c={c} value={t.to} />
                <span className="num small">{pct(t.bps)}</span>
              </div>
              <div className="spread mt-s">
                <div>
                  <div className="small muted">Booked, not sent yet</div>
                  <Q c={c} v={t.booked} digits={6} className={t.booked > 0n ? "up" : ""} />
                </div>
                <Act small disabled={t.booked === 0n} title="Sends this address everything booked to it"
                  onClick={() => sendTx("Send booked fees", { ...at, functionName: "flush", args: [t.to, f.asset] })}>
                  Send to it
                </Act>
              </div>
            </div>
          ))}
          <p className="hint mt-s">
            The module's share of the pot is split between these addresses, fixed at launch. Each trade books every address its part.
            Anyone can press the button: the {c.sym} always goes to the address it is booked to, never to the sender.
            The amount counts every coin that forwards to that address.
          </p>
        </>
      )}
    </Panel>
  );
}

/** Builder Code: a share of the pot donated to a partner venue under the creator's code. */
export function BuilderCard({ c }: { c: Ctx }) {
  const at = { address: PLUGINS.BuilderCode, abi: builderCodeAbi } as const;
  const state = useLoad(["mod-builder", c.id], async () => {
    const [code, booked, donated, venue] = await Promise.all([
      pc.readContract({ ...at, functionName: "codeOf", args: [c.id] }),
      pc.readContract({ ...at, functionName: "booked", args: [c.id] }),
      pc.readContract({ ...at, functionName: "donated", args: [c.id] }),
      pc.readContract({ ...at, functionName: "venue" }),
    ]);
    return { code, booked, donated, venue };
  }, { every: 12_000 });

  return (
    <Panel title="Builder Code" state={state}>
      {(b) => {
        const noVenue = isZero(b.venue);
        return (
          <>
            <KV rows={[
              ["Builder code", <span className="num mod-wrap">{b.code.toString()}</span>],
              ["Booked, not donated yet", <Q c={c} v={b.booked} digits={6} />],
              ["Donated so far", <Q c={c} v={b.donated} digits={6} />],
              ["Partner venue", noVenue ? <span className="warn">not set yet</span> : <Addr value={b.venue} />],
            ]} />
            <div className="mt">
              <Act block disabled={noVenue || b.booked === 0n} onClick={() => sendTx("Donate booked fees", { ...at, functionName: "flush", args: [c.id] })}>
                {noVenue ? "Cannot donate yet" : b.booked === 0n ? "Nothing booked to donate" : "Donate what is booked"}
              </Act>
            </div>
            <p className="hint mt-s">
              {noVenue
                ? "The platform has not set the partner venue yet, so nothing can be donated. What is booked waits here and is not lost."
                : "Anyone can press the button. It donates everything booked to the venue under this coin's builder code; a keeper also does it every hour."}
            </p>
          </>
        );
      }}
    </Panel>
  );
}

/** NFT Strategy: read only. The keeper runs the sweeps and the raffles. */
export function NftCard({ c }: { c: Ctx }) {
  const at = { address: PLUGINS.NftStrategy, abi: nftStrategyAbi } as const;
  const state = useLoad(["mod-nft", c.id], async () => {
    const coin = await pc.readContract({ ...at, functionName: "coins", args: [c.id] });
    return { collection: coin[0], mode: coin[1], listed: coin[2], credit: coin[4] };
  }, { every: 20_000 });

  return (
    <Panel title="NFT Strategy" state={state}>
      {(n) => (
        <>
          <KV rows={[
            ["Collection", <Addr value={n.collection} />],
            ["Each NFT bought is", n.mode === 0 ? "raffled to one holder" : "listed for resale at 1.2x its cost"],
            n.mode === 1 && ["Listed now", <span className="num">{n.listed} of 3</span>],
            ["Credit waiting to sweep", <Q c={c} v={n.credit} />],
          ]} />
          <p className="hint mt-s">
            Sweeps and raffles are run by the keeper; there is nothing to press here.
            {n.mode === 0 ? " One whole coin is one raffle ticket." : " A resale buys the coin back and burns it."}
          </p>
        </>
      )}
    </Panel>
  );
}
