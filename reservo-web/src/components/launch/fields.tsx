import type { ReactNode } from "react";
import { LIMITS, toBps, type Rung } from "../../lib/launch";
import { CAP, MODULES } from "../../lib/modules";
import { IconCheck, IconInfo, ModuleIcon } from "../icons";
import { openModule } from "../ModuleSheet";
import { Bar, Field, Input } from "../ui";

/** Small building blocks of the launch form. They only arrange the shared UI pieces. */

/** A short number with its unit on the right. */
export function Num(p: {
  label: ReactNode; note?: ReactNode; value: string; onChange: (v: string) => void; suffix?: ReactNode; placeholder?: string; wide?: boolean; disabled?: boolean;
}) {
  return (
    <div className={`lnum ${p.wide ? "wide" : ""}`}>
      <Field label={p.label} note={p.note}>
        <Input numeric value={p.value} onChange={p.onChange} suffix={p.suffix} placeholder={p.placeholder} disabled={p.disabled} />
      </Field>
    </div>
  );
}

export const Pct = (p: { label: ReactNode; note?: ReactNode; value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean }) => (
  <Num {...p} suffix="%" />
);

/** A segmented choice where single options can be unavailable. */
export function Choice<T extends string | number>(p: {
  value: T; onChange: (v: T) => void; block?: boolean; options: { value: T; label: ReactNode; disabled?: boolean; title?: string }[];
}) {
  return (
    <div className={`seg ${p.block ? "block" : ""}`}>
      {p.options.map((o) => (
        <button key={String(o.value)} type="button" className={o.value === p.value ? "on" : ""} disabled={o.disabled && o.value !== p.value} title={o.title} onClick={() => p.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const ALIAS: Record<string, string> = { "Several pairs": "MULTI_PAIR", Burn: "AUTO_BURN", Creator: "HOOK_TO_CREATOR" };
export const moduleOf = (title: ReactNode) => (typeof title === "string" ? MODULES.find((m) => m.name === title || m.key === ALIAS[title]) : undefined);

/**
 * One option as a tile: its mark, name and a short caption. Tapping it turns it
 * on, and the tile then opens to full width with what it does and its settings.
 * When something else excludes it, it is greyed out with the reason; if it is
 * already on, it stays usable so it can be switched off.
 */
export function Opt(p: { on: boolean; onChange: (on: boolean) => void; title: ReactNode; desc: ReactNode; why?: string; children?: ReactNode }) {
  const m = moduleOf(p.title);
  const disabled = !p.on && !!p.why;
  return (
    <div className={`ltile ${p.on ? "on" : ""} ${disabled ? "off" : ""}`} data-m={m?.key}>
      <div className="lt-cell">
        <button type="button" className="lt-main" disabled={disabled} aria-pressed={p.on} onClick={() => p.onChange(!p.on)}>
          {m && <span className="lt-ico"><ModuleIcon bit={m.bit} size={34} /></span>}
          <b>{p.title}</b>
          <span className="lt-cap">{m ? CAP[m.key] : ""}</span>
          {p.on && <span className="lt-check"><IconCheck size={12} /></span>}
        </button>
        {m && <button type="button" className="lt-info" aria-label={`About ${m.name}`} onClick={() => openModule(m.key)}><IconInfo size={15} /></button>}
        {p.why && <p className="warn small lt-why">{p.why}</p>}
      </div>
      {p.on && (
        <div className="lt-body">
          <p className="lt-kicker">{p.title}</p>
          <p className="hint">{p.desc}</p>
          {p.children}
        </div>
      )}
    </div>
  );
}

/** A running total of shares against 100%. */
export function Total(p: { label: string; bps: number }) {
  const left = 10_000 - p.bps;
  const fmt = (b: number) => `${(b / 100).toFixed(2).replace(/\.?0+$/, "")}%`;
  return (
    <div>
      <div className="ltotal">
        <span className="muted">{p.label}</span>
        <span className={`num ${left === 0 ? "up" : left < 0 ? "down" : "warn"}`}>
          {fmt(p.bps)} of 100%{left > 0 ? ` · ${fmt(left)} left` : left < 0 ? ` · ${fmt(-left)} too much` : ""}
        </span>
      </div>
      <Bar value={p.bps / 10_000} kind={left === 0 ? "up" : left < 0 ? "down" : undefined} />
    </div>
  );
}

/** FDV targets: each one unlocks a share when the coin's FDV reaches it. */
export function Rungs(p: { rungs: Rung[]; onChange: (r: Rung[]) => void; minM: number; verb: string }) {
  const set = (i: number, patch: Partial<Rung>) => p.onChange(p.rungs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const sum = p.rungs.reduce((s, r) => s + (toBps(r.pct) ?? 0), 0);
  return (
    <div>
      {p.rungs.map((r, i) => (
        <div className="lrow lnum" key={i}>
          <div className="lnum wide"><Input numeric value={r.fdv} onChange={(v) => set(i, { fdv: v })} placeholder={String(p.minM)} suffix="M USD" /></div>
          <Input numeric value={r.pct} onChange={(v) => set(i, { pct: v })} placeholder="0" suffix="%" />
          <button type="button" className="btn sm ghost" disabled={p.rungs.length <= 1} onClick={() => p.onChange(p.rungs.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <div className="spread mt-s">
        <button type="button" className="btn sm" disabled={p.rungs.length >= LIMITS.rungs} onClick={() => p.onChange([...p.rungs, { fdv: "", pct: "" }])}>Add a target</button>
        <span className={`small num ${sum === 10_000 ? "up" : "warn"}`}>{(sum / 100).toFixed(2).replace(/\.?0+$/, "")}% of 100%</span>
      </div>
      <p className="hint mt-s">
        Each target is an FDV in millions of US dollars, ${p.minM}M or more, each higher than the last. Reaching a target {p.verb} its share. Up to {LIMITS.rungs} targets, adding up to 100%.
      </p>
    </div>
  );
}
