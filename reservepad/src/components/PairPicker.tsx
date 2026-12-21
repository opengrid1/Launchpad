import { useMemo, useState } from "react";
import { PAIRS, type Pair } from "../pairs";
import { PairLogo } from "./logos";

/**
 * Pick what the coin is paired with: ether or a tokenized stock. The list opens in place, under the
 * field, so on a phone nothing floats over the form.
 */
export function PairPicker({ value, onChange }: { value: Pair; onChange: (p: Pair) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = PAIRS.filter((p) => !s || `${p.symbol} ${p.ticker} ${p.name} ${p.address}`.toLowerCase().includes(s));
    return [
      { title: "Ether", items: list.filter((p) => p.kind === "native") },
      { title: "Stocks buyers can pay for in ETH", items: list.filter((p) => p.kind === "stock" && p.ethRoute) },
      { title: "Stocks buyers must already hold", items: list.filter((p) => p.kind === "stock" && !p.ethRoute) },
    ].filter((g) => g.items.length);
  }, [q]);
  const pick = (p: Pair) => { onChange(p); setOpen(false); setQ(""); };

  return (
    <div className="pairpick">
      <button type="button" className="pair" aria-expanded={open} onClick={() => setOpen(!open)}>
        <PairLogo pair={value} /><b>{value.ticker}</b><span>{value.name}</span><i aria-hidden="true">{open ? "▴" : "▾"}</i>
      </button>
      {open && (
        <div className="pair-panel">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, or paste an address" aria-label="Search the pairs" />
          <div className="pair-list">
            {!groups.length && <p className="pair-none">Nothing in the list matches.</p>}
            {groups.map((g) => (
              <div key={g.title}>
                <p className="pair-group">{g.title}</p>
                {g.items.map((p) => (
                  <button type="button" key={p.id} className={`pair-row${p.id === value.id ? " on" : ""}`} onClick={() => pick(p)}>
                    <PairLogo pair={p} size={26} /><b>{p.ticker}</b><span>{p.name}</span>{p.kind === "stock" && <small>{p.symbol}</small>}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
