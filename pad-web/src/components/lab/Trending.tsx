import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CoinArt } from "../ui";
import { usd } from "../../lib/format";
import type { Coin } from "../../lib/coins";
import { LabChevron, LabRise } from "./icons";
import { PATHS } from "../../lib/paths";

const SPEED = 40; // px a second, when nobody is touching the row
const GLIDE = 320; // ms an arrow takes to move the row by one coin
const ease = (t: number) => 1 - Math.pow(1 - t, 4);

function Move({ v }: { v: number | null | undefined }) {
  if (v == null) return null;
  const flat = Math.abs(v) < 0.0005;
  const text = `${(Math.abs(v) * 100).toFixed(Math.abs(v) >= 1 ? 0 : 1)}%`;
  return (
    <span className={`lab-move ${flat ? "flat" : v > 0 ? "up" : "down"}`}>
      {!flat && <i aria-hidden><LabRise size={11} /></i>}
      <span className="sr-only">{flat ? "No change, " : v > 0 ? "Up " : "Down "}</span>{text}
    </span>
  );
}

/**
 * The coins trading most, as a row of discs. When there are more than fit, the row travels by itself and
 * comes round again; it stands still under the pointer, follows a finger, and the two arrows move it by one coin.
 */
export function LabTrending({ coins, change, span }: { coins: Coin[] | undefined; change: (c: Coin) => number | null | undefined; span: string }) {
  const view = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const lap = useRef<HTMLOListElement>(null);
  const [loop, setLoop] = useState(false);
  const s = useRef({ pos: 0, lap: 0, step: 144, room: 0, hover: false, keys: false, drag: false, glide: null as null | { from: number; to: number; t0: number }, loop: false });

  // measure: does one lap fill the window, and how far is one coin from the next
  useLayoutEffect(() => {
    const measure = () => {
      const v = view.current, l = lap.current;
      if (!v || !l) return;
      const first = l.firstElementChild as HTMLElement | null;
      const gap = parseFloat(getComputedStyle(l).columnGap) || 16;
      const width = l.scrollWidth + gap;
      s.current.step = first ? first.offsetWidth + gap : 144;
      s.current.lap = width;
      s.current.room = Math.max(0, l.scrollWidth - v.clientWidth);
      const yes = l.scrollWidth > v.clientWidth + 8;
      s.current.loop = yes;
      setLoop(yes);
      if (!yes) s.current.pos = Math.min(s.current.pos, s.current.room);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (view.current) ro.observe(view.current);
    if (lap.current) ro.observe(lap.current);
    return () => ro.disconnect();
  }, [coins?.length]);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const st = s.current, dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (st.glide) {
        const t = Math.min(1, (now - st.glide.t0) / GLIDE);
        st.pos = st.glide.from + (st.glide.to - st.glide.from) * ease(t);
        if (t >= 1) st.glide = null;
      } else if (st.loop && !st.hover && !st.keys && !st.drag && !still.matches) st.pos += SPEED * dt;
      const x = st.loop && st.lap > 0 ? ((st.pos % st.lap) + st.lap) % st.lap : Math.max(0, Math.min(st.room, st.pos));
      if (!st.loop) st.pos = x;
      if (track.current) track.current.style.transform = `translate3d(${-x}px,0,0)`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const nudge = (dir: 1 | -1) => {
    const st = s.current, from = st.glide ? st.glide.to : st.pos;
    let to = from + dir * st.step;
    if (!st.loop) to = Math.max(0, Math.min(st.room, to));
    st.glide = { from: st.pos, to, t0: performance.now() };
  };

  // a finger or a held mouse moves the row; a drag is not a press on the coin under it
  const drag = useRef<{ x: number; pos: number; moved: boolean; id: number } | null>(null);
  const down = (e: React.PointerEvent) => { if (e.pointerType === "mouse" && e.button !== 0) return; drag.current = { x: e.clientX, pos: s.current.pos, moved: false, id: e.pointerId }; };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) > 6) { d.moved = true; s.current.drag = true; s.current.glide = null; view.current?.setPointerCapture(e.pointerId); }
    if (d.moved) s.current.pos = d.pos - dx;
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) return;
    const touch = e.pointerType !== "mouse";
    // the row waits a moment after a finger lifts, so it does not run off under it
    window.setTimeout(() => { if (!drag.current?.moved) s.current.drag = false; }, touch ? 1200 : 0);
    const stop = (ev: Event) => { ev.preventDefault(); ev.stopPropagation(); };
    view.current?.addEventListener("click", stop, { capture: true, once: true });
    window.setTimeout(() => view.current?.removeEventListener("click", stop, { capture: true }), 60);
  };

  const row = (hidden: boolean) => (coins ?? []).map((c, i) => (
    <li key={c.address} className="lab-trend-item" style={{ animationDelay: `${Math.min(i, 12) * 28}ms` }}>
      <Link to={PATHS.coin(c.address)} draggable={false} tabIndex={hidden ? -1 : undefined}>
        <span className="lab-trend-art"><CoinArt address={c.address} uri={c.metadataURI} symbol={c.symbol} /></span>
        <span className="lab-trend-name"><i>{i + 1}</i><b>{c.name}</b></span>
        <span className="lab-trend-cap"><strong>{usd(c.fdvUsd)}</strong><Move v={change(c)} /></span>
      </Link>
    </li>
  ));

  return (
    <section className="lab-trending" onPointerEnter={(e) => { if (e.pointerType === "mouse") s.current.hover = true; }} onPointerLeave={() => { s.current.hover = false; }}
      onFocus={(e) => { s.current.keys = (e.target as HTMLElement).matches(":focus-visible"); }} onBlur={() => { s.current.keys = false; }}>
      <div className="lab-trend-head">
        <h2>Trending</h2>
        <span>{span}</span>
        <button type="button" aria-label="Previous" onClick={() => nudge(-1)}><LabChevron size={16} /></button>
        <button type="button" aria-label="Next" onClick={() => nudge(1)}><LabChevron size={16} /></button>
      </div>
      <div className={`lab-trend ${loop ? "loop" : ""}`} ref={view} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="lab-trend-track" ref={track}>
          {!coins ? (
            <ol className="lab-trend-lap" ref={lap}>{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <li key={i} className="lab-trend-item wait"><span /><b /><i /></li>)}</ol>
          ) : (
            <>
              <ol className="lab-trend-lap" ref={lap}>{row(false)}</ol>
              {loop && <ol className="lab-trend-lap" aria-hidden>{row(true)}</ol>}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
