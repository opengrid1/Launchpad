import { Link } from "react-router-dom";
import { Drop, Fire, Globe, HandCoins, ImageSquare, Info, Ruler, ShieldCheck, TelegramLogo, Trash, User, XLogo, type Icon } from "@phosphor-icons/react";

import { PairPicker } from "../components/PairPicker";
import type { CoinFees } from "../lib/client";
import { DEPLOYED, env, FEES, INK, LAUNCH_HOLD, LIQUIDITY_LOCKED } from "../lib/env";
import { usd } from "../lib/format";
import { useLaunchForm, type Mech } from "../lib/launchForm";
import { WETH } from "../lib/stocks";
import { Cover } from "./Cover";
import { MechChips } from "./mech";

type ShareKey = "holders" | "creator" | "burn" | "lp";
const SHARE_UI: Record<ShareKey, { label: string; hint: (pair: string) => string; color: string; Icon: Icon }> = {
  holders: { label: "Holders", hint: (p) => `Sent to holders' wallets in ${p}`, color: "#34D399", Icon: HandCoins },
  creator: { label: "You, the creator", hint: () => "Yours to claim at any time", color: "#F472B6", Icon: User },
  burn: { label: "Buyback and burn", hint: () => "Buys the coin back and destroys it", color: "#FB923C", Icon: Fire },
  lp: { label: "Deeper liquidity", hint: () => "Added to the pool for good", color: "#60A5FA", Icon: Drop },
};
const KEYS: ShareKey[] = ["holders", "creator", "burn", "lp"];
const PLATFORM = "#52525B";
const v = (c: string, w?: number) => ({ ["--c" as string]: c, ...(w == null ? {} : { ["--v" as string]: `${w}%` }) });

/** Inkreum's launch page: the coin, what it is paired with, and what its fee does. */
export default function Launch() {
  const L = useLaunchForm();
  const { f, set, mech, setMech, SHARE, pairSym, symbol, splitOk, assigned, sample, ethUsd } = L;
  if (!DEPLOYED) return <main className="k-page k-narrow"><header className="k-phead"><h1>Not live yet</h1><p>The contracts are not on {env.chainName} yet. Launching opens as soon as they are.</p></header></main>;

  const fees: CoinFees = { taxPct: mech.tax, creatorPct: mech.creator, holderPct: mech.holders, burnPct: mech.burn, lpPct: mech.lp, platformPct: FEES.platformPct, maxTxPct: mech.maxTx, antiMev: mech.antiMev };
  const feeEth = sample * mech.tax / 100;
  const parts: [string, number, string][] = [...KEYS.map((k) => [SHARE_UI[k].label.replace("You, the creator", "You"), mech[k], SHARE_UI[k].color] as [string, number, string]), ["Platform", FEES.platformPct, PLATFORM]];
  const step = INK ? (L.onlyEth ? [1, 0, 2, 0, 3] : [1, 2, 3, 0, 4]) : L.onlyEth ? [1, 0, 2, 3, 4] : [1, 2, 3, 4, 5];

  return (
    <main className="k-page k-narrow k-launch">
      <header className="k-phead">
        <h1>Launch a coin</h1>
        <p>{INK ? "One transaction creates the coin and its pool. You pick the fee once; 80% of it is yours from the first trade." : "One transaction creates the coin and its pool. The fee and what it does are set here once, and nobody can change them afterwards."}</p>
      </header>

      <div className="k-lgrid">
        <form id="golive" className="k-lform" onSubmit={LAUNCH_HOLD ? (e) => e.preventDefault() : L.submit} noValidate>
          <section className="k-panel k-sec">
            <h2><span>{step[0]}</span>The coin</h2>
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
              <h2><span>{step[1]}</span>Paired with</h2>
              <p className="k-sec-p">The pool holds the coin on one side and this on the other. {INK ? "Fees are paid in it." : "Fees and holder rewards are paid in it."}</p>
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

          {INK && (
            <section className="k-panel k-sec">
              <h2><span>{step[2]}</span>The fee</h2>
              <p className="k-sec-p">Every buy and sell pays it. {SHARE}% of it is yours, the creator's, to claim any time; the platform keeps {FEES.platformPct}%.</p>
              <div className="k-feerow">
                <div><b>Trade fee</b><span>Charged on every buy and sell</span></div>
                <div className="k-seg">{[1, 3].map((n) => <button type="button" key={n} className={mech.tax === n ? "on" : ""} onClick={() => setMech({ ...mech, tax: n })}>{n}%</button>)}</div>
              </div>
            </section>
          )}

          {!INK && (<>
          <section className="k-panel k-sec">
            <h2><span>{step[2]}</span>The fee</h2>
            <p className="k-sec-p">Every buy and sell pays it. Start from a preset, then move the shares until they suit the coin.</p>
            <div className="k-presets">
              {L.PRESETS.map((x) => <button type="button" key={x.name} className={L.samePreset(x.m) ? "on" : ""} onClick={() => setMech(x.m)} title={x.say}>{x.name}</button>)}
            </div>

            <div className="k-feerow">
              <div><b>Trade fee</b><span>Charged on every buy and sell</span></div>
              <div className="k-seg">{[1, 2, 3].map((n) => <button type="button" key={n} className={mech.tax === n ? "on" : ""} onClick={() => setMech({ ...mech, tax: n })}>{n}%</button>)}</div>
            </div>

            <div className="k-stack" aria-hidden>{parts.filter(([, n]) => n > 0).map(([label, n, c]) => <i key={label} style={{ width: `${n}%`, background: c }} />)}</div>
            {KEYS.map((k) => { const u = SHARE_UI[k]; return (
              <div className={"k-share" + (mech[k] > 0 ? "" : " off")} key={k} style={v(u.color)}>
                <i><u.Icon weight="fill" /></i>
                <div><b>{u.label}</b><span>{u.hint(pairSym)}</span></div>
                <input type="range" className="k-range" min={0} max={SHARE} step={5} value={mech[k]} style={v(u.color, mech[k] / SHARE * 100)} onChange={(e) => setMech({ ...mech, [k]: Number(e.target.value) } as Mech)} aria-label={u.label} />
                <em>{mech[k]}%</em>
              </div>
            ); })}
            <div className="k-share fixed" style={v(PLATFORM)}>
              <i><Info weight="fill" /></i>
              <div><b>Platform</b><span>The same for every coin</span></div>
              <span />
              <em>{FEES.platformPct}%</em>
            </div>
            <p className={"k-note" + (splitOk ? "" : " bad")}>{splitOk ? "Shares are of the fee and add up to 100%." : assigned < SHARE ? `${SHARE - assigned}% of the fee is not assigned yet.` : `That is ${assigned - SHARE}% too much: the four shares must add up to ${SHARE}%.`}</p>
          </section>

          <section className="k-panel k-sec">
            <h2><span>{step[3]}</span>Protection</h2>
            <div className="k-opt" style={v("#A78BFA")}>
              <i><ShieldCheck weight="fill" /></i>
              <div><b>Anti-MEV</b><span>One wallet cannot buy and sell this coin in the same block. It stops simple sandwich bots; a bot using two wallets can still get around it.</span></div>
              <button type="button" className={"k-switch" + (mech.antiMev ? " on" : "")} role="switch" aria-checked={mech.antiMev} aria-label="Anti-MEV" onClick={() => setMech({ ...mech, antiMev: !mech.antiMev })}><b /></button>
            </div>
            <div className="k-opt col" style={v("#FACC15")}>
              <i><Ruler weight="fill" /></i>
              <div><b>Largest swap</b><span>Caps every buy and sell at a share of the supply. Bigger trades have to be split.</span></div>
              <div className="k-seg">{[0, 0.5, 1, 2, 2.5].map((n) => <button type="button" key={n} className={mech.maxTx === n ? "on" : ""} onClick={() => setMech({ ...mech, maxTx: n })}>{n === 0 ? "No cap" : `${n}%`}</button>)}</div>
            </div>
          </section>
          </>)}

          <section className="k-panel k-sec">
            <h2><span>{step[4]}</span>Your first buy <small>optional</small></h2>
            <p className="k-sec-p">{L.canDevBuy ? `Bought in the same transaction at the ${mech.tax}% fee, so you hold from the first block. Everyone can see it.` : "Not available for a pair without an ETH route."}</p>
            <label className="k-f amt"><input inputMode="decimal" value={f.devBuy} onChange={set("devBuy")} placeholder="0.0" disabled={!L.canDevBuy} aria-label="First buy in ETH" /><em>ETH</em>{L.dev && ethUsd > 0 && <small>{usd(Number(L.dev) * ethUsd)}</small>}</label>
          </section>

          <button className="k-btn p lg k-go" type="submit" disabled={LAUNCH_HOLD || L.busy || (L.isConnected && (!f.name.trim() || !splitOk))}>{LAUNCH_HOLD ? "Launches open soon" : L.cta}</button>
          <p className="k-fine">{LIQUIDITY_LOCKED ? "The whole supply goes into the pool at launch and the liquidity is locked for good. " : "Liquidity is held by the launchpad contract. It is not locked: the platform admin can remove it. "}<Link to="/docs">Read how it works</Link></p>
        </form>

        <aside className="k-lside">
          <div className="k-card k-prev">
            <div className="k-card-art">
              <Cover src={L.logo || undefined} name={f.name || "Your coin"} symbol={symbol} />
              <span className="k-fee">{mech.tax}% fee</span>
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
            <div className="k-flow-h"><h2>On a trade of</h2><div className="k-seg">{[0.1, 1, 5].map((n) => <button type="button" key={n} className={sample === n ? "on" : ""} onClick={() => L.setSample(n)}>{n} ETH</button>)}</div></div>
            <div className="k-flow-fee"><b>{+feeEth.toFixed(4)} ETH</b><span>{mech.tax}% fee{ethUsd > 0 ? ` · ${usd(feeEth * ethUsd)}` : ""}</span></div>
            <div className="k-stack" aria-hidden>{parts.filter(([, n]) => n > 0).map(([label, n, c]) => <i key={label} style={{ width: `${n}%`, background: c }} />)}</div>
            {parts.filter(([, n]) => n > 0).map(([label, n, c]) => (
              <div className="k-flow-r" key={label}><i style={{ background: c }} /><span>{label}</span><small>{n}%</small><em>{+(feeEth * n / 100).toFixed(5)} ETH</em></div>
            ))}
          </div>
        </aside>
      </div>
    </main>
  );
}
