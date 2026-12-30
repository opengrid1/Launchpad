import { useEffect, useState } from "react";
import type { Address } from "viem";
import { A, LIVE, NATIVE, chain } from "../config";
import { ADMIN_ONLY, Confirm, Line, Slot } from "../components/admin/parts";
import { Addr, Badge, Button, Card, Empty, Input, KV, Notice } from "../components/ui";
import { pc } from "../lib/chain";
import { loadCoins } from "../lib/coins";
import { errorText } from "../lib/errors";
import { PAD, floorAbi, nativeUsd } from "../lib/floor";
import { amount, isAddress, sameAddr, usd } from "../lib/format";
import { useLoad } from "../lib/query";
import { connect, sendTx, useWallet } from "../lib/wallet";

const padCall = (label: string, functionName: "pause" | "resume" | "claimFees" | "setFeeRecipient" | "setLpLock" | "collect", args: readonly unknown[] = []) =>
  sendTx(label, { address: PAD(), abi: floorAbi, functionName, args } as never);

/** A length of time in the largest unit that reads well. */
const span = (seconds: number) => (seconds === 0 ? "none" : seconds % 86400 === 0 ? `${seconds / 86400} day${seconds === 86400 ? "" : "s"}` : seconds % 3600 === 0 ? `${seconds / 3600} hour${seconds === 3600 ? "" : "s"}` : `${Math.round(seconds / 60)} minutes`);
const lockOk = (minutes: string) => /^\d+$/.test(minutes.trim()) && Number(minutes) <= 525_600;

/** What the floor contract says about itself and its admin's settings. */
async function loadInfo() {
  const pad = { address: PAD(), abi: floorAbi } as const;
  const [admin, feeRecipient, paused, lpLock, fees, count, start, okb] = await Promise.all([
    pc.readContract({ ...pad, functionName: "admin" }),
    pc.readContract({ ...pad, functionName: "feeRecipient" }),
    pc.readContract({ ...pad, functionName: "launchesPaused" }),
    pc.readContract({ ...pad, functionName: "lpLock" }),
    pc.readContract({ ...pad, functionName: "fees" }),
    pc.readContract({ ...pad, functionName: "count" }),
    pc.readContract({ ...pad, functionName: "startTick" }),
    nativeUsd(),
  ]);
  return { admin, feeRecipient, paused, lpLock: Number(lpLock), fees, count: Number(count), startMcapUsd: (1e9 / Math.pow(1.0001, Number(start))) * okb };
}

/**
 * The platform admin console of a deployment on the floor contract. Anyone can open it and read; the
 * contract checks the admin on every admin call, and the page switches those buttons off for any other wallet.
 * It covers launches, the fee recipient, paying out the platform's fees, the liquidity lock, and withdrawing a
 * token's liquidity, which the docs and every token's page say the platform can do.
 */
export function FloorAdmin() {
  const w = useWallet();
  const { data: info, error } = useLoad(LIVE ? ["floor-admin", "info"] : null, loadInfo, { every: 20_000 });
  const { data: listed } = useLoad(LIVE ? ["floor-admin", "coins"] : null, () => loadCoins(0, 500), { every: 30_000 });
  const coins = listed?.coins ?? [];
  const [feeTo, setFeeTo] = useState("");
  const [confirmFee, setConfirmFee] = useState<string | null>(null);
  const [confirmPause, setConfirmPause] = useState(false);
  const [lockMin, setLockMin] = useState("");
  const [token, setToken] = useState("");
  const [percent, setPercent] = useState("100");
  const [sendTo, setSendTo] = useState("");
  const [confirmCollect, setConfirmCollect] = useState(false);
  const [preview, setPreview] = useState<{ tokens: bigint; native: bigint } | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [unlockAt, setUnlockAt] = useState<number | null>(null);

  useEffect(() => { if (!token && coins.length) setToken(coins[0].address); }, [coins, token]);

  const isAdmin = sameAddr(info?.admin, w.address);
  const why = isAdmin ? undefined : ADMIN_ONLY;
  const feeAddr = feeTo.trim();
  const picked = coins.find((c) => c.address === token);
  const bps = Math.round(Number(percent) * 100);
  const bpsOk = Number.isFinite(bps) && bps >= 1 && bps <= 10_000;
  const to = sendTo.trim() || info?.admin || "";
  const locked = unlockAt != null && unlockAt * 1000 > Date.now();

  // when the picked token's liquidity comes within the admin's reach
  useEffect(() => {
    setUnlockAt(null);
    if (!picked) return;
    let live = true;
    pc.readContract({ address: PAD(), abi: floorAbi, functionName: "state", args: [picked.address] }).then((s) => live && setUnlockAt(Number(s[0].unlockAt))).catch(() => {});
    return () => { live = false; };
  }, [picked?.address]);

  // what a withdrawal would take out, run on the live pool as the admin and undone, before anything is sent
  useEffect(() => {
    setPreview(null); setPreviewError("");
    if (!info || !picked || !bpsOk || !isAddress(to)) return;
    let live = true;
    const id = setTimeout(() => {
      pc.simulateContract({ address: PAD(), abi: floorAbi, functionName: "collect", args: [picked.address, bps, to as Address], account: info.admin })
        .then((r) => live && setPreview({ tokens: r.result[0], native: r.result[1] }))
        .catch((e) => live && setPreviewError(errorText(e)));
    }, 400);
    return () => { live = false; clearTimeout(id); };
  }, [info?.admin, picked?.address, picked?.main.sqrtPriceX96.toString(), bps, to]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!LIVE) return <main className="page" data-no-i18n><Empty title="Nothing to manage yet">The contract is not deployed on {chain.name}.</Empty></main>;

  return (
    <main className="page" data-no-i18n>
      <header className="spread wrap" style={{ marginBottom: 14 }}>
        <div>
          <div className="row wrap">
            <h1 className="title">Platform admin</h1>
            {info && <Badge kind={isAdmin ? "accent" : undefined}>{isAdmin ? "admin" : "read only"}</Badge>}
          </div>
          <p className="muted small mt-s">
            {chain.name}. Liquidity is held by the launchpad contract.{" "}
            {info?.lpLock ? `A new token's liquidity is locked for the first ${span(info.lpLock)} after its launch. After that the admin can withdraw it.` : "New tokens launch with no lock: the admin can withdraw their liquidity."}
          </p>
        </div>
        {!w.address && <Button kind="primary" disabled={w.connecting} onClick={() => connect()}>Connect wallet</Button>}
      </header>

      <div className="stack">
        {error && !info && <Notice kind="danger">Could not read the contract: {error}</Notice>}
        {info && !isAdmin && (
          <Notice kind="warn">
            {w.address ? "This wallet is not the platform admin." : "No wallet is connected."} You can read everything on this page.
            Admin actions are switched off, and the contract would refuse them anyway. One action is open to any wallet: paying out the platform's fees, which only ever go to the fee recipient.
            The admin is <Addr value={info.admin} />.
          </Notice>
        )}

        <div className="grid2">
          <Card title="Contracts">
            <KV rows={[
              ["Launchpad", <Addr value={PAD()} />],
              ["Pool manager", <Addr value={A.poolManager} />],
            ]} />
          </Card>
          <Card title="Settings">
            <KV rows={[
              ["Admin", <Addr value={info?.admin} />],
              ["Fee recipient", <Addr value={info?.feeRecipient} />],
              ["Launches", info ? (info.paused ? <span className="warn">paused</span> : <span className="up">open</span>) : "…"],
              ["Trade fee", <span className="num">3%: 1% floor, 1% creator, 1% platform</span>],
              ["Opening market cap", info ? <span className="num">{usd(info.startMcapUsd, false)}</span> : "…"],
              ["Liquidity lock for new tokens", info ? <span className="num">{span(info.lpLock)}</span> : "…"],
              ["Platform fees waiting", info ? <span className="num">{amount(info.fees, 18, 6)} {NATIVE}</span> : "…"],
              ["Tokens launched", info ? <span className="num">{info.count}</span> : "…"],
            ]} />
          </Card>
        </div>

        <div className="grid2">
          <Card
            title="Launches"
            right={info && <Badge kind={info.paused ? "warn" : "up"}>{info.paused ? "paused" : "open"}</Badge>}
            hint="Pausing blocks new launches only. Trading and claims on existing tokens keep running."
          >
            {info?.paused ? (
              <Button kind="primary" disabled={!isAdmin} title={why ?? "Lets anyone launch a token again"} onClick={() => padCall("Resume launches", "resume")}>Resume launches</Button>
            ) : (
              <Button disabled={!isAdmin || !info} title={why ?? "Stops new launches until you resume them"} onClick={() => setConfirmPause(true)}>Pause launches</Button>
            )}
          </Card>

          <Card title="Fee recipient" hint="Where the platform's 1% of every trade is sent. Fees already paid out stay where they went.">
            <Line>
              <Slot min={200}><Input value={feeTo} onChange={setFeeTo} placeholder="New recipient 0x…" /></Slot>
              <Button disabled={!isAdmin || !isAddress(feeAddr) || sameAddr(feeAddr, info?.feeRecipient)} title={why} onClick={() => setConfirmFee(feeAddr)}>Set recipient</Button>
            </Line>
            {feeAddr !== "" && !isAddress(feeAddr) && <p className="hint mt-s down">That is not a valid address.</p>}
          </Card>
        </div>

        <div className="grid2">
          <Card title="Platform fees" hint="Sends the waiting platform fees to the fee recipient. Any wallet can trigger this; the money only ever goes to that address. Fees from a token's trades show here after its next trade on this site.">
            <Button disabled={!info || info.fees === 0n} onClick={() => padCall("Pay out platform fees", "claimFees")}>Pay out platform fees</Button>
          </Card>

          <Card
            title="Liquidity lock"
            right={info && <Badge kind="accent">{span(info.lpLock)}</Badge>}
            hint="How long a new token's liquidity stays out of the admin's reach. A token keeps the lock it launched with: changing this only affects tokens launched afterwards."
          >
            <Line>
              <Slot min={160}><Input value={lockMin} onChange={setLockMin} placeholder="Minutes" numeric suffix="min" /></Slot>
              <Button
                disabled={!isAdmin || !info || !lockOk(lockMin) || Number(lockMin) * 60 === info.lpLock} title={why ?? "Applies to tokens launched from now on"}
                onClick={async () => { if (await padCall(`Set the liquidity lock to ${lockMin} minutes`, "setLpLock", [Math.round(Number(lockMin) * 60)])) setLockMin(""); }}
              >
                Set lock
              </Button>
            </Line>
            <p className="hint mt-s">{lockMin !== "" && !lockOk(lockMin) ? <span className="down">Between 0 and 525,600 minutes (365 days).</span> : "0 is no lock. The contract accepts 365 days at the most."}</p>
          </Card>
        </div>


        <Card
          title="Withdraw liquidity"
          hint="Takes a share of a token's liquidity out of its pool: the price curve, the tokens held back, and the coin behind its floor. What is taken no longer backs the floor, and with all of it gone the token can no longer be sold into that pool. It cannot be put back."
        >
          {coins.length === 0 ? <p className="muted">No tokens have been launched yet.</p> : (
            <>
              <Line>
                <Slot min={220}>
                  <select className="input" value={token} onChange={(e) => setToken(e.target.value)} aria-label="Token">
                    {coins.map((c) => <option key={c.address} value={c.address}>{c.symbol} · {c.name} · {c.address.slice(0, 6)}…{c.address.slice(-4)}</option>)}
                  </select>
                </Slot>
                <Slot min={110}><Input value={percent} onChange={setPercent} placeholder="Percent" numeric suffix="%" /></Slot>
                <Slot min={220}><Input value={sendTo} onChange={setSendTo} placeholder="Send to 0x… (the admin, if left empty)" /></Slot>
                <Button kind="danger" disabled={!isAdmin || !picked || !bpsOk || !isAddress(to) || locked || !preview} title={why} onClick={() => setConfirmCollect(true)}>Withdraw</Button>
              </Line>
              <p className="hint mt-s">
                {!bpsOk ? <span className="down">A share between 0.01% and 100%.</span>
                  : sendTo.trim() !== "" && !isAddress(sendTo.trim()) ? <span className="down">That is not a valid address.</span>
                  : locked ? <span className="down">This token's liquidity is locked until {new Date(unlockAt! * 1000).toLocaleString()}.</span>
                  : preview ? <>This would take out about <b>{amount(preview.native, 18, 6)} {NATIVE}</b> and <b>{amount(preview.tokens, 18, 0)} {picked?.symbol}</b>, and send them to <Addr value={to} />.</>
                  : previewError ? <span className="down">{previewError}</span> : "Working out what this would take…"}
              </p>
            </>
          )}
        </Card>
      </div>

      {confirmPause && (
        <Confirm title="Pause launches?" action="Pause launches" onClose={() => setConfirmPause(false)} onConfirm={() => padCall("Pause launches", "pause")}>
          Nobody can launch a token until you resume. Existing tokens are not affected.
        </Confirm>
      )}
      {confirmFee && (
        <Confirm
          title="Change the fee recipient?" action="Set recipient" onClose={() => setConfirmFee(null)}
          onConfirm={async () => { if (await padCall("Set fee recipient", "setFeeRecipient", [confirmFee])) setFeeTo(""); }}
        >
          From now on the platform's share of every trade goes to {confirmFee}. Check the address: it must be able to receive {NATIVE}.
        </Confirm>
      )}
      {confirmCollect && picked && preview && (
        <Confirm
          danger title={`Withdraw ${percent}% of ${picked.symbol}'s liquidity?`} action="Withdraw" onClose={() => setConfirmCollect(false)}
          onConfirm={() => padCall(`Withdraw ${percent}% of ${picked.symbol}'s liquidity`, "collect", [picked.address, bps, to])}
        >
          About {amount(preview.native, 18, 6)} {NATIVE} and {amount(preview.tokens, 18, 0)} {picked.symbol} leave the pool and go to {to}.
          That {NATIVE} no longer backs {picked.symbol}'s floor{bps === 10_000 ? ", and holders can no longer sell into this pool" : ""}. This cannot be undone.
        </Confirm>
      )}
    </main>
  );
}
