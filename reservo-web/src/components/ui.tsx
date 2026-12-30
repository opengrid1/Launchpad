import { pairInfo, pairLogo } from "../lib/pairs";
import { IconCheck, IconCopy } from "./icons";
import { useEffect, useState, type ReactNode } from "react";
import { explorer } from "../config";
import { short } from "../lib/format";
import { metaNow } from "../lib/meta";
import { dismiss, toasts, useStore } from "../lib/store";
import { closePicker, connectWith, useWallet, walletOptions } from "../lib/wallet";

/**
 * Shared UI pieces. They only wrap the classes in styles.css, so plain markup
 * with those classes looks the same.
 */

type BtnKind = "default" | "primary" | "buy" | "sell" | "danger" | "ghost";

/** A button. `onClick` may be async: the button shows as busy until it settles. */
export function Button(p: {
  children: ReactNode; onClick?: () => unknown; kind?: BtnKind; small?: boolean; large?: boolean; block?: boolean;
  disabled?: boolean; busy?: boolean; title?: string; type?: "button" | "submit";
}) {
  const [running, setRunning] = useState(false);
  const busy = p.busy || running;
  const cls = ["btn", p.kind && p.kind !== "default" ? p.kind : "", p.small ? "sm" : "", p.large ? "lg" : "", p.block ? "block" : ""].filter(Boolean).join(" ");
  return (
    <button
      type={p.type ?? "button"} className={cls} disabled={p.disabled || busy} title={p.title}
      onClick={async () => {
        const r = p.onClick?.();
        if (r instanceof Promise) {
          setRunning(true);
          try { await r; } finally { setRunning(false); }
        }
      }}
    >
      {busy ? "Working…" : p.children}
    </button>
  );
}

export function Card(p: { title?: ReactNode; right?: ReactNode; hint?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={`card ${p.className ?? ""}`}>
      {(p.title || p.right) && (
        <div className="card-h">
          <h3>{p.title}</h3>
          {p.right}
        </div>
      )}
      {p.hint && <p className="hint" style={{ marginTop: -6, marginBottom: 12 }}>{p.hint}</p>}
      {p.children}
    </section>
  );
}

export function Field(p: { label: ReactNode; note?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <div className="field">
      <label>{p.label}{p.note && <small>{p.note}</small>}</label>
      {p.children}
      {p.error && <span className="err">{p.error}</span>}
    </div>
  );
}

/** A text input with an optional unit on the right. */
export function Input(p: {
  value: string; onChange: (v: string) => void; placeholder?: string; suffix?: ReactNode; big?: boolean;
  numeric?: boolean; disabled?: boolean; maxLength?: number;
}) {
  const input = (
    <input
      className="input" value={p.value} placeholder={p.placeholder} disabled={p.disabled} maxLength={p.maxLength}
      inputMode={p.numeric ? "decimal" : undefined} spellCheck={false} autoComplete="off"
      onChange={(e) => p.onChange(p.numeric ? e.target.value.replace(/[^0-9.]/g, "") : e.target.value)}
    />
  );
  if (!p.suffix && !p.big) return input;
  return <div className={`inwrap ${p.big ? "big" : ""}`}>{input}<span className="suffix">{p.suffix}</span></div>;
}

/** A segmented control. */
/** Runs `close` when Escape is pressed, while `open` is true. */
export function useEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function Seg<T extends string | number>(p: {
  options: { value: T; label: ReactNode; className?: string }[]; value: T; onChange: (v: T) => void; block?: boolean; className?: string;
}) {
  return (
    <div className={`seg ${p.block ? "block" : ""} ${p.className ?? ""}`}>
      {p.options.map((o) => (
        <button key={String(o.value)} type="button" className={`${o.value === p.value ? "on" : ""} ${o.className ?? ""}`} onClick={() => p.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A switch with a title and a line of explanation. */
export function Toggle(p: { on: boolean; onChange: (on: boolean) => void; title: ReactNode; desc?: ReactNode; disabled?: boolean; children?: ReactNode }) {
  return (
    <div>
      <button type="button" className={`toggle ${p.on ? "on" : ""}`} disabled={p.disabled} onClick={() => p.onChange(!p.on)}>
        <span className="sw" />
        <span><b>{p.title}</b>{p.desc && <span className="d">{p.desc}</span>}</span>
      </button>
      {p.on && p.children && <div style={{ padding: "12px 2px 4px" }}>{p.children}</div>}
    </div>
  );
}

export function Badge(p: { children: ReactNode; kind?: "accent" | "warn" | "up" | "down"; title?: string }) {
  return <span className={`badge ${p.kind ?? ""}`} title={p.title}>{p.children}</span>;
}

export function Notice(p: { children: ReactNode; kind?: "warn" | "danger" }) {
  return <div className={`notice ${p.kind ?? ""}`}>{p.children}</div>;
}

/** Label / value rows. */
export function KV(p: { rows: ([ReactNode, ReactNode] | null | false | undefined)[] }) {
  return (
    <dl className="kv">
      {p.rows.filter(Boolean).map((r, i) => {
        const [k, v] = r as [ReactNode, ReactNode];
        return [<dt key={`k${i}`}>{k}</dt>, <dd key={`v${i}`}>{v}</dd>];
      })}
    </dl>
  );
}

export function Bar(p: { value: number; kind?: "up" | "down" }) {
  return <div className={`bar ${p.kind ?? ""}`}><i style={{ width: `${Math.max(0, Math.min(100, p.value * 100))}%` }} /></div>;
}

/** An address: shortened, copyable, linked to the explorer when there is one. */
export function Addr(p: { value?: string; full?: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!p.value) return <span className="faint">…</span>;
  const text = p.full ? p.value : short(p.value);
  const href = explorer.address(p.value);
  return (
    <span className="addr">
      {href ? <a href={href} target="_blank" rel="noreferrer">{text}</a> : <span>{text}</span>}
      <button
        title="Copy" onClick={(e) => {
          e.preventDefault(); e.stopPropagation();
          void navigator.clipboard?.writeText(p.value!);
          setCopied(true); setTimeout(() => setCopied(false), 1200);
        }}
        aria-label="Copy address"
      >{copied ? <IconCheck size={14} /> : <IconCopy size={14} />}</button>
    </span>
  );
}

/** A coin's logo: its image, or a mark drawn from its address when it has none. */
export function CoinLogo(p: { address: string; uri?: string; symbol?: string; size?: number }) {
  const size = p.size ?? 32;
  const [broken, setBroken] = useState(false);
  const image = p.uri ? metaNow(p.uri).image : undefined;
  if (image && !broken) return <img className="logo" src={image} width={size} height={size} alt="" onError={() => setBroken(true)} />;
  const h = parseInt(p.address.slice(2, 8), 16) % 360;
  return (
    <span
      className="logo" aria-hidden
      style={{
        width: size, height: size, display: "grid", placeItems: "center", fontWeight: 800, fontSize: size * 0.4, color: "#0b0d10",
        background: `linear-gradient(135deg, hsl(${h} 80% 62%), hsl(${(h + 60) % 360} 75% 48%))`,
      }}
    >{(p.symbol ?? "?").slice(0, 1).toUpperCase()}</span>
  );
}

/** A coin's picture at card size: its image, or generated art seeded by its address. */
export function CoinArt(p: { address: string; uri?: string; symbol?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  const image = p.uri ? metaNow(p.uri).image : undefined;
  if (image && !broken) return <div className={`art ${p.className ?? ""}`}><img src={image} alt="" loading="lazy" onError={() => setBroken(true)} /></div>;
  const n = parseInt(p.address.slice(2, 10), 16);
  const h = n % 360;
  const h2 = (h + 35 + ((n >> 8) % 50)) % 360;
  const h3 = (h + 300) % 360;
  const x = 15 + ((n >> 4) % 50);
  const y = 10 + ((n >> 12) % 45);
  return (
    <div
      className={`art gen ${p.className ?? ""}`}
      style={{ background: `radial-gradient(75% 75% at ${x}% ${y}%, hsl(${h2} 95% 66%), transparent 62%), radial-gradient(70% 70% at ${95 - x}% ${92 - y}%, hsl(${h3} 85% 55%), transparent 66%), linear-gradient(140deg, hsl(${h} 82% 52%), hsl(${(h + 25) % 360} 78% 38%))` }}
    >
      <span className="letter">{(p.symbol ?? "?").slice(0, 2).toUpperCase()}</span>
    </div>
  );
}

/** A small area chart with no axes: green when it ends above where it started. */
export function Spark(p: { points: number[]; height?: number }) {
  const h = p.height ?? 46;
  const pts = p.points.length >= 2 ? p.points : [1, 1];
  const min = Math.min(...pts), max = Math.max(...pts);
  const span = max - min || 1;
  const w = 200;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * w, h - 4 - ((v - min) / span) * (h - 10)] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const up = pts[pts.length - 1] >= pts[0];
  const color = up ? "var(--up)" : "var(--down)";
  const id = `sp${up ? "u" : "d"}`;
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" width="100%" height={h} aria-hidden>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.28" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${line} L${w} ${h} L0 ${h} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** A pair asset's mark: its official logo where there is one, otherwise a drawn sign, letter or ticker. */
export function AssetDot(p: { symbol: string; wide?: boolean }) {
  const { ticker, kind } = pairInfo(p.symbol);
  const logo = pairLogo(ticker);
  // a stock's logo is a square by design; the others are round
  if (logo) return <img className={`assetdot logo ${kind === "stock" ? "sq" : ""} ${ticker === "ETH" ? "eth" : ""}`} src={logo} alt={ticker} />;
  if (ticker === "ETH") {
    return (
      <span className="assetdot" style={{ background: "#627eea" }}>
        <svg width="10" height="12" viewBox="0 0 10 14" fill="#fff" aria-hidden><path d="M5 0 0 7.200 5 9.600l5-2.400L5 0Z" opacity=".95" /><path d="M5 10.700 0 8.300 5 14l5-5.700-5 2.400Z" opacity=".7" /></svg>
      </span>
    );
  }
  const color = ticker === "OKB" ? "#0b0b0b" : ticker === "BTC" ? "#f7931a" : ticker === "HYPE" ? "#1f9e8b" : ticker === "USDT" ? "#26a17b" : ticker === "USDC" ? "#2775ca" : ticker === "USDG" ? "#3b5bdb"
    : kind === "stock" ? "#1c1c1f" : kind === "stable" ? "#2775ca" : `hsl(${(ticker.charCodeAt(0) * 37) % 360} 60% 45%)`;
  const text = ticker === "BTC" ? "₿" : kind === "stable" ? "$" : p.wide && kind === "stock" ? ticker : ticker.slice(0, 1);
  return <span className={`assetdot ${kind === "stock" ? "stock" : ""} ${p.wide && kind === "stock" ? "tk" : ""}`} style={{ background: color }}>{text}</span>;
}

export function Empty(p: { title: ReactNode; children?: ReactNode }) {
  return <div className="empty"><b>{p.title}</b>{p.children}</div>;
}

export function Skeleton(p: { height?: number }) {
  return <div className="skeleton" style={{ height: p.height ?? 18 }} />;
}

export function Modal(p: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEscape(true, p.onClose);
  return (
    <div className="modal" onClick={p.onClose}>
      <div className="card" onClick={(e) => e.stopPropagation()}>
        <div className="card-h"><h3>{p.title}</h3><button className="btn ghost sm" onClick={p.onClose}>Close</button></div>
        {p.children}
      </div>
    </div>
  );
}

export function Toasts() {
  const list = useStore(toasts);
  return (
    <div className="toasts">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>
          <b>{t.title}</b>
          {t.body && <p>{t.body}</p>}
          {t.tx && explorer.tx(t.tx) && <a href={explorer.tx(t.tx)} target="_blank" rel="noreferrer">View transaction</a>}
        </div>
      ))}
    </div>
  );
}

/** Lists the installed wallets when there is more than one to choose from. */
export function WalletPicker() {
  const w = useWallet();
  if (!w.picking) return null;
  return (
    <Modal title="Connect a wallet" onClose={closePicker}>
      <div className="col gap-s">
        {walletOptions().map((o) => (
          <button key={o.id} className="btn block" style={{ justifyContent: "flex-start", height: 46 }} disabled={w.connecting} onClick={() => void connectWith(o)}>
            {o.icon && <img src={o.icon} width={22} height={22} alt="" style={{ borderRadius: 6 }} />}
            {o.name}
          </button>
        ))}
      </div>
    </Modal>
  );
}
