import { LAB, say } from "../lib/skin";
import { PATHS } from "../lib/paths";
import { Link } from "react-router-dom";
import { A, BRAND, FEES, LIVE, ZERO, dep, explorer, NATIVE } from "../config";
import { loadBurns, loadFly, loadInfo } from "../components/admin/data";
import { Addr, Card, Empty, KV } from "../components/ui";
import { ago, amount, isAddress, sameAddr, units } from "../lib/format";
import { useLoad } from "../lib/query";

/** A count of coins in full: every digit of a burn matters. */
const whole = (n: number) => Math.round(n).toLocaleString("en-US");

/** The flywheel in public: what the platform's share of the fees has bought back and burned. */
export function FlywheelPage() {
  const { data: fly, error } = useLoad(LIVE ? ["fly"] : null, loadFly, { every: 30_000 });
  const { data: info } = useLoad(LIVE ? ["admin-info"] : null, loadInfo, { every: 60_000 });
  const set = !!fly && !sameAddr(fly.coin, ZERO);
  const receiving = sameAddr(info?.feeRecipient, A.furnace);
  // every burn of the coin counts, whoever made it: the flywheel contract, or a wallet burning what it bought
  const coin = set ? fly!.coin : isAddress(dep.officialCoin) && !sameAddr(dep.officialCoin, ZERO) ? dep.officialCoin : undefined;
  const { data: all } = useLoad(coin ? ["burns", coin] : null, () => loadBurns(coin!), { every: 60_000 });
  const burned = all ? units(all.burned) : fly ? units(fly.burned) : 0;
  const before = all ? units(all.supply) + units(all.burned) : 1e9;
  const burnedPct = before > 0 ? (burned / before) * 100 : 0;
  const last = all?.burns[0]?.time ?? fly?.lastBurn ?? 0;
  return (
    <main className="page">
      <h1 className="title">{say("Flywheel", "Buyback and burn", "Buyback and burn")}</h1>
      <p className="sub" style={{ margin: "10px 0 22px", maxWidth: "62ch" }}>
        {LAB && !set
          ? `The platform's ${FEES.platformPct}% of the trade fee goes to a contract that can only buy the platform's token and burn it. That token is not set yet, so the fees wait in the contract. Nobody can withdraw from it.`
          : <>The platform's {FEES.platformPct}% of the base fee goes to a contract that buys {fly?.coinSymbol ? `$${fly.coinSymbol}` : `the ${BRAND.name} ${LAB ? "token" : "coin"}`} and burns it. Nobody can withdraw from it.</>}
      </p>
      {!LIVE ? <Empty title="Not live yet">The flywheel starts with the contracts.</Empty> : error && !fly ? <Empty title="Could not load the flywheel">{error}</Empty> : (
        <>
          <div className="figs">
            <div className="fig"><span>burned so far</span><b>{fly ? whole(burned) : "…"}</b><small>{fly ? `${burnedPct.toFixed(burnedPct < 1 ? 3 : 2)}% of the supply` : ""}</small></div>
            <div className="fig"><span>supply now</span><b>{all ? whole(units(all.supply)) : "…"}</b><small>{all ? `${all.burns.length} ${all.burns.length === 1 ? "burn" : "burns"}` : ""}</small></div>
            <div className="fig"><span>waiting in the contract</span><b>{fly ? `${amount(fly.pending, 18, 4)} ${NATIVE}` : "…"}</b><small>{fly ? `up to ${amount(fly.maxPerBurn, 18, 4)} ${NATIVE} a buy` : ""}</small></div>
            <div className="fig"><span>last burn</span><b>{fly ? (last ? `${ago(last)} ago` : "never") : "…"}</b><small>{fly ? `the contract: at most one every ${Math.round(fly.minInterval / 60)} min` : ""}</small></div>
          </div>

          <Card title="The contract">
            <KV rows={[
              ["Buys and burns", set ? <Link className="acc" to={PATHS.coin(fly!.coin)}>${fly!.coinSymbol || (LAB ? "token" : "coin")}</Link> : "not set yet"],
              ["Receiving the platform fees", info ? (receiving ? "yes" : "not right now") : "…"],
              ["Lowest price it accepts", fly ? `${fly.floorBps / 100}% of the pool price` : "…"],
              ["Contract", <Addr value={A.furnace} />],
            ]} />
            <p className="hint mt">The pace limits are set on chain. The contract has no way to send its balance anywhere but into a buyback.</p>
          </Card>

          <Card className="burns" title="Burns" hint={LAB ? "Every burn of the token, newest first. A burn destroys the tokens: the supply goes down for good." : "Every burn of the coin, newest first. A burn destroys the coins: the supply goes down for good."}>
            {!all ? <p className="muted small">Loading…</p> : all.burns.length === 0 ? <p className="muted small">No burn yet.</p> : (
              <div className="burnlist">
                {all.burns.map((b) => (
                  <a key={b.tx} href={explorer.tx(b.tx)} target="_blank" rel="noreferrer">
                    <b className="num">{whole(units(b.amount))}</b>
                    <span>{sameAddr(b.from, A.furnace) ? "the flywheel contract" : "a buyback from fees"}</span>
                    <em>{b.time ? `${ago(b.time)} ago` : ""}</em>
                  </a>
                ))}
              </div>
            )}
            {fly && all && <p className="hint mt">The flywheel contract itself has spent {amount(fly.spent, 18, 4)} {NATIVE} in {String(fly.burns)} {fly.burns === 1n ? "buy" : "buys"}.</p>}
          </Card>
        </>
      )}
    </main>
  );
}
