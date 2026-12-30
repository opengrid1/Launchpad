import { SIGN_IN } from "../../lib/wallet";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DEMO, FEES, FLOOR, LP, NATIVE } from "../../config";
import { amount, usd } from "../../lib/format";
import { LIMITS, toBps, type LaunchCtx, type LaunchForm } from "../../lib/launch";
import { PICTURE_TYPES, uploadPicture } from "../../lib/upload";
import { IconGlobe, IconTelegram, IconXLogo } from "../icons";
import { LabArrow, LabBolt, LabCoin, LabLoop, LabPercent, LabPicture, LabUsers } from "../lab/icons";
import { LabPairSelect } from "../lab/PairSelect";
import { AssetDot, Button, Field, Input, Notice, Seg } from "../ui";
import type { Facts } from "./steps";

/** What the short form starts from: the snipe tax is always on, everything else is off. */
export const LAB_SNIPE = { pct: 90, seconds: 10 };
export const labDefaults = (base: LaunchForm): LaunchForm => ({ ...base, antiSnipe: true, snipePct: String(LAB_SNIPE.pct), snipeSeconds: String(LAB_SNIPE.seconds) });

const VESTS = [{ value: "30", label: "30 days" }, { value: "180", label: "6 months" }, { value: "365", label: "1 year" }, { value: "1825", label: "5 years" }];
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const pct = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

/** One option of the second step: what it is on the left, its control on the right. */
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

/** A link of the coin: a mark, then the address, on a line of its own. */
function LinkRow(p: { icon: ReactNode; label: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="lab-linkrow">
      {p.icon}
      <input value={p.value} onChange={(e) => p.onChange(e.target.value.trim())} placeholder={p.placeholder} maxLength={LIMITS.url} aria-label={p.label} spellCheck={false} autoComplete="off" />
    </label>
  );
}

/**
 * Launchlab's form: one card, two steps, no menu of hooks. The coin first, then what happens to
 * its fees. It fills in the same launch as the long form does: a creator fee is a fixed tax paid
 * to the creator, buyback is Buyback Vesting, and sharing with holders sends the creator's whole
 * side to everyone holding the coin.
 */
export function LabForm(p: {
  form: LaunchForm; set: (patch: Partial<LaunchForm>) => void; ctx: LaunchCtx; f: Facts; problems: { text: string }[];
  value: bigint; onLaunch: () => unknown; reset: () => void; connected: boolean; paused?: boolean; startMcapUsd?: number;
}) {
  const { form, set, ctx, f } = p;
  const [step, setStep] = useState<1 | 2>(1);
  const [links, setLinks] = useState(!!(form.x || form.telegram || form.website));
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
  const problems = [...new Set(p.problems.map((x) => x.text))];
  const file = useRef<HTMLInputElement>(null);
  const [local, setLocal] = useState("");
  const [sending, setSending] = useState(false);
  const [pictureError, setPictureError] = useState("");
  const choose = async (f: File | undefined) => {
    if (!f) return;
    setPictureError(""); setSending(true);
    const shown = URL.createObjectURL(f);
    setLocal(shown);
    try { set({ image: await uploadPicture(f) }); } catch (e) { setPictureError(e instanceof Error ? e.message : "The picture could not be saved."); setLocal(""); }
    setSending(false);
    URL.revokeObjectURL(shown);
    if (file.current) file.current.value = "";
  };
  const saved = /^https:\/\/\S+$/i.test(form.image.trim()) ? form.image.trim() : "";
  const image = sending && local ? local : saved;
  const named = form.name.trim() !== "" && form.symbol.trim() !== "";
  // A token cannot be launched from here without a picture: one that was uploaded, or a link that loads as one.
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [saved]);
  const pictured = !!saved && !broken && !sending;
  const need = !named ? "" : sending ? "The picture is still uploading." : broken ? "That link does not load as a picture. Upload one, or use another link." : !saved ? "Add a picture to continue. Every token needs one." : "";
  const touched = !!(form.name || form.symbol || form.description || form.image);
  const pair = ctx.quotes.find((q) => same(q.address, f.primaryAddr));

  return (
    <main className="page lab-launch">
      {p.paused && <div className="lab-wiz-note"><Notice kind="warn">New launches are paused right now. You can fill in the form, but you cannot launch until they resume.</Notice></div>}

      <section className="lab-wiz">
        <aside className="lab-wiz-side">
          <div className={`lab-wiz-art ${image ? "has" : ""} ${sending ? "busy" : ""}`}>
            {image && <img src={image} alt="" onError={() => { if (image === saved) setBroken(true); }} />}
            <input ref={file} type="file" accept={PICTURE_TYPES} hidden onChange={(e) => void choose(e.target.files?.[0])} />
            <button type="button" disabled={sending} onClick={() => file.current?.click()}><LabPicture size={20} />{sending ? "Uploading…" : image ? "Change" : "Add image"}</button>
            {!image && <small>Required. Square, PNG, JPEG or WebP</small>}
          </div>
          {pictureError && <p className="lab-wiz-err" role="alert">{pictureError}</p>}
          {(form.name.trim() || form.symbol) && (
            <div className="lab-wiz-id">
              <b>{form.name.trim() || "Your token"}</b><small>${form.symbol || "TICKER"}</small>
              {pair && <span title={`Priced in ${f.symbol}`}><AssetDot symbol={pair.symbol} /></span>}
            </div>
          )}
          <dl className="lab-wiz-sum">
            <div><dt>Supply</dt><dd>1,000,000,000</dd></div>
            <div><dt>Opening market cap</dt><dd>{p.startMcapUsd ? usd(p.startMcapUsd) : "—"}</dd></div>
            {step === 2 && (
              <>
                <div><dt>A trade pays</dt><dd>{pct(totalBps)}</dd></div>
                <div><dt>{share ? "To holders" : "To you"}</dt><dd>{pct(sideBps)}</dd></div>
                <div><dt>To the platform</dt><dd>{pct(platformBps)}</dd></div>
              </>
            )}
            <div className="sum"><dt>You send</dt><dd>{amount(p.value, 18)} {NATIVE}</dd></div>
          </dl>
        </aside>

        <div className="lab-wiz-body">
          <header className="lab-wiz-head">
            <h1>{step === 1 ? "Launch a token" : "Fees and options"}</h1>
            <span>Step {step} of 2</span>
          </header>

          {step === 1 ? (
            <div className="lab-wiz-fields" key="one">
              <div className="lab-nt">
                <Field label="Name" note={`${form.name.length}/${LIMITS.name}`}>
                  <Input value={form.name} onChange={(v) => set({ name: v })} placeholder="Violet Hour" maxLength={LIMITS.name} />
                </Field>
                <Field label="Ticker" note={`${form.symbol.length}/${LIMITS.symbol}`}>
                  <div className="lab-tick"><span>$</span><input className="input" value={form.symbol} onChange={(e) => set({ symbol: e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase() })} placeholder="VIOLET" maxLength={LIMITS.symbol} spellCheck={false} autoComplete="off" aria-label="Ticker" /></div>
                </Field>
              </div>
              <Field label="Description" note={`${form.description.length}/${LIMITS.description}`}>
                <textarea className="input" value={form.description} maxLength={LIMITS.description} placeholder="Optional" onChange={(e) => set({ description: e.target.value })} />
              </Field>
              <button type="button" className={`lab-more ${links ? "open" : ""}`} onClick={() => setLinks(!links)} aria-expanded={links}>{links ? "Links" : "Add links"}<LabArrow size={15} /></button>
              {links && (
                <div className="lab-linkrows">
                  <LinkRow icon={<IconXLogo size={15} />} label="X" value={form.x} onChange={(v) => set({ x: v })} placeholder="X link" />
                  <LinkRow icon={<IconTelegram size={17} />} label="Telegram" value={form.telegram} onChange={(v) => set({ telegram: v })} placeholder="Telegram link" />
                  <LinkRow icon={<IconGlobe size={17} />} label="Website" value={form.website} onChange={(v) => set({ website: v })} placeholder="Website link" />
                  <LinkRow icon={<LabPicture size={17} />} label="Picture link" value={form.image} onChange={(v) => set({ image: v })} placeholder="Picture link, in place of an upload" />
                </div>
              )}
              <div className="lab-wiz-foot">
                <Button kind="primary" large block disabled={!named || !pictured} onClick={() => { setStep(2); window.scrollTo({ top: 0 }); }}>Continue</Button>
              </div>
              {need && <p className="lab-need" role="status">{need}</p>}
              {touched && <button type="button" className="lab-clear" onClick={() => { p.reset(); setLinks(false); }}>Start over</button>}
            </div>
          ) : (
            <div className="lab-wiz-fields" key="two">
              {ctx.quotes.length > 1 && (
                <Row icon={<LabCoin size={20} />} title="Paired with" note="What the token is priced in. Buyers spend it and you are paid in it.">
                  <LabPairSelect options={ctx.quotes.map((q) => ({ address: q.address, symbol: f.pairSymbol(q) }))} value={f.primaryAddr} onChange={(a) => set({ quote: same(a, ctx.weth) ? "" : a, multi: false })} />
                </Row>
              )}
              {/* the floor backend has one flat fee and no fee options: those rows are for the other backend */}
              {!FLOOR && <Row icon={<LabPercent size={20} />} title="Creator fee" note={`An extra fee on every trade, on top of the ${pct(FEES.baseBps)} trade fee. Up to ${pct(LIMITS.totalBps - FEES.baseBps)}.`}>
                <Input numeric value={form.feeMode === "fixed" ? form.fixedPct : ""} onChange={(v) => put(v, share)} placeholder="0" suffix="%" />
              </Row>}
              <Row icon={<LabBolt size={20} />} title="Opening buy" note="Buy your own token in the launch transaction, before anyone else can.">
                <Input numeric value={form.devBuy} onChange={(v) => set({ devBuy: v })} placeholder="0" suffix={f.symbol} />
              </Row>
              {!FLOOR && <>
              <Row icon={<LabLoop size={20} />} title="Buyback & vest" note="Your fee share buys the token back. What it buys is locked and released to you over time." off={share}>
                <Switch label="Buyback and vest" on={form.vesting} disabled={share} onChange={(on) => set({ vesting: on, vestMode: "time", vestDays: form.vestDays || "365" })} />
              </Row>
              {form.vesting && !share && (
                <div className="lab-sub"><span>Released over</span><Seg options={VESTS} value={VESTS.some((v) => v.value === form.vestDays) ? form.vestDays : "365"} onChange={(v) => set({ vestDays: v })} /></div>
              )}
              <Row icon={<LabUsers size={20} />} title="Share fees with holders" note="Everything on your side goes to the people holding the token instead: your fee share and the creator fee.">
                <Switch label="Share fees with holders" on={share} onChange={(on) => put(form.feeMode === "fixed" ? form.fixedPct : "", on)} />
              </Row>
              {share && <p className="lab-note">With sharing on you keep none of the fees, and buyback is off: there is no creator share left to spend.</p>}
              </>}

              {problems.length > 0 && <ul className="lab-problems">{problems.slice(0, 4).map((t) => <li key={t}>{t}</li>)}</ul>}
              <div className="lab-wiz-foot two">
                <button type="button" className="btn lg" onClick={() => setStep(1)}>Back</button>
                <Button kind="primary" large block disabled={DEMO || !!p.paused || !pictured || (p.connected && problems.length > 0)} onClick={p.onLaunch}>
                  {DEMO ? "Preview only" : p.connected ? "Launch token" : SIGN_IN ? "Sign in to launch" : "Connect to launch"}
                </Button>
              </div>
              <p className="lab-fine">Nothing is sent until you sign. A launch cannot be undone.</p>
            </div>
          )}
        </div>
      </section>

      <p className="lab-builtin">
        {LP
          ? <>Every token: <b>1,000,000,000</b> supply, all of it in the pool · <b>3%</b> trade fee: 1% to the token's liquidity positions, 2% to the platform · your opening buy, if you make one, becomes your first position.</>
          : FLOOR
          ? <>Every token: <b>1,000,000,000</b> supply, all of it in the pool · <b>3%</b> trade fee: 1% to the floor, 1% to the creator, 1% to the platform · your opening buy can take up to <b>3%</b> of the supply.</>
          : <>Every token: <b>1,000,000,000</b> supply, all of it in the pool · <b>{pct(FEES.baseBps)}</b> trade fee, {FEES.creatorPct}% of it to the creator · a snipe tax of <b>{LAB_SNIPE.pct}%</b> on buys at launch, gone after {LAB_SNIPE.seconds} seconds.</>}
      </p>
    </main>
  );
}
