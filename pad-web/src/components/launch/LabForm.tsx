import type { ReactNode } from "react";
import { DEMO, FEES } from "../../config";
import { amount, usd } from "../../lib/format";
import { LIMITS, toBps, type LaunchCtx, type LaunchForm } from "../../lib/launch";
import { Button, Field, Input, Notice, Seg } from "../ui";
import { LabBars, LabBolt, LabCoin, LabFlask, LabLoop, LabPercent, LabPen, LabUsers } from "../lab/icons";
import type { Facts } from "./steps";

/** What the short form starts from: the snipe tax is always on, everything else is off. */
export const LAB_SNIPE = { pct: 90, seconds: 10 };
export const labDefaults = (base: LaunchForm): LaunchForm => ({ ...base, antiSnipe: true, snipePct: String(LAB_SNIPE.pct), snipeSeconds: String(LAB_SNIPE.seconds) });

const VESTS = [{ value: "30", label: "30 days" }, { value: "180", label: "6 months" }, { value: "365", label: "1 year" }, { value: "1825", label: "5 years" }];
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const pct = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

/** One row of the economics card: what it is on the left, its control on the right. */
function Row(p: { icon: ReactNode; title: ReactNode; note: ReactNode; children: ReactNode; off?: boolean }) {
  return (
    <div className={`lab-row ${p.off ? "off" : ""}`}>
      <span className="lab-row-ico">{p.icon}</span>
      <div><b>{p.title}</b><span>{p.note}</span></div>
      <div className="lab-row-ctl">{p.children}</div>
    </div>
  );
}

function Switch(p: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={p.on} aria-label={p.label} disabled={p.disabled} className={`lab-switch ${p.on ? "on" : ""}`} onClick={() => p.onChange(!p.on)}><i /></button>;
}

/**
 * Launchlab's form: one page, no menu of hooks. It fills in the same launch as the long form does:
 * a creator fee is a fixed tax paid to the creator, buyback is Buyback Vesting, and sharing with
 * holders sends the creator's whole side to everyone holding the coin.
 */
export function LabForm(p: {
  form: LaunchForm; set: (patch: Partial<LaunchForm>) => void; ctx: LaunchCtx; f: Facts; problems: { text: string }[];
  value: bigint; onLaunch: () => unknown; reset: () => void; connected: boolean; paused?: boolean; startMcapUsd?: number;
}) {
  const { form, set, ctx, f } = p;
  const taxBps = form.feeMode === "fixed" ? toBps(form.fixedPct) ?? 0 : 0;
  const share = form.creatorToHook;
  // the creator fee and sharing decide together where the pot goes
  const put = (tax: string, toHolders: boolean, vest = form.vesting) => {
    const has = (toBps(tax) ?? 0) > 0;
    set({
      feeMode: has ? "fixed" : "none", fixedPct: tax,
      creatorToHook: toHolders, vesting: toHolders ? false : vest,
      airdropPct: toHolders ? "100" : "", creatorPct: !toHolders && has ? "100" : "",
      burnPct: "", deepenPct: "", floorPct: "",
    });
  };
  const creatorBps = (FEES.baseBps * FEES.creatorPct) / 100, platformBps = FEES.baseBps - creatorBps;
  const totalBps = FEES.baseBps + taxBps;
  const sideBps = creatorBps + taxBps; // the creator's side of a trade: their share of the fee, plus the whole creator fee
  const devBuy = Number(form.devBuy.trim() || 0);
  const problems = [...new Set(p.problems.map((x) => x.text))];
  const letter = (form.symbol || form.name || "?").trim().charAt(0).toUpperCase() || "?";
  const image = /^https:\/\/\S+$/i.test(form.image.trim()) ? form.image.trim() : "";

  return (
    <main className="page lab-launch">
      <div className="spread wrap">
        <div>
          <h1 className="title">Launch a coin</h1>
          <p className="sub">One form, one signature. It trades in its own Uniswap v4 pool from the same block.</p>
        </div>
        <button type="button" className="btn sm ghost" onClick={p.reset}>Start over</button>
      </div>
      {p.paused && <div className="mt"><Notice kind="warn">New launches are paused right now. You can fill in the form, but you cannot launch until they resume.</Notice></div>}

      <div className="lab-cols">
        <div className="lab-main">
          <section className="lab-card">
            <header><i>01</i><h2>The coin</h2><span>Name and ticker are fixed at launch.</span></header>
            <div className="grid2">
              <Field label="Name" note={`up to ${LIMITS.name}`}>
                <Input value={form.name} onChange={(v) => set({ name: v })} placeholder="Violet Hour" maxLength={LIMITS.name} />
              </Field>
              <Field label="Ticker" note={`up to ${LIMITS.symbol}`}>
                <Input value={form.symbol} onChange={(v) => set({ symbol: v.replace(/[^A-Za-z0-9]/g, "").toUpperCase() })} placeholder="VIOLET" maxLength={LIMITS.symbol} />
              </Field>
            </div>
            <Field label="Description" note={`${form.description.length} / ${LIMITS.description}`}>
              <textarea className="input" value={form.description} maxLength={LIMITS.description} placeholder="What is this coin about? One or two sentences." onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <div className="lab-pic">
              <div className="lab-pic-box">{image ? <img src={image} alt="" /> : <LabPen size={24} />}</div>
              <Field label="Picture" note="a link to a square image">
                <Input value={form.image} onChange={(v) => set({ image: v.trim() })} placeholder="https://… or ipfs://…" maxLength={LIMITS.url} />
              </Field>
            </div>
            <div className="lab-links">
              <Field label="X"><Input value={form.x} onChange={(v) => set({ x: v.trim() })} placeholder="https://x.com/…" maxLength={LIMITS.url} /></Field>
              <Field label="Telegram"><Input value={form.telegram} onChange={(v) => set({ telegram: v.trim() })} placeholder="https://t.me/…" maxLength={LIMITS.url} /></Field>
              <Field label="Website"><Input value={form.website} onChange={(v) => set({ website: v.trim() })} placeholder="https://…" maxLength={LIMITS.url} /></Field>
            </div>
          </section>

          <section className="lab-card">
            <header><i>02</i><h2>Economics</h2><span>Fixed once you sign, except where noted.</span></header>
            {ctx.quotes.length > 1 && (
              <Row icon={<LabCoin size={20} />} title="Paired with" note="What the coin is priced in. Buyers spend it and you are paid in it.">
                <select className="select" value={f.primaryAddr} onChange={(e) => set({ quote: same(e.target.value, ctx.weth) ? "" : e.target.value, multi: false })} aria-label="Paired with">
                  {ctx.quotes.map((q) => <option key={q.address} value={q.address}>{f.pairSymbol(q)}</option>)}
                </select>
              </Row>
            )}
            <Row icon={<LabPercent size={20} />} title="Creator fee" note={`An extra fee on every trade, on top of the ${pct(FEES.baseBps)} trade fee. Up to ${pct(LIMITS.totalBps - FEES.baseBps)}.`}>
              <Input numeric value={form.feeMode === "fixed" ? form.fixedPct : ""} onChange={(v) => put(v, share)} placeholder="0" suffix="%" />
            </Row>
            <Row icon={<LabBolt size={20} />} title="Opening buy" note="Buy your own coin in the launch transaction, before anyone else can.">
              <Input numeric value={form.devBuy} onChange={(v) => set({ devBuy: v })} placeholder="0" suffix={f.symbol} />
            </Row>
            <Row icon={<LabLoop size={20} />} title="Buyback & vest" note="Your fee share buys the coin back. What it buys is locked and released to you over time." off={share}>
              <Switch label="Buyback and vest" on={form.vesting} disabled={share} onChange={(on) => set({ vesting: on, vestMode: "time", vestDays: form.vestDays || "365" })} />
            </Row>
            {form.vesting && !share && (
              <div className="lab-sub"><span>Released over</span><Seg options={VESTS} value={VESTS.some((v) => v.value === form.vestDays) ? form.vestDays : "365"} onChange={(v) => set({ vestDays: v })} /></div>
            )}
            <Row icon={<LabUsers size={20} />} title="Share fees with holders" note="Everything on your side goes to the people holding the coin instead: your fee share and the creator fee.">
              <Switch label="Share fees with holders" on={share} onChange={(on) => put(form.feeMode === "fixed" ? form.fixedPct : "", on)} />
            </Row>
            {share && <p className="lab-note">With sharing on you keep none of the fees, and buyback is off: there is no creator share left to spend.</p>}
          </section>

          <section className="lab-card">
            <header><i>03</i><h2>Built in</h2><span>The same for every coin. Nothing to choose.</span></header>
            <ul className="lab-facts">
              <li><i><LabCoin size={19} /></i><div><b>Supply</b><span>1,000,000,000 coins, all of it in the pool at launch. Nothing is set aside for anyone.</span></div></li>
              <li><i><LabFlask size={19} /></i><div><b>Opening price</b><span>{p.startMcapUsd ? `A market cap of ${usd(p.startMcapUsd)}.` : "Set by the protocol."} The same for every coin.</span></div></li>
              <li><i><LabPercent size={19} /></i><div><b>Trade fee</b><span>{pct(FEES.baseBps)} on buys and sells: {FEES.creatorPct}% to the creator, {FEES.platformPct}% to the platform. The pool itself charges nothing.</span></div></li>
              <li><i><LabBars size={19} /></i><div><b>Snipe tax</b><span>Buys right after launch pay a tax that starts at {LAB_SNIPE.pct}% and falls to zero within {LAB_SNIPE.seconds} seconds. Selling never pays it.</span></div></li>
            </ul>
          </section>
        </div>

        <aside className="lab-side">
          <div className="lab-specimen">
            <p className="lab-kicker">Preview<b>{DEMO ? "sample" : "not launched"}</b></p>
            <div className="lab-spec-top">
              {image ? <img src={image} alt="" /> : <span className="lab-spec-art">{letter}</span>}
              <div><b>{form.name.trim() || "Your coin"}</b><small>${form.symbol || "TICKER"}</small></div>
            </div>
            <dl>
              <div><dt>A trade pays</dt><dd>{pct(totalBps)}</dd></div>
              <div><dt>{share ? "To holders" : "To you"}</dt><dd>{pct(sideBps)}</dd></div>
              <div><dt>To the platform</dt><dd>{pct(platformBps)}</dd></div>
              {form.vesting && !share && <div><dt>Buyback</dt><dd>vests over {VESTS.find((v) => v.value === form.vestDays)?.label ?? `${form.vestDays} days`}</dd></div>}
              <div><dt>Opening buy</dt><dd>{devBuy > 0 ? `${form.devBuy} ${f.symbol}` : "none"}</dd></div>
              <div className="sum"><dt>You send</dt><dd>{amount(p.value, 18)} ETH</dd></div>
            </dl>
            {problems.length > 0 && (form.name || form.symbol) && (
              <ul className="lab-problems">{problems.slice(0, 4).map((t) => <li key={t}>{t}</li>)}</ul>
            )}
            <Button kind="primary" large block disabled={DEMO || !!p.paused || (p.connected && problems.length > 0)} onClick={p.onLaunch}>
              {DEMO ? "Preview only" : p.connected ? "Launch coin" : "Connect to launch"}
            </Button>
            <p className="lab-fine">Nothing is sent until you sign. A launch cannot be undone.</p>
          </div>
        </aside>
      </div>
    </main>
  );
}
