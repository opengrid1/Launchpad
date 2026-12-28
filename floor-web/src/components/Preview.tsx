import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { BRAND } from "../brand";
import { Close } from "./Icons";

const Ctx = createContext<(what: string) => void>(() => {});

/** Opens the "not live yet" notice. Trading and launching need the contracts, which are not deployed. */
export const useNotLive = () => useContext(Ctx);

export function PreviewProvider({ children }: { children: ReactNode }) {
  const [what, setWhat] = useState<string | null>(null);
  useEffect(() => {
    if (!what) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setWhat(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [what]);
  return (
    <Ctx.Provider value={setWhat}>
      {children}
      {what && (
        <div className="modal-back" onClick={() => setWhat(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="nl-title" onClick={(e) => e.stopPropagation()}>
            <button className="modal-x" aria-label="Close" onClick={() => setWhat(null)}><Close size={18} /></button>
            <h3 id="nl-title">{what} is not live yet</h3>
            <p>This is a preview of the site. The contracts are not deployed on {BRAND.chain}, so nothing here can move funds, and every figure you see is sample data.</p>
            <button className="btn dark wide" onClick={() => setWhat(null)}>Close</button>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

export function SampleTag({ className = "" }: { className?: string }) {
  return <span className={"sample " + className} title="These figures are sample data, not read from a chain.">Sample data</span>;
}
