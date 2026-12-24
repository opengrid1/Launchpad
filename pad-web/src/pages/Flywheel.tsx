import { Link } from "react-router-dom";
import { A, BRAND, FEES, LIVE, ZERO } from "../config";
import { loadFly, loadInfo } from "../components/admin/data";
import { NavFlywheel } from "../components/icons";
import { Addr, Card, Empty, KV } from "../components/ui";
import { ago, amount, num, sameAddr, units } from "../lib/format";
import { useLoad } from "../lib/query";

/** The flywheel in public: what the platform's share of the fees has bought back and burned. */
export function FlywheelPage() {
  const { data: fly, error } = useLoad(LIVE ? ["fly"] : null, loadFly, { every: 30_000 });
  const { data: info } = useLoad(LIVE ? ["admin-info"] : null, loadInfo, { every: 60_000 });
  const set = !!fly && !sameAddr(fly.coin, ZERO);
  const receiving = sameAddr(info?.feeRecipient, A.furnace);
  const burnedPct = fly ? (units(fly.burned) / 1e9) * 100 : 0;
  return (
    <main className="page">
      <span className="lbadge"><NavFlywheel size={13} />Flywheel</span>
      <h1 className="title" style={{ marginTop: 8 }}>Every trade feeds the burn</h1>
      <p className="sub" style={{ margin: "10px 0 22px", maxWidth: "62ch" }}>
        The platform's {FEES.platformPct}% of the base fee goes to a contract that buys {fly?.coinSymbol ? `$${fly.coinSymbol}` : `the ${BRAND.name} coin`} and burns it. Nobody can withdraw from it.
      </p>
      {!LIVE ? <Empty title="Not live yet">The flywheel starts with the contracts.</Empty> : error && !fly ? <Empty title="Could not load the flywheel">{error}</Empty> : (
        <>
          <div className="figs">
            <div className="fig"><span>burned so far</span><b>{fly ? num(units(fly.burned), 2) : "…"}</b><small>{fly ? `${burnedPct.toFixed(burnedPct < 1 ? 3 : 2)}% of the supply` : ""}</small></div>
            <div className="fig"><span>spent on buybacks</span><b>{fly ? `${amount(fly.spent, 18, 4)} ETH` : "…"}</b><small>{fly ? `${String(fly.burns)} buys` : ""}</small></div>
            <div className="fig"><span>waiting to be spent</span><b>{fly ? `${amount(fly.pending, 18, 4)} ETH` : "…"}</b><small>{fly ? `up to ${amount(fly.maxPerBurn, 18, 4)} ETH a buy` : ""}</small></div>
            <div className="fig"><span>last burn</span><b>{fly ? (fly.lastBurn ? `${ago(fly.lastBurn)} ago` : "never") : "…"}</b><small>{fly ? `at most one every ${Math.round(fly.minInterval / 60)} min` : ""}</small></div>
          </div>

          <div className="steps3" style={{ margin: "14px 0" }}>
            <div><i>1</i><b>Fees come in</b><p>Each trade on any coin pays a 1% base fee. {FEES.platformPct}% of it is the platform's share.</p></div>
            <div><i>2</i><b>The contract buys</b><p>A keeper spends that share on the coin from its own pool, a capped amount at a time, so it cannot be front-run for much.</p></div>
            <div><i>3</i><b>The coins are burned</b><p>What is bought is burned in the same transaction. The supply only goes down.</p></div>
          </div>

          <Card title="The contract">
            <KV rows={[
              ["Buys and burns", set ? <Link className="acc" to={`/coin/${fly!.coin}`}>${fly!.coinSymbol || "coin"}</Link> : "not set yet"],
              ["Receiving the platform fees", info ? (receiving ? "yes" : "not right now") : "…"],
              ["Lowest price it accepts", fly ? `${fly.floorBps / 100}% of the pool price` : "…"],
              ["Contract", <Addr value={A.furnace} />],
            ]} />
            <p className="hint mt">The pace limits are set on chain. The contract has no way to send its balance anywhere but into a buyback.</p>
          </Card>
        </>
      )}
    </main>
  );
}
