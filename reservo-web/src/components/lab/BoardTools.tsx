import { useEffect, useRef, useState } from "react";
import { AssetDot } from "../ui";
import { setBoard, useBoard } from "../../lib/labStore";
import { LabCheck, LabChevron, LabGrid, LabList, LabSliders } from "./icons";

/** Closes whatever is open when a press lands outside it, or on Escape. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", key); };
  }, [open, close]);
  return ref;
}

/** Which asset the listed tokens are paired with: any, or one. */
function PairPick() {
  const { pair, pairs } = useBoard();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const choose = (p: string) => { setBoard({ pair: p }); setOpen(false); };
  return (
    <div className="lab-pair" ref={ref}>
      <button type="button" className="lab-pair-btn" aria-haspopup="listbox" aria-expanded={open} aria-label="Pair asset" onClick={() => setOpen((v) => !v)}>
        {pair && <AssetDot symbol={pair} />}<span>{pair || "Any pair"}</span><LabChevron size={16} />
      </button>
      {open && (
        <div className="lab-pair-menu" role="listbox" aria-label="Pair asset">
          <button type="button" role="option" aria-selected={!pair} className={!pair ? "on" : ""} onClick={() => choose("")}><span>Any pair</span>{!pair && <LabCheck size={15} />}</button>
          {pairs.map((p) => <button key={p} type="button" role="option" aria-selected={pair === p} className={pair === p ? "on" : ""} onClick={() => choose(p)}><AssetDot symbol={p} /><span>{p}</span>{pair === p && <LabCheck size={15} />}</button>)}
        </div>
      )}
    </div>
  );
}

/** Table or cards, as two marks with a thumb that slides to the one in use. */
function LayoutPick() {
  const { view } = useBoard();
  return (
    <div className={`lab-lay is-${view}`} role="radiogroup" aria-label="Layout">
      <i aria-hidden />
      <button type="button" role="radio" aria-checked={view === "list"} aria-label="List" onClick={() => setBoard({ view: "list" })}><LabList size={16} /></button>
      <button type="button" role="radio" aria-checked={view === "grid"} aria-label="Grid" onClick={() => setBoard({ view: "grid" })}><LabGrid size={16} /></button>
    </div>
  );
}

/**
 * The board's filters. With room they sit in the row; without it, or when `compact`, one button opens
 * them in a small panel.
 */
export function LabBoardTools({ compact }: { compact?: boolean }) {
  const { pair } = useBoard();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className={`lab-tools ${compact ? "compact" : ""}`}>
      <div className="lab-tools-row"><PairPick /><LayoutPick /></div>
      <div className="lab-tools-more" ref={ref}>
        <button type="button" className={`lab-tools-btn ${pair ? "set" : ""}`} aria-label="View" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}><LabSliders size={20} /></button>
        {open && (
          <div className="lab-tools-panel" role="dialog" aria-label="View">
            <div><span>Pair</span><PairPick /></div>
            <div><span>Layout</span><LayoutPick /></div>
          </div>
        )}
      </div>
    </div>
  );
}
