import { PLUGINS } from "../../config";
import { athBreakerAbi, bossRaidAbi, kingOfHillAbi } from "../../abi";
import { pc } from "../../lib/chain";
import { amount, duration, pct } from "../../lib/format";
import { useLoad, useNow } from "../../lib/query";
import { sendTx } from "../../lib/wallet";
import { Badge, Bar, KV, Notice } from "../ui";
import { Act, ClaimLine, isZero, left, Mine, Panel, priceTick, Q, roundUp, signedPct, span, tickMove, Who, type Ctx } from "./shared";

const KILL_PAY_BPS = 150n; // a kill pays at most 1.5% of the boss's HP
const LOOT_ROUNDS = 40; // how many finished rounds are checked for unclaimed loot

/** Boss Raid: buys hit the boss, the kill pays the raiders. */
export function BossCard({ c }: { c: Ctx }) {
  const now = useNow();
  const at = { address: PLUGINS.BossRaid, abi: bossRaidAbi } as const;
  const state = useLoad(["mod-boss", c.id, c.me], async () => {
    const r = await pc.readContract({ ...at, functionName: "raids", args: [c.id] });
    const round = r[1];
    const raid = {
      round, growthBps: r[3], walletCapBps: r[4], lastHitBps: r[5], deadline: Number(r[6]), hp: r[7], remaining: r[8], minBuy: r[10], chest: r[11],
    };
    if (!c.me) return { raid, mine: null };
    const me = c.me;
    const past: number[] = [];
    for (let k = round - 1; k >= 1 && k >= round - LOOT_ROUNDS; k--) past.push(k);
    const [damage, ...loot] = await Promise.all([
      pc.readContract({ ...at, functionName: "damage", args: [c.id, round, me] }),
      ...past.map((k) => pc.readContract({ ...at, functionName: "lootOf", args: [c.id, k, me] })),
    ]);
    const won = past.map((k, i) => ({ round: k, amount: loot[i] })).filter((x) => x.amount > 0n);
    return { raid, mine: { damage, won, total: won.reduce((s, x) => s + x.amount, 0n) } };
  }, { every: 12_000 });

  return (
    <Panel title="Boss Raid" state={state} right={state.data && <Badge>round {state.data.raid.round}</Badge>}>
      {({ raid, mine }) => {
        const cap = (raid.hp * KILL_PAY_BPS) / 10_000n;
        const pays = raid.chest < cap ? raid.chest : cap;
        const walletCap = (raid.hp * BigInt(raid.walletCapBps)) / 10_000n;
        const escaped = now > raid.deadline;
        const hpLeft = raid.hp === 0n ? 0 : Number((raid.remaining * 10_000n) / raid.hp) / 10_000;
        return (
          <>
            <div className="spread small" style={{ marginBottom: 6 }}>
              <span className="muted">Boss HP</span>
              <span className="num">{amount(raid.remaining, c.dec)} / {amount(raid.hp, c.dec)} {c.sym}</span>
            </div>
            <Bar value={hpLeft} kind="down" />
            <dl className="kv mod-kv">
              <dt>Loot chest</dt><dd><Q c={c} v={raid.chest} /></dd>
              <dt>The next kill pays</dt><dd><Q c={c} v={pays} /></dd>
              <dt>Last hit bonus</dt><dd className="num">{pct(raid.lastHitBps)} of the payout</dd>
              <dt>Most damage per wallet</dt><dd><Q c={c} v={walletCap} /></dd>
              {raid.minBuy > 0n && <><dt>Smallest buy that hits</dt><dd><Q c={c} v={raid.minBuy} /></dd></>}
              <dt>Escapes in</dt><dd className={`num ${escaped ? "warn" : ""}`}>{left(raid.deadline, now, "escaped")}</dd>
            </dl>
            {escaped && (
              <div className="mt">
                <Notice>
                  Nobody killed this boss in time. The chest rolls over and a new round starts with the next trade, or now.
                  <div className="mt-s">
                    <Act small onClick={() => sendTx("Start the next round", { ...at, functionName: "poke", args: [c.id] })}>Start the next round</Act>
                  </div>
                </Notice>
              </div>
            )}
            <p className="hint mt-s">
              Every buy hits the boss for the {c.sym} it puts in the pool, after fees. Sells deal no damage. A kill pays the chest, up to 1.5% of the boss's HP,
              to the round's raiders pro rata to their damage. The next boss has {pct(raid.growthBps - 10_000)} more HP.
            </p>

            <Mine ask="Connect a wallet to see its damage and loot.">
              {mine && (
                <>
                  <KV rows={[[
                    "Your damage this round",
                    <span className="num">{amount(mine.damage, c.dec)} {c.sym}{raid.hp > 0n && mine.damage > 0n ? ` · ${pct((mine.damage * 10_000n) / raid.hp, 1)} of HP` : ""}</span>,
                  ]]} />
                  <div className="mt-s">
                    <ClaimLine
                      c={c} label={mine.won.length ? `Loot from ${mine.won.length} past ${mine.won.length === 1 ? "round" : "rounds"}` : "Loot from past rounds"}
                      value={mine.total} action="Claim loot"
                      onClaim={() => sendTx("Claim loot", { ...at, functionName: "claim", args: [c.id, mine.won.map((x) => x.round)] })}
                    />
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

/** King of the Hill: a big enough buy takes the crown; the last king wins the pot. */
export function KingCard({ c }: { c: Ctx }) {
  const now = useNow();
  const at = { address: PLUGINS.KingOfHill, abi: kingOfHillAbi } as const;
  const state = useLoad(["mod-king", c.id, c.me], async () => {
    const [h, mine] = await Promise.all([
      pc.readContract({ ...at, functionName: "hillOf", args: [c.id] }),
      c.me ? pc.readContract({ ...at, functionName: "claimable", args: [c.id, c.me] }) : null,
    ]);
    return { king: h[0], pot: h[1], deadline: Number(h[2]), round: h[3], minQuote: h[4], prev: h[5].slice(0, h[6]), mine };
  }, { every: 10_000 });

  return (
    <Panel title="King of the Hill" state={state} right={state.data && <Badge>round {state.data.round}</Badge>}>
      {(h) => {
        const hasKing = !isZero(h.king);
        const over = hasKing && now >= h.deadline;
        // what must enter the pool, and the buy that puts it there once the fees are taken
        const byPot = (h.pot + 99n) / 100n;
        const need = byPot > h.minQuote ? byPot : h.minQuote;
        const fees = BigInt(100 + c.market.hookTaxBps + c.market.snipeBpsNow);
        const gross = roundUp(fees < 10_000n ? (need * 10_000n + (10_000n - fees) - 1n) / (10_000n - fees) : need);
        const secs = h.deadline - now;
        return (
          <>
            <div className="spread">
              <div>
                <div className="caps">Pot</div>
                <div className="mod-big">{amount(h.pot, c.dec)} <span className="small muted">{c.sym}</span></div>
              </div>
              <div className="right">
                <div className="caps">Countdown</div>
                <div className={`mod-big ${hasKing && secs < 60 ? "warn" : ""}`}>{!hasKing ? "—" : over ? "0s" : duration(secs)}</div>
              </div>
            </div>
            <dl className="kv mod-kv">
              <dt>King</dt><dd><Who c={c} value={h.king} /></dd>
              <dt>Smallest buy for the crown</dt><dd><Q c={c} v={gross} /></dd>
              {h.prev.length > 0 && (
                <>
                  <dt>Kings before</dt>
                  <dd className="col gap-s" style={{ alignItems: "flex-end" }}>{[...h.prev].reverse().map((a) => <Who key={a} c={c} value={a} />)}</dd>
                </>
              )}
            </dl>
            {over && (
              <div className="mt">
                <Notice>
                  The countdown has run out. The king wins this round. Anyone can pay it out; the next trade does it too.
                  <div className="mt-s">
                    <Act small kind="primary" onClick={() => sendTx("Pay the round", { ...at, functionName: "poke", args: [c.id] })}>Pay the round</Act>
                  </div>
                </Notice>
              </div>
            )}
            <p className="hint mt-s">
              {hasKing ? "A big enough buy takes the crown and restarts the countdown." : "No king yet. The next big enough buy takes the crown and starts the countdown."}
              {" "}To count, <span className="num">{amount(need, c.dec)} {c.sym}</span> must reach the pool after the {pct(fees)} fees: the larger of the minimum and 1% of the pot.
              When the countdown ends the last king wins the biggest share; the kings before share a part and the rest seeds the next round. Sells do nothing.
            </p>

            <Mine ask="Connect a wallet to see its prizes.">
              <ClaimLine c={c} label="Your prizes" value={h.mine ?? 0n} action="Claim prize"
                onClaim={() => sendTx("Claim prize", { ...at, functionName: "claim", args: [c.id] })} />
            </Mine>
          </>
        );
      }}
    </Panel>
  );
}

const DOUBLE_TICKS = 6_932; // the coin must trade at 2x its launch price before a prime can be won
const MAX_PRIME_OF_BUY_BPS = 150n;

/** ATH Breaker: a buy that sets a high enough new price wins a prime. */
export function AthCard({ c }: { c: Ctx }) {
  const now = useNow();
  const at = { address: PLUGINS.AthBreaker, abi: athBreakerAbi } as const;
  const state = useLoad(["mod-ath", c.id, c.me], async () => {
    const [s, p, mine] = await Promise.all([
      pc.readContract({ ...at, functionName: "states", args: [c.id] }),
      pc.readContract({ ...at, functionName: "pending", args: [c.id] }),
      c.me ? pc.readContract({ ...at, functionName: "claimable", args: [c.id, c.me] }) : null,
    ]);
    return {
      launchTick: s[2], ath: s[3], lastWin: s[4], margin: s[5], shareBps: s[6], cooldown: s[7], cooldownUntil: Number(s[8]), minQuote: s[9], pot: s[10],
      pending: { winner: p[0], readyAt: Number(p[1]), amount: p[2] }, mine,
    };
  }, { every: 12_000 });

  return (
    <Panel title="ATH Breaker" state={state}>
      {(s) => {
        const tick = priceTick(c.market);
        const target = Math.max(s.lastWin + s.margin, s.launchTick + DOUBLE_TICKS);
        const away = target - tick;
        const hasPending = !isZero(s.pending.winner);
        const due = hasPending && now >= s.pending.readyAt;
        const cooling = now < s.cooldownUntil;
        const prime = (s.pot * BigInt(s.shareBps)) / 10_000n;
        // the buy that would win the whole share, since a prime is at most 1.5% of the winning buy
        const fullAt = (prime * 10_000n) / MAX_PRIME_OF_BUY_BPS;
        const athAway = s.ath - tick;
        return (
          <>
            <div className="spread">
              <div>
                <div className="caps">Pot</div>
                <div className="mod-big">{amount(s.pot, c.dec)} <span className="small muted">{c.sym}</span></div>
              </div>
              <div className="right">
                <div className="caps">Next winning level</div>
                <div className={`mod-big ${away <= 0 ? "up" : ""}`}>{away <= 0 ? "reached" : signedPct(tickMove(away))}</div>
              </div>
            </div>
            <dl className="kv mod-kv">
              <dt>All-time high</dt><dd className="num">{athAway <= 0 ? "the price now" : `${signedPct(tickMove(athAway))} from here`}</dd>
              <dt>Prime</dt><dd className="num">{pct(s.shareBps)} of the pot · {amount(prime, c.dec)} {c.sym}</dd>
              <dt>Smallest buy that can win</dt><dd><Q c={c} v={s.minQuote} /></dd>
              <dt>Cooldown</dt><dd className="num">{cooling ? `${left(s.cooldownUntil, now)} left` : "none running"}</dd>
            </dl>

            {hasPending && (
              <div className="mod-sub mt">
                <div className="spread" style={{ marginBottom: 6 }}>
                  <b className="small">Prime set aside</b>
                  {due ? <Badge kind="up">ready to settle</Badge> : <Badge kind="warn">{left(s.pending.readyAt, now)} left</Badge>}
                </div>
                <KV rows={[
                  ["Winner", <Who c={c} value={s.pending.winner} />],
                  ["Amount", <Q c={c} v={s.pending.amount} digits={6} />],
                ]} />
                <p className="hint mt-s">It is paid if the winner still holds what it had plus what it bought, 30 minutes after the buy. Otherwise it returns to the pot.</p>
                {due && (
                  <div className="mt-s">
                    <Act small kind="primary" block onClick={() => sendTx("Settle the prime", { ...at, functionName: "settle", args: [c.id] })}>Settle the prime</Act>
                  </div>
                )}
              </div>
            )}

            <p className="hint mt-s">
              {away > 0
                ? <>A buy that ends at least {signedPct(tickMove(away))} above the price now wins a prime. </>
                : hasPending ? <>The price is at a winning level, but one prime is set aside at a time. </>
                : cooling ? <>The price is at a winning level. A buy can win once the cooldown ends. </>
                : s.pot === 0n ? <>The price is at a winning level, but the pot is empty. </>
                : <>The price is at a winning level: the next buy that ends here and is large enough wins a prime. </>}
              The level is {signedPct(tickMove(s.margin))} above the last level that won, and never under 2x the launch price.
              A prime is never more than 1.5% of the winning buy: the full prime takes a buy of about <span className="num">{amount(fullAt, c.dec)} {c.sym}</span>.
              After a win, a cooldown of {span(s.cooldown)} runs.
            </p>

            <Mine ask="Connect a wallet to see its primes.">
              <ClaimLine c={c} label="Your primes" value={s.mine ?? 0n} action="Claim prime"
                onClaim={() => sendTx("Claim prime", { ...at, functionName: "claim", args: [c.id] })} />
            </Mine>
          </>
        );
      }}
    </Panel>
  );
}
