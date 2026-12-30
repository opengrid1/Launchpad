import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BRAND } from "../brand";
import { loadTokens, type LiveToken } from "../chain/data";
import { useLive } from "../chain/hooks";
import { useRate } from "../chain/rate";
import { ago, pct, short, usd } from "../lib/format";
import { Avatar, Dot } from "../components/Avatar";
import { Grid, Left, List, Right } from "../components/Icons";

type Sort = "mcap" | "new";
const dropToFloor = (t: LiveToken) => Math.max(0, 1 - t.floor / t.cap);

export function Launches() {
  const rate = useRate();
  const { data: tokens, error, loading } = useLive(loadTokens, [], 15_000);
  const [sort, setSort] = useState<Sort>("mcap");
  const [view, setView] = useState<"grid" | "list">("grid");
  const rail = useRef<HTMLDivElement>(null);

  const top = useMemo(() => [...(tokens ?? [])].sort((a, b) => b.cap - a.cap).slice(0, 8), [tokens]);
  const list = useMemo(() => {
    const t = [...(tokens ?? [])];
    if (sort === "mcap") t.sort((a, b) => b.cap - a.cap);
    if (sort === "new") t.sort((a, b) => b.pool.createdAt - a.pool.createdAt);
    return t;
  }, [tokens, sort]);

  const slide = (dir: number) => rail.current?.scrollBy({ left: dir * 320, behavior: "smooth" });

  return (
    <main>
      <section className="hero">
        <div className="hero-head">
          <h1>Launches</h1>
          <Link to="/create" className="btn white hero-create">Create a token</Link>
        </div>
        <div className="trending">
          <div className="trending-head">
            <h2>Top tokens</h2>
            <span className="muted-w">By market cap</span>
            <button className="round" aria-label="Previous" onClick={() => slide(-1)}><Left size={16} /></button>
            <button className="round" aria-label="Next" onClick={() => slide(1)}><Right size={16} /></button>
          </div>
          <div className="rail" ref={rail}>
            {loading && !tokens && <p className="muted-w">Reading from {BRAND.chain}…</p>}
            {tokens && top.length === 0 && <p className="muted-w">No tokens have launched yet.</p>}
            {top.map((t, i) => (
              <Link key={t.address} to={"/t/" + t.address} className="trend">
                <Avatar token={t} size={128} />
                <div className="trend-name"><span>{i + 1}</span>{t.name}</div>
                <div className="trend-cap">{usd(t.cap, rate)}</div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="page board">
        <div className="tabs">
          <button className={sort === "mcap" ? "on" : ""} onClick={() => setSort("mcap")}>Market cap</button>
          <button className={sort === "new" ? "on" : ""} onClick={() => setSort("new")}>New</button>
          <span className="grow" />
          <div className="seg" role="group" aria-label="Layout">
            <button className={view === "list" ? "on" : ""} aria-label="List" aria-pressed={view === "list"} onClick={() => setView("list")}><List size={16} /></button>
            <button className={view === "grid" ? "on" : ""} aria-label="Grid" aria-pressed={view === "grid"} onClick={() => setView("grid")}><Grid size={16} /></button>
          </div>
        </div>

        {error && !tokens && <p className="state-msg" role="alert">Could not read from {BRAND.chain}. Check your connection; this page retries by itself.</p>}
        {loading && !tokens && !error && <p className="state-msg">Loading tokens…</p>}
        {tokens && list.length === 0 && (
          <div className="state-msg">
            <p>No tokens have launched yet.</p>
            <Link to="/create" className="btn dark">Launch the first one</Link>
          </div>
        )}

        {view === "grid" ? (
          <div className="cards">{list.map((t) => <Card key={t.address} t={t} rate={rate} />)}</div>
        ) : list.length > 0 && (
          <div className="rows">
            <div className="row head"><span>Token</span><span>Market cap</span><span>Floor</span><span>Max drop to floor</span><span>Floor step</span><span>Age</span></div>
            {list.map((t) => (
              <Link key={t.address} to={"/t/" + t.address} className="row">
                <span className="row-name"><Avatar token={t} size={32} /><b>{t.name}</b><em>{t.symbol}</em></span>
                <span className="num">{usd(t.cap, rate)}</span>
                <span className="num">{usd(t.floor, rate)}</span>
                <span className="num">{pct(dropToFloor(t), 0)}</span>
                <span className="num">{t.pool.rung}</span>
                <span className="num">{ago(t.pool.createdAt * 1000)}</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

function Card({ t, rate }: { t: LiveToken; rate: number }) {
  const drop = dropToFloor(t);
  return (
    <Link to={"/t/" + t.address} className="card">
      <div className="card-top">
        <Avatar token={t} size={44} />
        <div className="card-name"><b>{t.name}</b><em>{t.symbol}</em></div>
        <span className="pair"><i />{BRAND.native}</span>
      </div>
      <div className="card-cap">{usd(t.cap, rate)}<small>market cap</small></div>
      {/* How much of the price the floor covers: a full bar means the price is sitting on the floor. */}
      <div className="cover" role="img" aria-label={`The floor is ${pct(1 - drop, 0)} of the current price`}><i style={{ width: Math.min(100, (1 - drop) * 100) + "%" }} /></div>
      <div className="card-floor">
        <span>Floor <b>{usd(t.floor, rate)}</b></span>
        <span>{pct(drop, 0)} max drop</span>
      </div>
      <div className="card-foot">
        <Dot seed={t.pool.creator} />
        <span className="mono">{short(t.pool.creator)}</span>
        <span className="tag">step {t.pool.rung}</span>
        <span className="grow" />
        <span>{ago(t.pool.createdAt * 1000)}</span>
      </div>
    </Link>
  );
}
