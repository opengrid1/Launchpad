import { NATIVE } from "../../config";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { pairInfo } from "../../lib/pairs";
import { AssetDot } from "../ui";
import { LabCheck, LabChevron, LabClose } from "./icons";

type Option = { address: string; symbol: string };
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const GROUPS: { kind: string; title: string }[] = [
  { kind: "native", title: "" },
  { kind: "stable", title: "Stablecoins" },
  { kind: "crypto", title: "Crypto" },
  { kind: "stock", title: "Tokenized stocks" },
];

/**
 * What a token is paired with, picked from a list of our own in place of the browser's: each asset with its mark,
 * its ticker and its name, grouped by what it is. On a wide screen the list opens under the button; on a phone it
 * rises from the bottom of the screen. It is drawn on the page's top layer, so nothing can cover it.
 */
export function LabPairSelect(p: { options: Option[]; value: string; onChange: (address: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ left: number; top: number; width: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const narrow = typeof window !== "undefined" && window.matchMedia("(max-width: 720px)").matches;
  const picked = p.options.find((o) => same(o.address, p.value)) ?? p.options[0];
  const info = picked ? pairInfo(picked.symbol) : null;

  // where the list opens on a wide screen: under the button, kept inside the window
  useLayoutEffect(() => {
    if (!open || narrow || !btn.current) return;
    const place = () => {
      const r = btn.current!.getBoundingClientRect();
      const width = Math.max(300, r.width);
      setAt({ left: Math.max(12, Math.min(r.right - width, window.innerWidth - width - 12)), top: r.bottom + 8, width });
    };
    place();
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, narrow]);
  // Escape closes it; on a phone the page behind does not scroll while it is up; the chosen row is brought into view
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("keydown", key);
    const was = document.body.style.overflow;
    if (narrow) document.body.style.overflow = "hidden";
    list.current?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({ block: "center" });
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = was; };
  }, [open, narrow]);

  const choose = (address: string) => { p.onChange(address); setOpen(false); btn.current?.focus(); };
  // arrow keys move through the rows
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[role='option']") ?? [])];
    const i = rows.indexOf(document.activeElement as HTMLElement);
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
  };

  return (
    <>
      <button ref={btn} type="button" className="lab-ps-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={p.label ?? "Paired with"} onClick={() => setOpen((v) => !v)}>
        {picked && <AssetDot symbol={picked.symbol} />}
        <span><b>{info?.ticker ?? "?"}</b>{info && info.label !== info.ticker && <em>{info.label}</em>}</span>
        <LabChevron size={16} />
      </button>
      {open && createPortal(
        <div className={`lab-ps-back ${narrow ? "lab-ps-low" : ""}`} onClick={() => setOpen(false)}>
          <div ref={list} className="lab-ps" role="listbox" aria-label={p.label ?? "Paired with"} style={narrow || !at ? undefined : { left: at.left, top: at.top, width: at.width }} onClick={(e) => e.stopPropagation()} onKeyDown={move}>
            {narrow && <header><b>{p.label ?? "Paired with"}</b><button type="button" aria-label="Close" onClick={() => setOpen(false)}><LabClose size={18} /></button></header>}
            {GROUPS.map((g) => {
              const rows = p.options.filter((o) => pairInfo(o.symbol).kind === g.kind);
              return rows.length === 0 ? null : (
                <div key={g.kind} role="group" aria-label={g.title || NATIVE}>
                  {g.title && <h3>{g.title}</h3>}
                  {rows.map((o) => {
                    const i = pairInfo(o.symbol), on = !!picked && same(o.address, picked.address);
                    return (
                      <button key={o.address} type="button" role="option" aria-selected={on} className={on ? "on" : ""} onClick={() => choose(o.address)}>
                        <AssetDot symbol={o.symbol} />
                        <span><b>{i.ticker}</b>{i.label !== i.ticker && <em>{i.label}</em>}</span>
                        {on && <LabCheck size={16} />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
