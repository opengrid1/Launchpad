import { useState, type ReactNode } from "react";
import { decodeFunctionData, encodeFunctionData, type Hex } from "viem";
import { A } from "../../config";
import { daoAbi, evolveAbi } from "../../abi";
import { lc, pc } from "../../lib/chain";
import { amount, pct, sameAddr } from "../../lib/format";
import { useLoad, useNow } from "../../lib/query";
import { sendTx } from "../../lib/wallet";
import { Badge, Bar, Button, Field, Input, KV, Notice } from "../ui";
import { Act, Coins, eventsSince, isZero, left, Panel, pluginName, span, Who, type Ctx } from "./shared";

type Split = { burn: number; deepen: number; holders: number; creator: number }; // bps, adding to 10,000
const NOTICE = 3600; // seconds a raise waits before it can be applied
const MAX_CREATOR_BPS = 2_000;
const PARTS: [keyof Split, string][] = [["burn", "Burn"], ["deepen", "Deepen LPs"], ["holders", "Holders"], ["creator", "Creator"]];

const splitText = (s: Split) => `burn ${pct(s.burn)}, LPs ${pct(s.deepen)}, holders ${pct(s.holders)}, creator ${pct(s.creator)}`;
const toBps = (text: string) => {
  const n = Number(text);
  return text.trim() === "" || !isFinite(n) || n < 0 ? null : Math.round(n * 100);
};

/** A fee and a four-way split, typed in percent. Used to decide (Evolve) and to propose (DAO). */
function SplitForm(p: {
  fee: number; split: Split; feeCap: number; textLabel: string; textPlaceholder: string;
  label: (raise: boolean) => string; disabled?: boolean;
  onSubmit: (feeBps: number, split: Split, text: string) => Promise<unknown>;
}) {
  const [fee, setFee] = useState(String(p.fee / 100));
  const [parts, setParts] = useState<Record<keyof Split, string>>({
    burn: String(p.split.burn / 100), deepen: String(p.split.deepen / 100), holders: String(p.split.holders / 100), creator: String(p.split.creator / 100),
  });
  const [text, setText] = useState("");
  const feeBps = toBps(fee);
  const bps = { burn: toBps(parts.burn), deepen: toBps(parts.deepen), holders: toBps(parts.holders), creator: toBps(parts.creator) };
  const filled = feeBps != null && bps.burn != null && bps.deepen != null && bps.holders != null && bps.creator != null;
  const sum = (bps.burn ?? 0) + (bps.deepen ?? 0) + (bps.holders ?? 0) + (bps.creator ?? 0);
  const error = !filled ? "Fill in every field."
    : feeBps! > p.feeCap ? `The fee cannot go above ${pct(p.feeCap)}, the cap set at launch.`
    : sum !== 10_000 ? `The four shares must add up to 100%. They add up to ${pct(sum)}.`
    : bps.creator! > MAX_CREATOR_BPS ? `The creator's share cannot go above ${pct(MAX_CREATOR_BPS)}.`
    : null;
  const raise = filled && (feeBps! > p.fee || bps.creator! > p.split.creator);

  return (
    <div className="col">
      <Field label="Fee on every trade" note={`up to ${pct(p.feeCap)}`}>
        <Input numeric value={fee} onChange={setFee} suffix="%" />
      </Field>
      <div className="grid2" style={{ gap: 10, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        {PARTS.map(([k, name]) => (
          <Field key={k} label={name}>
            <Input numeric value={parts[k]} onChange={(v) => setParts((s) => ({ ...s, [k]: v }))} suffix="%" />
          </Field>
        ))}
      </div>
      <Field label={p.textLabel}>
        <Input value={text} onChange={setText} placeholder={p.textPlaceholder} maxLength={140} />
      </Field>
      {error && filled && <Notice kind="warn">{error}</Notice>}
      <Act block kind="primary" disabled={!!error || p.disabled}
        onClick={() => p.onSubmit(feeBps!, { burn: bps.burn!, deepen: bps.deepen!, holders: bps.holders!, creator: bps.creator! }, text.trim())}>
        {p.label(raise)}
      </Act>
    </div>
  );
}

/** Evolve: the live fee and split, and what the decider has announced. */
export function EvolveCard({ c }: { c: Ctx }) {
  const now = useNow();
  const at = { address: A.evolve, abi: evolveAbi } as const;
  const [editing, setEditing] = useState(false);
  const state = useLoad(["mod-evolve", c.id], async () => {
    const [coin, pending, slots, ...pendingSlots] = await Promise.all([
      pc.readContract({ ...at, functionName: "coins", args: [c.id] }),
      pc.readContract({ ...at, functionName: "pendingDecision", args: [c.id] }),
      pc.readContract({ ...at, functionName: "slotsOf", args: [c.id] }),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => pc.readContract({ ...at, functionName: "pendingSlot", args: [c.id, i] })),
    ]);
    return {
      decider: coin[0], feeCap: coin[1], split: { ...coin[3] } as Split,
      pending: { applyAt: Number(pending[0]), fee: pending[1], split: { ...pending[2] } as Split },
      slots: slots.map((s, i) => ({ slot: i, plugin: s.plugin, shareBps: s.shareBps })).filter((s) => !isZero(s.plugin)),
      pendingSlots: pendingSlots.map((s, i) => ({ slot: i, applyAt: Number(s[0]), plugin: s[1], shareBps: s[2] })).filter((s) => s.applyAt > 0),
    };
  }, { every: 12_000 });

  return (
    <Panel title="Evolve" state={state}>
      {(e) => {
        const byDao = sameAddr(e.decider, A.dao);
        const mine = !!c.me && sameAddr(e.decider, c.me);
        const fee = c.market.hookTaxBps;
        const announced = e.pending.applyAt > 0;
        const ready = announced && now >= e.pending.applyAt;
        const hooks = e.slots.reduce((s, x) => s + x.shareBps, 0);
        return (
          <>
            <KV rows={[
              ["Decider", byDao ? "Holders, through the DAO" : <Who c={c} value={e.decider} />],
              ["Fee on every trade now", <span className="num">{pct(fee)}</span>],
              ["Fee cap, fixed at launch", <span className="num">{pct(e.feeCap)}</span>],
            ]} />

            <p className="caps mt" style={{ marginBottom: 8 }}>Where the fee goes now</p>
            <div className="col gap-s">
              {PARTS.map(([k, name]) => (
                <div key={k}>
                  <div className="spread small"><span>{name}</span><span className="num">{pct(e.split[k])}</span></div>
                  <Bar value={e.split[k] / 10_000} />
                </div>
              ))}
            </div>
            {e.slots.length > 0 && (
              <>
                <p className="caps mt" style={{ marginBottom: 8 }}>Plugged hooks</p>
                <KV rows={e.slots.map((s) => [pluginName(s.plugin), <span className="num">{pct(s.shareBps)} of the fee</span>])} />
                <p className="hint mt-s">Hooks take their {pct(hooks)} first. The split above spends the rest.</p>
              </>
            )}

            {announced && (
              <div className="mod-sub mt">
                <div className="spread" style={{ marginBottom: 6 }}>
                  <b className="small">Announced change</b>
                  {ready ? <Badge kind="up">ready to apply</Badge> : <Badge kind="warn">{left(e.pending.applyAt, now)} left</Badge>}
                </div>
                <KV rows={[
                  ["Fee", <span className="num">{pct(fee)} → {pct(e.pending.fee)}</span>],
                  ...PARTS.filter(([k]) => e.pending.split[k] !== e.split[k]).map(([k, name]): [string, ReactNode] => [
                    name, <span className="num">{pct(e.split[k])} → {pct(e.pending.split[k])}</span>,
                  ]),
                ]} />
                <p className="hint mt-s">{ready ? "The 1 hour notice has run. Anyone can apply it." : "A raise waits a 1 hour notice. After that anyone can apply it."}</p>
                <div className="row mt-s">
                  <div className="grow">
                    <Act block small kind={ready ? "primary" : "default"} disabled={!ready} onClick={() => sendTx("Apply the change", { ...at, functionName: "applyDecision", args: [c.id] })}>
                      {ready ? "Apply the change" : "Not ready yet"}
                    </Act>
                  </div>
                  {mine && <Act small kind="danger" onClick={() => sendTx("Cancel the change", { ...at, functionName: "cancelDecision", args: [c.id] })}>Cancel it</Act>}
                </div>
              </div>
            )}

            {e.pendingSlots.map((s) => {
              const due = now >= s.applyAt;
              return (
                <div key={s.slot} className="mod-sub mt">
                  <div className="spread" style={{ marginBottom: 6 }}>
                    <b className="small">Announced hook change</b>
                    {due ? <Badge kind="up">ready to apply</Badge> : <Badge kind="warn">{left(s.applyAt, now)} left</Badge>}
                  </div>
                  <p className="small muted">
                    {isZero(s.plugin) ? `Unplug the hook in slot ${s.slot + 1}.` : <>Plug {pluginName(s.plugin)} in slot {s.slot + 1} with <span className="num">{pct(s.shareBps)}</span> of the fee.</>}
                  </p>
                  <div className="row mt-s">
                    <div className="grow">
                      <Act block small disabled={!due} onClick={() => sendTx("Apply the hook change", { ...at, functionName: "applySlot", args: [c.id, s.slot] })}>
                        {due ? "Apply the hook change" : "Not ready yet"}
                      </Act>
                    </div>
                    {mine && <Act small kind="danger" onClick={() => sendTx("Cancel the hook change", { ...at, functionName: "cancelSlot", args: [c.id, s.slot] })}>Cancel it</Act>}
                  </div>
                </div>
              );
            })}

            <p className="hint mt-s">
              {byDao ? "Holders vote on every change. " : "The decider can move the fee and its split. "}
              A change that raises neither the fee nor the creator's share applies at once. A raise is announced first and applies after 1 hour.
              The cap, the coin and its liquidity cannot be changed.
            </p>

            {mine && (
              <>
                <hr className="divider" />
                <div className="spread" style={{ marginBottom: editing ? 12 : 0 }}>
                  <p className="caps">You are the decider</p>
                  <Button small onClick={() => setEditing((v) => !v)}>{editing ? "Close" : "Change fee and split"}</Button>
                </div>
                {editing && (
                  <>
                    <SplitForm
                      fee={fee} split={e.split} feeCap={e.feeCap} textLabel="Reason, shown on chain" textPlaceholder="Optional"
                      label={(raise) => (raise ? "Announce: applies after 1 hour" : "Set fee and split now")}
                      onSubmit={async (feeBps, split, reason) => {
                        if (await sendTx("Set fee and split", { ...at, functionName: "decide", args: [c.id, feeBps, split, reason] })) setEditing(false);
                      }}
                    />
                    <p className="hint mt-s">
                      A raise of the fee or of the creator's share waits {span(NOTICE)}, then anyone can apply it. Anything else applies at once.
                      {announced && " A new decision replaces the one announced."}
                    </p>
                  </>
                )}
              </>
            )}
          </>
        );
      }}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// DAO
// ---------------------------------------------------------------------------

const EXECUTION_WINDOW = 48 * 3600;
const LOOK_BACK = 60; // proposals read, newest first, across every coin's DAO

type Proposal = {
  n: bigint; proposer: string; end: number; executed: boolean; withdrawn: boolean; quorum: bigint; forVotes: bigint; againstVotes: bigint;
  voters: number; actions: readonly Hex[]; description: string; ballot: { weight: bigint; support: boolean; voted: boolean } | null;
  votedFor: bigint; votedAgainst: bigint;
};

function describeAction(data: Hex, title: string): string {
  try {
    const d = decodeFunctionData({ abi: evolveAbi, data });
    if (d.functionName === "decide") {
      const [, feeBps, split, reason] = d.args;
      return `Set the fee to ${pct(feeBps)} and the split to ${splitText(split)}.${reason && reason !== title ? ` Reason: ${reason}` : ""}`;
    }
    if (d.functionName === "plug") {
      const [, slot, plugin, shareBps] = d.args;
      return isZero(plugin) ? `Unplug the hook in slot ${slot + 1}.` : `Plug ${pluginName(plugin)} in slot ${slot + 1} with ${pct(shareBps)} of the fee.`;
    }
    if (d.functionName === "cancelDecision") return "Cancel the announced fee change.";
    if (d.functionName === "cancelSlot") return `Cancel the announced hook change in slot ${Number(d.args[1]) + 1}.`;
  } catch {
    /* not an Evolve call this page knows */
  }
  return "An action this page cannot read.";
}

/** DAO: holders propose and vote on Evolve changes. */
export function DaoCard({ c }: { c: Ctx }) {
  const now = useNow();
  const at = { address: A.dao, abi: daoAbi } as const;
  const [proposing, setProposing] = useState(false);
  const state = useLoad(["mod-dao", c.id, c.me], async () => {
    const [cfg, count, evo] = await Promise.all([
      pc.readContract({ ...at, functionName: "cfgOf", args: [c.id] }),
      pc.readContract({ ...at, functionName: "proposalCount" }),
      pc.readContract({ address: A.evolve, abi: evolveAbi, functionName: "coins", args: [c.id] }),
    ]);
    const ids: bigint[] = [];
    for (let i = count - 1n; i >= 0n && ids.length < LOOK_BACK; i--) ids.push(i);
    const rows = await Promise.all(ids.map((i) => pc.readContract({ ...at, functionName: "proposal", args: [i] })));
    const ours = ids.map((n, i) => ({ n, row: rows[i] })).filter((x) => x.row[0].toLowerCase() === c.id.toLowerCase());
    const [ballots, votes] = await Promise.all([
      c.me ? Promise.all(ours.map((x) => pc.readContract({ ...at, functionName: "ballots", args: [x.n, c.me!] }))) : null,
      ours.length === 0 ? [] : eventsSince(`votes:${c.id}:${ours.map((x) => x.n).join(",")}`, (fromBlock, toBlock) =>
        lc.getContractEvents({ ...at, eventName: "Voted", args: { proposalId: ours.map((x) => x.n) }, fromBlock, toBlock })),
    ]);
    const proposals: Proposal[] = ours.map((x, i) => {
      const mine = votes.filter((v) => v.args.proposalId === x.n);
      return {
        n: x.n, proposer: x.row[1], end: Number(x.row[2]), executed: x.row[3], withdrawn: x.row[4], quorum: x.row[5], forVotes: x.row[6], againstVotes: x.row[7],
        voters: Number(x.row[8]), actions: x.row[9], description: x.row[10],
        ballot: ballots ? { weight: ballots[i][0], support: ballots[i][1], voted: ballots[i][2] } : null,
        votedFor: mine.filter((v) => v.args.support).reduce((s, v) => s + (v.args.weight ?? 0n), 0n),
        votedAgainst: mine.filter((v) => !v.args.support).reduce((s, v) => s + (v.args.weight ?? 0n), 0n),
      };
    });
    return { proposeBps: cfg[1], quorumBps: cfg[2], feeCap: evo[1], split: { ...evo[3] } as Split, proposals };
  }, { every: 20_000 });

  return (
    <Panel title="DAO" state={state} right={state.data && <Badge>{state.data.proposals.length} {state.data.proposals.length === 1 ? "proposal" : "proposals"}</Badge>}>
      {(d) => {
        const supply = c.coin.totalSupply;
        const toPropose = (supply * BigInt(d.proposeBps) + 9_999n) / 10_000n;
        const quorum = (supply * BigInt(d.quorumBps) + 9_999n) / 10_000n;
        const held = c.account?.coinBalance ?? 0n;
        const canPropose = held >= toPropose;
        const hasOpen = !!c.me && d.proposals.some((p) => sameAddr(p.proposer, c.me) && !p.executed && !p.withdrawn && now <= p.end + EXECUTION_WINDOW);
        return (
          <>
            <KV rows={[
              ["Needed to propose", <span className="num">{amount(toPropose, 18, 2)} {c.coin.symbol} · {pct(d.proposeBps)}</span>],
              ["Needed to pass", <span className="num">{amount(quorum, 18, 2)} for · {pct(d.quorumBps)}</span>],
              ["Voting", <span className="num">6 hours</span>],
              ["Time to execute after", <span className="num">48 hours</span>],
            ]} />
            <p className="hint mt-s">
              A proposal passes when the votes for reach the amount above and beat the votes against. Then anyone can execute it.
              One coin is one vote. Nothing is locked: a vote counts what its wallet still holds when the proposal is executed, at most what it held when it voted.
            </p>

            <div className="mt">
              {d.proposals.length === 0 && <p className="hint">No proposal yet for this coin.</p>}
              {d.proposals.map((p) => <ProposalBox key={String(p.n)} c={c} p={p} now={now} />)}
            </div>

            <hr className="divider" />
            <div className="spread" style={{ marginBottom: proposing ? 12 : 0 }}>
              <p className="caps">New proposal</p>
              <Button small onClick={() => setProposing((v) => !v)}>{proposing ? "Close" : "Propose a fee and split"}</Button>
            </div>
            {proposing && (
              <>
                {c.me && !canPropose && (
                  <div style={{ marginBottom: 12 }}>
                    <Notice kind="warn">This wallet holds {amount(held, 18, 2)} {c.coin.symbol}. Proposing takes {amount(toPropose, 18, 2)}.</Notice>
                  </div>
                )}
                {hasOpen && <div style={{ marginBottom: 12 }}><Notice kind="warn">This wallet already has an open proposal on this coin. Wait for it to end, or withdraw it.</Notice></div>}
                <SplitForm
                  fee={c.market.hookTaxBps} split={d.split} feeCap={d.feeCap} textLabel="What you propose, in a few words" textPlaceholder="Lower the fee to 0.5%"
                  disabled={!!c.me && (!canPropose || hasOpen)}
                  label={(raise) => (raise ? "Propose: a raise also waits 1 hour after it passes" : "Propose to holders")}
                  onSubmit={async (feeBps, split, text) => {
                    const action = encodeFunctionData({ abi: evolveAbi, functionName: "decide", args: [c.id, feeBps, split, text] });
                    const title = text || `Fee ${pct(feeBps)}; ${splitText(split)}`;
                    if (await sendTx("Propose", { ...at, functionName: "propose", args: [c.id, [action], title] })) setProposing(false);
                  }}
                />
              </>
            )}
          </>
        );
      }}
    </Panel>
  );
}

function ProposalBox({ c, p, now }: { c: Ctx; p: Proposal; now: number }) {
  const at = { address: A.dao, abi: daoAbi } as const;
  const voting = !p.withdrawn && !p.executed && now <= p.end;
  const inWindow = !p.withdrawn && !p.executed && now > p.end && now <= p.end + EXECUTION_WINDOW;
  // before execution the contract has not counted yet: show the votes as they were cast
  const forV = p.executed ? p.forVotes : p.votedFor;
  const againstV = p.executed ? p.againstVotes : p.votedAgainst;
  const passing = forV >= p.quorum && forV > againstV;
  const total = forV + againstV;
  const badge = p.withdrawn ? <Badge>withdrawn</Badge>
    : p.executed ? <Badge kind="up">executed</Badge>
    : voting ? <Badge kind="accent">voting · {left(p.end, now)} left</Badge>
    : inWindow ? (passing ? <Badge kind="warn">passed · not executed yet</Badge> : <Badge kind="down">did not pass</Badge>)
    : <Badge>expired</Badge>;
  const mine = sameAddr(p.proposer, c.me);
  const noCoins = (c.account?.coinBalance ?? 0n) === 0n;

  return (
    <div className="mod-sub">
      <div className="spread top-align" style={{ marginBottom: 6, alignItems: "flex-start" }}>
        <b className="small mod-wrap">#{String(p.n)} {p.description || "No description"}</b>
        {badge}
      </div>
      {p.actions.map((a, i) => <p key={i} className="small muted mod-wrap">{describeAction(a, p.description)}</p>)}
      <div className="mt-s">
        <div className="spread small">
          <span className="up">For <span className="num">{amount(forV, 18, 2)}</span></span>
          <span className="down">Against <span className="num">{amount(againstV, 18, 2)}</span></span>
        </div>
        <div className="mt-s"><Bar value={total === 0n ? 0 : Number((forV * 10_000n) / total) / 10_000} kind="up" /></div>
        <p className="hint" style={{ marginTop: 4 }}>
          Needs <span className="num">{amount(p.quorum, 18, 2)}</span> for. {p.voters} {p.voters === 1 ? "wallet" : "wallets"} voted. By <Who c={c} value={p.proposer} />
        </p>
      </div>
      {p.ballot?.voted && <p className="small mt-s">You voted {p.ballot.support ? <span className="up">for</span> : <span className="down">against</span>} with <Coins c={c} v={p.ballot.weight} />.</p>}
      {voting && !p.ballot?.voted && (
        <div className="row mt-s">
          <div className="grow"><Act block small kind="buy" disabled={!!c.me && noCoins} onClick={() => sendTx(`Vote for #${p.n}`, { ...at, functionName: "vote", args: [p.n, true] })}>Vote for</Act></div>
          <div className="grow"><Act block small kind="sell" disabled={!!c.me && noCoins} onClick={() => sendTx(`Vote against #${p.n}`, { ...at, functionName: "vote", args: [p.n, false] })}>Vote against</Act></div>
        </div>
      )}
      {voting && !!c.me && noCoins && !p.ballot?.voted && <p className="hint mt-s">This wallet holds no {c.coin.symbol}, so it has no vote.</p>}
      {inWindow && passing && (
        <div className="mt-s">
          <Act block small kind="primary" onClick={() => sendTx(`Execute #${p.n}`, { ...at, functionName: "execute", args: [p.n] })}>Execute it</Act>
          <p className="hint mt-s">Open for another <span className="num">{left(p.end + EXECUTION_WINDOW, now)}</span>. Votes are counted at what the wallets hold now, so it can still fail.</p>
        </div>
      )}
      {mine && !p.executed && !p.withdrawn && (
        <div className="mt-s">
          <Act small kind="ghost" onClick={() => sendTx(`Withdraw #${p.n}`, { ...at, functionName: "withdraw", args: [p.n] })}>Withdraw my proposal</Act>
        </div>
      )}
    </div>
  );
}
