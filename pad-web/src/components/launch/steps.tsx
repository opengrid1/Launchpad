import { say } from "../../lib/skin";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { FEES } from "../../config";
import { num, usd } from "../../lib/format";
import {
  ATH_PRESETS, KING_COUNTDOWNS, KING_SPLITS, LIMITS, MEMORY_ROUTES, VELOCITY_PRESETS, excludesOf, facts, parseWallets, potRows, toBps,
  type LaunchCtx, type LaunchForm, type Opt as OptKey, type PluginKey, type QuoteInfo,
} from "../../lib/launch";
import { encodeMeta, metaNow } from "../../lib/meta";
import { pairInfo } from "../../lib/pairs";
import { SINK } from "../../lib/modules";
import { IconGlobe, IconImage, IconTelegram, IconXLogo, ModuleIcon } from "../icons";
import { AssetDot, Bar, Card, CoinLogo, Field, Input, Notice } from "../ui";
import { Choice, moduleOf, Num, Opt, Pct, Rungs, Total } from "./fields";

export type Facts = ReturnType<typeof facts>;
export type StepProps = {
  form: LaunchForm; set: (patch: Partial<LaunchForm>) => void; ctx: LaunchCtx; f: Facts; why: Partial<Record<OptKey, string>>;
};

const p100 = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const list = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

// ---------------------------------------------------------------------------
// 1. Coin
// ---------------------------------------------------------------------------

/** The coin as its page will show it, built from the same packed metadata the launch stores. */
export function Preview({ form, ctx, size = 52 }: { form: LaunchForm; ctx: LaunchCtx; size?: number }) {
  const uri = encodeMeta({ description: form.description.trim(), image: form.image.trim(), website: form.website.trim(), x: form.x.trim(), telegram: form.telegram.trim() });
  const meta = metaNow(uri);
  const symbol = form.symbol.trim();
  return (
    <div className="lpreview">
      <CoinLogo key={form.image.trim()} address={ctx.creator ?? "0x00000000000000000000000000000000000c0ffe"} uri={uri} symbol={symbol || "?"} size={size} />
      <div className="grow">
        <div className="row wrap gap-s">
          <b style={{ fontSize: 15, overflowWrap: "anywhere" }}>{form.name.trim() || "Your coin"}</b>
          <span className="muted num">${symbol || "SYMBOL"}</span>
        </div>
        {meta.description && <p className="muted small" style={{ marginTop: 3 }}>{meta.description}</p>}
        {(meta.website || meta.x || meta.telegram) && (
          <div className="row wrap small" style={{ marginTop: 4 }}>
            {meta.website && <a className="acc" href={meta.website} target="_blank" rel="noreferrer">Website</a>}
            {meta.x && <a className="acc" href={meta.x} target="_blank" rel="noreferrer">X</a>}
            {meta.telegram && <a className="acc" href={meta.telegram} target="_blank" rel="noreferrer">Telegram</a>}
          </div>
        )}
      </div>
    </div>
  );
}

/** Whether a logo link loads as an image: undefined while it is being tried. */
function useImageOk(link: string): boolean | undefined {
  const [ok, setOk] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    setOk(undefined);
    if (!/^(https:\/\/|ipfs:\/\/)\S+$/i.test(link)) return;
    const img = new Image();
    let alive = true;
    const t = setTimeout(() => {
      img.onload = () => alive && setOk(true);
      img.onerror = () => alive && setOk(false);
      img.src = link.startsWith("ipfs://") ? `https://ipfs.io/ipfs/${link.slice(7)}` : link;
    }, 500);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [link]);
  return ok;
}

export function StepCoin({ form, set, ctx, startMcapUsd }: StepProps & { startMcapUsd?: number }) {
  const imageOk = useImageOk(form.image.trim());
  return (
    <div className="stack">
      <Card title="Coin details" hint="The name and the symbol are fixed at launch. Nobody can change them later.">
        <div className="col">
          <div className="grid2">
            <Field label="Name" note={`up to ${LIMITS.name} characters`}>
              <Input value={form.name} onChange={(v) => set({ name: v })} placeholder={say("Ori", "Blue Whale")} maxLength={LIMITS.name} />
            </Field>
            <Field label="Symbol" note={`up to ${LIMITS.symbol} letters or digits`}>
              <Input value={form.symbol} onChange={(v) => set({ symbol: v.replace(/[^A-Za-z0-9]/g, "").toUpperCase() })} placeholder={say("ORI", "WHALE")} maxLength={LIMITS.symbol} />
            </Field>
          </div>
          <Field label="Description" note={`${form.description.length} / ${LIMITS.description}`}>
            <textarea className="input" value={form.description} maxLength={LIMITS.description} placeholder="What is this coin for? One or two sentences." onChange={(e) => set({ description: e.target.value })} />
          </Field>
          <div className="llogo">
            {imageOk === true && /^https:/i.test(form.image) ? <img src={form.image} alt="" /> : <IconImage size={22} />}
            <span>Logo <em>{imageOk === true ? "image found" : "optional"}</em></span>
            <small>Paste a link below · a square image works best</small>
          </div>
          <Field label="Logo link" error={imageOk === false ? "This link did not load as an image. You can still launch: the coin shows a coloured mark until the link works." : null}>
            <Input value={form.image} onChange={(v) => set({ image: v.trim() })} placeholder="https://… or ipfs://…" maxLength={LIMITS.url} />
          </Field>
          <p className="hint" style={{ marginTop: -4 }}>
            There is no upload service here. Host the image yourself, or pin it to IPFS, and paste its link. With no logo, the coin gets a coloured mark with its first letter.
          </p>
          <div className="lsocs">
            <label><span><IconXLogo size={15} /></span><input className="input" value={form.x} onChange={(e) => set({ x: e.target.value.trim() })} placeholder="https://x.com/…" maxLength={LIMITS.url} aria-label="X" /></label>
            <label><span><IconTelegram size={16} /></span><input className="input" value={form.telegram} onChange={(e) => set({ telegram: e.target.value.trim() })} placeholder="https://t.me/…" maxLength={LIMITS.url} aria-label="Telegram" /></label>
            <label><span><IconGlobe size={16} /></span><input className="input" value={form.website} onChange={(e) => set({ website: e.target.value.trim() })} placeholder="https://…" maxLength={LIMITS.url} aria-label="Website" /></label>
          </div>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Pair
// ---------------------------------------------------------------------------

export function StepPair({ form, set, ctx, f, why }: StepProps) {
  const label = (q: QuoteInfo) => f.pairSymbol(q);
  const price = (q: QuoteInfo) => usd(Number(q.usd8) / 1e8, false);
  const sum = form.markets.reduce((s, m) => s + (toBps(m.pct) ?? 0), 0);
  const setRow = (i: number, patch: Partial<LaunchForm["markets"][number]>) => set({ markets: form.markets.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const unused = (i: number) => ctx.quotes.find((q) => !form.markets.some((m, j) => j !== i && same(m.quote || ctx.weth, q.address)));
  const toggleMulti = (on: boolean) => {
    if (!on) return set({ multi: false });
    const second = ctx.quotes.find((q) => !same(q.address, f.primaryAddr));
    set({ multi: true, markets: form.markets.length >= 2 ? form.markets : [{ quote: f.primaryAddr, pct: "50" }, { quote: second?.address ?? "", pct: "50" }] });
  };
  const multiWhy = why.multi ?? (ctx.quotes.length < 2 ? "Needs at least 2 approved pair assets." : undefined);
  // with many pair assets the list gets a search box; the one picked always stays in view
  const [find, setFind] = useState("");
  const many = ctx.quotes.length > 12, want = find.trim().toLowerCase();
  const shown = !want ? ctx.quotes : ctx.quotes.filter((q) => same(q.address, f.primaryAddr) || `${label(q)} ${pairInfo(label(q)).label} ${pairInfo(label(q)).ticker}`.toLowerCase().includes(want));

  return (
    <div className="stack">
      <Card title="Pair asset" hint="Buyers pay with this asset, sellers are paid in it, and every fee is collected in it. Only assets the platform approved are listed.">
        {form.multi ? (
          <p className="muted small">This coin launches on several pairs. Set them below.</p>
        ) : (
          <>
          {many && <input className="lpairs-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Search ${ctx.quotes.length} pair assets`} aria-label="Search pair assets" />}
          <div className={many ? "lpairs many" : "lpairs"}>
            {shown.map((q) => (
              <button key={q.address} type="button" className={same(q.address, f.primaryAddr) ? "on" : ""} onClick={() => set({ quote: q.address.toLowerCase() })}>
                <AssetDot symbol={label(q)} wide />
                <b>{label(q)}</b>
                <span>{pairInfo(label(q)).kind === "native" ? "the default pair" : `priced in ${pairInfo(label(q)).label}`}</span>
              </button>
            ))}
          </div>
          </>
        )}
        {!form.multi && f.primary && (
          <p className="hint mt-s">
            1 {label(f.primary)} counts as {price(f.primary)} to set the opening price.{" "}
            {f.pairIsWeth ? "Buyers pay in ETH straight from their wallet." : `Buyers need ${label(f.primary)} in their wallet. Builder Code and NFT Strategy need an ETH pair.`}
          </p>
        )}
      </Card>

      <Card title="Launch options">
        <div className="col">
          <Opt
            on={form.multi} onChange={toggleMulti} why={multiWhy} title="Several pairs"
            desc={<>Launch on 2 to 5 pair assets at once. Each pair is its own pool with the same hooks and its own share of the supply. It costs more gas, and liquidity is spread thinner. Not with {list(excludesOf("multi"))}.</>}
          >
            <div className="lsub" style={{ marginTop: 0 }}>
              {form.markets.map((m, i) => (
                <div className="lrow lnum" key={i}>
                  <select className="select" value={(m.quote || ctx.weth).toLowerCase()} onChange={(e) => setRow(i, { quote: e.target.value })}>
                    {!ctx.quotes.some((q) => same(q.address, m.quote || ctx.weth)) && <option value={(m.quote || ctx.weth).toLowerCase()}>Pick an asset</option>}
                    {ctx.quotes.map((q) => (
                      <option key={q.address} value={q.address.toLowerCase()} disabled={form.markets.some((o, j) => j !== i && same(o.quote || ctx.weth, q.address))}>
                        {label(q)}
                      </option>
                    ))}
                  </select>
                  <Input numeric value={m.pct} onChange={(v) => setRow(i, { pct: v })} suffix="%" placeholder="0" />
                  <button type="button" className="btn sm ghost" disabled={form.markets.length <= LIMITS.markets.min} onClick={() => set({ markets: form.markets.filter((_, j) => j !== i) })}>Remove</button>
                </div>
              ))}
              <div className="mt">
                <Total label="Share of the supply on each pair" bps={sum} />
              </div>
              <div className="row wrap mt">
                <button
                  type="button" className="btn sm" disabled={form.markets.length >= LIMITS.markets.max || !unused(-1)}
                  onClick={() => set({ markets: [...form.markets, { quote: unused(-1)?.address ?? "", pct: "" }] })}
                >Add a pair</button>
                <span className="hint">The first pair is the main one: a dev buy is made on it, and it is the pair shown first.</span>
              </div>
            </div>
          </Opt>
          <Opt
            on={form.poolOnly} onChange={(on) => set({ poolOnly: on })} why={why.poolOnly} title="Pool only"
            desc={<>The coin can only trade on its own pool here, so every trade pays the coin's fees. Nobody can open another pool for it, and it cannot be listed on another exchange contract. Wallet transfers still work. Not with {list(excludesOf("poolOnly"))}.</>}
          />
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Protection
// ---------------------------------------------------------------------------

export function StepProtection({ form, set, f, why }: StepProps) {
  const wallets = parseWallets(form.gateWallets);
  const maxTxBps = toBps(form.maxTxPct);
  return (
    <div className="stack">
      <Card title="Protection hooks" hint="All optional. Tap a hook to switch it on. What you pick is fixed at launch and cannot be changed later.">
        <div className="col">
          <Opt
            on={form.antiSnipe} onChange={(on) => set({ antiSnipe: on })} title="Anti-Snipe"
            desc="Buys right after launch pay an extra tax that starts high and fades to zero over a window you set. It makes sniping with bots expensive. The extra tax is split like the base fee. Your own dev buy does not pay it. Sells never pay it."
          >
            <div className="grid2">
              <Pct label="Starting tax" note="1 to 99" value={form.snipePct} onChange={(v) => set({ snipePct: v })} />
              <Num label="Fades to zero over" note="1 to 3600" value={form.snipeSeconds} onChange={(v) => set({ snipeSeconds: v })} suffix="seconds" wide />
            </div>
            <p className="hint mt-s">While the window runs, buyers set the amount they pay, not the amount they receive.</p>
          </Opt>
          <Opt
            on={form.antiMev} onChange={(on) => set({ antiMev: on })} title="Anti-MEV"
            desc="One wallet cannot buy then sell, or sell then buy, in the same block. This stops sandwich bots. It costs normal traders nothing."
          />
          <Opt
            on={form.maxTx} onChange={(on) => set({ maxTx: on })} title="Max Tx"
            desc="No single trade can move more than a set share of the supply, so nobody takes a big bag in one go. Larger traders must split their trade. You choose the market cap where the cap lifts for good, or leave that empty to keep it for the life of the coin. Your own dev buy is not capped."
          >
            <div className="grid2">
              <Pct label="Largest single trade" note="0.1 to 2.5 of supply" value={form.maxTxPct} onChange={(v) => set({ maxTxPct: v })} />
              <div className="field"><label>That is</label><div className="input row num" style={{ background: "transparent" }}>{maxTxBps ? `${num(maxTxBps * 100_000)} coins` : "—"}</div></div>
            </div>
            <div className="grid2 mt-s">
              <Num label="Lifts at a market cap of" note="empty = never" value={form.maxTxLiftUsd ?? ""} onChange={(v) => set({ maxTxLiftUsd: v })} suffix="USD" placeholder="Never" wide />
            </div>
            <p className="hint mt-s">Once the coin trades at that market cap, the cap is gone and does not come back, even if the price falls again. The level is fixed against the launch price, so on an ETH pair it follows the price of ETH at launch.</p>

          </Opt>
          <Opt
            on={form.gate === "list"} onChange={(on) => set({ gate: on ? "list" : "none" })} title="Gated Buy"
            desc="Only the wallets on your list can buy during the window. You can always buy. You can add wallets from the coin page after launch, until you seal the list. After the window anyone can buy, for good. Sells are never blocked. The hook takes no fee."
          >
            <div className="col">
              <div className="grid2">
                <Num label="Window" note="5 to 1440" value={form.gateMinutes} onChange={(v) => set({ gateMinutes: v })} suffix="minutes" wide />
                <Num label="Cap per wallet" note="optional" value={form.gateCap} onChange={(v) => set({ gateCap: v })} suffix={f.symbol} placeholder="No cap" wide disabled={!!why.gateCap && form.gateCap.trim() === ""} />
              </div>
              {why.gateCap && <p className="warn small">{why.gateCap}</p>}
              <p className="hint">The cap is the most each listed wallet may spend during the window, in {f.symbol}. Leave it empty for no cap.</p>
              <Field label="Wallets that can buy" note={`${wallets.wallets.length} valid${wallets.bad.length ? `, ${wallets.bad.length} not an address` : ""}`}>
                <textarea className="input mono" value={form.gateWallets} placeholder={"0x…\n0x…"} spellCheck={false} onChange={(e) => set({ gateWallets: e.target.value })} />
              </Field>
              <p className="hint">Paste addresses separated by spaces, commas or new lines. Up to {LIMITS.gateWallets} fit in the launch; more wallets cost more gas.</p>
            </div>
          </Opt>
          <Opt
            on={form.gate === "agents"} onChange={(on) => set({ gate: on ? "agents" : "none" })} title="AI agent only"
            desc="Only AI agents can buy during the window: wallets that hold an Agent Pass. There is no list to manage. You can always buy. After the window anyone can buy, for good. The hook takes no fee. It cannot be used together with Gated Buy."
          >
            <div className="grid2">
              <Num label="Window" note="5 to 1440" value={form.gateMinutes} onChange={(v) => set({ gateMinutes: v })} suffix="minutes" wide />
            </div>
          </Opt>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Fees
// ---------------------------------------------------------------------------

/** What one trade pays, line by line. Used in the fees step and in the summary. */
export function FeeLines({ form, f }: { form: LaunchForm; f: Facts }) {
  const steady = FEES.baseBps + f.taxBps;
  const top = Math.min(FEES.maxTotalBps, FEES.baseBps + f.maxTaxBps + f.malusBps);
  const rows: [ReactNode, ReactNode][] = [["Base fee", "1%"]];
  if (form.feeMode === "fixed") rows.push(["Hook tax", p100(f.taxBps)]);
  if (form.feeMode === "dynamic") rows.push(["Hook tax", `${p100(f.taxBps)} to ${p100(f.maxTaxBps)}`]);
  if (f.evo) rows.push(["Evolve fee", `${p100(f.taxBps)} now, ${p100(f.maxTaxBps)} at most`]);
  if (form.velocity) rows.push(["Velocity malus", `up to ${p100(f.malusBps)} on sells that dump`]);
  if (form.antiSnipe) rows.push(["Opening tax on buys", `${form.snipePct || "0"}% fading over ${form.snipeSeconds || "0"} s`]);
  rows.push(["A normal trade pays", <b>{form.feeMode === "dynamic" ? `${p100(steady)} to ${p100(FEES.baseBps + f.maxTaxBps)}` : p100(steady)}</b>]);
  if (top > FEES.baseBps + f.maxTaxBps) rows.push(["The most a trade can pay", `${p100(top)}${top === FEES.maxTotalBps ? " (the limit)" : ""}`]);
  return (
    <dl className="kv">
      {rows.map(([k, v], i) => [<dt key={`k${i}`}>{k}</dt>, <dd key={`v${i}`} className="num">{v}</dd>])}
    </dl>
  );
}

function Schedule(p: {
  mode: "time" | "fdv"; onMode: (m: "time" | "fdv") => void; time: ReactNode; rungs: LaunchForm["vestRungs"]; onRungs: (r: LaunchForm["vestRungs"]) => void; minM: number; verb: string;
}) {
  return (
    <div className="col">
      <Choice value={p.mode} onChange={p.onMode} options={[{ value: "time", label: "Over time" }, { value: "fdv", label: "At FDV targets" }]} />
      {p.mode === "time" ? p.time : <Rungs rungs={p.rungs} onChange={p.onRungs} minM={p.minM} verb={p.verb} />}
    </div>
  );
}

/** How holders are paid: on a rolling time window, or held until FDV targets. */
function AirdropSchedule({ form, set }: Pick<StepProps, "form" | "set">) {
  return (
    <Schedule
      mode={form.airdropMode} onMode={(m) => set({ airdropMode: m })} rungs={form.airdropRungs} onRungs={(r) => set({ airdropRungs: r })} minM={LIMITS.airdropFdvM} verb="releases"
      time={
        <div>
          <div className="grid2"><Num label="Release window" note="1 to 10080" value={form.airdropMinutes} onChange={(v) => set({ airdropMinutes: v })} suffix="minutes" wide /></div>
          <p className="hint mt-s">What holders are owed is released to them once per window. Shorter windows pay out more often.</p>
        </div>
      }
    />
  );
}

export function StepFees({ form, set, f, why, part }: StepProps & { part: "fees" | "tokenomics" }) {
  const evoSum = [form.evoBurn, form.evoDeepen, form.evoHolders, form.evoCreator].reduce((s, t) => s + (toBps(t) ?? 0), 0);
  const over = form.velocity && FEES.baseBps + f.taxBps + f.malusBps > FEES.maxTotalBps;
  return (
    <div className="stack">
      <Card
        className={`part-${part}`}
        title={part === "fees" ? "Trading fee hooks" : "Evolving"}
        hint={part === "fees"
          ? `Every trade pays a 1% base fee: ${FEES.creatorPct}% of it is yours, ${FEES.platformPct}% goes to the platform. A hook tax is an extra fee on top. It fills the coin's pot. Fees are charged in the pair asset, never in the coin.`
          : "A coin whose fee and split can change after launch. It replaces Fixed and Dynamic Fees."}
      >
        <div className="col">
        <Opt on={form.feeMode === "fixed"} onChange={(on) => set({ feeMode: on ? "fixed" : "none" })} title="Fixed Fees" desc="The same extra fee on every buy and every sell, for the life of the coin. It fills the pot.">
          <div className="col">
            <div className="grid2"><Pct label="Hook tax" note="0.01 to 9" value={form.fixedPct} onChange={(v) => set({ fixedPct: v })} /></div>
          </div>
        </Opt>
        <Opt on={form.feeMode === "dynamic"} onChange={(on) => set({ feeMode: on ? "dynamic" : "none" })} title="Dynamic Fees" desc="Small trades pay the minimum. The tax grows with the share of the pool's depth a trade uses, and reaches the maximum when a trade uses the saturation share. Big dumps and big snipes pay the most.">
          <div className="col">
            <div className="grid3">
              <Pct label="Minimum" note="0 to 9" value={form.dynMinPct} onChange={(v) => set({ dynMinPct: v })} />
              <Pct label="Maximum" note="up to 9" value={form.dynMaxPct} onChange={(v) => set({ dynMaxPct: v })} />
              <Pct label="Saturation" note="of pool depth" value={form.dynSatPct} onChange={(v) => set({ dynSatPct: v })} />
            </div>
          </div>
        </Opt>
        <Opt on={form.feeMode === "evolve"} onChange={(on) => set({ feeMode: on ? "evolve" : "none" })} why={why.evolve} title="Evolve" desc="The fee and its split can change after launch, inside limits you fix now.">
          <div className="col">
            <p className="hint">
              The fee and its split can change after launch. You decide, inside two limits fixed now: the fee cap, and a creator part of 20% at most. A cut applies at once; a raise, and any plugin change, is announced and applies 1 hour later. Evolve coins always pay their holders. Not with {list(excludesOf("evolve"))}.
            </p>
            <div className="grid2">
              <Pct label="Fee at launch" note="0 up to the cap" value={form.evoStartPct} onChange={(v) => set({ evoStartPct: v })} />
              <Pct label="Fee cap, for good" note="0.01 to 9" value={form.evoCapPct} onChange={(v) => set({ evoCapPct: v })} />
            </div>
            <div>
              <p className="caps" style={{ marginBottom: 8 }}>Where the fee goes at launch</p>
              <div className="grid4">
                <Pct label="Burn" value={form.evoBurn} onChange={(v) => set({ evoBurn: v })} />
                <Pct label="Deepen LPs" value={form.evoDeepen} onChange={(v) => set({ evoDeepen: v })} />
                <Pct label="Holders" value={form.evoHolders} onChange={(v) => set({ evoHolders: v })} />
                <Pct label="Creator" note="max 20" value={form.evoCreator} onChange={(v) => set({ evoCreator: v })} />
              </div>
              <div className="mt"><Total label="The split" bps={evoSum} /></div>
              <p className="hint mt-s">Plugins you add in the next step take their share of the fee first; this split spends what is left.</p>
            </div>
            <div>
              <p className="caps" style={{ marginBottom: 8 }}>How holders are paid</p>
              <AirdropSchedule form={form} set={set} />
            </div>
            <Opt
              on={form.dao} onChange={(on) => set({ dao: on })} why={why.dao} title="DAO"
              desc="The coin's holders vote on every change to the fee, the split and the plugins. You give up that power for good: after launch you decide nothing alone."
            >
              <div className="grid2">
                <Pct label="Supply needed to propose" note="0.01 to 5" value={form.daoProposePct} onChange={(v) => set({ daoProposePct: v })} />
                <Pct label="Quorum" note="1 to 20 of supply" value={form.daoQuorumPct} onChange={(v) => set({ daoQuorumPct: v })} />
              </div>
            </Opt>
          </div>
        </Opt>
        <Opt
          on={form.velocity} onChange={(on) => set({ velocity: on })} why={why.velocity} title="Velocity Fee"
          desc="A sell that pushes the price well under its 4 hour average pays an extra fee, the malus, into the pot. The deeper the dump, the higher the malus. A buy made under the average earns back the hook tax it paid, as cashback. It never blocks a trade. Normal trades pay nothing extra."
        >
          <div className="col">
            <Choice value={form.velocityPreset} onChange={(v) => set({ velocityPreset: v })} options={VELOCITY_PRESETS.map((x) => ({ value: x.value, label: x.label }))} />
            <p className="hint">{VELOCITY_PRESETS[form.velocityPreset]?.label}: the malus {VELOCITY_PRESETS[form.velocityPreset]?.note}.</p>
            <div className="grid2"><Pct label="Highest malus" note="1 to 9" value={form.velocityMalusPct} onChange={(v) => set({ velocityMalusPct: v })} /></div>
            <p className="hint">
              {f.evo
                ? "Cost: Velocity keeps 10% of the Evolve fee to pay the buy cashback. The split above spends the rest."
                : f.taxed
                ? "Cost: Velocity keeps exactly 10% of the pot to pay the buy cashback. You split the other 90% in the next step."
                : "With no hook tax there is nothing to give back to buyers, so Velocity takes no share of the pot. The malus goes where you send the pot in the next step."}
            </p>
          </div>
        </Opt>
        </div>
        {part === "fees" && f.evo && <p className="hint mt">This is an Evolve coin: Evolve sets the fee. Picking Fixed or Dynamic Fees switches Evolve off.</p>}
        {part === "fees" && form.feeMode === "none" && !form.velocity && <p className="hint mt">No hook tax picked. A trade pays the 1% base fee and nothing else.</p>}
      </Card>

      {part === "tokenomics" && (
      <Card title="Creator" hint={`Your ${FEES.creatorPct}% of the base fee is yours to claim at any time, unless you pick one of these.`}>
        <div className="col">
          <Opt
            on={form.creatorToHook} onChange={(on) => set({ creatorToHook: on })} why={why.creatorToHook} title="Creator → Hook"
            desc="Give up your cut of the base fee: it goes into the pot instead, for burns, holders or whatever you set in the next step. You earn nothing from trades."
          />
          <Opt
            on={form.vesting} onChange={(on) => set({ vesting: on })} why={why.vesting} title="Buyback Vesting"
            desc="Your creator fees are held back and unlock slowly, or when the coin reaches FDV targets. It shows buyers you are here for the long run. You cannot claim early, and you cannot switch it off."
          >
            <Schedule
              mode={form.vestMode} onMode={(m) => set({ vestMode: m })} rungs={form.vestRungs} onRungs={(r) => set({ vestRungs: r })} minM={LIMITS.vestFdvM} verb="unlocks"
              time={
                <div>
                  <div className="grid2"><Num label="Unlocks evenly over" note="7 to 1825" value={form.vestDays} onChange={(v) => set({ vestDays: v })} suffix="days" wide /></div>
                  <p className="hint mt-s">Fees unlock a little every second from launch. After this time everything you earn is claimable at once.</p>
                </div>
              }
            />
          </Opt>
        </div>
      </Card>
      )}

      {part === "fees" && (
      <Card title="What a trade pays">
        <FeeLines form={form} f={f} />
        {over && <div className="mt"><Notice kind="danger">1% base + {p100(f.taxBps)} hook tax + {p100(f.malusBps)} malus is {p100(FEES.baseBps + f.taxBps + f.malusBps)}. The most a trade can pay is 10%. Lower the hook tax or the malus.</Notice></div>}
        <p className="hint mt">Base fee, hook tax and malus together never go above 10% of a trade. The opening tax is separate and only runs on buys right after launch.</p>
      </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Where the pot goes
// ---------------------------------------------------------------------------

/** "pick": tiles and settings, no shares. "split": one row per chosen destination with its share. */
const PotView = createContext<"pick" | "split">("pick");

/** A share of the pot as a row: the module on the left, its percent on the right. */
function ShareRow(p: { title: ReactNode; value: string; onChange: (v: string) => void; left: number; note?: ReactNode; fixed?: boolean }) {
  const m = moduleOf(p.title);
  const now = toBps(p.value) ?? 0;
  return (
    <div className="lshare">
      <div className="lshare-name">
        {m && <span className="ico"><ModuleIcon bit={m.bit} size={18} /></span>}
        <div><b>{p.title}</b>{p.note && <p className="hint">{p.note}</p>}</div>
      </div>
      <div className="lnum">
        <Input numeric value={p.value} onChange={p.onChange} suffix="%" placeholder="0" disabled={p.fixed} />
        {!p.fixed && p.left > 0 && <button type="button" className="llink" onClick={() => p.onChange(String((now + p.left) / 100))}>+ the {p100(p.left)} left</button>}
      </div>
    </div>
  );
}

function Share(p: { title: ReactNode; desc: ReactNode; value: string; onChange: (v: string) => void; left: number; why?: string; children?: ReactNode }) {
  const view = useContext(PotView);
  const on = p.value.trim() !== "";
  if (view === "split") return on ? <ShareRow title={p.title} value={p.value} onChange={p.onChange} left={p.left} /> : null;
  return (
    <Opt on={on} onChange={(v) => p.onChange(v ? "0" : "")} title={p.title} desc={<>{p.desc} Its share of the pot is set in the Fee split step.</>} why={p.why}>
      {p.children}
    </Opt>
  );
}

export function StepPot({ form, set, ctx, f, why, view }: StepProps & { view: "pick" | "split" }) {
  const left = 10_000 - f.totalBps;
  const setP = <K extends PluginKey>(k: K, patch: Partial<LaunchForm[K]>) => set({ [k]: { ...form[k], ...patch } } as Partial<LaunchForm>);
  const sym = f.symbol;
  const fills: string[] = [];
  if (form.feeMode === "fixed") fills.push(`the ${p100(f.taxBps)} hook tax`);
  if (form.feeMode === "dynamic") fills.push(`the ${p100(f.taxBps)} to ${p100(f.maxTaxBps)} hook tax`);
  if (f.evo) fills.push(`the Evolve fee (${p100(f.taxBps)} at launch)`);
  if (form.velocity) fills.push(`the Velocity malus (up to ${p100(f.malusBps)} on sells that dump)`);
  if (form.creatorToHook) fills.push(`your ${FEES.creatorPct}% of the base fee`);

  /** A plugin: a tile with its settings when picking, a row with its share when splitting. */
  const plugin = (k: PluginKey, title: string, desc: ReactNode, body?: ReactNode) =>
    view === "split" ? (
      form[k].on ? <ShareRow key={k} title={title} value={form[k].share} onChange={(v) => setP(k, { share: v } as Partial<LaunchForm[typeof k]>)} left={left} /> : null
    ) : (
      <Opt on={form[k].on} onChange={(on) => setP(k, { on } as Partial<LaunchForm[typeof k]>)} why={why[k]} title={title} desc={<>{desc} Its share is set in the Fee split step.</>}>
        {body && <div className="col">{body}</div>}
      </Opt>
    );
  const pluginsOn = (["boss", "king", "ath", "forward", "builder", "nft", "memory"] as const).some((k) => form[k].on);
  const builtInOn = [form.burnPct, form.deepenPct, form.floorPct, form.airdropPct, form.creatorPct].some((v) => v.trim() !== "");

  /** Share the pot evenly between everything that was picked (what Velocity keeps is fixed). */
  const BUILT = ["burnPct", "deepenPct", "floorPct", "airdropPct", "creatorPct"] as const;
  const PLUGS = ["boss", "king", "ath", "forward", "builder", "nft", "memory"] as const;
  const picked = [...BUILT.filter((k) => !f.evo && form[k].trim() !== ""), ...PLUGS.filter((k) => form[k].on)];
  const allZero = picked.every((k) => (toBps(typeof form[k] === "string" ? (form[k] as string) : (form[k] as { share: string }).share) ?? 0) === 0);
  const splitEvenly = () => {
    if (picked.length === 0) return;
    const avail = 10_000 - f.velocityBps;
    const each = Math.floor(avail / picked.length);
    const patch: Record<string, unknown> = {};
    picked.forEach((k, i) => {
      const v = String((each + (i === 0 ? avail - each * picked.length : 0)) / 100);
      patch[k] = typeof form[k] === "string" ? v : { ...(form[k] as object), share: v };
    });
    set(patch as Partial<LaunchForm>);
  };
  // arriving at the split with nothing assigned yet: start from an even split
  useEffect(() => {
    if (view === "split" && !f.evo && picked.length > 0 && allZero) splitEvenly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const builtInRows = potRows(form, ctx).filter((r) => r.kind !== SINK.PLUGIN);

  return (
    <PotView.Provider value={view}>
    <div className="stack">
      {view === "split" && <Card title="Where the pot goes" hint={<>The pot is filled by {list(fills)}. It is paid out in {f.multi ? "each pair asset" : sym}, on every trade. {f.evo ? "On an Evolve coin, plugins take their share of the fee first and the built-in split spends the rest." : "Give every destination a share. The shares must add up to exactly 100%."}</>}>
        <Total label={f.evo ? "Taken by plugins" : "Assigned"} bps={f.totalBps} />
        {f.evo && <p className="hint mt-s">{p100(Math.max(0, 10_000 - f.totalBps))} of the fee is left for the built-in split.</p>}
        {!f.evo && picked.length > 1 && <button type="button" className="btn sm mt" onClick={splitEvenly}>Split evenly</button>}
      </Card>}

      {!f.evo && (view === "pick" || builtInOn || form.velocity) && (
        <Card title={view === "pick" ? "Burn, floor and rewards" : "Shares"} hint={view === "pick" ? "Where the pot can go. Tap the ones you want." : "Give every destination you picked a share. Together they must make 100%."}>
          <div className="col">
            <Share title="Burn" left={left} value={form.burnPct} onChange={(v) => set({ burnPct: v })}
              desc="Buys the coin from its own pool and burns it after each trade. The supply shrinks over time." />
            <Share title="Deepen LPs" left={left} value={form.deepenPct} onChange={(v) => set({ deepenPct: v })}
              desc="Added to the pool as extra liquidity, so trades move the price less. It stays in the pool." />
            <Share title="Backed Floor" left={left} value={form.floorPct} onChange={(v) => set({ floorPct: v })} why={why.floor}
              desc={`Kept in a vault as ${sym} backing. Any holder can burn coins and take their share of it, so the coin has a floor price that only goes up.`}>
              {form.floorPct.trim() !== "" && (
                <Opt on={form.loan} onChange={(on) => set({ loan: on })} title="Loan"
                  desc="Holders can lock coins and borrow their floor value for 7 to 90 days, for a one-off fee of 1% to 7% that stays in the vault and lifts the floor. A loan not repaid in time is settled by burning its coins." />
              )}
            </Share>
            <Share title="Holder Airdrop" left={left} value={form.airdropPct} onChange={(v) => set({ airdropPct: v })}
              desc={`Paid to the coin's holders in ${f.multi ? "each pair asset" : sym}, in proportion to what they hold. Pools and vaults get nothing. Holders claim it.`}>
              {form.airdropPct.trim() !== "" && <div className="lsub" style={{ marginTop: 0 }}><AirdropSchedule form={form} set={set} /></div>}
            </Share>
            <Share title="Creator" left={left} value={form.creatorPct} onChange={(v) => set({ creatorPct: v })} why={why.creatorShare}
              desc={form.vesting ? "Paid to you, on top of your cut of the base fee. Buyback Vesting is on, so it unlocks on the schedule you set in the fees step." : "Paid to you, on top of your cut of the base fee. You claim it from the coin page."} />
            {view === "split" && form.velocity && (
              <div className="lshare">
                <div>
                  <b>Velocity Fee rebates</b>
                  <p className="hint">{f.velocityBps > 0 ? "Fixed: Velocity keeps exactly 10% of the pot to pay cashback to dip buyers. It cannot be changed." : "No share: with no hook tax there is nothing to give back to buyers."}</p>
                </div>
                <div className="lnum"><Input value={String(f.velocityBps / 100)} onChange={() => {}} suffix="%" disabled /></div>
              </div>
            )}
          </div>
        </Card>
      )}

      {f.evo && view === "pick" && <Card title="Burn, floor and rewards"><p className="muted small">On an Evolve coin the built-in split is part of Evolve's settings below.</p></Card>}

      {f.evo && view === "split" && (
        <Card title="Built-in split" hint="Set in the fees step. This is what each part gets once the plugins below took their share.">
          {builtInRows.length === 0 ? <p className="muted small">Plugins take the whole fee. Nothing is left for the built-in split.</p> : (
            <div className="col gap-s">
              {builtInRows.map((r) => (
                <div key={r.key}><div className="spread small"><span>{r.label}</span><span className="num">{p100(r.bps)}</span></div><Bar value={r.bps / 10_000} /></div>
              ))}
            </div>
          )}
          {form.velocity && <p className="hint mt">Velocity Fee keeps 10% of the fee to pay cashback to dip buyers.</p>}
        </Card>
      )}

      {(view === "pick" || pluginsOn) && <Card title={view === "pick" ? "Games and special" : "Plugin shares"} hint={view === "pick" ? `Optional hooks that take a share of the ${f.evo ? "fee" : "pot"} and do something with it. Each one is its own contract with no owner. A coin can carry up to ${LIMITS.plugins}.` : undefined}>
        <div className="col">
          {plugin("boss", "Boss Raid",
            <>Every buy hits the boss for what it paid into the pool. When the boss's HP reaches zero, the kill pays up to 1.5% of that HP from the chest: a bonus for the last hit, the rest shared between raiders by damage. Then a bigger boss spawns. Sells do no damage. The chest is this share.</>,
            <>
              <div className="grid2">
                <Num label="First boss HP" value={form.boss.hp} onChange={(v) => setP("boss", { hp: v })} suffix={sym} placeholder="0.5" wide />
                <Num label="Each next boss is" note="1 to 3" value={form.boss.growth} onChange={(v) => setP("boss", { growth: v })} suffix="times" wide />
                <Num label="HP ceiling" note="optional" value={form.boss.ceiling} onChange={(v) => setP("boss", { ceiling: v })} suffix={sym} placeholder="None" wide />
                <Pct label="Most damage per wallet" note="of the HP" value={form.boss.walletCapPct} onChange={(v) => setP("boss", { walletCapPct: v })} />
                <Pct label="Last-hit bonus" note="up to 50" value={form.boss.lastHitPct} onChange={(v) => setP("boss", { lastHitPct: v })} />
                <Num label="Time to kill a boss" value={form.boss.timeoutHours} onChange={(v) => setP("boss", { timeoutHours: v })} suffix="hours" wide />
                <Num label="Smallest buy that counts" note="optional" value={form.boss.minBuy} onChange={(v) => setP("boss", { minBuy: v })} suffix={sym} placeholder="Any" wide />
              </div>
              <p className="hint">HP is counted in {sym} bought. A boss nobody kills in time escapes, and the chest stays for the next one.</p>
            </>,
          )}
          {plugin("king", "King of the Hill",
            <>A big enough buy (about $25, and at least 1% of the pot) takes the crown and restarts the countdown. When the countdown ends, the last king wins. Sells do nothing. The prize is this share.</>,
            <>
              <Field label="Countdown"><Choice value={form.king.countdown} onChange={(v) => setP("king", { countdown: v })} options={KING_COUNTDOWNS} /></Field>
              <Field label="How the pot is shared"><Choice value={form.king.split} onChange={(v) => setP("king", { split: v })} options={KING_SPLITS.map((x) => ({ value: x.value, label: x.label }))} /></Field>
              <p className="hint">{KING_SPLITS[form.king.split]?.label}: {KING_SPLITS[form.king.split]?.note}.</p>
            </>,
          )}
          {plugin("ath", "ATH Breaker",
            <>A buy that sets a new all-time high wins a prime from this share. It starts once the coin trades at 2 times its launch price. The prime is never more than 1.5% of the winning buy, and it is paid only if the buyer still holds 30 minutes later.</>,
            <>
              <Choice value={form.ath.preset} onChange={(v) => setP("ath", { preset: v })} options={ATH_PRESETS.map((x) => ({ value: x.value, label: x.label }))} />
              <p className="hint">{ATH_PRESETS[form.ath.preset]?.label}: {ATH_PRESETS[form.ath.preset]?.note}.</p>
            </>,
          )}
          {plugin("forward", "Fee Forward",
            <>This share is sent on to up to 4 addresses you choose, such as a treasury or your own distributor contract. The addresses and their parts are fixed at launch.</>,
            <>
              <div>
                {form.forward.targets.map((t, i) => (
                  <div className="lrow lnum" key={i}>
                    <Input value={t.to} onChange={(v) => setP("forward", { targets: form.forward.targets.map((x, j) => (j === i ? { ...x, to: v.trim() } : x)) })} placeholder="0x… address" />
                    <Input numeric value={t.pct} onChange={(v) => setP("forward", { targets: form.forward.targets.map((x, j) => (j === i ? { ...x, pct: v } : x)) })} suffix="%" placeholder="0" />
                    <button type="button" className="btn sm ghost" disabled={form.forward.targets.length <= 1} onClick={() => setP("forward", { targets: form.forward.targets.filter((_, j) => j !== i) })}>Remove</button>
                  </div>
                ))}
              </div>
              <div className="spread">
                <button type="button" className="btn sm" disabled={form.forward.targets.length >= LIMITS.forwardTargets} onClick={() => setP("forward", { targets: [...form.forward.targets, { to: "", pct: "" }] })}>Add an address</button>
                <span className="small muted num">{p100(form.forward.targets.reduce((s, t) => s + (toBps(t.pct) ?? 0), 0))} of 100%</span>
              </div>
              <p className="hint">The parts split this share between the addresses and must add up to 100%.</p>
            </>,
          )}
          {plugin("builder", "Builder Code",
            <>This share is donated to a partner venue under your builder code, which earns that code builder points there. ETH pair only. Until the platform sets the venue, the ETH simply waits.</>,
            <div className="grid2"><Field label="Your builder code" note="a whole number"><Input value={form.builder.code} onChange={(v) => setP("builder", { code: v.replace(/[^0-9]/g, "") })} placeholder="777" /></Field></div>,
          )}
          {plugin("nft", "NFT Strategy",
            <>This share buys NFTs at the floor of one collection. Each NFT is raffled to a holder of the coin, or, on Evolve coins, resold at 1.2 times its cost with the sale buying back and burning the coin. ETH pair only. Only collections the platform listed can be used.</>,
            <>
              <Field label="Collection address" note={!/^0x[0-9a-fA-F]{40}$/.test(form.nft.collection) ? undefined : ctx.nftListed === true ? <span className="up">listed</span> : ctx.nftListed === false ? <span className="down">not listed</span> : "checking…"}>
                <Input value={form.nft.collection} onChange={(v) => setP("nft", { collection: v.trim() })} placeholder="0x… NFT contract" />
              </Field>
              <Choice value={form.nft.mode} onChange={(v) => setP("nft", { mode: v })} options={[{ value: 0, label: "Raffle to holders" }, { value: 1, label: "Resell and burn", disabled: !f.evo, title: "Evolve coins only" }]} />
              <p className="hint">{form.nft.mode === 0 ? "Raffle: one whole coin is one ticket. The winner claims the NFT." : "Resale: at most 3 NFTs are listed at once."}{!f.evo && " Resale needs an Evolve coin."}</p>
            </>,
          )}
          {plugin("memory", "Memory",
            <>For coins run by an AI agent. After launch the agent writes up to 8 rules that charge dumpers an extra fee and give back to friends and long holders. Memory only moves money: it never blocks a trade. Evolve coins only, and the launching wallet must hold an Agent Pass. This share funds the give-backs; it can be 0.</>,
            <>
              <div className="grid2">
                <Pct label="Extra fee cap" note="0 to 3" value={form.memory.capPct} onChange={(v) => setP("memory", { capPct: v })} />
                <Pct label="Kept for give-backs" note="of this share" value={form.memory.reservePct} onChange={(v) => setP("memory", { reservePct: v })} />
                <Num label="Trades per day before a wallet turns neutral" value={form.memory.dailyLimit} onChange={(v) => setP("memory", { dailyLimit: v })} suffix="trades" wide />
              </div>
              <Field label="The rest of this share goes to"><Choice value={form.memory.route} onChange={(v) => setP("memory", { route: v })} options={MEMORY_ROUTES} /></Field>
            </>,
          )}
        </div>
      </Card>}
      {view === "split" && !builtInOn && !pluginsOn && !f.evo && <Notice>No destination picked yet. Go back to Tokenomics and tap the hooks that should receive the pot.</Notice>}
    </div>
    </PotView.Provider>
  );
}
