import { useState } from "react";
import { A, FEES, LIVE, PERMANENT, ZERO, chain } from "../config";
import { factoryAbi } from "../abi";
import { Coins } from "../components/admin/Coins";
import { loadAdminCoins, loadFly, loadInfo, loadPairs, loadPlugins } from "../components/admin/data";
import { Flywheel } from "../components/admin/Flywheel";
import { Pairs } from "../components/admin/Pairs";
import { ADMIN_ONLY, Confirm, Line, Slot } from "../components/admin/parts";
import { Plugins } from "../components/admin/Plugins";
import { Addr, Badge, Button, Card, Empty, Input, KV, Notice } from "../components/ui";
import { amount, isAddress, sameAddr, usd } from "../lib/format";
import { useLoad } from "../lib/query";
import { connect, sendTx, useWallet } from "../lib/wallet";

const factoryCall = (label: string, functionName: string, args: readonly unknown[] = []) =>
  sendTx(label, { address: A.factory, abi: factoryAbi, functionName, args });

/** A length of time in the largest unit that reads well. */
const span = (seconds: number) => (seconds % 86400 === 0 ? `${seconds / 86400} day${seconds === 86400 ? "" : "s"}` : seconds % 3600 === 0 ? `${seconds / 3600} hour${seconds === 3600 ? "" : "s"}` : `${Math.round(seconds / 60)} minutes`);
const lockOk = (minutes: string) => /^\d+$/.test(minutes.trim()) && Number(minutes) >= 3 && Number(minutes) <= 525_600;

/**
 * The platform admin console. Anyone can open it and read; the contracts check
 * the admin on every admin call, and the page switches those buttons off for
 * any other wallet.
 */
export function Admin() {
  const w = useWallet();
  const { data: info, error } = useLoad(LIVE ? ["admin", "info"] : null, loadInfo, { every: 30_000 });
  const { data: fly } = useLoad(LIVE ? ["admin", "fly"] : null, loadFly, { every: 30_000 });
  const { data: coins, error: coinsError } = useLoad(LIVE ? ["admin", "coins"] : null, loadAdminCoins, { every: 30_000 });
  const { data: pairs, error: pairsError } = useLoad(LIVE ? ["admin", "pairs"] : null, loadPairs, { every: 30_000 });
  const { data: plugins, error: pluginsError } = useLoad(LIVE ? ["admin", "plugins"] : null, loadPlugins, { every: 30_000 });
  const [feeTo, setFeeTo] = useState("");
  const [confirmFee, setConfirmFee] = useState<string | null>(null);
  const [confirmPause, setConfirmPause] = useState(false);
  const [lockMin, setLockMin] = useState("");

  if (!LIVE) return <main className="page" data-no-i18n><Empty title="Nothing to manage yet">The contracts are not deployed on {chain.name}.</Empty></main>;

  const isAdmin = sameAddr(info?.admin, w.address);
  const why = isAdmin ? undefined : ADMIN_ONLY;
  const toFurnace = sameAddr(info?.feeRecipient, A.furnace);
  const feeAddr = feeTo.trim();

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
            {PERMANENT
              ? "It is locked for good: the contract has no function that takes it out, for the admin or anyone else."
              : info?.lpLock ? `It is locked for the first ${span(info.lpLock)} after a launch. After that the admin can remove it.` : "It is not locked: the admin can remove it."}
          </p>
        </div>
        {!w.address && <Button kind="primary" disabled={w.connecting} onClick={() => connect()}>Connect wallet</Button>}
      </header>

      <div className="stack">
        {error && !info && <Notice kind="danger">Could not read the contracts: {error}</Notice>}
        {info && !isAdmin && (
          <Notice kind="warn">
            {w.address ? "This wallet is not the platform admin." : "No wallet is connected."} You can read everything on this page.
            Admin actions are switched off, and the contracts would refuse them anyway. Two actions are open to any wallet: collecting fees and pushing holder rewards.
            The admin is <Addr value={info.admin} />.
          </Notice>
        )}

        <div className="grid2">
          <Card title="Contracts">
            <KV rows={[
              ["Factory", <Addr value={A.factory} />],
              ["Hook", <Addr value={A.hook} />],
              ["Bank", <Addr value={A.bank} />],
              ["Router", <Addr value={info?.router ?? A.router} />],
              ["Lens", <Addr value={A.lens} />],
              ["Furnace", <Addr value={A.furnace} />],
              ["Holder vault", <Addr value={A.holderVault} />],
              ["Floor vault", <Addr value={A.floorVault} />],
              ["Buyback vault", <Addr value={A.buybackVault} />],
              ["Pool manager", <Addr value={A.poolManager} />],
            ]} />
          </Card>
          <Card title="Settings">
            <KV rows={[
              ["Admin", <Addr value={info?.admin} />],
              ["Owner", info ? (sameAddr(info.owner, ZERO) ? "renounced" : <Addr value={info.owner} />) : "…"],
              ["Fee recipient", info ? <span className="row gap-s" style={{ justifyContent: "flex-end" }}><Addr value={info.feeRecipient} />{toFurnace && <Badge>Furnace</Badge>}</span> : "…"],
              ["Launches", info ? (info.paused ? <span className="warn">paused</span> : <span className="up">open</span>) : "…"],
              ["Base fee", info ? <span className="num">{FEES.baseBps / 100}%: {100 - info.platformBps / 100}% creator, {info.platformBps / 100}% platform</span> : "…"],
              ["ETH price in use", info ? <span className="num">{usd(info.ethUsd, false)}</span> : "…"],
              ["Opening market cap", info ? <span className="num">{usd(info.startMcapUsd, false)}</span> : "…"],
              ["Launch fee", info ? <span className="num">{info.launchFee === 0n ? "none" : `${amount(info.launchFee, 18, 6)} ETH`}</span> : "…"],
              ["Coins launched", info ? <span className="num">{info.totalCoins}</span> : "…"],
            ]} />
          </Card>
        </div>

        <div className="grid2">
          <Card
            title="Launches"
            right={info && <Badge kind={info.paused ? "warn" : "up"}>{info.paused ? "paused" : "open"}</Badge>}
            hint="Pausing blocks new launches only. Trading, rewards and claims on existing coins keep running."
          >
            {info?.paused ? (
              <Button kind="primary" disabled={!isAdmin} title={why ?? "Lets anyone launch a coin again"} onClick={() => factoryCall("Resume launches", "resume")}>Resume launches</Button>
            ) : (
              <Button disabled={!isAdmin || !info} title={why ?? "Stops new launches until you resume them"} onClick={() => setConfirmPause(true)}>Pause launches</Button>
            )}
          </Card>

          <Card title="Fee recipient" hint="Where every coin's platform share, and any launch fee, is sent. Fees already collected stay where they went.">
            <Line>
              <Slot min={200}><Input value={feeTo} onChange={setFeeTo} placeholder="New recipient 0x…" /></Slot>
              <Button disabled={!isAdmin || !isAddress(feeAddr) || sameAddr(feeAddr, info?.feeRecipient)} title={why} onClick={() => setConfirmFee(feeAddr)}>Set recipient</Button>
              {info && !toFurnace && (
                <Button kind="primary" disabled={!isAdmin} title={why ?? "Sends the platform share to the flywheel"} onClick={() => factoryCall("Set fee recipient to the Furnace", "setFeeRecipient", [A.furnace])}>
                  Use the Furnace
                </Button>
              )}
            </Line>
            {feeAddr !== "" && !isAddress(feeAddr) && <p className="hint mt-s down">That is not a valid address.</p>}
          </Card>
        </div>

        {!PERMANENT && info?.lpLock != null && (
          <Card
            title="Liquidity lock"
            right={<Badge kind="accent">{span(info.lpLock)}</Badge>}
            hint="How long a new coin's launch liquidity stays where it is. During that time nobody can remove it, the admin included. A coin keeps the lock it launched with: changing this only affects coins launched afterwards."
          >
            <Line>
              <Slot min={160}><Input value={lockMin} onChange={setLockMin} placeholder="Minutes" numeric suffix="min" /></Slot>
              <Button
                disabled={!isAdmin || !lockOk(lockMin) || Number(lockMin) * 60 === info.lpLock} title={why ?? "Applies to coins launched from now on"}
                onClick={async () => { if (await factoryCall(`Set the liquidity lock to ${lockMin} minutes`, "setLpLock", [Math.round(Number(lockMin) * 60)])) setLockMin(""); }}
              >
                Set lock
              </Button>
            </Line>
            <p className="hint mt-s">{lockMin !== "" && !lockOk(lockMin) ? <span className="down">Between 3 minutes and 525,600 minutes (365 days).</span> : "The contract accepts 3 minutes at the least and 365 days at the most."}</p>
          </Card>
        )}

        <Flywheel info={info} fly={fly} pairs={pairs} />
        <Coins coins={coins} isAdmin={isAdmin} error={coinsError} />
        <Pairs pairs={pairs} isAdmin={isAdmin} error={pairsError} />
        <Plugins plugins={plugins} isAdmin={isAdmin} error={pluginsError} />
      </div>

      {confirmPause && (
        <Confirm title="Pause launches?" action="Pause launches" onClose={() => setConfirmPause(false)} onConfirm={() => factoryCall("Pause launches", "pause")}>
          Nobody can launch a coin until you resume. Existing coins are not affected.
        </Confirm>
      )}
      {confirmFee && (
        <Confirm
          title="Change the fee recipient?" action="Set recipient" onClose={() => setConfirmFee(null)}
          onConfirm={async () => { if (await factoryCall("Set fee recipient", "setFeeRecipient", [confirmFee])) setFeeTo(""); }}
        >
          From now on the platform share of every coin, and any launch fee, goes to {confirmFee}.
          {!sameAddr(confirmFee, A.furnace) && " This is not the Furnace, so the flywheel stops receiving fees."}
          {" "}Check the address. When there is a launch fee, launches fail if the recipient cannot receive ETH.
        </Confirm>
      )}
    </main>
  );
}
