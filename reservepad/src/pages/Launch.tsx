import { useState } from "react";
import { Link } from "react-router-dom";
import { CHAIN } from "../brand";
import { pct } from "../format";
import { RULES } from "../sim/engine";

const FEES = [1, 2, 3];
const FIRST = [0, 0.01, 0.05, 0.1];

export function Launch() {
  const [f, setF] = useState({ symbol: "", name: "", about: "", x: "", site: "", tg: "", creator: "" });
  const [fee, setFee] = useState(2);
  const [first, setFirst] = useState(0);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const symbol = (f.symbol || f.name).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10) || "COIN";
  const S = RULES.split;
  // A 100 dollar trade, to the cent.
  const per = (share: number) => `$${(fee * share).toFixed(2)}`;

  return (
    <section className="page narrow">
      <header>
        <h1 className="page-h">Launch a coin</h1>
        <p className="lede">A trade on your coin every second while people trade it, paid by its own fees. One transaction on {CHAIN}: the coin, its pool and its reserve.</p>
      </header>

      <form className="form" onSubmit={(e) => e.preventDefault()} noValidate>
        <fieldset>
          <legend>The coin</legend>
          <div className="row2">
            <label className="field"><span>Ticker</span><input value={f.symbol} onChange={set("symbol")} placeholder="BOAT" maxLength={10} /></label>
            <label className="field"><span>Name</span><input value={f.name} onChange={set("name")} placeholder="Paper Boat" maxLength={32} /></label>
          </div>
          <label className="field"><span>Description <em>optional</em></span><textarea value={f.about} onChange={set("about")} rows={2} maxLength={200} /></label>
          <div className="row2">
            <label className="field"><span>X <em>optional</em></span><input value={f.x} onChange={set("x")} placeholder="@handle" /></label>
            <label className="field"><span>Website <em>optional</em></span><input value={f.site} onChange={set("site")} placeholder="https://" inputMode="url" /></label>
          </div>
          <div className="row2">
            <label className="field"><span>Telegram <em>optional</em></span><input value={f.tg} onChange={set("tg")} placeholder="@group" /></label>
            <label className="field"><span>Creator address <em>optional</em></span><input value={f.creator} onChange={set("creator")} placeholder="0x… gets the creator's share" /></label>
          </div>
        </fieldset>

        <fieldset>
          <legend>The fee</legend>
          <div className="choice">
            <div><b>Trade fee</b><p>Paid in ETH on every buy and sell by people. The reserve's own trades pay none.</p></div>
            <div className="seg wide" role="group" aria-label="Trade fee">
              {FEES.map((v) => <button type="button" key={v} className={v === fee ? "on" : ""} onClick={() => setFee(v)}>{v}%</button>)}
            </div>
          </div>
          <div className="choice col">
            <div><b>Where it goes</b><p>The same for every coin, and fixed for good at launch.</p></div>
            <div className="split" aria-hidden="true">
              <span className="s-reserve" style={{ flexGrow: S.reserve }}>{pct(S.reserve, 0)}</span>
              <span className="s-platform" style={{ flexGrow: S.platform }}>{pct(S.platform, 0)}</span>
              <span className="s-creator" style={{ flexGrow: S.creator }}>{pct(S.creator, 0)}</span>
            </div>
            <dl className="facts">
              <div><dt><i className="d-reserve" />The coin's reserve</dt><dd>{pct(S.reserve, 0)} · {per(S.reserve)} of a $100 trade</dd></div>
              <div><dt><i className="d-burn" />of which, to burn</dt><dd>{pct(RULES.burnShare, 0)} of it · {per(S.reserve * RULES.burnShare)}</dd></div>
              <div><dt><i className="d-platform" />Platform</dt><dd>{pct(S.platform, 0)} · {per(S.platform)}</dd></div>
              <div><dt><i className="d-creator" />Creator</dt><dd>{pct(S.creator, 0)} · {per(S.creator)}</dd></div>
            </dl>
          </div>
        </fieldset>

        <fieldset>
          <legend>First buy</legend>
          <div className="choice">
            <div><b>Buy in the launch transaction</b><p>Yours from the first block. Everyone can see it.</p></div>
            <div className="seg wide" role="group" aria-label="First buy">
              {FIRST.map((v) => <button type="button" key={v} className={v === first ? "on" : ""} onClick={() => setFirst(v)}>{v ? `${v} ETH` : "none"}</button>)}
            </div>
          </div>
        </fieldset>

        <button className="btn solid big" type="submit" disabled>Launch {symbol} · not open yet</button>
        <p className="fine">Launching opens when the contracts are deployed. Nothing is sent and no wallet is asked for. Launching will mean accepting the <Link to="/terms">Terms</Link> and the <Link to="/disclosures">Disclosures</Link>.</p>
      </form>
    </section>
  );
}
