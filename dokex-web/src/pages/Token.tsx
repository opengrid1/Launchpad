import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { formatEther, isAddress, parseEther, type Address } from "viem";
import { BRAND, RULES } from "../brand";
import { buy, quoteBuy, sell, sellWithApproval, sync, withdrawCreatorFees } from "../chain/actions";
import { reason } from "../chain/client";
import { EXPLORER } from "../chain/config";
import { balances, loadHistory, loadToken, withWallets, type LiveToken } from "../chain/data";
import { useLive } from "../chain/hooks";
import { nextFloorFunding, wallBnb } from "../chain/math";
import { useRate } from "../chain/rate";
import { useWallet } from "../chain/wallet";
import { ago, bnb, compact, dateTime, pct, price, short, shortLong, usd } from "../lib/format";
import { Avatar, Dot } from "../components/Avatar";
import { Chart } from "../components/Chart";
import { Close, Copy, DownRight, Steps, UpRight } from "../components/Icons";

const RANGES = [
  { id: "1h", label: "1h", ms: 3600_000 },
  { id: "6h", label: "6h", ms: 6 * 3600_000 },
  { id: "1d", label: "1d", ms: 24 * 3600_000 },
  { id: "all", label: "All", ms: Infinity },
];

/** What holds for the liquidity behind a token's floor right now: locked until a date, or not locked. */
function lockNote(unlockAt: bigint) {
  const until = Number(unlockAt) * 1000;
  return until > Date.now()
    ? `The liquidity behind the floor is locked until ${dateTime(until)}. After that the platform can withdraw it.`
    : "The liquidity behind the floor is not locked: the platform can withdraw it.";
}

export function TokenPage() {
  const { address } = useParams();
  const valid = !!address && isAddress(address);
  const rate = useRate();
  const wallet = useWallet();
  const { data: t, loading, error, reload } = useLive(() => (valid ? loadToken(address as Address) : Promise.resolve(null)), [address], 10_000);
  const { data: history, reload: reloadHistory } = useLive(async () => { if (!t) return null; const h = await loadHistory(t); return { ...h, swaps: await withWallets(h.swaps) }; }, [t?.address, t?.sqrtPrice.toString()], 0);
  const [range, setRange] = useState("all");
  const [sheet, setSheet] = useState<"buy" | "sell" | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  const points = useMemo(() => {
    const all = history?.points ?? (t ? [{ t: t.pool.createdAt * 1000, mcap: t.cap, floor: t.floor }, { t: Date.now(), mcap: t.cap, floor: t.floor }] : []);
    const ms = RANGES.find((r) => r.id === range)!.ms;
    const p = all.filter((x) => x.t >= Date.now() - ms);
    return p.length >= 2 ? p : all.slice(-2);
  }, [history, t, range]);

  if (!valid || (t === null && !loading)) {
    return (
      <main className="page empty">
        <h1 className="h-page">Token not found</h1>
        <p>No token on {BRAND.name} has that address.</p>
        <Link to="/" className="btn dark">Back to launches</Link>
      </main>
    );
  }
  if (!t) return <main className="page empty"><p className="state-msg" role={error ? "alert" : undefined}>{error ? `Could not read from ${BRAND.chain}. Retrying…` : "Loading token…"}</p></main>;

  const swaps = history?.swaps ?? [];
  const day = swaps.filter((s) => s.t > Date.now() - 24 * 3600_000);
  const vol24 = day.reduce((a, s) => a + s.bnb, 0);
  const bought = swaps.filter((s) => s.isBuy).reduce((a, s) => a + s.bnb, 0);
  const sold = swaps.filter((s) => !s.isBuy).reduce((a, s) => a + s.bnb, 0);
  const next = nextFloorFunding(t.pool, t.sqrtPrice, t.startTick);
  const drop = Math.max(0, 1 - t.floor / t.cap);
  const isCreator = !!wallet.address && wallet.address.toLowerCase() === t.pool.creator.toLowerCase();
  const refresh = () => { reload(); reloadHistory(); };

  const copy = async () => { try { await navigator.clipboard.writeText(t.address); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* clipboard blocked */ } };

  const act = async (label: string, fn: (account: Address) => Promise<unknown>) => {
    setNote("");
    const account = wallet.address ?? (await wallet.connect());
    if (!account) return;
    setBusy(label);
    try { await fn(account); setNote("Done."); refresh(); } catch (e) { setNote(reason(e)); } finally { setBusy(""); }
  };

  return (
    <main className="page token">
      <div className="tk-head">
        <Avatar token={t} size={110} />
        <div className="tk-id">
          <h1>{t.name}</h1>
          <div className="tk-meta">
            <b>{t.symbol}</b>
            <span><Dot seed={t.pool.creator} /> <span className="mono">{short(t.pool.creator)}</span></span>
            <span>{ago(t.pool.createdAt * 1000)} ago</span>
          </div>
          <button className="addr" onClick={copy} aria-label="Copy token address">
            <span className="mono">{shortLong(t.address)}</span><Copy size={13} />{copied && <em>Copied</em>}
          </button>
          <a className="addr link" href={`${EXPLORER}/address/${t.address}`} target="_blank" rel="noreferrer">OKLink <UpRight size={13} /></a>
        </div>
        <div className="tk-cap">
          <span>Market cap</span>
          <strong>{usd(t.cap, rate)}</strong>
          <div className="delta"><small>{bnb(t.cap)} {BRAND.native}</small></div>
        </div>
      </div>

      <Chart points={points} rate={rate} />

      <div className="chart-bar">
        <div className="pills" role="group" aria-label="Time range">
          {RANGES.map((r) => (<button key={r.id} className={range === r.id ? "on" : ""} aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>))}
        </div>
        <div className="legend">
          <span><i className="sw line" />Market cap</span>
          <span><i className="sw dash" />Floor</span>
        </div>
      </div>
      {history?.truncated && <p className="fine">The chart and trade list cover about the last four days. Older trades are on OKLink.</p>}

      <div className="stats">
        <div><span>Price</span><strong>{price((t.cap / RULES.supply) * rate)}</strong></div>
        <div><span>Floor</span><strong>{usd(t.floor, rate)}</strong><em>{pct(drop, 0)} max drop to floor</em></div>
        <div><span>Next floor</span><strong>{usd(t.nextFloor, rate)}</strong><em>+{RULES.floorStepPct}%</em></div>
        <div className="flow">
          <span>{swaps.length ? `Last ${swaps.length} trades` : "No trades yet"}</span>
          {swaps.length > 0 && (
            <>
              <div className="flow-bar"><i className="b" style={{ flex: bought || 0.0001 }} /><i className="s" style={{ flex: sold || 0.0001 }} /></div>
              <div className="flow-legend"><span><i className="ic up"><UpRight size={11} /></i>{usd(bought, rate)} bought</span><span><i className="ic down"><DownRight size={11} /></i>{usd(sold, rate)} sold</span></div>
            </>
          )}
        </div>
      </div>

      <div className="cols">
        <section>
          <div className="tabs big"><button className="on">Trades</button></div>
          <ul className="trades">
            {!history && <li className="none">Loading trades…</li>}
            {history && swaps.length === 0 && <li className="none">No trades yet.</li>}
            {swaps.slice(0, 60).map((x) => (
              <li key={x.tx + x.bnb}>
                <i className={"ic " + (x.isBuy ? "up" : "down")} title={x.isBuy ? "Bought" : "Sold"}>{x.isBuy ? <UpRight size={13} /> : <DownRight size={13} />}</i>
                <span className="sr-only">{x.isBuy ? "Bought" : "Sold"}</span>
                <Dot seed={x.wallet ?? x.sender} />
                <a className="mono who" href={`${EXPLORER}/tx/${x.tx}`} target="_blank" rel="noreferrer">{short(x.wallet ?? x.sender)}</a>
                <span className="amt">{compact(x.tokens)} {t.symbol}</span>
                <span className="val">{usd(x.bnb, rate)}</span>
                <span className="when">{ago(x.t)}</span>
              </li>
            ))}
          </ul>
        </section>

        <aside>
          <div className="panel">
            <h3><Steps size={18} /> The floor</h3>
            <dl className="kv">
              <div><dt>Floor step</dt><dd>{t.pool.rung}</dd></div>
              <div><dt>{BRAND.native} in the wall at the floor</dt><dd>{bnb(wallBnb(t.pool, t.startTick))} {BRAND.native}</dd></div>
              <div><dt>Held outside the pool</dt><dd>{pct(t.held, 1)}</dd></div>
            </dl>
            <div className="next">
              <div className="next-head"><b>Next floor</b><span>{usd(t.nextFloor, rate)}</span></div>
              <div className="meter" role="img" aria-label={`${pct(next.need ? Math.min(1, next.have / next.need) : 1, 0)} of the ${BRAND.native} needed is in the pool`}><i style={{ width: (next.need ? Math.min(1, next.have / next.need) : 1) * 100 + "%" }} /></div>
              <ul className="checks">
                <li className={next.funded ? "ok" : ""}><i />{bnb(next.have)} of {bnb(next.need)} {BRAND.native} needed to back it</li>
                <li className={next.priceOk ? "ok" : ""}><i />Price {next.priceOk ? "is" : "is not yet"} {RULES.priceBufferX}× above it</li>
              </ul>
            </div>
            <button className="btn soft wide small" disabled={!!busy} onClick={() => act("sync", (a) => sync(a, t.address))}>{busy === "sync" ? "Waiting for your wallet…" : "Collect fees and update the floor"}</button>
            <p className="fine">Trades made here do this on their own every 5 minutes. After trades made elsewhere, anyone can press it. {lockNote(t.pool.unlockAt)} <Link to="/how#platform">What that means</Link></p>
          </div>

          {isCreator && (
            <div className="panel">
              <h3>Your creator fees</h3>
              <dl className="kv"><div><dt>Waiting for you</dt><dd>{bnb(Number(formatEther(t.pool.creatorFunds)))} {BRAND.native}</dd></div></dl>
              <button className="btn dark wide small" disabled={!!busy || t.pool.creatorFunds === 0n} onClick={() => act("withdraw", (a) => withdrawCreatorFees(a, t.address, t.pool.creatorFunds))}>{busy === "withdraw" ? "Waiting for your wallet…" : "Withdraw to my wallet"}</button>
            </div>
          )}
          {note && <p className="fine" role="status">{note}</p>}

          <h2 className="h-side">About</h2>
          <p className="about">{t.meta.description || "The creator did not add a description."}</p>
          <dl className="kv lined">
            <div><dt>24h volume</dt><dd>{history ? usd(vol24, rate) : "…"}</dd></div>
            <div><dt>24h trades</dt><dd>{history ? day.length : "…"}</dd></div>
            <div><dt>Trade fee</dt><dd>{RULES.feePct}%</dd></div>
            <div><dt>Creator</dt><dd><Dot seed={t.pool.creator} /> <a className="mono" href={`${EXPLORER}/address/${t.pool.creator}`} target="_blank" rel="noreferrer">{shortLong(t.pool.creator)}</a></dd></div>
            <div><dt>Supply</dt><dd>{RULES.supply.toLocaleString("en-US")}</dd></div>
            <div><dt>Launched</dt><dd>{dateTime(t.pool.createdAt * 1000)}</dd></div>
          </dl>

          <div className="pays">
            <div className="pays-head"><b>What a trade pays</b><strong>{RULES.feePct}%</strong></div>
            <div className="split">
              <i className="f" style={{ flex: RULES.floorFeePct }} /><i className="p" style={{ flex: RULES.platformFeePct }} /><i className="c" style={{ flex: RULES.creatorFeePct }} />
            </div>
            <ul>
              <li><i className="f" />To the floor<span className="mono">{RULES.floorFeePct}%</span></li>
              <li><i className="p" />To the platform<span className="mono">{RULES.platformFeePct}%</span></li>
              <li><i className="c" />To the creator<span className="mono">{RULES.creatorFeePct}%</span></li>
            </ul>
          </div>
        </aside>
      </div>

      <div className="trade-float">
        <button className="buy" onClick={() => setSheet("buy")}>Buy</button>
        <button className="sell" onClick={() => setSheet("sell")}>Sell</button>
      </div>
      {sheet && <TradeSheet t={t} side={sheet} onClose={() => setSheet(null)} onDone={refresh} />}
    </main>
  );
}

function TradeSheet({ t, side: initial, onClose, onDone }: { t: LiveToken; side: "buy" | "sell"; onClose: () => void; onDone: () => void }) {
  const wallet = useWallet();
  const rate = useRate();
  const [side, setSide] = useState(initial);
  const [raw, setRaw] = useState("");
  const [quote, setQuote] = useState<bigint | null>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);
  const [useApproval, setUseApproval] = useState(false);
  const { data: bal, reload: reloadBal } = useLive(() => (wallet.address ? balances(t.address, wallet.address) : Promise.resolve(null)), [wallet.address, t.address], 12_000);

  let amount = 0n;
  try { amount = raw && Number(raw) > 0 ? parseEther(raw) : 0n; } catch { amount = 0n; }
  const tokenPrice = t.cap / RULES.supply; // OKB per token
  const fee = RULES.feePct / 100;

  // A live quote for buys, from a simulation on the pool. Sells are estimated from the price.
  useEffect(() => {
    setQuote(null);
    if (side !== "buy" || amount === 0n) return;
    let live = true;
    const id = setTimeout(() => { quoteBuy(t.address, amount).then((q) => live && setQuote(q)).catch(() => live && setQuote(null)); }, 350);
    return () => { live = false; clearTimeout(id); };
  }, [side, raw, t.address]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const outTokens = quote !== null ? Number(formatEther(quote)) : (Number(raw || 0) * (1 - fee)) / tokenPrice;
  const outBnb = Number(raw || 0) * tokenPrice * (1 - fee);
  const worst = side === "buy" && Number(raw) > 0 ? outTokens * (t.floor / RULES.supply) * (1 - fee) : 0;
  const tooMuch = !!bal && (side === "buy" ? amount > bal.bnb : amount > bal.tokens);

  const go = async () => {
    setNote(null);
    const account = wallet.address ?? (await wallet.connect());
    if (!account) return;
    setBusy("Waiting for your wallet…");
    try {
      const r = side === "buy" ? await buy(account, t.address, amount, 300) : useApproval ? await sellWithApproval(account, t.address, amount, 300) : await sell(account, t.address, t.name, amount, 300);
      setNote({ ok: true, text: side === "buy" ? `Bought ${compact(Number(formatEther(r.out)))} ${t.symbol}.` : `Sold for ${bnb(Number(formatEther(r.out)))} ${BRAND.native}.`, hash: r.hash });
      setRaw(""); reloadBal(); onDone();
    } catch (e) {
      setNote({ ok: false, text: reason(e) });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal sheet" role="dialog" aria-modal="true" aria-label={`Trade ${t.symbol}`} onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" aria-label="Close" onClick={onClose}><Close size={18} /></button>
        <div className="seg wide" role="group" aria-label="Side">
          <button className={side === "buy" ? "on" : ""} onClick={() => { setSide("buy"); setRaw(""); setNote(null); }}>Buy</button>
          <button className={side === "sell" ? "on" : ""} onClick={() => { setSide("sell"); setRaw(""); setNote(null); }}>Sell</button>
        </div>
        <label className="amount">
          <span>{side === "buy" ? "You pay" : "You sell"}{bal && <em> · you have {side === "buy" ? `${bnb(Number(formatEther(bal.bnb)))} ${BRAND.native}` : `${compact(Number(formatEther(bal.tokens)))} ${t.symbol}`}</em>}</span>
          <div>
            <input inputMode="decimal" placeholder="0" value={raw} autoFocus onChange={(e) => setRaw(e.target.value.replace(/[^0-9.]/g, ""))} />
            <b>{side === "buy" ? BRAND.native : t.symbol}</b>
          </div>
        </label>
        <div className="quick">
          {side === "buy"
            ? ["0.01", "0.05", "0.1"].map((v) => (<button key={v} onClick={() => setRaw(v)}>{v} {BRAND.native}</button>))
            : bal && bal.tokens > 0n && [25n, 50n, 100n].map((p) => (<button key={String(p)} onClick={() => setRaw(formatEther((bal.tokens * p) / 100n))}>{String(p)}%</button>))}
        </div>
        <dl className="kv quote">
          <div><dt>You get about</dt><dd>{Number(raw) > 0 ? (side === "buy" ? `${compact(outTokens)} ${t.symbol}` : `${bnb(outBnb)} ${BRAND.native}`) : "–"}</dd></div>
          <div><dt>Trade fee</dt><dd>{RULES.feePct}%</dd></div>
          <div><dt>Price can move against you by up to</dt><dd>3%</dd></div>
          {side === "buy" && <div><dt>Worth at the floor, after fees</dt><dd>{worst ? `${bnb(worst)} ${BRAND.native} (−${pct(Math.max(0, 1 - worst / Number(raw)), 0)})` : "–"}</dd></div>}
        </dl>
        <p className="fine">{side === "buy" ? "The floor line is what this buy would return if you sold it at the floor right away. " + lockNote(t.pool.unlockAt) : "Selling asks your wallet for one signature, then one transaction. Large sells move the price before they reach the floor."}{rate ? ` 1 ${BRAND.native} is about $${rate.toFixed(0)}.` : ""}</p>
        {side === "sell" && <label className="check-row"><input type="checkbox" checked={useApproval} onChange={(e) => setUseApproval(e.target.checked)} /> My wallet cannot sign: approve first (two transactions)</label>}
        {note && <p className={"tx-note " + (note.ok ? "ok" : "bad")} role="status">{note.text}{note.hash && <> <a href={`${EXPLORER}/tx/${note.hash}`} target="_blank" rel="noreferrer">View on OKLink</a></>}</p>}
        <button className={"btn wide " + (side === "buy" ? "green" : "red")} disabled={!!busy || (!!wallet.address && (amount === 0n || tooMuch))} onClick={go}>
          {busy || (!wallet.address ? "Connect wallet" : tooMuch ? `Not enough ${side === "buy" ? BRAND.native : t.symbol}` : `${side === "buy" ? "Buy" : "Sell"} ${t.symbol}`)}
        </button>
      </div>
    </div>
  );
}
