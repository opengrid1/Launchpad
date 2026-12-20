import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseAbi, type Address } from "viem";

import { Copy } from "../components/Copy";
import { publicClient } from "../lib/client";
import { ADDRESSES, BRAND, env, FEES, FURNACE, INK_OFFICIAL } from "../lib/env";
import { hype, num, short, wei } from "../lib/format";

const FURNACE_ABI = parseAbi([
  "function coin() view returns (address)",
  "function totalBurned() view returns (uint256)",
  "function totalEthSpent() view returns (uint256)",
  "function burns() view returns (uint256)",
  "function pending() view returns (uint256)",
  "function lastBurn() view returns (uint256)",
]);
const COIN_ABI = parseAbi(["function symbol() view returns (string)"]);
const FACTORY_ABI = parseAbi(["function feeRecipient() view returns (address)"]);

/** The Furnace's lifetime totals when the launchpad became Octink (block 64265119): the burns before
 *  were of the Inkreum coins, so the site counts from here. The contract's own totals are unchanged. */
const BASE = { burned: 3526349385642604249313792n, spent: 24753412049119963n, burns: 12 };
const since = (v: bigint, b: bigint) => (v > b ? v - b : 0n);

export type FurnaceView = { address: Address; coin: Address; symbol: string; burned: bigint; spent: bigint; burns: number; pending: bigint; lastBurn: number; running: boolean };

/** The Furnace, read on-chain. `running` only while the factory sends the platform share to it. */
export function useFurnace() {
  return useQuery({
    queryKey: ["furnace", FURNACE],
    enabled: !!FURNACE,
    refetchInterval: 60_000,
    queryFn: async (): Promise<FurnaceView> => {
      const f = FURNACE as Address;
      const [coin, burned, spent, burns, pending, lastBurn, recipient] = (await publicClient.multicall({ allowFailure: false, contracts: [
        { address: f, abi: FURNACE_ABI, functionName: "coin" },
        { address: f, abi: FURNACE_ABI, functionName: "totalBurned" },
        { address: f, abi: FURNACE_ABI, functionName: "totalEthSpent" },
        { address: f, abi: FURNACE_ABI, functionName: "burns" },
        { address: f, abi: FURNACE_ABI, functionName: "pending" },
        { address: f, abi: FURNACE_ABI, functionName: "lastBurn" },
        { address: ADDRESSES.factory, abi: FACTORY_ABI, functionName: "feeRecipient" },
      ] })) as [Address, bigint, bigint, bigint, bigint, bigint, Address];
      const symbol = (await publicClient.readContract({ address: coin, abi: COIN_ABI, functionName: "symbol" }).catch(() => "")) as string;
      return { address: f, coin, symbol, burned: since(burned, BASE.burned), spent: since(spent, BASE.spent), burns: Math.max(0, Number(burns) - BASE.burns), pending, lastBurn: Number(lastBurn), running: recipient.toLowerCase() === f.toLowerCase() };
    },
  });
}

const STEPS = [
  ["Every trade pays the fee", `On every coin, ${FEES.platformPct}% of the fee is the platform share.`],
  ["The Furnace collects it", "A contract receives the platform share. Fees paid in a stock are swapped to ETH first, at no less than 90% of the reference price."],
  ["It buys the platform coin", "In small buys spaced out over time: at most 0.05 ETH a buy and at least 5 minutes apart, so each buy moves the price less and is harder to front-run."],
  ["And burns it", "Every coin it buys is destroyed. The Furnace has no function to withdraw its ETH or coins."],
] as const;

/** The flywheel explained, with the Furnace's live numbers when it is set up. */
export function Flywheel({ compact = false }: { compact?: boolean }) {
  const { data: f } = useFurnace();
  // The coins burned so far are from before the rebrand; they are not named until Octink's own coin is live.
  const named = !!f?.symbol && !/^(INU|INKREUM)$/.test(f.symbol);
  const sym = named ? `$${f!.symbol}` : "the platform coin";
  const unit = named ? f!.symbol : "coins";
  return (
    <section className={"k-fixed k-fly" + (compact ? " compact" : "")}>
      <h2>The flywheel</h2>
      <p className="k-fly-lead">The platform's {FEES.platformPct}% of every fee, on every coin, buys {sym} and burns it. More trading on {BRAND.name} means more of it bought and burned.</p>
      {f && (
        <dl className="k-fly-nums">
          <div><dt>Burned</dt><dd>{num(wei(f.burned))} {unit}</dd></div>
          <div><dt>ETH spent on buybacks</dt><dd>{hype(wei(f.spent), 5)} ETH</dd></div>
          <div><dt>Buybacks</dt><dd>{num(f.burns, 0)}</dd></div>
          <div><dt>Waiting for the next buy</dt><dd>{hype(wei(f.pending), 5)} ETH</dd></div>
        </dl>
      )}
      {!compact && <ol className="k-fly-steps">{STEPS.map(([b, s]) => <li key={b}><b>{b}</b><span>{s}</span></li>)}</ol>}
      {f && (
        <p className="k-note">
          Furnace <a className="acc" href={`${env.explorerUrl}/address/${f.address}`} target="_blank" rel="noreferrer">{short(f.address)}</a>
          {f.running ? ` · receiving the platform share · buying ${sym}` : " · not yet receiving the platform share"}
          .
        </p>
      )}
    </section>
  );
}

/** Contract row for the docs. */
export function FurnaceAddress() {
  if (!FURNACE) return null;
  return <div><dt>Furnace</dt><dd><Copy value={FURNACE} full /></dd></div>;
}

const ADMIN_ABI = parseAbi([
  "function keeper() view returns (address)",
  "function router() view returns (address)",
  "function coin() view returns (address)",
  "function maxPerBurn() view returns (uint256)",
  "function minInterval() view returns (uint256)",
  "function floorBps() view returns (uint16)",
]);
/** The Inkreum keeper wallet the Vercel cron signs with. */
export const KEEPER_WALLET = "0x00A683A7fFAE5C3fac1914750CB3D5326f392D26";
type FurnaceFn = "setKeeper" | "setTarget" | "setLimits" | "setFloor";

/** /admin: the Furnace's settings and its admin actions (the admin wallet signs). */
export function FurnaceAdmin({ run }: { run: (label: string, fn: FurnaceFn, args: unknown[]) => () => Promise<void> }) {
  const { data: f } = useFurnace();
  const { data: s } = useQuery({
    queryKey: ["furnace-admin", FURNACE],
    enabled: !!FURNACE,
    refetchInterval: 30_000,
    queryFn: async () => {
      const a = FURNACE as Address;
      const [keeper, router, coin, maxPerBurn, minInterval, floorBps] = (await publicClient.multicall({ allowFailure: false, contracts: (["keeper", "router", "coin", "maxPerBurn", "minInterval", "floorBps"] as const).map((functionName) => ({ address: a, abi: ADMIN_ABI, functionName })) })) as [Address, Address, Address, bigint, bigint, number];
      return { keeper, router, coin, maxPerBurn, minInterval: Number(minInterval), floorBps: Number(floorBps) };
    },
  });
  const [t, setT] = useState({ router: "", coin: "", max: "", mins: "" });
  if (!FURNACE) return null;
  const isAddr = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);
  const keeperOk = !!s && s.keeper.toLowerCase() === KEEPER_WALLET.toLowerCase();
  const paceOk = Number(t.max) > 0 && Number(t.max) <= 0.05 && Number(t.mins) >= 5 && Number(t.mins) <= 1440;
  return (
    <section className="sec">
      <div className="sec-h"><h2>Flywheel</h2><span className={"tag " + (f?.running ? "up" : "")}>{f?.running ? "receiving fees" : "not receiving fees"}</span></div>
      <div className="panel"><dl className="kv">
        <dt>Furnace</dt><dd><Copy value={FURNACE} full /></dd>
        <dt>Buys and burns</dt><dd>{s ? <Copy value={s.coin} /> : "…"}</dd>
        <dt>Router</dt><dd>{s ? <Copy value={s.router} /> : "…"}</dd>
        <dt>Keeper</dt><dd>{s ? <><Copy value={s.keeper} />{keeperOk ? <span className="up"> · automatic burns on</span> : <span className="down"> · not the cron wallet</span>}</> : "…"}</dd>
        <dt>Pace</dt><dd>{s ? `up to ${hype(wei(s.maxPerBurn), 4)} ETH every ${Math.round(s.minInterval / 60)} min` : "…"}</dd>
        <dt>Stock swap floor</dt><dd>{s ? `${s.floorBps / 100}% of the reference price` : "…"}</dd>
        <dt>Burned so far</dt><dd>{f ? `${num(wei(f.burned))} coins · ${hype(wei(f.spent), 6)} ETH · ${f.burns} buys` : "…"}</dd>
      </dl></div>
      <div className="steps two">
        <div className="step">
          <div className="step-h"><h3>Automatic burns</h3></div>
          {keeperOk ? <p className="note">On. The cron wallet {short(KEEPER_WALLET)} runs push, convert and burn every 10 minutes.</p> : <button className="btn acc" onClick={run("Turn on automatic burns", "setKeeper", [KEEPER_WALLET])}>Turn on automatic burns</button>}
          <p className="note">Makes the cron wallet {short(KEEPER_WALLET)} the Furnace keeper. It can only run the flywheel within its limits; it cannot withdraw anything.</p>
        </div>
        {s && s.coin.toLowerCase() !== INK_OFFICIAL.toLowerCase() && <div className="step">
          <div className="step-h"><h3>Burn the official coin</h3></div>
          <button className="btn acc" onClick={run("Point the flywheel at the official coin", "setTarget", [ADDRESSES.router, INK_OFFICIAL])}>Point the flywheel at the official coin</button>
          <p className="note">From now on the Furnace buys and burns the official coin ({short(INK_OFFICIAL)}).</p>
        </div>}
        <div className="step">
          <div className="step-h"><h3>Pace</h3></div>
          <div className="row"><input className="inp" placeholder="max ETH per buy, up to 0.05" value={t.max} onChange={(e) => setT({ ...t, max: e.target.value })} /><input className="inp" placeholder="minutes apart, 5 or more" value={t.mins} onChange={(e) => setT({ ...t, mins: e.target.value })} /><button className="btn" disabled={!paceOk} onClick={run("Set flywheel pace", "setLimits", [BigInt(Math.round(Number(t.max) * 1e18)), BigInt(Math.round(Number(t.mins) * 60))])}>Set</button></div>
        </div>
        <div className="step">
          <div className="step-h"><h3>After a launchpad redeploy</h3></div>
          <div className="row"><input className="inp" placeholder="new router 0x…" value={t.router} onChange={(e) => setT({ ...t, router: e.target.value })} /><input className="inp" placeholder="platform coin 0x…" value={t.coin} onChange={(e) => setT({ ...t, coin: e.target.value })} /><button className="btn" disabled={!isAddr(t.router) || !isAddr(t.coin)} onClick={run("Point the flywheel", "setTarget", [t.router, t.coin])}>Set</button></div>
          <p className="note">Points this same Furnace at the new router and the coin to buy back (an ETH-paired coin of that launchpad). Then set the new factory's fee recipient to the Furnace.</p>
        </div>
      </div>
    </section>
  );
}
