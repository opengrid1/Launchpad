import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { parseEther, type Address } from "viem";
import { useAccount } from "wagmi";

import { Art } from "../components/Art";
import { PairPicker } from "../components/PairPicker";
import { client } from "../lib/client";
import { PAD2 } from "../lib/contracts";
import { AUTO_SEND, DEPLOYED, env, FEES, NEXT } from "../lib/env";
import { usd } from "../lib/format";
import { friendlyError, runTx, setToast, useEthUsd, useQuotes } from "../lib/hooks";
import { WETH } from "../lib/stocks";
import { ensureWallet, openWalletModal } from "../lib/wallet";

export default function Launch() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { isConnected, address: me } = useAccount();
  const { data: ethUsd = 0 } = useEthUsd();
  const { data: quotes } = useQuotes();
  const [pairAddr, setPairAddr] = useState<Address>(WETH);
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ name: "", symbol: "", description: "", website: "", twitter: "", telegram: "", devBuy: "" });
  const [logo, setLogo] = useState("");
  const [busy, setBusy] = useState(false);
  // Second contract set: the creator picks the trade fee and divides what is left after the platform's share.
  const SHARE = 100 - FEES.platformPct;
  const [tax, setTax] = useState(2);
  const [split, setSplit] = useState({ creator: 30, holders: 30, burn: SHARE - 60 });
  const assigned = split.creator + split.holders + split.burn;
  const splitOk = !PAD2 || assigned === SHARE;
  /** Move one share; the others keep their values, so the total shows what is left to assign. */
  const setShare = (k: keyof typeof split) => (e: React.ChangeEvent<HTMLInputElement>) => setSplit({ ...split, [k]: Number(e.target.value) });
  const PRESETS: [string, typeof split][] = [
    ["Balanced", { creator: 30, holders: 30, burn: SHARE - 60 }],
    ["Holders first", { creator: 10, holders: SHARE - 10, burn: 0 }],
    ["Burn heavy", { creator: 10, holders: 0, burn: SHARE - 10 }],
    ["Creator", { creator: SHARE, holders: 0, burn: 0 }],
  ];
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const render = (bmp: ImageBitmap, size: number, q: number) => {
    const c = document.createElement("canvas"); c.width = size; c.height = size;
    const ctx = c.getContext("2d")!; const side = Math.min(bmp.width, bmp.height);
    ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
    const w = c.toDataURL("image/webp", q); return w.startsWith("data:image/webp") ? w : c.toDataURL("image/jpeg", q);
  };
  const onFile = async (file: File) => {
    try {
      const bmp = await createImageBitmap(file);
      let out = render(bmp, 128, 0.7);
      if (out.length > 12_000) out = render(bmp, 96, 0.62);
      if (out.length > 12_000) out = render(bmp, 72, 0.6);
      setLogo(out);
    } catch { setToast({ kind: "err", text: "Could not read that image. Try a PNG or JPG." }); }
  };

  const symbol = (f.symbol || f.name).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10) || "COIN";
  const pairs = (quotes ?? []).filter((q) => q.approved);
  const pair = pairs.find((q) => q.address.toLowerCase() === pairAddr.toLowerCase()) ?? pairs.find((q) => q.isNative);
  const pairSym = pair?.symbol ?? "ETH";
  const isEth = !pair || pair.isNative;
  const canDevBuy = !pair || pair.ethRoute;
  const dev = Number(f.devBuy) > 0 ? f.devBuy.trim() : "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConnected) return openWalletModal();
    if (!pair) return;
    setBusy(true);
    try {
      await ensureWallet();
      const meta: Record<string, string> = { description: f.description.trim() };
      if (f.website.trim()) meta.website = /^https?:/i.test(f.website.trim()) ? f.website.trim() : `https://${f.website.trim()}`;
      if (f.twitter.trim()) meta.twitter = /^https?:/i.test(f.twitter.trim()) ? f.twitter.trim() : `https://x.com/${f.twitter.trim().replace(/^@/, "")}`;
      if (f.telegram.trim()) meta.telegram = /^https?:/i.test(f.telegram.trim()) ? f.telegram.trim() : `https://t.me/${f.telegram.trim().replace(/^@/, "")}`;
      if (logo) meta.logo = logo;
      const devWei = dev ? parseEther(dev as `${number}`) : 0n;
      const p = { name: f.name.trim(), symbol, metadataURI: JSON.stringify(meta), pair: pair.address, devBuyWei: devWei, fees: PAD2 ? { taxBps: tax * 100, creatorBps: split.creator * 100, holderBps: split.holders * 100, burnBps: split.burn * 100 } : undefined };
      try { await client.estimateLaunch(p, me!); } catch (err) { setToast({ kind: "err", text: friendlyError(err) }); return; }
      let created: `0x${string}` | null = null;
      const ok = await runTx(`Launch ${symbol}`, () => client.createToken(p), async () => {
        const list = await client.getTokens({ limit: 5 });
        created = (list.find((t) => t.creator.toLowerCase() === me!.toLowerCase() && t.symbol === symbol)?.address ?? list[0]?.address ?? null) as `0x${string}` | null;
        await qc.invalidateQueries({ queryKey: ["tokens"] });
      });
      if (ok && created) nav(`/t/${created}`);
    } finally { setBusy(false); }
  };

  /** A chain with no stock to pair with: the coin pairs with ETH and the picker is left out. */
  const onlyEth = pairs.filter((p) => p.approved).length <= 1;
  const cta = !isConnected ? "Connect wallet" : busy ? "Launching…" : `Launch ${symbol}`;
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
                : pair.ethRoute
                  ? `The pool holds ${pairSym}. Buyers still pay plain ETH; the router swaps through ${pairSym}'s pool. Your fees arrive in ${pairSym}, claimable as ETH.`
                  : `${pairSym} has no on-chain pool right now: buyers must already hold ${pairSym}, and no ETH first buy is possible. Pick a stock marked "tradeable in ETH" for the easiest launch.`}
            />
          </div>}
          {PAD2 && (
            <div className="field mech">
              <label>Trade fee</label>
              <div className="mech-fee">{[1, 2, 3].map((n) => <button type="button" key={n} className={tax === n ? "on" : ""} onClick={() => setTax(n)}>{n}%</button>)}</div>
              <label style={{ marginTop: 18 }}>Where the fee goes</label>
              <div className="mech-presets">{PRESETS.map(([label, v]) => <button type="button" key={label} className={v.creator === split.creator && v.holders === split.holders && v.burn === split.burn ? "on" : ""} onClick={() => setSplit(v)}>{label}</button>)}</div>
              {([["holders", "Holders", `sent automatically in ${pairSym}`], ["creator", "You, the creator", "claim any time"], ["burn", "Buyback and burn", `buys ${symbol} back and destroys it`]] as const).map(([k, label, hint]) => (
                <div className="mech-row" key={k}>
                  <div><b>{label}</b><span>{hint}</span></div>
                  <input type="range" min={0} max={SHARE} step={5} value={split[k]} onChange={setShare(k)} aria-label={label} />
                  <em>{split[k]}%</em>
                </div>
              ))}
              <div className="mech-row fixed"><div><b>Platform</b><span>the same for every coin</span></div><span /><em>{FEES.platformPct}%</em></div>
              <div className={"help" + (splitOk ? "" : " down")}>{splitOk ? "Fixed once the coin is launched. Nobody can change it later, including you." : assigned < SHARE ? `${SHARE - assigned}% of the fee is not assigned yet.` : `That is ${assigned - SHARE}% too much: the three shares must add up to ${SHARE}%.`}</div>
            </div>
          )}
          <div className="field">
            <label>First buy in ETH (optional)</label>
            <input inputMode="decimal" value={f.devBuy} onChange={set("devBuy")} placeholder="0" disabled={!canDevBuy} />
            <div className="help">{canDevBuy ? `Spent in the same transaction at the base ${PAD2 ? tax : FEES.taxPct}% fee, so you hold from block one. Everyone can see it.` : "Not available for a pair without an ETH route."}{dev && ethUsd > 0 && <> · about {usd(Number(dev) * ethUsd)}</>}</div>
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
                <dt>Trade fee</dt><dd>{tax}%</dd>
                {split.holders > 0 && <><dt>To holders</dt><dd>{split.holders}%, sent to their wallets</dd></>}
                {split.creator > 0 && <><dt>To you</dt><dd>{split.creator}%</dd></>}
                {split.burn > 0 && <><dt>Buyback and burn</dt><dd>{split.burn}%</dd></>}
                <dt>Platform</dt><dd>{FEES.platformPct}%</dd>
              </> : <>
                <dt>Trade fee</dt><dd>{FEES.taxPct}%</dd>
                {FEES.creatorPct > 0 && <><dt>Your share</dt><dd>{FEES.creatorPct}%, forever</dd></>}
                <dt>Holders' share</dt><dd>{FEES.holderPct}%, {AUTO_SEND ? "sent to their wallets" : "per trade"}</dd>
              </>}
              <dt>Liquidity</dt><dd>{PAD2 ? "Held by the launchpad; the admin can remove it" : NEXT ? "Held by the launchpad" : "Locked in the pool"}</dd>
            </dl>
          </div>
        </aside>
      </div>
      <div className="mobilebar"><button className="big ink" type="submit" form="golive" disabled={busy || !f.name.trim() || !splitOk}>{cta}</button></div>
    </main>
  );
}
