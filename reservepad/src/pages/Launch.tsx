import { useState } from "react";
import { Link } from "react-router-dom";
import { CHAIN } from "../brand";
import { pct } from "../format";
import { RULES } from "../sim/engine";

/** The platform's share of every coin's fee. The creator divides the rest between the reserve and themselves. */
const PLATFORM = 20;
const FEES = [1, 2, 3];

export function Launch() {
  const [f, setF] = useState({ name: "", symbol: "", about: "", site: "", x: "" });
  const [fee, setFee] = useState(2);
  const [reserve, setReserve] = useState(60);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const symbol = (f.symbol || f.name).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10) || "COIN";
  const creator = 100 - PLATFORM - reserve;
  // A 100 dollar trade, to the cent.
  const per = (share: number) => `$${((fee * share) / 100).toFixed(2)}`;

  return (
    <section className="page narrow">
      <header className="page-top">
        <h1 className="page-h">Launch a coin</h1>
        <p className="lede">One transaction on {CHAIN}: the coin, its pool and its reserve. Launching opens when the contracts are deployed; until then this form shows what you will choose.</p>
      </header>

      <form className="form" onSubmit={(e) => e.preventDefault()} noValidate>
        <fieldset className="panel">
          <legend>The coin</legend>
          <div className="row2">
            <label className="field"><span>Name</span><input value={f.name} onChange={set("name")} placeholder="Paper Boat" maxLength={32} /></label>
            <label className="field"><span>Ticker</span><input value={f.symbol} onChange={set("symbol")} placeholder="BOAT" maxLength={10} /></label>
          </div>
          <label className="field"><span>Description <em>optional</em></span><textarea value={f.about} onChange={set("about")} rows={2} maxLength={200} /></label>
          <div className="row2">
            <label className="field"><span>Website <em>optional</em></span><input value={f.site} onChange={set("site")} placeholder="https://" inputMode="url" /></label>
            <label className="field"><span>X <em>optional</em></span><input value={f.x} onChange={set("x")} placeholder="@handle" /></label>
          </div>
        </fieldset>

        <fieldset className="panel">
          <legend>The fee</legend>
          <div className="choice">
            <div><b>Trade fee</b><p>Paid in ETH on every buy and sell by people. The reserve's own trades pay none.</p></div>
            <div className="seg" role="group" aria-label="Trade fee">
              {FEES.map((v) => <button type="button" key={v} className={v === fee ? "on" : ""} onClick={() => setFee(v)}>{v}%</button>)}
            </div>
          </div>
          <div className="choice col">
            <div><b>Reserve or you</b><p>The platform keeps {PLATFORM}% of the fee. You divide the rest between the coin's reserve and yourself. It cannot be changed after launch.</p></div>
            <input type="range" min={40} max={80} step={5} value={reserve} onChange={(e) => setReserve(Number(e.target.value))} aria-label="Share of the fee that goes to the reserve" />
            <div className="split" aria-hidden="true">
              <span className="s-reserve" style={{ flexGrow: reserve }}>{reserve}%</span>
              {creator > 0 && <span className="s-creator" style={{ flexGrow: creator }}>{creator}%</span>}
              <span className="s-platform" style={{ flexGrow: PLATFORM }}>{PLATFORM}%</span>
            </div>
            <dl className="facts">
              <div><dt><i className="dot d-catch" />Reserve</dt><dd>{reserve}% · {per(reserve)} of a $100 trade</dd></div>
              <div><dt><i className="dot d-burn" />of which, to burn</dt><dd>{pct(RULES.burnShare, 0)} of it · {per(reserve * RULES.burnShare)}</dd></div>
              <div><dt><i className="dot d-creator" />You</dt><dd>{creator}% · {per(creator)}</dd></div>
              <div><dt><i className="dot d-platform" />Platform</dt><dd>{PLATFORM}% · {per(PLATFORM)}</dd></div>
            </dl>
          </div>
        </fieldset>

        <button className="btn solid big" type="submit" disabled>Launch {symbol} · not open yet</button>
        <p className="fine">Nothing is sent and no wallet is asked for. <Link to="/how">Read how the reserve works</Link></p>
      </form>
    </section>
  );
}
