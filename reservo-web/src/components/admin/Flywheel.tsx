import { useState, type ReactNode } from "react";
import { formatEther } from "viem";
import { A, ZERO, dep } from "../../config";
import { furnaceAbi } from "../../abi";
import { Addr, Badge, Button, Card, Input, KV, Notice } from "../ui";
import { ago, amount, isAddress, parseAmount, pct, sameAddr, short } from "../../lib/format";
import { routeTo } from "../../lib/routes";
import { sendTx, useWallet } from "../../lib/wallet";
import type { Fly, Info, Pair } from "./data";
import { Line, Slot, Step } from "./parts";

const isHex = (s: string) => /^0x([0-9a-fA-F]{2})*$/.test(s);
/** An exact ETH amount without padding zeros: 0.005, not 0.005000. */
const eth = (v: bigint) => formatEther(v);

/** The Furnace: it receives the platform share, buys the platform coin and burns it. */
export function Flywheel({ info, fly, pairs }: { info?: Info; fly?: Fly; pairs?: Pair[] }) {
  const w = useWallet();
  const [max, setMax] = useState("");
  const [mins, setMins] = useState("");
  const [floor, setFloor] = useState("");
  const [router, setRouter] = useState("");
  const [coin, setCoin] = useState("");
  const [routeAsset, setRouteAsset] = useState("");
  const [route, setRoute] = useState("");

  // the Furnace has its own admin, fixed when it was deployed
  const can = sameAddr(fly?.admin, w.address);
  const why = can ? undefined : "Only the Furnace admin wallet can do this";
  const call = (label: string, functionName: string, args: readonly unknown[]) =>
    sendTx(label, { address: A.furnace, abi: furnaceAbi, functionName, args });

  const receiving = sameAddr(info?.feeRecipient, A.furnace);
  const cron = dep.cronWallet;
  const cronSet = isAddress(cron) && !sameAddr(cron, ZERO);
  const cronOn = cronSet && sameAddr(fly?.keeper, cron);
  const official = dep.officialCoin;
  const officialSet = isAddress(official) && !sameAddr(official, ZERO);
  const offTarget = !!fly && officialSet && !sameAddr(fly.coin, official);

  const maxWei = parseAmount(max);
  const minsN = Number(mins);
  const paceOk = maxWei !== null && maxWei > 0n && maxWei <= 5n * 10n ** 16n && minsN >= 5 && minsN <= 1440;
  const floorN = Number(floor);
  const floorOk = floor !== "" && floorN >= 50 && floorN <= 100;
  const others = (pairs ?? []).filter((p) => !sameAddr(p.address, A.weth));
  // listed pair assets we know an ETH route for
  const routable = others.filter((q) => routeTo(q.address) !== null);

  return (
    <Card
      title="Flywheel"
      right={info && <Badge kind={receiving ? "up" : "warn"}>{receiving ? "receiving fees" : "not receiving fees"}</Badge>}
      hint="The Furnace holds the platform share of the fees. Its keeper buys the platform coin with it and burns the coins, at a pace capped on chain. It has no withdraw function."
    >
      {info && !receiving && (
        <div style={{ marginBottom: 12 }}>
          <Notice kind="warn">The fee recipient is not the Furnace, so collected fees do not reach the flywheel. Change it under Fee recipient.</Notice>
        </div>
      )}
      <KV rows={[
        ["Furnace", <Addr value={A.furnace} />],
        ["Furnace admin", <Addr value={fly?.admin} />],
        ["Buys and burns", fly ? (sameAddr(fly.coin, ZERO) ? "not set" : <span className="row gap-s" style={{ justifyContent: "flex-end" }}>{fly.coinSymbol && <b>${fly.coinSymbol}</b>}<Addr value={fly.coin} /></span>) : "…"],
        ["Buys through router", fly ? (sameAddr(fly.router, ZERO) ? "not set" : <Addr value={fly.router} />) : "…"],
        ["Keeper", fly ? (sameAddr(fly.keeper, ZERO) ? "not set" : <span className="row gap-s" style={{ justifyContent: "flex-end" }}><Addr value={fly.keeper} />{cronOn && <Badge kind="up">automatic</Badge>}</span>) : "…"],
        ["Pace", fly ? <span className="num">up to {eth(fly.maxPerBurn)} ETH every {Math.round(fly.minInterval / 60)} min</span> : "…"],
        ["Stock swap floor", fly ? <span className="num">{pct(fly.floorBps)} of the reference price</span> : "…"],
        ["Waiting to be spent", fly ? <span className="num">{amount(fly.pending, 18, 6)} ETH</span> : "…"],
        ["Burned so far", fly ? <span className="num">{amount(fly.burned, 18, 2)} coins for {amount(fly.spent, 18, 6)} ETH in {String(fly.burns)} buys</span> : "…"],
        ["Last burn", fly ? (fly.lastBurn ? `${ago(fly.lastBurn)} ago` : "never") : "…"],
        ...others.map((p): [string, ReactNode] => [`${p.symbol} to ETH route`, p.route && p.route !== "0x" ? <span className="mono small">{p.route.length > 30 ? `${p.route.slice(0, 22)}…` : p.route}</span> : <span className="warn">not set</span>]),
      ]} />
      {fly && w.address && !can && (
        <p className="hint mt-s">The actions below are open to the Furnace admin only ({short(fly.admin)}).</p>
      )}

      <hr className="divider" />
      <div className="grid2 gap-l">
        <Step
          title="Automatic burns"
          note={cronSet
            ? `Makes ${short(cron)} the keeper (setKeeper). The keeper can only convert and burn, inside the limits.`
            : "No keeper wallet is set in this deployment's file (cronWallet)."}
        >
          {cronOn ? <p className="muted small">On. The keeper wallet runs the flywheel.</p> : (
            <div>
              <Button kind="primary" disabled={!can || !cronSet} title={why} onClick={() => call("Turn on automatic burns", "setKeeper", [cron])}>
                Turn on automatic burns
              </Button>
            </div>
          )}
        </Step>

        <Step
          title="Burn the official coin"
          note={officialSet
            ? `Points the Furnace at this launchpad's router and the official coin ${short(official)} (setTarget).`
            : "No official coin is set in this deployment's file (officialCoin)."}
        >
          {!offTarget ? <p className="muted small">{officialSet && fly ? "Done. The Furnace buys and burns the official coin." : "Nothing to do."}</p> : (
            <div>
              <Button kind="primary" disabled={!can || !info} title={why} onClick={() => call("Point the flywheel at the official coin", "setTarget", [info!.router, official])}>
                Point at the official coin
              </Button>
            </div>
          )}
        </Step>

        <Step title="Pace" note="How much ETH one buy may spend, and the least time between two buys. Limits: at most 0.05 ETH, 5 to 1,440 minutes.">
          <Line>
            <Slot><Input value={max} onChange={setMax} numeric placeholder="Max per buy" suffix="ETH" /></Slot>
            <Slot><Input value={mins} onChange={setMins} numeric placeholder="Time between buys" suffix="min" /></Slot>
            <Button disabled={!can || !paceOk} title={why} onClick={() => call("Set flywheel pace", "setLimits", [maxWei!, BigInt(Math.round(minsN * 60))])}>Set pace</Button>
          </Line>
        </Step>

        <Step title="Stock swap floor" note="The least a swap of a pair asset to ETH must return, as a share of the price on file. 50 to 100.">
          <Line>
            <Slot><Input value={floor} onChange={setFloor} numeric placeholder="Share of the reference price" suffix="%" /></Slot>
            <Button disabled={!can || !floorOk} title={why} onClick={() => call("Set stock swap floor", "setFloor", [Math.round(floorN * 100)])}>Set floor</Button>
          </Line>
        </Step>

        <Step title="Swap route for a pair asset" note="The pools the keeper swaps a pair asset through to reach ETH. Without a route, fees paid in that asset wait in the Furnace. Enter 0x to clear one.">
          {routable.length > 0 && (
            <div className="chips">
              {routable.map((q) => (
                <button key={q.address} type="button" className="chip tap" onClick={() => { setRouteAsset(q.address); setRoute(routeTo(q.address) ?? ""); }}>{q.symbol}: use the known route</button>
              ))}
            </div>
          )}
          <Line>
            <Slot><Input value={routeAsset} onChange={setRouteAsset} placeholder="Pair asset 0x…" /></Slot>
            <Slot><Input value={route} onChange={setRoute} placeholder="Path bytes 0x…" /></Slot>
            <Button disabled={!can || !isAddress(routeAsset.trim()) || !isHex(route.trim())} title={why} onClick={() => call("Set swap route", "setRoute", [routeAsset.trim(), route.trim()])}>Set route</Button>
          </Line>
        </Step>

        <Step title="After a launchpad redeploy" note="Points this same Furnace at a new router and the coin to buy back, which must be an ETH-paired coin of that launchpad. Then set the new factory's fee recipient to the Furnace.">
          <Line>
            <Slot><Input value={router} onChange={setRouter} placeholder="New router 0x…" /></Slot>
            <Slot><Input value={coin} onChange={setCoin} placeholder="Coin to buy back 0x…" /></Slot>
            <Button disabled={!can || !isAddress(router.trim()) || !isAddress(coin.trim())} title={why} onClick={() => call("Point the flywheel", "setTarget", [router.trim(), coin.trim()])}>Set target</Button>
          </Line>
        </Step>
      </div>
    </Card>
  );
}
