import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { BRAND, RULES } from "../brand";
import { SAMPLE_BNB_USD, change24, dropToFloor, findToken, latest, nextFloor, now, type Token as T } from "../data/demo";
import { ago, bnb, compact, dateTime, pct, price, short, shortLong, usd } from "../lib/format";
import { Avatar, Dot } from "../components/Avatar";
import { Chart } from "../components/Chart";
import { Close, Copy, DownRight, Steps, UpRight } from "../components/Icons";
import { SampleTag, useNotLive } from "../components/Preview";

const RANGES = [
  { id: "1h", label: "1h", ms: 3600_000 },
  { id: "6h", label: "6h", ms: 6 * 3600_000 },
  { id: "1d", label: "1d", ms: 24 * 3600_000 },
  { id: "all", label: "All", ms: Infinity },
];

export function TokenPage() {
  const { address } = useParams();
  const t = findToken(address);
  const [range, setRange] = useState("all");
  const [tab, setTab] = useState<"trades" | "holders">("trades");
  const [sheet, setSheet] = useState(false);
  const [copied, setCopied] = useState(false);

  const points = useMemo(() => {
    if (!t) return [];
    const ms = RANGES.find((r) => r.id === range)!.ms;
    const cut = now() - ms;
    const p = t.series.filter((x) => x.t >= cut);
    return p.length >= 2 ? p : t.series.slice(-2);
  }, [t, range]);

  if (!t) {
    return (
      <main className="page empty">
        <h1 className="h-page">Token not found</h1>
        <p>No token on this site has that address.</p>
        <Link to="/" className="btn dark">Back to launches</Link>
      </main>
    );
  }

  const l = latest(t);
  const ch = change24(t);
  const bought = t.trades.filter((x) => x.kind === "buy").reduce((a, x) => a + x.bnb, 0);
  const sold = t.trades.filter((x) => x.kind === "sell").reduce((a, x) => a + x.bnb, 0);
  const need = t.circ * nextFloor(t);
  const funded = Math.min(1, t.reserve / need);
  const priceOk = l.mcap >= nextFloor(t) * RULES.priceBufferX;

  const copy = async () => {
    try { await navigator.clipboard.writeText(t.address); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* clipboard blocked */ }
  };

  return (
    <main className="page token">
      <div className="tk-head">
        <Avatar token={t} size={110} />
        <div className="tk-id">
          <h1>{t.name}</h1>
          <div className="tk-meta">
            <b>{t.symbol}</b>
            <span><Dot seed={t.creator} /> <span className="mono">{short(t.creator)}</span></span>
            <span>{ago(t.createdAt, now())} ago</span>
            <SampleTag />
          </div>
          <button className="addr" onClick={copy} aria-label="Copy token address">
            <span className="mono">{shortLong(t.address)}</span><Copy size={13} />{copied && <em>Copied</em>}
          </button>
        </div>
        <div className="tk-cap">
          <span>Market cap</span>
          <strong>{usd(l.mcap)}</strong>
          <div className={"delta " + (ch >= 0 ? "up" : "down")}>
            <i>{ch >= 0 ? <UpRight size={14} /> : <DownRight size={14} />}</i>
            {pct(Math.abs(ch), 2)}<small>24h</small>
          </div>
        </div>
      </div>

      <Chart points={points} />

      <div className="chart-bar">
        <div className="pills" role="group" aria-label="Time range">
          {RANGES.map((r) => (<button key={r.id} className={range === r.id ? "on" : ""} aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>))}
        </div>
        <div className="legend">
          <span><i className="sw line" />Market cap</span>
          <span><i className="sw dash" />Floor</span>
        </div>
      </div>

      <div className="stats">
        <div><span>Price</span><strong>{price((l.mcap / RULES.supply) * SAMPLE_BNB_USD)}</strong></div>
        <div><span>Floor</span><strong>{usd(l.floor)}</strong><em>{pct(dropToFloor(t), 0)} max drop to floor</em></div>
        <div><span>Next floor</span><strong>{usd(nextFloor(t))}</strong><em>+{RULES.floorStepPct}%</em></div>
        <div className="flow">
          <span>Last {t.trades.length} trades</span>
          <div className="flow-bar"><i className="b" style={{ flex: bought }} /><i className="s" style={{ flex: sold }} /></div>
          <div className="flow-legend"><span><i className="ic up"><UpRight size={11} /></i>{usd(bought)} bought</span><span><i className="ic down"><DownRight size={11} /></i>{usd(sold)} sold</span></div>
        </div>
      </div>

      <div className="cols">
        <section>
          <div className="tabs big">
            <button className={tab === "trades" ? "on" : ""} onClick={() => setTab("trades")}>Trades</button>
            <button className={tab === "holders" ? "on" : ""} onClick={() => setTab("holders")}>Holders</button>
          </div>
          {tab === "trades" ? (
            <ul className="trades">
              {t.trades.length === 0 && <li className="none">No trades yet.</li>}
              {t.trades.map((x, i) => (
                <li key={i}>
                  <i className={"ic " + (x.kind === "buy" ? "up" : "down")} title={x.kind === "buy" ? "Bought" : "Sold"}>{x.kind === "buy" ? <UpRight size={13} /> : <DownRight size={13} />}</i>
                  <span className="sr-only">{x.kind === "buy" ? "Bought" : "Sold"}</span>
                  <Dot seed={x.user} />
                  <span className="mono who">{short(x.user)}</span>
                  <span className="amt">{compact(x.tokens)} {t.symbol}</span>
                  <span className="val">{usd(x.bnb)}</span>
                  <span className="when">{ago(x.t, now())}</span>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="trades holders">
              {t.holders.map((h, i) => (
                <li key={h.owner}>
                  <span className="rank">{i + 1}</span>
                  <Dot seed={h.owner} />
                  <span className="mono who">{short(h.owner)}</span>
                  <span className="bar"><i style={{ width: Math.min(100, (h.share / t.holders[0].share) * 100) + "%" }} /></span>
                  <span className="val">{pct(h.share, 2)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside>
          <div className="panel">
            <h3><Steps size={18} /> The floor</h3>
            <dl className="kv">
              <div><dt>Floor step</dt><dd>{t.step}</dd></div>
              <div><dt>{BRAND.native} behind the floor</dt><dd>{bnb(t.reserve)} {BRAND.native}</dd></div>
              <div><dt>In circulation</dt><dd>{pct(t.circ, 0)}</dd></div>
            </dl>
            <div className="next">
              <div className="next-head"><b>Next floor</b><span>{usd(nextFloor(t))}</span></div>
              <div className="meter" role="img" aria-label={`${pct(funded, 0)} of the ${BRAND.native} needed is in the pool`}><i style={{ width: funded * 100 + "%" }} /></div>
              <ul className="checks">
                <li className={funded >= 1 ? "ok" : ""}><i />{bnb(t.reserve)} of {bnb(need)} {BRAND.native} needed to back it</li>
                <li className={priceOk ? "ok" : ""}><i />Price {priceOk ? "is" : "is not yet"} {RULES.priceBufferX}× above it</li>
              </ul>
            </div>
            <p className="fine">The floor rises {RULES.floorStepPct}% at a time, and only when both are true. The liquidity behind it is not locked: the platform can withdraw it. <Link to="/how#platform">What that means</Link></p>
          </div>

          <h2 className="h-side">About</h2>
          <p className="about">{t.description || "The creator did not add a description."}</p>
          <dl className="kv lined">
            <div><dt>24h volume</dt><dd>{usd(t.vol24)}</dd></div>
            <div><dt>24h trades</dt><dd>{t.trades24}</dd></div>
            <div><dt>Trade fee</dt><dd>{RULES.feePct}%</dd></div>
            <div><dt>Creator</dt><dd><Dot seed={t.creator} /> <span className="mono">{shortLong(t.creator)}</span></dd></div>
            <div><dt>Supply</dt><dd>{RULES.supply.toLocaleString("en-US")}</dd></div>
            <div><dt>Launched</dt><dd>{dateTime(t.createdAt)}</dd></div>
          </dl>

          <div className="pays">
            <div className="pays-head"><b>What a trade pays</b><strong>{RULES.feePct}%</strong></div>
            <div className="split">
              <i className="f" style={{ flex: RULES.floorFeePct }} />
              <i className="p" style={{ flex: RULES.platformFeePct }} />
              <i className="c" style={{ flex: RULES.creatorFeePct }} />
            </div>
            <ul>
              <li><i className="f" />To the floor<span className="mono">{RULES.floorFeePct}%</span></li>
              <li><i className="p" />To the platform<span className="mono">{RULES.platformFeePct}%</span></li>
              <li><i className="c" />To the creator<span className="mono">{RULES.creatorFeePct}%</span></li>
            </ul>
          </div>
        </aside>
      </div>

      <button className="buy-float" onClick={() => setSheet(true)}>Buy</button>
      {sheet && <TradeSheet t={t} onClose={() => setSheet(false)} />}
    </main>
  );
}

function TradeSheet({ t, onClose }: { t: T; onClose: () => void }) {
  const notLive = useNotLive();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [raw, setRaw] = useState("");
  const l = latest(t);
  const fee = RULES.feePct / 100;
  const amount = Number(raw) > 0 ? Number(raw) : 0;
  const tokenPrice = l.mcap / RULES.supply; // BNB per token
  const out = side === "buy" ? (amount * (1 - fee)) / tokenPrice : amount * tokenPrice * (1 - fee);
  const worst = side === "buy" ? amount * (1 - fee) * (1 - fee) * (l.floor / l.mcap) : 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal sheet" role="dialog" aria-modal="true" aria-label={`Trade ${t.symbol}`} onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" aria-label="Close" onClick={onClose}><Close size={18} /></button>
        <div className="seg wide" role="group" aria-label="Side">
          <button className={side === "buy" ? "on" : ""} onClick={() => { setSide("buy"); setRaw(""); }}>Buy</button>
          <button className={side === "sell" ? "on" : ""} onClick={() => { setSide("sell"); setRaw(""); }}>Sell</button>
        </div>
        <label className="amount">
          <span>{side === "buy" ? "You pay" : "You sell"}</span>
          <div>
            <input inputMode="decimal" placeholder="0" value={raw} autoFocus onChange={(e) => setRaw(e.target.value.replace(/[^0-9.]/g, ""))} />
            <b>{side === "buy" ? BRAND.native : t.symbol}</b>
          </div>
        </label>
        {side === "buy" && (
          <div className="quick">{["0.1", "0.5", "1"].map((v) => (<button key={v} onClick={() => setRaw(v)}>{v} {BRAND.native}</button>))}</div>
        )}
        <dl className="kv quote">
          <div><dt>You get about</dt><dd>{amount ? (side === "buy" ? compact(out) + " " + t.symbol : bnb(out) + " " + BRAND.native) : "–"}</dd></div>
          <div><dt>Trade fee</dt><dd>{RULES.feePct}%</dd></div>
          {side === "buy" && <div><dt>Worth at the floor, after fees</dt><dd>{amount ? `${bnb(worst)} ${BRAND.native} (−${pct(1 - worst / amount, 0)})` : "–"}</dd></div>}
        </dl>
        <p className="fine">Sample estimate before price impact. {side === "buy" ? "The floor line is what this buy would return if you sold it at the floor right away." : "Selling is never blocked. At the floor you get the floor price minus the fee."}</p>
        <button className={"btn wide " + (side === "buy" ? "green" : "red")} disabled={!amount} onClick={() => notLive("Trading")}>{side === "buy" ? "Buy" : "Sell"} {t.symbol}</button>
      </div>
    </div>
  );
}
