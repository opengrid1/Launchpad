import { useState } from "react";
import { IconArrow, ModuleIcon, moduleColor } from "../components/icons";
import { openModule } from "../components/ModuleSheet";
import { MODULES, type ModuleGroup } from "../lib/modules";

const GROUPS: ("All" | ModuleGroup)[] = ["All", "Protection", "Tokenomics", "Rewards", "Trading fees", "Launch option"];

/** Every module a coin can be launched with. */
export function Modules() {
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const list = MODULES.filter((m) => group === "All" || m.group === group);
  return (
    <main className="page">
      <h1 className="title">Hooks</h1>
      <p className="sub" style={{ margin: "8px 0 18px", maxWidth: "60ch" }}>
        {MODULES.length} hooks. A coin's hooks are fixed at launch unless it uses Evolve.
      </p>
      <div className="pills wrap" style={{ marginBottom: 18 }}>
        {GROUPS.map((g) => (
          <button key={g} className={`pill ${group === g ? "on" : ""}`} onClick={() => setGroup(g)}>
            {g}<span className="faint tiny">{g === "All" ? MODULES.length : MODULES.filter((m) => m.group === g).length}</span>
          </button>
        ))}
      </div>
      <div className="modgrid">
        {list.map((m) => (
          <button key={m.key} type="button" className="modcard" style={{ ["--mc" as string]: moduleColor(m.bit) }} onClick={() => openModule(m.key)}>
            <span className="ico"><ModuleIcon bit={m.bit} size={24} /></span>
            <span className="grp">{m.group}</span>
            <h3>{m.name}</h3>
            <p>{m.blurb}</p>
            <span className="more">How it works<IconArrow size={14} /></span>
            <span className="ghost" aria-hidden><ModuleIcon bit={m.bit} size={130} /></span>
          </button>
        ))}
      </div>
    </main>
  );
}
