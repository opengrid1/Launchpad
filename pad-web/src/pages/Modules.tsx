import { useState } from "react";
import { Link } from "react-router-dom";
import { IconArrow, IconRocket, ModuleIcon, moduleColor } from "../components/icons";
import { openModule } from "../components/ModuleSheet";
import { MODULES, type ModuleGroup } from "../lib/modules";

const GROUPS: ("All" | ModuleGroup)[] = ["All", "Protection", "Tokenomics", "Rewards", "Trading fees", "Launch option"];

/** Every module a coin can be launched with. */
export function Modules() {
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const list = MODULES.filter((m) => group === "All" || m.group === group);
  return (
    <main className="page">
      <h1 className="title">Modules</h1>
      <p className="sub" style={{ margin: "8px 0 18px", maxWidth: "60ch" }}>
        {MODULES.length} building blocks. Pick the ones your coin runs on every trade; they are fixed at launch unless you choose Evolve.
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
      <div className="cta" style={{ marginTop: 26 }}>
        <div><h2>Ready to build one?</h2><p>Choose your modules in the launch steps. Nothing is sent until you confirm at the end.</p></div>
        <Link to="/launch" className="btn primary lg"><IconRocket size={20} />Launch a coin</Link>
      </div>
    </main>
  );
}
