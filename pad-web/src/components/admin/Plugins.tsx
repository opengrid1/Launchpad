import { useState } from "react";
import { A } from "../../config";
import { factoryAbi } from "../../abi";
import { Addr, Badge, Button, Empty, Input, Skeleton } from "../ui";
import { isAddress, short } from "../../lib/format";
import { sendTx } from "../../lib/wallet";
import type { PluginRow } from "./data";
import { ADMIN_ONLY, Confirm, Line, Slot } from "./parts";

const setHalted = (label: string, plugin: string, halted: boolean) =>
  sendTx(label, { address: A.factory, abi: factoryAbi, functionName: "setPluginHalted", args: [plugin, halted] });

export function Plugins({ plugins, isAdmin, error }: { plugins?: PluginRow[]; isAdmin: boolean; error?: string }) {
  const [halt, setHalt] = useState<{ name: string; address: string } | null>(null);
  const [other, setOther] = useState("");
  const addr = other.trim();
  const why = isAdmin ? undefined : ADMIN_ONLY;

  return (
    <section className="card flush">
      <div style={{ padding: "16px 16px 12px" }}>
        <div className="card-h">
          <h3>Plugins</h3>
          <span className="faint small">{plugins ? `${plugins.filter((p) => p.halted).length} halted` : ""}</span>
        </div>
        <p className="hint" style={{ marginTop: -6 }}>
          Modules that run as their own contract. Halt switches a faulty one off for every coin that uses it: the hook stops calling it on trades and those pools keep trading without it.
          Resume switches it back on. Neither moves any funds.
        </p>
      </div>
      {error && !plugins ? <Empty title="Could not load the plugins">{error}</Empty>
        : !plugins ? <div style={{ padding: 14 }}><Skeleton height={44} /></div>
        : (
          <div className="table" style={{ borderTop: "1px solid var(--line)" }}>
            <table>
              <thead><tr><th>Module</th><th>Plugin contract</th><th>Status</th><th className="r">Action</th></tr></thead>
              <tbody>
                {plugins.map((p) => (
                  <tr key={p.address}>
                    <td><b>{p.name}</b> <span className="faint small">{p.key}</span></td>
                    <td><Addr value={p.address} /></td>
                    <td>{p.halted ? <Badge kind="down">halted</Badge> : <Badge kind="up">running</Badge>}</td>
                    <td className="r">
                      {p.halted ? (
                        <Button small kind="primary" disabled={!isAdmin} title={why ?? "Switches this plugin back on"} onClick={() => setHalted(`Resume ${p.name}`, p.address, false)}>Resume</Button>
                      ) : (
                        <Button small kind="danger" disabled={!isAdmin} title={why ?? "Switches this plugin off for every coin that uses it"} onClick={() => setHalt({ name: p.name, address: p.address })}>Halt</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      <div className="col gap-s" style={{ padding: 16, borderTop: "1px solid var(--line)" }}>
        <h4 className="h3">Another plugin, by address</h4>
        <Line>
          <Slot min={220}><Input value={other} onChange={setOther} placeholder="Plugin contract 0x…" /></Slot>
          <Button kind="danger" disabled={!isAdmin || !isAddress(addr)} title={why} onClick={() => setHalt({ name: short(addr), address: addr })}>Halt</Button>
          <Button disabled={!isAdmin || !isAddress(addr)} title={why} onClick={() => setHalted(`Resume ${short(addr)}`, addr, false)}>Resume</Button>
        </Line>
      </div>

      {halt && (
        <Confirm title={`Halt ${halt.name}?`} action={`Halt ${halt.name}`} danger onClose={() => setHalt(null)} onConfirm={() => setHalted(`Halt ${halt.name}`, halt.address, true)}>
          The hook stops calling this plugin on every coin that uses it, so its gate, surcharge or game stops running until you resume it. Those pools keep trading.
          Its share of the pot still goes to it, and funds already in it stay there.
        </Confirm>
      )}
    </section>
  );
}
