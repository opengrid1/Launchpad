import { pairName } from "../lib/pairs";
import type { ReactNode } from "react";
import type { CoinDetail } from "../lib/coins";
import { amount, pct, units, usd } from "../lib/format";
import { liftUsdOf } from "../lib/launch";
import { has, M, MODULES, SINK } from "../lib/modules";
import { PLUGINS } from "../config";
import { ModuleIcon, moduleColor } from "./icons";
import { openModule } from "./ModuleSheet";

/** Every module the coin runs, one row each, with what it has done so far where the chain says. */
export function ModuleList({ detail }: { detail: CoinDetail }) {
  const { coin, cfg, sinks, floor } = detail;
  const m = coin.markets[0];
  const sym = pairName(m.quoteSymbol);
  const mods = MODULES.filter((x) => has(coin.modules, x.bit));
  if (mods.length === 0) return null;

  const share = (kind: number) => sinks.find((s) => s.kind === kind)?.bps;
  const pluginShare = (name?: string) => {
    const addr = name ? (PLUGINS as Record<string, string>)[name]?.toLowerCase() : undefined;
    return sinks.find((s) => s.kind === SINK.PLUGIN && s.target.toLowerCase() === addr)?.bps;
  };
  const ofPot = (bps?: number) => (bps ? `${pct(bps)} of the pot` : null);
  const burned = coin.markets.reduce((s, x) => s + x.burnedCoins, 0n);
  const burnSpent = coin.markets.reduce((s, x) => s + x.burnSpent, 0n);
  const join = (...parts: (ReactNode | null | undefined | false)[]) => parts.filter(Boolean);

  const stat = (bit: number, plugin?: string): ReactNode[] => {
    switch (bit) {
      case M.ANTI_SNIPE: return join(m.snipeBpsNow > 0 ? `${pct(m.snipeBpsNow)} on buys right now` : "opening tax has ended", `${pct(cfg.snipeBps)} at launch`);
      case M.ANTI_MEV: return ["no buy then sell in one block"];
      case M.MAX_TX:
        if (detail.maxTxLifted) return ["lifted: no cap any more"];
        return join(`${pct(cfg.maxTxBps)} of supply per trade`, cfg.maxTxLiftTicks > 0 ? `lifts at ${usd(liftUsdOf(cfg.maxTxLiftTicks, detail.startMcapUsd))} market cap` : "for the life of the coin");
      case M.AUTO_BURN: return join(ofPot(share(SINK.BURN)), burned > 0n && `${((units(burned) / 1e9) * 100).toFixed(2)}% burned`, burnSpent > 0n && `${amount(burnSpent, m.quoteDecimals)} ${sym} spent`);
      case M.DEEPEN_LPS: return join(ofPot(share(SINK.DEEPEN)), m.deepened > 0n && `${amount(m.deepened, m.quoteDecimals)} ${sym} added to the pool`);
      case M.BACKED_FLOOR: return join(ofPot(share(SINK.FLOOR)), `${amount(floor.cash + floor.lent, m.quoteDecimals)} ${sym} backing`);
      case M.LOAN: return ["borrow against the floor, 7 to 90 days"];
      case M.HOLDER_AIRDROP: return join(ofPot(share(SINK.AIRDROP)), `paid in ${sym}`);
      case M.HOOK_TO_CREATOR: return join(ofPot(share(SINK.CREATOR)));
      case M.CREATOR_TO_HOOK: return ["the creator's cut fills the pot"];
      case M.BUYBACK_VESTING: return [detail.vest.mode === 0 ? `creator fees unlock over ${Math.round(detail.vest.duration / 86400)} days` : "creator fees unlock at FDV targets"];
      case M.FIXED_FEES: return [`+${pct(cfg.hookTaxBps)} on every trade`];
      case M.DYNAMIC_FEES: return [`+${pct(cfg.hookTaxBps)} to +${pct(cfg.dynMaxBps)} by trade size`];
      case M.EVOLVE: return [`fee ${pct(cfg.hookTaxBps)} now, set by the decider`];
      case M.DAO: return ["holders vote on every change"];
      case M.POOL_ONLY: return [coin.poolOnly ? "trades on this pool only" : "switched off"];
      case M.MULTI_PAIR: return [`${coin.markets.length} markets`];
      default: return join(ofPot(pluginShare(plugin)));
    }
  };

  return (
    <section className="card modcard-list o2">
      <div className="card-h"><h3>{mods.length} hook{mods.length === 1 ? "" : "s"}</h3></div>
      <div className="modlist">
        {mods.map((x) => {
          const s = stat(x.bit, x.plugin);
          return (
            <div key={x.key} title={x.blurb} role="button" tabIndex={0} onClick={() => openModule(x.key)} style={{ ["--mc" as string]: moduleColor(x.bit) }}>
              <span className="ico" style={{ background: `color-mix(in srgb, ${moduleColor(x.bit)} 14%, transparent)` }}><ModuleIcon bit={x.bit} size={20} /></span>
              <div>
                <b>{x.name}</b>
                {s.length > 0 && <span className="st">{s.map((t, i) => <span key={i}>{i > 0 && " · "}{t}</span>)}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
