import { useEffect, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router-dom";
import { CAP, MODULES, MORE } from "../lib/modules";
import { IconArrow, IconX, ModuleIcon, moduleColor } from "./icons";
import { useEscape } from "./ui";
import { PATHS } from "../lib/paths";

let current: string | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
/** Open the panel that explains one module, from anywhere. */
export function openModule(key: string | null) { current = key; emit(); }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** One module explained, with the way into a launch that uses it. Rendered once, in the layout. */
export function ModuleSheet() {
  const key = useSyncExternalStore(subscribe, () => current);
  const loc = useLocation();
  // moving to another page closes it
  useEffect(() => { openModule(null); }, [loc.pathname]);
  useEscape(key !== null, () => openModule(null));
  const m = MODULES.find((x) => x.key === key);
  if (!m) return null;
  const n = MODULES.indexOf(m) + 1;
  const color = moduleColor(m.bit);
  const onLaunch = loc.pathname === PATHS.launch;
  return (
    <div className="msheet-back" onClick={() => openModule(null)}>
      <div className="msheet" role="dialog" aria-label={m.name} onClick={(e) => e.stopPropagation()}>
        <div className="msheet-head">
          <span className="ico" style={{ background: `color-mix(in srgb, ${color} 14%, transparent)` }}><ModuleIcon bit={m.bit} size={26} /></span>
          <div className="grow">
            <span className="kicker">Hook {String(n).padStart(2, "0")} / {m.group}</span>
            <h2 style={{ color }}>{m.name}</h2>
          </div>
          <button className="iconbtn round" aria-label="Close" onClick={() => openModule(null)}><IconX size={16} /></button>
        </div>
        <p className="tagline">{CAP[m.key]}</p>
        <div className="msheet-body">
          <p>{m.blurb}</p>
          <div className="facts">
            <span className="kicker">How it works</span>
            <ul>{(MORE[m.key] ?? []).map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
        </div>
        <div className="msheet-foot">
          <Link to="/how" className="btn">All the details</Link>
          {onLaunch
            ? <button className="btn primary" onClick={() => openModule(null)}>Got it</button>
            : <Link to={`/launch?hook=${m.key}`} className="btn primary">Use this hook<IconArrow size={16} /></Link>}
        </div>
      </div>
    </div>
  );
}
