import { useCallback, useEffect, useState } from "react";
import { formatEther, isAddress, type Address } from "viem";
import { useAccount } from "wagmi";
import { adminCall, feesCall, reason } from "../chain/actions";
import { ABI, ADDR, client, EXPLORER, OFFICIAL } from "../chain/coin";
import type { Shown } from "../coins";
import { eth } from "../format";
import { openWalletModal, short } from "../wallet";

interface State { pointed: boolean; flywheelBps: number; treasury: Address; pot: bigint; waiting: Record<string, bigint> }

/**
 * The admin's side of programmable fees: pointing the platform's fee at the fees contract, how that fee is divided
 * between the flywheel and the treasury, and which partners earn a share of it on the coins they bring.
 * Dividing what has arrived and making a buyback are open to anyone.
 */
export function AdminFees({ coins, factory, recipient, onChange }: { coins: Shown[]; factory: Address; recipient: Address; onChange: () => void }) {
  const { isConnected } = useAccount();
  const fees = ADDR.fees as Address;
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState("");
  const [said, setSaid] = useState("");
  const [f, setF] = useState({ fly: "", treasury: "", partner: "", share: "" });
  const ids = coins.map((c) => c.def.id).join(",");

  const load = useCallback(async () => {
    const read = (functionName: string, args: unknown[] = []) => client.readContract({ address: fees, abi: ABI.fees, functionName, args } as any);
    const tokens = ids ? (ids.split(",") as Address[]) : [];
    const [flywheelBps, treasury, pot, ...ins] = (await Promise.all([read("flywheelBps"), read("treasury"), read("burnPot", [OFFICIAL]), ...tokens.map((t) => read("platformIn", [t]))])) as [number, Address, bigint, ...bigint[]];
    setS({ pointed: recipient.toLowerCase() === fees.toLowerCase(), flywheelBps: Number(flywheelBps), treasury, pot, waiting: Object.fromEntries(tokens.map((t, i) => [t, ins[i]])) });
  }, [fees, ids, recipient]);
  useEffect(() => { void load().catch(() => {}); }, [load]);

  if (!s) return null;
  const run = (label: string, go: () => Promise<unknown>) => async () => {
    if (!isConnected) return void openWalletModal();
    setSaid(""); setBusy(label);
    try { await go(); setSaid(`${label}: done.`); await load(); onChange(); } catch (e) { setSaid(`${label}: ${reason(e)}`); } finally { setBusy(""); }
  };
  const label = (x: string, idle: string) => (busy === x ? "Confirm in your wallet" : idle);
  const fly = Number(f.fly), share = Number(f.share);
  const due = Object.entries(s.waiting).filter(([, v]) => v > 0n);

  return (
    <>
      <h2 className="label">Programmable fees</h2>
      <p className="admin-note">The fees contract divides a coin's creator fee as its owner programmed it. Pointed at as the platform's fee recipient, it also divides the platform's fee: a share to the partner that brought the coin, a share to the flywheel that buys $INKBEAT and burns it, and the rest to the treasury. <a href={`${EXPLORER}/address/${fees}`} target="_blank" rel="noreferrer">{short(fees)}</a></p>
      {said && <p className="admin-said" role="status">{said}</p>}

      <div className="admin-row">
        <p>The platform's fee is <b>{s.pointed ? "pointed at the fees contract" : "not pointed at the fees contract"}</b>{s.pointed ? "." : `: it is paid to ${short(recipient)}, and no partner or flywheel gets a share.`}</p>
        {!s.pointed && <button className="btn solid" disabled={!!busy} onClick={run("Point the fee", () => adminCall(factory, "setFeeRecipient", [fees]))}>{label("Point the fee", "Point it at the fees contract")}</button>}
      </div>

      <div className="admin-row">
        <p>After a partner's share, <b>{s.flywheelBps / 100}%</b> of the platform's fee goes to the flywheel and the rest to the treasury, <a href={`${EXPLORER}/address/${s.treasury}`} target="_blank" rel="noreferrer">{short(s.treasury)}</a>.</p>
        <div className="admin-take">
          <input value={f.fly} onChange={(e) => setF({ ...f, fly: e.target.value.replace(/[^0-9.]/g, "") })} placeholder="flywheel %" inputMode="decimal" aria-label="The flywheel's share in percent" />
          <input className="mono" value={f.treasury} onChange={(e) => setF({ ...f, treasury: e.target.value.trim() })} placeholder={`treasury ${short(s.treasury)}`} maxLength={42} aria-label="The treasury wallet" />
          <button className="btn" disabled={!!busy || !(f.fly !== "" && fly >= 0 && fly <= 100) || (f.treasury !== "" && !isAddress(f.treasury))} onClick={run("Set the division", () => feesCall("setPlatformSplit", [Math.round(fly * 100), f.treasury || s.treasury]))}>{label("Set the division", "Set")}</button>
        </div>
      </div>

      <div className="admin-row">
        <p>A partner is a site or bot that launches coins through the fees contract with its own address as the referrer (<code>/launch?ref=0x…</code>). An approved partner earns a share of the platform's fee on the coins it brought: 50% at most, 0 to end it.</p>
        <div className="admin-take">
          <input className="mono" value={f.partner} onChange={(e) => setF({ ...f, partner: e.target.value.trim() })} placeholder="partner 0x…" maxLength={42} aria-label="The partner's address" />
          <input value={f.share} onChange={(e) => setF({ ...f, share: e.target.value.replace(/[^0-9.]/g, "") })} placeholder="share %" inputMode="decimal" aria-label="The partner's share in percent" />
          <button className="btn" disabled={!!busy || !isAddress(f.partner) || f.share === "" || !(share >= 0 && share <= 50)} onClick={run("Set the partner", () => feesCall("setPartner", [f.partner, Math.round(share * 100)]))}>{label("Set the partner", "Set")}</button>
        </div>
      </div>

      <div className="admin-row">
        <p>The flywheel holds <b>{eth(Number(formatEther(s.pot)), 5)} ETH</b> waiting to buy $INKBEAT and burn it: 0.003 ETH at most a time, once a minute. Anyone may do it; the bot does.</p>
        <button className="btn" disabled={!!busy || s.pot === 0n} onClick={run("Buy back and burn", () => feesCall("buyback", [OFFICIAL]))}>{label("Buy back and burn", "Buy back and burn $INKBEAT")}</button>
      </div>

      {due.length > 0 && (
        <ul className="admin-list">
          {due.map(([t, v]) => {
            const c = coins.find((x) => x.def.id === t);
            return (
              <li key={t}>
                <p><b>${c?.def.symbol ?? short(t)}</b> <small>{eth(Number(formatEther(v)), 6)} ETH of platform fee has arrived and is not divided yet</small></p>
                <div className="admin-take"><button className="btn" disabled={!!busy} onClick={run(`Divide ${t}`, () => feesCall("settle", [t]))}>{label(`Divide ${t}`, "Divide it")}</button></div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
