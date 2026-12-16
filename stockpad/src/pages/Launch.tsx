import { Art } from "../components/Art";
import { PairPicker } from "../components/PairPicker";
import { PAD2 } from "../lib/contracts";
import { AUTO_SEND, DEPLOYED, env, FEES, NEXT } from "../lib/env";
import { usd } from "../lib/format";
import { useLaunchForm } from "../lib/launchForm";
import { WETH } from "../lib/stocks";

export default function Launch() {
  const { f, setF, set, logo, setLogo, onFile, fileRef, busy, mech, setMech, PRESETS, SHARE, SHARES, samePreset, assigned, splitOk, sample, setSample,
    symbol, pairs, pair, pairSym, isEth, canDevBuy, dev, submit, onlyEth, cta, ethUsd, setPairAddr } = useLaunchForm();
  if (!DEPLOYED) return <main className="page"><section className="hero"><h1>Not live <em>yet</em>.</h1><p className="sub">The factory is not on {env.chainName} yet.</p></section></main>;

  return (
    <main className="page">
      <section className="hero" style={{ paddingTop: 10 }}>
        {onlyEth ? <h1>Launch a coin on <em>{env.chainName}</em>.</h1> : <h1>Launch a coin paired with a <em>stock</em>.</h1>}
      </section>

      <div className="launch">
        <form className="panel form" id="golive" onSubmit={submit}>
          <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const file = e.dataTransfer.files?.[0]; if (file) onFile(file); }}>
            {logo ? <img src={logo} alt="" /> : <div className="ph">+</div>}
            <div><div className="t">{logo ? "Artwork ready" : "Add artwork"}</div><div className="field"><div className="help">Square PNG or JPG. Stored on-chain, kept small.{logo && <> · <a href="#" onClick={(e) => { e.preventDefault(); setLogo(""); }}>Remove</a></>}</div></div></div>
            <input ref={fileRef} type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) onFile(file); }} />
          </label>
          <div className="split2">
            <div className="field"><label>Name</label><input value={f.name} onChange={set("name")} placeholder="Moon Cat" maxLength={40} required /></div>
            <div className="field"><label>Ticker</label><input value={f.symbol} onChange={set("symbol")} placeholder={symbol} maxLength={10} style={{ textTransform: "uppercase" }} /><div className="help">Up to 10 characters. Blank derives from the name.</div></div>
          </div>
          <div className="field"><label>Description</label><textarea value={f.description} onChange={set("description")} placeholder="What is this coin about?" maxLength={400} /></div>
          <div className="split2">
            <div className="field"><label>Website</label><input value={f.website} onChange={set("website")} placeholder="example.com" /></div>
            <div className="field"><label>X</label><input value={f.twitter} onChange={set("twitter")} placeholder="@handle" /></div>
          </div>
          <div className="field"><label>Telegram</label><input value={f.telegram} onChange={set("telegram")} placeholder="@group" /></div>
          {!onlyEth && <div className="field">
            <label>Pair: ETH or {Math.max(0, pairs.length - 1)} stocks</label>
            <PairPicker
              pairs={pairs}
              value={pair?.address ?? WETH}
              onChange={(a) => { setPairAddr(a); setF({ ...f, devBuy: "" }); }}
              note={isEth
                ? "The pool holds ETH on the other side. Buyers pay ETH, your fees come in ETH."
                : pair!.ethRoute
                  ? `The pool holds ${pairSym}. Buyers still pay plain ETH; the router swaps through ${pairSym}'s pool. Your fees arrive in ${pairSym}, claimable as ETH.`
                  : `${pairSym} has no on-chain pool right now: buyers must already hold ${pairSym}, and no ETH first buy is possible. Pick a stock marked "tradeable in ETH" for the easiest launch.`}
            />
          </div>}
          {PAD2 && (
            <div className="field mech">
              <label>Start from a preset</label>
              <div className="mech-cards">
                {PRESETS.map((x) => (
                  <button type="button" key={x.name} className={samePreset(x.m) ? "on" : ""} onClick={() => setMech(x.m)}>
                    <b>{x.name}</b><span>{x.say}</span><em>{x.m.tax}% fee</em>
                  </button>
                ))}
              </div>
              <label style={{ marginTop: 20 }}>Trade fee</label>
              <div className="mech-fee">{[1, 2, 3].map((n) => <button type="button" key={n} className={mech.tax === n ? "on" : ""} onClick={() => setMech({ ...mech, tax: n })}>{n}%</button>)}</div>
              <label style={{ marginTop: 20 }}>Where the fee goes</label>
              {SHARES.map(([k, label, hint]) => (
                <div className="mech-row" key={k}>
                  <div><b>{label}</b><span>{k === "holders" ? `${hint} in ${pairSym}` : hint}</span></div>
                  <input type="range" min={0} max={SHARE} step={5} value={mech[k]} onChange={(e) => setMech({ ...mech, [k]: Number(e.target.value) })} aria-label={label} />
                  <em>{mech[k]}%</em>
                </div>
              ))}
              <div className="mech-row fixed"><div><b>Platform</b><span>the same for every coin</span></div><span /><em>{FEES.platformPct}%</em></div>
              <div className={"help" + (splitOk ? "" : " down")}>{splitOk ? "These shares are of the fee, and add up to 100% with the platform's." : assigned < SHARE ? `${SHARE - assigned}% of the fee is not assigned yet.` : `That is ${assigned - SHARE}% too much: the four shares must add up to ${SHARE}%.`}</div>
              <label style={{ marginTop: 20 }}>Protection</label>
              <div className="mech-opt">
                <button type="button" className={"mech-switch" + (mech.antiMev ? " on" : "")} role="switch" aria-checked={mech.antiMev} onClick={() => setMech({ ...mech, antiMev: !mech.antiMev })}><i /></button>
                <div><b>Anti-MEV</b><span>One wallet cannot buy and sell this coin in the same block. It stops simple sandwich bots; a bot that uses two wallets can still get around it.</span></div>
              </div>
              <div className="mech-opt col">
                <div><b>Largest swap</b><span>Caps every buy and sell at a share of the supply. Bigger trades have to be split.</span></div>
                <div className="mech-fee">{[0, 0.5, 1, 2, 2.5].map((n) => <button type="button" key={n} className={mech.maxTx === n ? "on" : ""} onClick={() => setMech({ ...mech, maxTx: n })}>{n === 0 ? "No cap" : `${n}%`}</button>)}</div>
              </div>
              <div className="help">Everything above is fixed once the coin is launched. Nobody can change it later, including you.</div>
            </div>
          )}
          <div className="field">
            <label>First buy in ETH (optional)</label>
            <input inputMode="decimal" value={f.devBuy} onChange={set("devBuy")} placeholder="0" disabled={!canDevBuy} />
            <div className="help">{canDevBuy ? `Spent in the same transaction at the base ${PAD2 ? mech.tax : FEES.taxPct}% fee, so you hold from block one. Everyone can see it.` : "Not available for a pair without an ETH route."}{dev && ethUsd > 0 && <> · about {usd(Number(dev) * ethUsd)}</>}</div>
          </div>
          <button className="big ink" type="submit" disabled={busy || !f.name.trim() || !splitOk}>{cta}</button>
        </form>

        <aside className="preview">
          <div className="tile">
            <div className="tile-top">
              <Art src={logo} name={f.name || "Your coin"} className="tile-art" />
              <span className={"stamp " + (isEth ? "eth" : "stock")}><i />{pairSym}</span>
            </div>
            <div className="tile-name"><b>{f.name || "Your coin"}</b><span>{symbol}</span></div>
            <div className="tile-cap">
              <div><span className="k">Market cap</span><span className="v">$3.0K</span></div>
              <span className="chg">new</span>
            </div>
            <dl className="kv">
              <dt>Supply</dt><dd>1,000,000,000</dd>
              <dt>Pair</dt><dd>{pairSym}</dd>
              {PAD2 ? <>
                <dt>Trade fee</dt><dd>{mech.tax}%</dd>
                {mech.antiMev && <><dt>Anti-MEV</dt><dd>On</dd></>}
                {mech.maxTx > 0 && <><dt>Largest swap</dt><dd>{mech.maxTx}% of supply</dd></>}
              </> : <>
                <dt>Trade fee</dt><dd>{FEES.taxPct}%</dd>
                {FEES.creatorPct > 0 && <><dt>Your share</dt><dd>{FEES.creatorPct}%, forever</dd></>}
                <dt>Holders' share</dt><dd>{FEES.holderPct}%, {AUTO_SEND ? "sent to their wallets" : "per trade"}</dd>
              </>}
              <dt>Liquidity</dt><dd>{PAD2 ? "Held by the launchpad; the admin can remove it" : NEXT ? "Held by the launchpad" : "Locked in the pool"}</dd>
            </dl>
          </div>
          {PAD2 && (
            <div className="tile mech-sum">
              <div className="mech-sum-h"><span>On a trade of</span><div className="mech-fee sm">{[0.1, 1, 5].map((n) => <button type="button" key={n} className={sample === n ? "on" : ""} onClick={() => setSample(n)}>{n} ETH</button>)}</div></div>
              <p>the {mech.tax}% fee is <b>{+(sample * mech.tax / 100).toFixed(4)} ETH</b>{ethUsd > 0 ? ` (${usd(sample * mech.tax / 100 * ethUsd)})` : ""} and goes to</p>
              {([["Holders", mech.holders], ["You", mech.creator], ["Burn", mech.burn], ["Liquidity", mech.lp], ["Platform", FEES.platformPct]] as const).filter(([, v]) => v > 0).map(([label, v]) => (
                <div className="mech-bar" key={label}><span>{label}</span><i><u style={{ width: `${v}%` }} /></i><em>{+(sample * mech.tax / 100 * v / 100).toFixed(5)} ETH</em></div>
              ))}
            </div>
          )}
        </aside>
      </div>
      <div className="mobilebar"><button className="big ink" type="submit" form="golive" disabled={busy || !f.name.trim() || !splitOk}>{cta}</button></div>
    </main>
  );
}
