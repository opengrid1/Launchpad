import { useQueryClient } from "@tanstack/react-query";
import type { Address } from "viem";
import { useAccount } from "wagmi";

import { client, type PairInfo } from "../lib/client";
import { hype, short, wei } from "../lib/format";
import { runTx, useRewards } from "../lib/hooks";
import { ensureWallet } from "../lib/wallet";

/** Inkreum: what the creator has earned from this coin's fee, and their claim. */
export function CreatorPanel({ token, pair, creator }: { token: Address; pair: PairInfo; creator: string }) {
  const { address: me } = useAccount();
  const qc = useQueryClient();
  const { data } = useRewards(token, me);
  const unit = pair.isNative ? "ETH" : pair.symbol;
  const canEth = pair.ethRoute && !pair.isNative;
  const claim = (asEth: boolean) => async () => {
    await ensureWallet();
    await runTx("Claim creator fees", () => client.claimCreatorFees(token, asEth), async () => { await qc.invalidateQueries({ queryKey: ["rewards", token.toLowerCase()] }); });
  };
  return (
    <div className="k-panel k-creator">
      <div className="k-creator-h"><span>Creator earned</span><b>{hype(wei(data?.totalCreator ?? 0n), 5)} <small>{unit}</small></b></div>
      <p>80% of every trade fee on this coin goes to its creator, {short(creator)}.</p>
      {data?.isCreator && (
        <div className="k-creator-c">
          <span>Yours to claim: <b>{hype(wei(data.creatorFees), 6)} {unit}</b></span>
          <div>
            <button className="k-btn sm p" disabled={data.creatorFees === 0n} onClick={claim(false)}>Claim {unit}</button>
            {canEth && <button className="k-btn sm" disabled={data.creatorFees === 0n} onClick={claim(true)}>Claim as ETH</button>}
          </div>
        </div>
      )}
    </div>
  );
}
