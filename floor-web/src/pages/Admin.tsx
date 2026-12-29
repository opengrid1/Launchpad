import { useEffect, useState } from "react";
import { formatEther, isAddress, type Address } from "viem";
import { BRAND } from "../brand";
import { adminCall, previewCollect } from "../chain/actions";
import { publicClient, reason } from "../chain/client";
import { ADDR, EXPLORER, padAbi } from "../chain/config";
import { loadTokens } from "../chain/data";
import { useLive } from "../chain/hooks";
import { useWallet } from "../chain/wallet";
import { bnb, compact, dateTime, pct, shortLong } from "../lib/format";

async function loadAdmin() {
  const read = <T,>(functionName: "admin" | "feeRecipient" | "launchesPaused" | "lpLock" | "fees") => publicClient.readContract({ address: ADDR.pad, abi: padAbi, functionName }) as Promise<T>;
  const [admin, feeRecipient, paused, lpLock, fees] = await Promise.all([read<Address>("admin"), read<Address>("feeRecipient"), read<boolean>("launchesPaused"), read<number>("lpLock"), read<bigint>("fees")]);
  return { admin, feeRecipient, paused, lpLock: Number(lpLock), fees };
}

/** The protocol admin's controls. Anyone can read the settings; only the admin wallet can change them. */
export function Admin() {
  const wallet = useWallet();
  const { data: s, reload } = useLive(loadAdmin, [], 12_000);
  const { data: tokens, reload: reloadTokens } = useLive(loadTokens, [], 20_000);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);
  const [recipient, setRecipient] = useState("");
  const [lockDays, setLockDays] = useState("");
  const [token, setToken] = useState("");
  const [percent, setPercent] = useState("100");
  const [sendTo, setSendTo] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [preview, setPreview] = useState<{ tokens: bigint; bnb: bigint } | null>(null);
  const [previewError, setPreviewError] = useState("");

  const isAdmin = !!s && !!wallet.address && wallet.address.toLowerCase() === s.admin.toLowerCase();
  const picked = tokens?.find((t) => t.address === token);
  const bps = Math.round(Number(percent) * 100);
  const bpsOk = Number.isFinite(bps) && bps >= 1 && bps <= 10_000;
  const to = (sendTo.trim() || s?.admin || "") as string;

  useEffect(() => { if (!token && tokens?.length) setToken(tokens[0].address); }, [tokens, token]);

  // Show what a collect would take before it is sent.
  useEffect(() => {
    setPreview(null); setPreviewError("");
    if (!s || !picked || !bpsOk || !isAddress(to)) return;
    let live = true;
    const id = setTimeout(() => {
      previewCollect(s.admin, picked.address, bps, to as Address).then((p) => live && setPreview(p)).catch((e) => live && setPreviewError(reason(e)));
    }, 400);
    return () => { live = false; clearTimeout(id); };
  }, [s?.admin, picked?.address, picked?.sqrtPrice.toString(), bps, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (label: string, call: Parameters<typeof adminCall>[1], done: string) => {
    setNote(null);
    const account = wallet.address ?? (await wallet.connect());
    if (!account) return;
    setBusy(label);
    try {
      const r = await adminCall(account, call);
      setNote({ ok: true, text: done, hash: r.hash });
      reload(); reloadTokens();
    } catch (e) {
      setNote({ ok: false, text: reason(e) });
    } finally {
      setBusy("");
    }
  };

  const lockSeconds = Math.round(Number(lockDays) * 86400);
  const lockOk = lockDays.trim() !== "" && Number.isFinite(lockSeconds) && lockSeconds >= 0 && lockSeconds <= 365 * 86400;
  const lockedUntil = picked ? Number(picked.pool.unlockAt) * 1000 : 0;
  const locked = lockedUntil > Date.now();

  return (
    <main className="page how admin">
      <div className="how-in">
        <p className="eyebrow">Admin</p>
        <h1 className="h-page">Protocol controls</h1>
        <p className="lead">These act on the {BRAND.name} contract on {BRAND.chain}. Only the admin wallet can use them; every use is a public transaction.</p>

        {!s && <p className="state-msg">Reading the contract…</p>}
        {s && (
          <>
            {!wallet.address && <p className="status">Connect the admin wallet to use these controls. <button className="linklike" onClick={wallet.connect}>Connect wallet</button></p>}
            {wallet.address && !isAdmin && <p className="status">The connected wallet is not the admin. You can read the settings, but the contract will refuse changes from this wallet.</p>}
            {note && <p className={"tx-note " + (note.ok ? "ok" : "bad")} role="status">{note.text}{note.hash && <> <a href={`${EXPLORER}/tx/${note.hash}`} target="_blank" rel="noreferrer">View on BscScan</a></>}</p>}

            <h2>Settings now</h2>
            <dl className="kv lined">
              <div><dt>Contract</dt><dd><a className="mono" href={`${EXPLORER}/address/${ADDR.pad}`} target="_blank" rel="noreferrer">{shortLong(ADDR.pad)}</a></dd></div>
              <div><dt>Admin</dt><dd className="mono">{shortLong(s.admin)}</dd></div>
              <div><dt>Platform fees are paid to</dt><dd className="mono">{shortLong(s.feeRecipient)}</dd></div>
              <div><dt>New launches</dt><dd>{s.paused ? "Paused" : "Open"}</dd></div>
              <div><dt>Liquidity lock for new tokens</dt><dd>{s.lpLock === 0 ? "None" : `${(s.lpLock / 86400).toFixed(2)} days`}</dd></div>
              <div><dt>Platform fees waiting</dt><dd>{bnb(Number(formatEther(s.fees)))} {BRAND.native}</dd></div>
              <div><dt>Tokens launched</dt><dd>{tokens ? tokens.length : "…"}</dd></div>
            </dl>

            <h2>Platform fees</h2>
            <p>Sends the waiting platform fees to the fee wallet. Anyone can trigger this; the money only ever goes to that wallet. Fees from trades made outside this site appear here after “Collect fees and update the floor” is pressed on the token's page.</p>
            <button className="btn dark" disabled={!!busy || s.fees === 0n} onClick={() => run("claim", { functionName: "claimFees" }, "Platform fees paid out.")}>{busy === "claim" ? "Waiting for your wallet…" : "Pay out platform fees"}</button>

            <h2>Launches</h2>
            <p>Pausing stops new tokens from being launched. Tokens that already exist keep trading.</p>
            {s.paused
              ? <button className="btn dark" disabled={!!busy} onClick={() => run("resume", { functionName: "resume" }, "Launches are open again.")}>{busy === "resume" ? "Waiting for your wallet…" : "Resume launches"}</button>
              : <button className="btn dark" disabled={!!busy} onClick={() => run("pause", { functionName: "pause" }, "Launches are paused.")}>{busy === "pause" ? "Waiting for your wallet…" : "Pause launches"}</button>}

            <h2>Fee wallet</h2>
            <p>Changes where the platform's share of the fees is paid. It does not change the fee or anyone else's share.</p>
            <label className="field"><div className="field-top"><span>New fee wallet</span></div><input value={recipient} placeholder="0x…" onChange={(e) => setRecipient(e.target.value.trim())} /></label>
            <button className="btn dark" disabled={!!busy || !isAddress(recipient)} onClick={() => run("recipient", { functionName: "setFeeRecipient", args: [recipient as Address] }, "Fee wallet changed.")}>{busy === "recipient" ? "Waiting for your wallet…" : "Change fee wallet"}</button>

            <h2>Liquidity lock</h2>
            <p>Sets how long the liquidity of tokens launched from now on is out of reach of “Collect liquidity”. It does not change tokens that already exist. The most is 365 days.</p>
            <label className="field"><div className="field-top"><span>Days</span><span>0 to 365</span></div><input inputMode="decimal" value={lockDays} placeholder="0" onChange={(e) => setLockDays(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
            <button className="btn dark" disabled={!!busy || !lockOk} onClick={() => run("lock", { functionName: "setLpLock", args: [lockSeconds] }, "Liquidity lock set for new tokens.")}>{busy === "lock" ? "Waiting for your wallet…" : "Set liquidity lock"}</button>

            <h2>Collect liquidity</h2>
            <p>Takes a share of a token's liquidity out of its pool and sends it to a wallet: that share of the price curve, of the tokens held back for higher prices, and of the {BRAND.native} behind the floor.</p>
            <p className="status warn">What is collected no longer backs the floor. If people hold the token, they lose the ability to sell that part into the pool, and at 100% they cannot sell into it at all. This cannot be undone.</p>
            <label className="field">
              <div className="field-top"><span>Token</span></div>
              <select value={token} onChange={(e) => { setToken(e.target.value); setUnderstood(false); }}>
                {(tokens ?? []).map((t) => (<option key={t.address} value={t.address}>{t.name} ({t.symbol}) · {shortLong(t.address)}</option>))}
              </select>
            </label>
            {picked && (
              <dl className="kv lined">
                <div><dt>Held by people, outside the pool</dt><dd>{pct(picked.held, 2)} of the supply</dd></div>
                <div><dt>Collectable</dt><dd>{locked ? `Locked until ${dateTime(lockedUntil)}` : "Yes, now"}</dd></div>
              </dl>
            )}
            <label className="field"><div className="field-top"><span>Share to collect, in percent</span><span>0.01 to 100</span></div><input inputMode="decimal" value={percent} onChange={(e) => { setPercent(e.target.value.replace(/[^0-9.]/g, "")); setUnderstood(false); }} /></label>
            <label className="field"><div className="field-top"><span>Send to</span><span>blank means the admin wallet</span></div><input value={sendTo} placeholder={s.admin} onChange={(e) => { setSendTo(e.target.value.trim()); setUnderstood(false); }} /></label>
            {preview && <p className="status">This would take out about <b>{bnb(Number(formatEther(preview.bnb)))} {BRAND.native}</b> and <b>{compact(Number(formatEther(preview.tokens)))} {picked?.symbol}</b> and send them to <span className="mono">{isAddress(to) ? shortLong(to) : ""}</span>.</p>}
            {previewError && <p className="tx-note bad">Not possible right now: {previewError}</p>}
            <label className="check-row"><input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} /> I understand this removes the backing of the floor for what is collected, and cannot be undone.</label>
            <button className="btn red" disabled={!!busy || !picked || !bpsOk || !isAddress(to) || !understood || locked} onClick={() => run("collect", { functionName: "collect", args: [picked!.address, bps, to as Address] }, "Liquidity collected.")}>{busy === "collect" ? "Waiting for your wallet…" : "Collect liquidity"}</button>
          </>
        )}
      </div>
    </main>
  );
}
