import type { Account, CoinDetail } from "../lib/coins";
import { has, M } from "../lib/modules";
import { useWallet } from "../lib/wallet";
import { BuilderCard, ForwardCard, MemoryCard, NftCard, VelocityCard } from "./modules/Fees";
import { FloorCard } from "./modules/Floor";
import { AthCard, BossCard, KingCard } from "./modules/Games";
import { DaoCard, EvolveCard } from "./modules/Govern";
import { hasProtection, ProtectionCard } from "./modules/Protection";
import { makeCtx } from "./modules/shared";
import { AirdropCard, VestingCard } from "./modules/Vaults";
import "./modules/modules.css";

/**
 * Live cards for the modules a coin runs: one card per module, each with the
 * module's state on chain and the actions that belong to it. Plugin state is
 * keyed by pool id, so the cards follow the coin's first market.
 */
export function ModulePanels(p: { detail: CoinDetail; account?: Account }) {
  const w = useWallet();
  const c = makeCtx(p.detail, p.account, w.address);
  if (!c) return null;
  const on = (bit: number) => has(c.coin.modules, bit);
  return (
    <>
      {hasProtection(c.coin.modules) && <ProtectionCard c={c} />}
      {on(M.BACKED_FLOOR) && <FloorCard c={c} />}
      {on(M.HOLDER_AIRDROP) && <AirdropCard c={c} />}
      {on(M.BUYBACK_VESTING) && <VestingCard c={c} />}
      {on(M.BOSS_RAID) && <BossCard c={c} />}
      {on(M.KING_OF_HILL) && <KingCard c={c} />}
      {on(M.ATH_BREAKER) && <AthCard c={c} />}
      {on(M.VELOCITY_FEE) && <VelocityCard c={c} />}
      {on(M.MEMORY) && <MemoryCard c={c} />}
      {on(M.EVOLVE) && <EvolveCard c={c} />}
      {on(M.DAO) && <DaoCard c={c} />}
      {on(M.FEE_FORWARD) && <ForwardCard c={c} />}
      {on(M.BUILDER_CODE) && <BuilderCard c={c} />}
      {on(M.NFT_STRATEGY) && <NftCard c={c} />}
    </>
  );
}
