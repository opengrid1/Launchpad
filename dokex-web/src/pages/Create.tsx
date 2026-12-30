import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { formatEther, parseEther } from "viem";
import { BRAND, RULES } from "../brand";
import { launch } from "../chain/actions";
import { reason } from "../chain/client";
import { SEED } from "../chain/config";
import { startTick } from "../chain/data";
import { useLive } from "../chain/hooks";
import { floorCap } from "../chain/math";
import { useRate } from "../chain/rate";
import { useWallet } from "../chain/wallet";
import { bnb, usd } from "../lib/format";
import { Image } from "../components/Icons";

export function Create() {
  const wallet = useWallet();
  const rate = useRate();
  const nav = useNavigate();
  const { data: tick } = useLive(startTick, [], 0);
  const [name, setName] = useState("");
  const [ticker, setTicker] = useState("");
  const [about, setAbout] = useState("");
  const [image, setImage] = useState("");
  const [first, setFirst] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState("");
  const [fail, setFail] = useState("");
  const [imgOk, setImgOk] = useState(false);

  const openingCap = tick === undefined ? 0 : floorCap(tick, 0);
  let firstBuy = 0n;
  try { firstBuy = first && Number(first) > 0 ? parseEther(first) : 0n; } catch { firstBuy = 0n; }
  // 3% of the supply at the opening price, before fees. The contract enforces the real limit.
  const capBnb = openingCap * (RULES.creatorFirstBuyCapPct / 100);
  const imageBad = image.trim() !== "" && !/^https:\/\/\S+$/.test(image.trim());
  const errors = {
    name: !name.trim() ? "Give the token a name." : "",
    ticker: !ticker.trim() ? "Give the token a ticker." : "",
    image: imageBad ? "Use a link that starts with https://" : "",
    first: capBnb > 0 && Number(first || 0) > capBnb * 1.05 ? `The first buy is limited to 3% of the supply, about ${bnb(capBnb)} ${BRAND.native}.` : "",
  };
  const bad = Object.values(errors).some(Boolean);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true); setFail("");
    if (bad) return;
    const account = wallet.address ?? (await wallet.connect());
    if (!account) return;
    setBusy("Waiting for your wallet…");
    try {
      const r = await launch(account, { name: name.trim(), symbol: ticker.trim(), description: about.trim(), image: image.trim() }, firstBuy);
      nav("/t/" + r.token);
    } catch (err) {
      setFail(reason(err));
    } finally {
      setBusy("");
    }
  };

  return (
    <main className="page create">
      <form className="create-card" onSubmit={submit} noValidate>
        <div className="create-left">
          <div className={"drop" + (image && imgOk ? " has" : "")}>
            {image && !imageBad && <img src={image.trim()} alt="Token picture preview" onLoad={() => setImgOk(true)} onError={() => setImgOk(false)} style={{ display: imgOk ? "block" : "none" }} referrerPolicy="no-referrer" />}
            {!(image && imgOk) && (
              <>
                <span className="drop-btn"><Image size={18} />Picture</span>
                <span className="drop-note">{image && !imageBad ? "That link did not load as a picture." : "Paste a link to a square picture on the right."}</span>
              </>
            )}
          </div>
          <dl className="kv plain">
            <div><dt>Supply</dt><dd>{RULES.supply.toLocaleString("en-US")}</dd></div>
            <div><dt>Opening market cap</dt><dd>{openingCap ? `${usd(openingCap, rate)} · ${bnb(openingCap)} ${BRAND.native}` : "…"}</dd></div>
            <div><dt>Trade fee</dt><dd>{RULES.feePct}%</dd></div>
            <div className="sum"><dt>You send</dt><dd>{bnb(Number(formatEther(SEED + firstBuy)))} {BRAND.native} + network fee</dd></div>
          </dl>
        </div>

        <div className="create-right">
          <div className="create-head"><h1>Launch a token</h1><span>{BRAND.chain}</span></div>

          <Field label="Name" count={`${name.length}/32`} error={tried ? errors.name : ""}>
            <input value={name} maxLength={32} placeholder="Violet Hour" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Ticker" count={`${ticker.length}/10`} error={tried ? errors.ticker : ""}>
            <div className="prefixed"><span>$</span><input value={ticker} maxLength={10} placeholder="VIOLET" onChange={(e) => setTicker(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /></div>
          </Field>
          <Field label="Description" count={`${about.length}/300`}>
            <textarea value={about} maxLength={300} rows={3} placeholder="Optional" onChange={(e) => setAbout(e.target.value)} />
          </Field>
          <Field label="Picture link" count="optional" error={errors.image}>
            <input value={image} maxLength={300} inputMode="url" placeholder="https://…" onChange={(e) => { setImage(e.target.value); setImgOk(false); }} />
          </Field>
          <Field label={`Your first buy, in ${BRAND.native}`} count={capBnb ? `up to about ${bnb(capBnb)}` : "optional"} error={errors.first}>
            <input inputMode="decimal" value={first} placeholder="Optional" onChange={(e) => setFirst(e.target.value.replace(/[^0-9.]/g, ""))} />
          </Field>

          <p className="hint">The name, ticker, description and picture link are written into the token and can never be changed. The wallet that launches is the creator for good and is the only one that can collect the creator's share of the fees.</p>
          {fail && <p className="tx-note bad" role="alert">{fail}</p>}
          <button className="btn accent wide" type="submit" disabled={!!busy}>{busy || (wallet.address ? "Launch token" : "Connect wallet to launch")}</button>
        </div>
      </form>
      <p className="create-note">
        Every token: <b>{RULES.supply.toLocaleString("en-US")}</b> supply, all of it in a Uniswap v4 pool · <b>{RULES.feePct}%</b> on every trade: {RULES.floorFeePct}% to the floor, {RULES.creatorFeePct}% to you, {RULES.platformFeePct}% to the platform · your first buy is limited to <b>{RULES.creatorFirstBuyCapPct}%</b> of the supply. The platform can withdraw a token's liquidity: see <Link to="/how#platform">what the platform can do</Link>. The contract has not been audited.
      </p>
    </main>
  );
}

function Field({ label, count, error, children }: { label: string; count?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className={"field" + (error ? " bad" : "")}>
      <div className="field-top"><span>{label}</span>{count && <span>{count}</span>}</div>
      {children}
      {error && <p className="err">{error}</p>}
    </label>
  );
}
