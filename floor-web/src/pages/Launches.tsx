import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BRAND } from "../brand";
import { TOKENS, change24, dropToFloor, feePct, latest, now, type Token } from "../data/demo";
import { ago, pct, short, usd } from "../lib/format";
import { Avatar, Dot } from "../components/Avatar";
import { Spark } from "../components/Chart";
import { Grid, Left, List, Right } from "../components/Icons";
import { SampleTag } from "../components/Preview";

type Sort = "mcap" | "volume" | "new";

export function Launches() {
  const [sort, setSort] = useState<Sort>("mcap");
  const [view, setView] = useState<"grid" | "list">("grid");
  const rail = useRef<HTMLDivElement>(null);

  const trending = useMemo(() => [...TOKENS].sort((a, b) => b.vol24 - a.vol24).slice(0, 8), []);
  const list = useMemo(() => {
    const t = [...TOKENS];
    if (sort === "mcap") t.sort((a, b) => latest(b).mcap - latest(a).mcap);
    if (sort === "volume") t.sort((a, b) => b.vol24 - a.vol24);
    if (sort === "new") t.sort((a, b) => b.createdAt - a.createdAt);
    return t;
  }, [sort]);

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
            <h2>Trending</h2>
            <span className="muted-w">Last 24 hours</span>
            <button className="round" aria-label="Previous" onClick={() => slide(-1)}><Left size={16} /></button>
            <button className="round" aria-label="Next" onClick={() => slide(1)}><Right size={16} /></button>
          </div>
          <div className="rail" ref={rail}>
            {trending.map((t, i) => (
              <Link key={t.address} to={"/t/" + t.address} className="trend">
                <Avatar token={t} size={128} />
                <div className="trend-name"><span>{i + 1}</span>{t.name}</div>
                <div className="trend-cap">{usd(latest(t).mcap)}</div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="page board">
        <div className="tabs">
          <button className={sort === "mcap" ? "on" : ""} onClick={() => setSort("mcap")}>Market cap</button>
          <button className={sort === "volume" ? "on" : ""} onClick={() => setSort("volume")}>Volume</button>
          <button className={sort === "new" ? "on" : ""} onClick={() => setSort("new")}>New</button>
          <span className="grow" />
          <SampleTag />
          <div className="seg" role="group" aria-label="Layout">
            <button className={view === "list" ? "on" : ""} aria-label="List" aria-pressed={view === "list"} onClick={() => setView("list")}><List size={16} /></button>
            <button className={view === "grid" ? "on" : ""} aria-label="Grid" aria-pressed={view === "grid"} onClick={() => setView("grid")}><Grid size={16} /></button>
          </div>
        </div>

        <div className="legend">
          <span><i className="sw line" />Market cap</span>
          <span><i className="sw dash" />Floor</span>
        </div>

        {view === "grid" ? (
          <div className="cards">{list.map((t) => <Card key={t.address} t={t} />)}</div>
        ) : (
          <div className="rows">
            <div className="row head"><span>Token</span><span>Market cap</span><span>Floor</span><span>Max drop to floor</span><span>24h volume</span><span>Age</span></div>
            {list.map((t) => (
              <Link key={t.address} to={"/t/" + t.address} className="row">
                <span className="row-name"><Avatar token={t} size={32} /><b>{t.name}</b><em>{t.symbol}</em></span>
                <span className="num">{usd(latest(t).mcap)}</span>
                <span className="num">{usd(latest(t).floor)}</span>
                <span className="num">{pct(dropToFloor(t), 0)}</span>
                <span className="num">{usd(t.vol24)}</span>
                <span className="num">{ago(t.createdAt, now())}</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

function Card({ t }: { t: Token }) {
  const ch = change24(t);
  return (
    <Link to={"/t/" + t.address} className="card">
      <div className="card-top">
        <Avatar token={t} size={44} />
        <div className="card-name"><b>{t.name}</b><em>{t.symbol}</em></div>
        <span className="pair"><i />{BRAND.native}</span>
      </div>
      <div className="card-cap">
        {usd(latest(t).mcap)}
        <span className={ch >= 0 ? "up" : "down"}>{ch >= 0 ? "+" : ""}{pct(ch, 1)}</span>
        <small>24h</small>
      </div>
      <Spark points={t.series} />
      <div className="card-floor">
        <span>Floor <b>{usd(latest(t).floor)}</b></span>
        <span>{pct(dropToFloor(t), 0)} max drop</span>
      </div>
      <div className="card-foot">
        <Dot seed={t.creator} />
        <span className="mono">{short(t.creator)}</span>
        <span className="tag">{feePct(t)}% fee</span>
        <span className="grow" />
        <span>{ago(t.createdAt, now())}</span>
      </div>
    </Link>
  );
}
