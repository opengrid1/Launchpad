import { useState } from "react";
import { A, LIVE, NATIVE, chain } from "../config";
import { ADMIN_ONLY, Confirm, Line, Slot } from "../components/admin/parts";
import { Addr, Badge, Button, Card, Empty, Input, KV, Notice } from "../components/ui";
import { pc } from "../lib/chain";
import { PAD, floorAbi, nativeUsd } from "../lib/floor";
import { amount, isAddress, sameAddr, usd } from "../lib/format";
import { useLoad } from "../lib/query";
import { connect, sendTx, useWallet } from "../lib/wallet";

const padCall = (label: string, functionName: "pause" | "resume" | "claimFees" | "setFeeRecipient" | "setLpLock", args: readonly unknown[] = []) =>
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
 * It covers launches, the fee recipient, paying out the platform's fees and the liquidity lock. Withdrawing a
 * token's liquidity is not offered here.
 */
export function FloorAdmin() {
  const w = useWallet();
  const { data: info, error } = useLoad(LIVE ? ["floor-admin", "info"] : null, loadInfo, { every: 20_000 });
  const [feeTo, setFeeTo] = useState("");
  const [confirmFee, setConfirmFee] = useState<string | null>(null);
  const [confirmPause, setConfirmPause] = useState(false);
  const [lockMin, setLockMin] = useState("");
  const isAdmin = sameAddr(info?.admin, w.address);
  const why = isAdmin ? undefined : ADMIN_ONLY;
  const feeAddr = feeTo.trim();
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
    </main>
  );
}
