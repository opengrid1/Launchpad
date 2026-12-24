import { Link } from "react-router-dom";
import { ArrowsClockwise, Crosshair, Drop, Fire, Globe, HandCoins, Hourglass, ImageSquare, Info, Ruler, ShieldCheck, TelegramLogo, Trash, User, XLogo, type Icon } from "@phosphor-icons/react";

import { PairPicker } from "../components/PairPicker";
import { pad3Fees } from "../lib/client";
import { DEPLOYED, env, FEES } from "../lib/env";
import { usd } from "../lib/format";
import { useConfig } from "../lib/hooks";
import { PRESETS3, toLaunchMods, useLaunchForm, type Mods3 } from "../lib/launchForm";
import { WETH } from "../lib/stocks";
import { Cover } from "../pro/Cover";
import { MechChips } from "../pro/mech";

type PotKey = "burn" | "lp" | "holders" | "creator";
const POT_UI: Record<PotKey, { label: string; hint: (pair: string) => string; color: string; Icon: Icon }> = {
  burn: { label: "Buyback and burn", hint: () => "Buys the coin back and destroys it", color: "#FB923C", Icon: Fire },
  lp: { label: "Deeper liquidity", hint: () => "Added to the pool for good", color: "#60A5FA", Icon: Drop },
  holders: { label: "Holders", hint: (p) => `Sent to holders' wallets in ${p}`, color: "#34D399", Icon: HandCoins },
  creator: { label: "You, the creator", hint: () => "Yours to claim", color: "#F472B6", Icon: User },
};
const POT_KEYS: PotKey[] = ["burn", "lp", "holders", "creator"];
const PLATFORM = "#52525B";
const v = (c: string, w?: number) => ({ ["--c" as string]: c, ...(w == null ? {} : { ["--v" as string]: `${w}%` }) });
const SNIPE_TIMES: [number, string][] = [[10, "10s"], [30, "30s"], [60, "1 min"], [300, "5 min"], [600, "10 min"]];
const VEST: [number, string][] = [[0, "None"], [7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "1 year"]];

/** The modular launchpad's launch page: the coin, its pair, and the modules it runs. */
export default function Launch() {
  const L = useLaunchForm();
  const { data: cfg } = useConfig();
  const { f, set, mods, setMods, potFed, potSum, pairSym, symbol, splitOk, sample, ethUsd } = L;
  if (!DEPLOYED) return <main className="k-page k-narrow"><header className="k-phead"><h1>Not live yet</h1><p>The contracts are not on {env.chainName} yet. Launching opens as soon as they are.</p></header></main>;

  const platformPct = cfg?.platformBps != null ? cfg.platformBps / 100 : FEES.platformPct;
  const m = (patch: Partial<Mods3>) => setMods({ ...mods, ...patch });
  const lm = toLaunchMods(mods);
  // The coin's fee as its page will show it: each destination's share of the whole steady fee.
  const fees = pad3Fees({ ...lm, platformBps: platformPct * 100 }, lm.vestSeconds);
  const totalPct = 1 + mods.tax;
  const feeEth = (sample * totalPct) / 100;
  const parts = ([["Burn", fees.burnPct, POT_UI.burn.color], ["Liquidity", fees.lpPct, POT_UI.lp.color], ["Holders", fees.holderPct, POT_UI.holders.color], ["You", fees.creatorPct, POT_UI.creator.color], ["Platform", fees.platformPct, PLATFORM]] as [string, number, string][]).filter(([, n]) => n > 0);
  const samePreset = (x: Mods3) => (Object.keys(x) as (keyof Mods3)[]).every((k) => x[k] === mods[k]);
  const keys = POT_KEYS.filter((k) => !(k === "creator" && mods.creatorToPot));
  const n = (i: number) => i - (L.onlyEth ? 1 : 0);

  return (
    <main className="k-page k-narrow k-launch">
      <header className="k-phead">
        <h1>Launch a coin</h1>
        <p>One transaction creates the coin and its pool. Every coin pays the same 1% base fee; the modules you switch on here are set once, and nobody can change them afterwards, you included.</p>
      </header>

      <div className="k-lgrid">
        <form id="golive" className="k-lform" onSubmit={L.submit} noValidate>
          <section className="k-panel k-sec">
            <h2><span>1</span>The coin</h2>
            <div className="k-idrow">
              <label className={"k-art" + (L.logo ? " has" : "")} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const file = e.dataTransfer.files?.[0]; if (file) L.onFile(file); }}>
                {L.logo ? <img src={L.logo} alt="" /> : <><ImageSquare /><b>Artwork</b><small>PNG or JPG</small></>}
                <input ref={L.fileRef} type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) L.onFile(file); }} />
              </label>
              <div className="k-fields">
                <div className="k-two">
                  <label className="k-f"><span>Name</span><input value={f.name} onChange={set("name")} placeholder="Moon Cat" maxLength={40} required /></label>
                  <label className="k-f"><span>Ticker</span><input value={f.symbol} onChange={set("symbol")} placeholder={symbol} maxLength={10} style={{ textTransform: "uppercase" }} /></label>
                </div>
                <label className="k-f"><span>Description</span><textarea value={f.description} onChange={set("description")} placeholder="What is this coin about?" maxLength={400} rows={3} /></label>
              </div>
            </div>
            {L.logo && <button type="button" className="k-linkbtn" onClick={() => L.setLogo("")}><Trash />Remove artwork</button>}
            <div className="k-three">
              <label className="k-f ic"><Globe /><input value={f.website} onChange={set("website")} placeholder="Website" aria-label="Website" /></label>
              <label className="k-f ic"><XLogo /><input value={f.twitter} onChange={set("twitter")} placeholder="@handle" aria-label="X" /></label>
              <label className="k-f ic"><TelegramLogo /><input value={f.telegram} onChange={set("telegram")} placeholder="@group" aria-label="Telegram" /></label>
            </div>
          </section>

          {!L.onlyEth && (
            <section className="k-panel k-sec">
              <h2><span>2</span>Paired with</h2>
              <p className="k-sec-p">The pool holds the coin on one side and this on the other. Fees and holder rewards are paid in it.</p>
              <PairPicker
                pairs={L.pairs}
                value={L.pair?.address ?? WETH}
                onChange={(a) => { L.setPairAddr(a); L.setF({ ...f, devBuy: "" }); }}
                note={L.isEth
                  ? "Buyers pay ETH, and fees come in ETH."
                  : L.pair!.ethRoute
                    ? `Buyers still pay plain ETH; the router swaps through ${pairSym}'s pool. Fees arrive in ${pairSym}.`
                    : `${pairSym} has no on-chain pool right now: buyers must already hold ${pairSym}, and no ETH first buy is possible.`}
              />
            </section>
          )}

          <section className="k-panel k-sec">
            <h2><span>{n(3)}</span>The fee</h2>
            <p className="k-sec-p">Start from a preset, then change anything.</p>
            <div className="k-presets">
              {PRESETS3.map((x) => <button type="button" key={x.name} className={samePreset(x.m) ? "on" : ""} onClick={() => setMods(x.m)} title={x.say}>{x.name}</button>)}
            </div>

            <div className="k-share fixed" style={{ ...v(PLATFORM), marginTop: 20 }}>
              <i><Info weight="fill" /></i>
              <div><b>Base fee</b><span>On every coin: {100 - platformPct}% to you, {platformPct}% to the platform</span></div>
              <span />
              <em>1%</em>
            </div>
            <div className={"k-share" + (mods.tax > 0 ? "" : " off")} style={v("#A78BFA")}>
              <i><Fire weight="fill" /></i>
              <div><b>Hook tax</b><span>Extra, on top of the base fee. All of it goes into the coin's pot</span></div>
              <input type="range" className="k-range" min={0} max={9} step={0.5} value={mods.tax} style={v("#A78BFA", (mods.tax / 9) * 100)} onChange={(e) => m({ tax: Number(e.target.value) })} aria-label="Hook tax" />
              <em>{mods.tax}%</em>
            </div>
            <div className="k-opt" style={v("#F472B6")}>
              <i><ArrowsClockwise weight="fill" /></i>
              <div><b>Send my part of the base fee to the pot</b><span>Your {100 - platformPct}% of the base fee feeds the modules as well. You then earn nothing from this coin's fees.</span></div>
              <button type="button" className={"k-switch" + (mods.creatorToPot ? " on" : "")} role="switch" aria-checked={mods.creatorToPot} aria-label="Send my part of the base fee to the pot" onClick={() => m({ creatorToPot: !mods.creatorToPot, creator: 0 })}><b /></button>
            </div>
            <p className="k-note">Buyers and sellers pay {totalPct}% in total, in {pairSym}, never in the coin.</p>
          </section>

          <section className="k-panel k-sec">
            <h2><span>{n(4)}</span>Where the pot goes</h2>
            {potFed ? (<>
              <p className="k-sec-p">The pot is {mods.tax > 0 ? `the ${mods.tax}% hook tax` : ""}{mods.tax > 0 && mods.creatorToPot ? " plus " : ""}{mods.creatorToPot ? "your part of the base fee" : ""}. Divide all of it.</p>
              <div className="k-stack" aria-hidden>{keys.filter((k) => mods[k] > 0).map((k) => <i key={k} style={{ width: `${mods[k]}%`, background: POT_UI[k].color }} />)}</div>
              {keys.map((k) => { const u = POT_UI[k]; return (
                <div className={"k-share" + (mods[k] > 0 ? "" : " off")} key={k} style={v(u.color)}>
                  <i><u.Icon weight="fill" /></i>
                  <div><b>{u.label}</b><span>{u.hint(pairSym)}</span></div>
                  <input type="range" className="k-range" min={0} max={100} step={5} value={mods[k]} style={v(u.color, mods[k])} onChange={(e) => m({ [k]: Number(e.target.value) } as Partial<Mods3>)} aria-label={u.label} />
                  <em>{mods[k]}%</em>
                </div>
              ); })}
              <p className={"k-note" + (splitOk ? "" : " bad")}>{splitOk ? "Shares are of the pot and add up to 100%." : potSum < 100 ? `${100 - potSum}% of the pot is not assigned yet.` : `That is ${potSum - 100}% too much: the shares must add up to 100%.`}</p>
            </>) : <p className="k-sec-p">Nothing feeds a pot on this coin. Add a hook tax, or send your part of the base fee to it, to run burn, deeper liquidity or holder rewards.</p>}
          </section>

          <section className="k-panel k-sec">
            <h2><span>{n(5)}</span>Protection</h2>
            <div className="k-opt col" style={v("#F87171")}>
              <i><Crosshair weight="fill" /></i>
              <div><b>Anti-snipe</b><span>Buys right after launch pay an extra fee that falls steadily to zero. Sells never pay it, and neither does your own first buy below.</span></div>
              <div className="k-seg">{[0, 25, 50, 90, 98].map((x) => <button type="button" key={x} className={mods.snipe === x ? "on" : ""} onClick={() => m({ snipe: x, snipeSeconds: x === 0 ? 0 : mods.snipeSeconds || 30 })}>{x === 0 ? "Off" : `${x}%`}</button>)}</div>
              {mods.snipe > 0 && <div className="k-seg">{SNIPE_TIMES.map(([s, label]) => <button type="button" key={s} className={mods.snipeSeconds === s ? "on" : ""} onClick={() => m({ snipeSeconds: s })}>{label}</button>)}</div>}
            </div>
            <div className="k-opt" style={v("#A78BFA")}>
              <i><ShieldCheck weight="fill" /></i>
              <div><b>Anti-MEV</b><span>One wallet cannot buy and sell this coin in the same block. It stops simple sandwich bots; a bot using two wallets can still get around it.</span></div>
              <button type="button" className={"k-switch" + (mods.antiMev ? " on" : "")} role="switch" aria-checked={mods.antiMev} aria-label="Anti-MEV" onClick={() => m({ antiMev: !mods.antiMev })}><b /></button>
            </div>
            <div className="k-opt col" style={v("#FACC15")}>
              <i><Ruler weight="fill" /></i>
              <div><b>Largest swap</b><span>Caps every buy and sell at a share of the supply. Bigger trades have to be split.</span></div>
              <div className="k-seg">{[0, 0.1, 0.5, 1, 2.5].map((x) => <button type="button" key={x} className={mods.maxTx === x ? "on" : ""} onClick={() => m({ maxTx: x })}>{x === 0 ? "No cap" : `${x}%`}</button>)}</div>
            </div>
            {fees.creatorPct > 0 && (
              <div className="k-opt col" style={v("#2DD4BF")}>
                <i><Hourglass weight="fill" /></i>
                <div><b>Vest my earnings</b><span>What you earn from fees unlocks in a straight line from launch over this time. Until it is up, you can only claim the unlocked part.</span></div>
                <div className="k-seg">{VEST.map(([d, label]) => <button type="button" key={d} className={mods.vestDays === d ? "on" : ""} onClick={() => m({ vestDays: d })}>{label}</button>)}</div>
              </div>
            )}
          </section>

          <section className="k-panel k-sec">
            <h2><span>{n(6)}</span>Your first buy <small>optional</small></h2>
            <p className="k-sec-p">{L.canDevBuy ? `Bought in the same transaction at the ${totalPct}% fee, with no anti-snipe extra, so you hold from the first block. Everyone can see it.` : "Not available for a pair without an ETH route."}</p>
            <label className="k-f amt"><input inputMode="decimal" value={f.devBuy} onChange={set("devBuy")} placeholder="0.0" disabled={!L.canDevBuy} aria-label="First buy in ETH" /><em>ETH</em>{L.dev && ethUsd > 0 && <small>{usd(Number(L.dev) * ethUsd)}</small>}</label>
          </section>

          <button className="k-btn p lg k-go" type="submit" disabled={L.busy || (L.isConnected && (!f.name.trim() || !splitOk))}>{L.cta}</button>
          <p className="k-fine">The whole supply goes into the pool at launch and the liquidity is locked for good: the launchpad contract has no way to take it out. <Link to="/docs">Read how it works</Link></p>
        </form>

        <aside className="k-lside">
          <div className="k-card k-prev">
            <div className="k-card-art">
              <Cover src={L.logo || undefined} name={f.name || "Your coin"} symbol={symbol} />
              <span className="k-fee">{totalPct}% fee</span>
            </div>
            <div className="k-card-b">
              <div className="k-card-n"><b>{f.name || "Your coin"}</b></div>
              <div className="k-card-t">${symbol}</div>
              <div className="k-card-p">Paired with <b>{pairSym}</b></div>
              <div className="k-card-two">
                <div><span>Supply</span><b>1B</b><em>all in the pool</em></div>
                <div><span>Starts near</span><b>$3.0K</b><em>market cap</em></div>
              </div>
              <MechChips fees={fees} />
            </div>
          </div>

          <div className="k-panel k-flow">
            <div className="k-flow-h"><h2>On a trade of</h2><div className="k-seg">{[0.1, 1, 5].map((x) => <button type="button" key={x} className={sample === x ? "on" : ""} onClick={() => L.setSample(x)}>{x} ETH</button>)}</div></div>
            <div className="k-flow-fee"><b>{+feeEth.toFixed(4)} ETH</b><span>{totalPct}% fee{mods.tax > 0 ? ` (1% base + ${mods.tax}% hook tax)` : ""}{ethUsd > 0 ? ` · ${usd(feeEth * ethUsd)}` : ""}</span></div>
            <div className="k-stack" aria-hidden>{parts.map(([label, pct, c]) => <i key={label} style={{ width: `${pct}%`, background: c }} />)}</div>
            {parts.map(([label, pct, c]) => (
              <div className="k-flow-r" key={label}><i style={{ background: c }} /><span>{label}</span><small>{pct}%</small><em>{+((feeEth * pct) / 100).toFixed(5)} ETH</em></div>
            ))}
          </div>
        </aside>
      </div>
    </main>
  );
}
