import { useCallback, useEffect, useState } from "react";
import { formatEther, type Address } from "viem";
import { useAccount } from "wagmi";
import { feesCall, reason } from "../chain/actions";
import { ABI, ADDR, client } from "../chain/coin";
import type { CoinDef } from "../coins";
import { eth } from "../format";
import { openWalletModal, short } from "../wallet";
import { SplitEditor, splitSay, toRows, toShares, type Row } from "./SplitEditor";

interface State { owner: Address; locked: boolean; rows: Row[]; waiting: bigint; pot: bigint; lastBuyback: number }

/**
 * A coin's programmed creator fee: how it is divided, what waits to be paid out, and what waits to be burned.
 * Anyone may pay the fee out or make a buyback (they pay the gas; the money goes only where the division says).
 * The fee's owner may change the division or lock it for good.
 */
export function FeePanel({ def, version }: { def: CoinDef; version: number }) {
  const { address, isConnected } = useAccount();
  const coin = def.address as Address, fees = ADDR.fees as Address;
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState("");
  const [said, setSaid] = useState("");
  const [edit, setEdit] = useState<Row[] | null>(null);

  const load = useCallback(async () => {
    const read = (functionName: string) => client.readContract({ address: fees, abi: ABI.fees, functionName, args: [coin] } as any);
    const [owner, locked, shares, pot, last, waiting] = (await Promise.all([
      read("feeOwner"), read("locked"), read("sharesOf"), read("burnPot"), read("lastBuyback"),
      client.readContract({ address: coin, abi: ABI.token, functionName: "creatorFees" }),
    ])) as [Address, boolean, any[], bigint, bigint, bigint];
    setS({ owner, locked, rows: toRows(shares), waiting, pot, lastBuyback: Number(last) });
  }, [coin, fees]);
  useEffect(() => { void load().catch(() => {}); }, [load, version]);

  if (!s) return null;
  const mine = !!address && address.toLowerCase() === s.owner.toLowerCase();
  const run = (label: string, functionName: string, args: unknown[]) => async () => {
    if (!isConnected) return void openWalletModal();
    setSaid(""); setBusy(label);
    try { await feesCall(functionName, args); setSaid(`${label}: done.`); setEdit(null); await load(); } catch (e) { setSaid(`${label}: ${reason(e)}`); } finally { setBusy(""); }
  };
  const next = edit ? toShares(edit, address) : null;
  const wait = Math.max(0, s.lastBuyback + 60 - Math.floor(Date.now() / 1000));

  return (
    <section className="fee-panel" aria-label="The creator fee">
      <h2 className="label">Creator fee · 5% of every trade fee</h2>
      <p className="fee-split">{splitSay(s.rows, def.symbol, short(s.owner))}{s.locked ? " · locked for good" : ""}</p>
      <dl className="trade-quote">
        <div><dt>Waiting to be paid out</dt><dd>{eth(Number(formatEther(s.waiting)), 5)} ETH</dd></div>
        <div><dt>Waiting to buy back and burn</dt><dd className={s.pot > 0n ? "k-burn" : ""}>{eth(Number(formatEther(s.pot)), 5)} ETH</dd></div>
      </dl>
      <div className="fee-go">
        <button type="button" className="btn" disabled={!!busy || s.waiting === 0n} onClick={run("Pay out", "distribute", [coin])}>{busy === "Pay out" ? "Confirm in your wallet" : "Pay out"}</button>
        <button type="button" className="btn" disabled={!!busy || s.pot === 0n || wait > 0} onClick={run("Buy back and burn", "buyback", [coin])}>{busy === "Buy back and burn" ? "Confirm in your wallet" : wait > 0 && s.pot > 0n ? `Buy back in ${wait} s` : "Buy back and burn"}</button>
      </div>
      <p className="trade-note">Anyone may press these: the money goes only where the division says. A buyback spends 0.003 ETH at most, once a minute.</p>
      {mine && !s.locked && (
        edit ? (
          <div className="fee-edit">
            <SplitEditor rows={edit} onChange={setEdit} symbol={def.symbol} />
            {next?.error && <p className="pic-error">{next.error}</p>}
            <div className="fee-go">
              <button type="button" className="btn solid" disabled={!!busy || !next?.shares} onClick={run("Change the division", "setShares", [coin, next?.shares ?? []])}>{busy === "Change the division" ? "Confirm in your wallet" : "Save the division"}</button>
              <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="fee-go">
            <button type="button" className="btn" disabled={!!busy} onClick={() => setEdit(s.rows)}>Change the division</button>
            <button type="button" className="btn" disabled={!!busy} onClick={() => { if (window.confirm("Lock this division for good? Nobody, you included, will be able to change it.")) void run("Lock the division", "lockShares", [coin])(); }}>Lock it for good</button>
          </div>
        )
      )}
      {said && <p className="trade-said" aria-live="polite">{said}</p>}
    </section>
  );
}
