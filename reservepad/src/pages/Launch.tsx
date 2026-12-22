import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAccount } from "wagmi";
import { CHAIN } from "../brand";
import { pct } from "../format";
import { PairPicker } from "../components/PairPicker";
import { PairLogo } from "../components/logos";
import { ETH } from "../pairs";
import { RULES } from "../sim/engine";
import { openWalletModal, short } from "../wallet";

const FEES = [1, 2, 3];
const FIRST = ["none", "0.01", "0.05", "0.1"];
const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MAX_BYTES = 4 * 1024 * 1024;

export function Launch() {
  const [f, setF] = useState({ symbol: "", name: "", about: "", x: "", site: "", tg: "", creator: "" });
  const [fee, setFee] = useState(2);
  const [pair, setPair] = useState(ETH);
  const [first, setFirst] = useState("none");
  const [custom, setCustom] = useState("");
  const [ok, setOk] = useState(false);
  const [pic, setPic] = useState("");
  const [picError, setPicError] = useState("");
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const { address, isConnected } = useAccount();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  // The picture never leaves the page: it is shown from the browser's own memory.
  const take = useCallback((img: File | null | undefined) => {
    if (!img) return;
    if (!TYPES.includes(img.type)) return setPicError("That is not a png, jpg, gif or webp.");
    if (img.size > MAX_BYTES) return setPicError(`That picture is ${(img.size / 1048576).toFixed(1)} MB. The limit is 4 MB.`);
    setPicError("");
    setPic((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(img); });
  }, []);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => { const img = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (img) { e.preventDefault(); take(img); } };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [take]);
  useEffect(() => () => { if (pic) URL.revokeObjectURL(pic); }, [pic]);

  const symbol = f.symbol.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10);
  // A first buy is paid in ETH. A stock that ETH cannot be swapped into on chain cannot take one.
  const canBuy = pair.ethRoute;
  const buy = !canBuy ? "none" : Number(custom) > 0 ? `${custom.trim()} ETH` : first === "none" ? "none" : `${first} ETH`;
  const paysIn = pair.kind === "native"
    ? "Buyers pay ETH. The fee and the reserve are in ETH."
    : pair.ethRoute
      ? `Buyers pay ETH, which is swapped into ${pair.ticker} on the way. The fee and the reserve are in ${pair.ticker}.`
      : `Buyers must already hold ${pair.ticker}: ETH cannot be swapped into it on Ink yet. The fee and the reserve are in ${pair.ticker}.`;
  const S = RULES.split;

  return (
    <section className="page launch">
      <header>
        <h1 className="page-h">Launch a coin</h1>
        <p className="lede">A trade on your coin every second, paid by its own trade fees.</p>
      </header>

      <form className="launch-card" onSubmit={(e) => e.preventDefault()} noValidate>
        <div className="launch-form">
          <div className="launch-title"><h2>Launch on {CHAIN}</h2><p>Connect a wallet and sign.</p></div>

          <div className="pic-row">
            <label className={`pic${over ? " over" : ""}${pic ? " has" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}>
              {pic ? <img src={pic} alt="The coin's picture" /> : <span aria-hidden="true">+</span>}
              <input ref={file} type="file" accept={TYPES.join(",")} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} aria-label="Choose the coin's picture" />
            </label>
            <div className="pic-say">
              <b>Image</b>
              <p>png, jpg, gif or webp, up to 4 MB. Choose, drop or paste.</p>
              {picError && <p className="pic-error" role="alert">{picError}</p>}
              {pic && <button type="button" className="txt" onClick={() => { setPic(""); setPicError(""); }}>Remove</button>}
            </div>
          </div>

          <div className="row2">
            <label className="field"><span>Ticker</span><input className="upper" value={f.symbol} onChange={set("symbol")} placeholder="TICKER" maxLength={10} autoCapitalize="characters" /></label>
            <label className="field"><span>Name</span><input value={f.name} onChange={set("name")} placeholder="Coin name" maxLength={24} /></label>
          </div>
          <label className="field"><span>Description <em>optional</em></span><textarea value={f.about} onChange={set("about")} rows={2} maxLength={500} /></label>
          <div className="row3">
            <label className="field"><span>X <em>optional</em></span><input value={f.x} onChange={set("x")} placeholder="https://x.com/…" maxLength={200} inputMode="url" /></label>
            <label className="field"><span>Website <em>optional</em></span><input value={f.site} onChange={set("site")} placeholder="https://…" maxLength={200} inputMode="url" /></label>
            <label className="field"><span>Telegram <em>optional</em></span><input value={f.tg} onChange={set("tg")} placeholder="https://t.me/…" maxLength={200} inputMode="url" /></label>
          </div>
          <label className="field"><span>Creator address <em>optional · gets {pct(S.creator, 0)} of the trade fees</em></span><input className="mono" value={f.creator} onChange={set("creator")} placeholder={isConnected && address ? short(address) : "Your connected wallet"} maxLength={42} /></label>

          <div className="field"><span>Pair <em>ETH, or a tokenized stock in the list</em></span>
            <PairPicker value={pair} onChange={setPair} />
            <p className="field-say">{paysIn}</p>
          </div>
          <div className="field"><span>Trade fee <em>paid in {pair.ticker} on every buy and sell by people</em></span>
            <div className="opts" role="group" aria-label="Trade fee">
              {FEES.map((v) => <button type="button" key={v} className={v === fee ? "on" : ""} onClick={() => setFee(v)}>{v}%</button>)}
            </div>
          </div>
          <div className="field"><span>First buy</span>
            <div className="opts" role="group" aria-label="First buy">
              {FIRST.map((v) => <button type="button" key={v} disabled={!canBuy && v !== "none"} className={(canBuy ? !custom && v === first : v === "none") ? "on" : ""} onClick={() => { setFirst(v); setCustom(""); }}>{v === "none" ? v : `${v} ETH`}</button>)}
              <input value={canBuy ? custom : ""} disabled={!canBuy} onChange={(e) => setCustom(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="custom" inputMode="decimal" aria-label="A first buy of your own size, in ETH" />
            </div>
          </div>
        </div>

        <aside className="launch-side">
          <div className="preview">
            <div className="preview-h">
              <span className="preview-pic">{pic ? <img src={pic} alt="" /> : <i aria-hidden="true">{(symbol || "T")[0]}</i>}</span>
              <span className="preview-id"><b>{f.name.trim() || "Coin name"}</b><small>${symbol || "TICKER"}</small></span>
              <span className="preview-pair"><PairLogo pair={pair} size={16} />{symbol || "TICKER"}/{pair.ticker}</span>
            </div>
            <div className="split" aria-hidden="true">
              <span className="s-reserve" style={{ flexGrow: S.reserve }} />
              <span className="s-platform" style={{ flexGrow: S.platform }} />
              <span className="s-creator" style={{ flexGrow: S.creator }} />
            </div>
            <p className="split-say"><span>{pct(S.reserve, 0)} this coin's reserve</span><span className="k-burn">{pct(S.platform, 0)} platform</span><span>{pct(S.creator, 0)} you</span></p>
            <dl className="facts">
              <div><dt>Trade fee</dt><dd>{fee}%</dd></div>
              <div><dt>First buy</dt><dd>{buy}</dd></div>
            </dl>
          </div>
          <p className="note">One transaction on {CHAIN}: the coin, its pool and its reserve. A first buy is made in the same transaction.</p>
          <p className="note">The reserve is the coin's, not the creator's. It trades by the rules in the Disclosures.</p>
          <label className="check accept">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
            <span>I accept the <Link to="/terms">Terms</Link> and the <Link to="/disclosures">Disclosures</Link>. I am 18 or older and not in a <Link to="/terms#who">restricted place</Link>.</span>
          </label>
          {isConnected
            ? <button className="btn solid big" type="submit" disabled>Launch {symbol ? `$${symbol}` : "the coin"} · not open yet</button>
            : <button className="btn solid big" type="button" disabled={!ok} onClick={() => void openWalletModal()}>Connect wallet</button>}
          <p className="note faint">{isConnected ? `Connected as ${address ? short(address) : "your wallet"}. ` : ""}Launching from this site opens when it is connected to the contracts. Nothing on this form is sent or saved, and your wallet is not asked to sign anything.</p>
        </aside>
      </form>
    </section>
  );
}
