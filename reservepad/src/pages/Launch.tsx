import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { isAddress, parseEther, type Address } from "viem";
import { useAccount } from "wagmi";
import { launch, launchWithFees, reason } from "../chain/actions";
import { ADDR } from "../chain/coin";
import { isPlain, PRESETS, SplitEditor, splitSay, toShares, type Row } from "../components/SplitEditor";
import { refreshList } from "../coins";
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
/** The picture is kept in the coin itself, on chain, so it is made small: a square of this many bytes at most. */
const PIC_BYTES = 12_000;

/** A square crop of a picture as a small webp (or jpeg), tried at smaller sizes until it fits. */
async function shrink(img: File): Promise<string> {
  const bmp = await createImageBitmap(img);
  const draw = (size: number, q: number) => {
    const c = document.createElement("canvas"); c.width = c.height = size;
    const side = Math.min(bmp.width, bmp.height);
    c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
    const w = c.toDataURL("image/webp", q);
    return w.startsWith("data:image/webp") ? w : c.toDataURL("image/jpeg", q);
  };
  for (const [size, q] of [[128, 0.7], [96, 0.62], [72, 0.6], [56, 0.5]] as const) { const out = draw(size, q); if (out.length <= PIC_BYTES) return out; }
  throw new Error("too large");
}

const link = (v: string) => { const s = v.trim(); return /^https:\/\/[^\s"'<>]{3,200}$/.test(s) ? s : ""; };

export function Launch() {
  const [f, setF] = useState({ symbol: "", name: "", about: "", x: "", site: "", tg: "" });
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState("");
  const navigate = useNavigate();
  // The creator's fee, divided. And the site or bot that sent the visitor here (?ref=0x…), if any.
  const [rows, setRows] = useState<Row[]>(PRESETS[0].rows);
  const [custom2, setCustom2] = useState(false);
  const [query] = useSearchParams();
  const ref = isAddress(query.get("ref") ?? "") ? (query.get("ref") as Address) : null;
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

  // The picture goes nowhere but into the coin: it is made small here and stored on chain with the coin's name.
  const take = useCallback((img: File | null | undefined) => {
    if (!img) return;
    if (!TYPES.includes(img.type)) return setPicError("That is not a png, jpg, gif or webp.");
    if (img.size > MAX_BYTES) return setPicError(`That picture is ${(img.size / 1048576).toFixed(1)} MB. The limit is 4 MB.`);
    setPicError("");
    shrink(img).then(setPic).catch(() => setPicError("That picture could not be read. Try a png or jpg."));
  }, []);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => { const img = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (img) { e.preventDefault(); take(img); } };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [take]);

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
  const firstBuy = !canBuy ? 0 : Number(custom) > 0 ? Number(custom) : first === "none" ? 0 : Number(first);
  const missing = !symbol ? "Give the coin a ticker" : !f.name.trim() ? "Give the coin a name" : !pair.ethRoute ? `${pair.ticker} pairs cannot be traded from this site yet` : !ok ? "Accept the terms to launch" : "";
  // A programmed fee goes through the fees contract; the plain case (all of it to the launcher, nobody to credit)
  // launches straight on the factory, as before. Stock pairs cannot have a programmed fee yet.
  const programmable = !!ADDR.fees && pair.kind === "native";
  const viaFees = programmable && (!isPlain(rows) || !!ref);
  const split = viaFees ? toShares(rows, address) : null;
  const submit = async () => {
    if (missing || busy || (viaFees && !split?.shares)) return;
    setFailed(""); setBusy("Confirm the launch in your wallet");
    try {
      const metadataURI = JSON.stringify({ description: f.about.trim(), image: pic, x: link(f.x), website: link(f.site), telegram: link(f.tg) });
      const p = { name: f.name.trim(), symbol, metadataURI, pair: (pair.kind === "native" ? "0x0000000000000000000000000000000000000000" : pair.address) as Address, taxBps: fee * 100 };
      const made = viaFees
        ? await launchWithFees(p, parseEther(firstBuy.toFixed(18)), split!.shares!, ref ?? "0x0000000000000000000000000000000000000000")
        : await launch(p, parseEther(firstBuy.toFixed(18)));
      setBusy("Launched. Opening the coin");
      await refreshList();
      navigate(`/c/${made.toLowerCase()}`);
    } catch (e) { setFailed(reason(e)); setBusy(""); }
  };

  return (
    <section className="page launch">
      <header>
        <h1 className="page-h">Launch a coin</h1>
        <p className="lede">A trade on your coin every second, paid by its own trade fees.</p>
      </header>

      <form className="launch-card" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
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
              <p>png, jpg, gif or webp, up to 4 MB. Choose, drop or paste. It is stored on chain with the coin, as a small square.</p>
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
          <p className="field-say">The wallet that launches the coin is its creator and gets {pct(S.creator, 0)} of its trade fees{isConnected && address ? `: ${short(address)}` : ""}. That cannot be changed later.</p>

          <div className="field"><span>Pair <em>ETH, or a tokenized stock in the list</em></span>
            <PairPicker value={pair} onChange={setPair} />
            <p className="field-say">{paysIn}</p>
          </div>
          <div className="field"><span>Trade fee <em>paid in {pair.ticker} on every buy and sell by people</em></span>
            <div className="opts" role="group" aria-label="Trade fee">
              {FEES.map((v) => <button type="button" key={v} className={v === fee ? "on" : ""} onClick={() => setFee(v)}>{v}%</button>)}
            </div>
          </div>
          {programmable && (
            <div className="field"><span>Your fee <em>the creator's {pct(S.creator, 0)} of every trade fee: keep it, burn it, or divide it</em></span>
              <div className="opts" role="group" aria-label="What happens to the creator fee">
                {PRESETS.map((x) => <button type="button" key={x.id} className={!custom2 && JSON.stringify(rows) === JSON.stringify(x.rows) ? "on" : ""} onClick={() => { setRows(x.rows); setCustom2(false); }}>{x.label}</button>)}
                <button type="button" className={custom2 ? "on" : ""} onClick={() => setCustom2(true)}>Custom</button>
              </div>
              {custom2
                ? <SplitEditor rows={rows} onChange={setRows} symbol={symbol} />
                : <p className="field-say">{PRESETS.find((x) => JSON.stringify(x.rows) === JSON.stringify(rows))?.say}</p>}
              {viaFees && split?.error && <p className="pic-error" role="alert">{split.error}</p>}
              {viaFees && <p className="field-say">A divided fee is held by the Inkbeat fees contract, which becomes the coin's creator of record. You own the fee: you can change the division later, or lock it for good.{ref ? ` This launch is credited to ${short(ref)}.` : ""}</p>}
            </div>
          )}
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
              {programmable && <div><dt>Your fee</dt><dd>{splitSay(rows, symbol || "TICKER")}</dd></div>}
            </dl>
          </div>
          <p className="note">One transaction on {CHAIN}: the coin, its pool and its reserve. A first buy is made in the same transaction.</p>
          <p className="note">The reserve is the coin's, not the creator's. It trades by the rules in the Disclosures.</p>
          <label className="check accept">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
            <span>I accept the <Link to="/terms">Terms</Link> and the <Link to="/disclosures">Disclosures</Link>. I am 18 or older and not in a <Link to="/terms#who">restricted place</Link>.</span>
          </label>
          {isConnected
            ? <button className="btn solid big" type="button" disabled={!!missing || !!busy || (viaFees && !split?.shares)} onClick={() => void submit()}>{busy || missing || `Launch $${symbol}${firstBuy > 0 ? ` and buy ${firstBuy} ETH` : ""}`}</button>
            : <button className="btn solid big" type="button" onClick={() => void openWalletModal()}>Connect wallet</button>}
          {failed && <p className="pic-error" role="alert">{failed}</p>}
          <p className="note faint">{isConnected ? `Connected as ${address ? short(address) : "your wallet"}. ` : ""}Launching costs gas only. The coin's name, picture and links are written on chain and cannot be changed. For 20 seconds after a launch the trade fee starts at 99% and falls to the coin's own; a first buy made here is not charged that.</p>
        </aside>
      </form>
    </section>
  );
}
