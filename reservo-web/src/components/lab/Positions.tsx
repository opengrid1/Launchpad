import { Link } from "react-router-dom";
import type { Address } from "viem";
import { NATIVE } from "../../config";
import type { Coin } from "../../lib/coins";
import { floorCoinsOf } from "../../lib/floor";
import { amount, units, usd } from "../../lib/format";
import { lpClaim, lpExit, lpPositions, type LpPosition } from "../../lib/lp";
import { PATHS } from "../../lib/paths";
import { useLoad } from "../../lib/query";
import { sendTx, useWallet } from "../../lib/wallet";
import { Button } from "../ui";

/** How far a position's native coin may fall short of what it showed when its owner pressed the button. */
const EXIT_SLIP_BPS = 500;

/** What a position is worth in the native coin: what it holds of it, its tokens at the pool price, and what it has earned. */
const worth = (p: LpPosition, price: number) => units(p.native) + units(p.coins) * price + units(p.reward);

function Row({ p, coin, named }: { p: LpPosition; coin?: Coin; named: boolean }) {
  const sym = coin?.symbol ?? "tokens";
  const price = coin?.main.price ?? 0, native = coin ? worth(p, price) : units(p.native) + units(p.reward);
  return (
    <li className="lab-pos">
      <div className="lab-pos-h">
        <b>{named && coin ? <Link to={PATHS.coin(coin.address)}>{coin.symbol}</Link> : "Position"} <i>#{p.id.toString()}</i></b>
        <span>{amount(BigInt(Math.floor(native * 1e18)), 18, 5)} {NATIVE}{coin && coin.main.quoteUsd > 0 ? ` · ${usd(native * coin.main.quoteUsd)}` : ""}</span>
      </div>
      <dl>
        <div><dt>In the pool</dt><dd>{amount(p.native, 18, 5)} {NATIVE} + {amount(p.coins, 18, 2)} {sym}</dd></div>
        <div><dt>Earned from trades</dt><dd>{amount(p.reward, 18, 6)} {NATIVE}</dd></div>
      </dl>
      <div className="lab-pos-go">
        <Button small kind="primary" disabled={p.reward === 0n} title={`Sends what this position has earned to your wallet. The position stays in the pool.`}
          onClick={() => sendTx(`Claim position #${p.id}`, lpClaim(p.id))}>Claim</Button>
        <Button small title={`Takes the position out of the pool, sells its ${sym} and sends everything to your wallet in ${NATIVE}. The sale pays the 3% trade fee.`}
          onClick={() => sendTx(`Close position #${p.id}`, lpExit(p, true, EXIT_SLIP_BPS))}>Close to {NATIVE}</Button>
        <Button small title={`Takes the position out of the pool and sends you its ${NATIVE} and its ${sym} as they are.`}
          onClick={() => sendTx(`Close position #${p.id}`, lpExit(p, false, EXIT_SLIP_BPS))}>Take both</Button>
      </div>
    </li>
  );
}

/**
 * The connected wallet's liquidity positions: on a token's page, that token's; on the portfolio, all of them.
 * A position is what a buy gives on this launchpad. It holds the native coin and the token side by side in the pool
 * and earns 1% of every trade in that token, shared by the size of each position.
 */
export function LpPositions({ coin }: { coin?: Coin }) {
  const w = useWallet();
  const user = w.address as Address | undefined;
  const { data: list } = useLoad(user ? ["lp-positions", user, coin?.address ?? "all"] : null, () => lpPositions(user!, coin?.address), { every: 20_000 });
  // on the portfolio the positions are of many tokens: their names and prices are read once the list is known
  const others = coin ? [] : [...new Set((list ?? []).map((p) => p.coin.toLowerCase()))];
  const { data: coins } = useLoad(!coin && others.length ? ["lp-position-coins", others] : null, () => floorCoinsOf(others as Address[]));
  const by = new Map((coins ?? []).map((c) => [c.address.toLowerCase(), c]));
  if (!user) return coin ? null : <p className="lab-pos-none">Connect a wallet to see its positions.</p>;
  if (!list) return null;
  if (list.length === 0) {
    return coin
      ? <section className="lab-panel lab-claim lab-poss"><h3>Your positions</h3><p>You hold no position in {coin.symbol}. A buy here gives you one: it sits in the pool and earns 1% of every trade.</p></section>
      : <p className="lab-pos-none">This wallet holds no position.</p>;
  }
  const rows = <ul className="lab-pos-list">{list.map((p) => <Row key={p.id.toString()} p={p} coin={coin ?? by.get(p.coin.toLowerCase())} named={!coin} />)}</ul>;
  return coin
    ? <section className="lab-panel lab-claim lab-poss"><h3>Your positions<b>{list.length}</b></h3>{rows}</section>
    : rows;
}
