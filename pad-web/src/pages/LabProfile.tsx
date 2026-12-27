import { pairName } from "../lib/pairs";
import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { explorer } from "../config";
import { LabArrowOut, LabCheck, LabCopy } from "../components/lab/icons";
import { LabFace } from "../components/lab/Spark";
import { AssetDot, CoinLogo, Empty, Skeleton } from "../components/ui";
import { loadCoins, type Coin } from "../lib/coins";
import { ago, num, short, usd } from "../lib/format";
import { chainNow } from "../lib/clock";
import { loadVolumes } from "../lib/history";
import { PATHS } from "../lib/paths";
import { useLoad } from "../lib/query";
import { useWallet } from "../lib/wallet";

const sym = (s: string) => pairName(s);

/**
 * A person, by their address: the tokens they launched. Anyone can open it; it reads only what is public.
 * What a person holds and can claim is on their own Portfolio, which needs them signed in.
 */
export function LabProfile() {
  const { address = "" } = useParams();
  const nav = useNavigate();
  const w = useWallet();
  const [copied, setCopied] = useState(false);
  const ok = /^0x[0-9a-fA-F]{40}$/.test(address);
  const { data, loading } = useLoad(ok ? ["coins"] : null, () => loadCoins(0, 200), { every: 30_000 });
  const mine = (data?.coins ?? []).filter((c) => c.creator.toLowerCase() === address.toLowerCase()).sort((a, b) => b.fdvUsd - a.fdvUsd);
  const { data: act } = useLoad(
    mine.length ? ["profile-activity", address.toLowerCase(), mine.length] : null,
    () => {
      const pools = new Map<string, { coin: `0x${string}`; quoteUsd: number; quoteDecimals: number }>();
      for (const c of mine) for (const m of c.markets) pools.set(m.poolId.toLowerCase(), { coin: c.address, quoteUsd: m.quoteUsd, quoteDecimals: m.quoteDecimals });
      return loadVolumes(pools);
    },
    { every: 60_000 },
  );
  if (!ok) return <Navigate to={PATHS.me} replace />;
  const you = (w.address ?? w.signed)?.toLowerCase() === address.toLowerCase();
  const vol = (c: Coin) => act?.get(c.address.toLowerCase())?.usd ?? 0;
  const cap = mine.reduce((n, c) => n + c.fdvUsd, 0), day = mine.reduce((n, c) => n + vol(c), 0);

  return (
    <main className="page lab-stats2 lab-profile">
      <header className="lp-top">
        <LabFace address={address} size={88} />
        <div>
          <h1>{short(address)}</h1>
          <div className="lt-links">
            <button type="button" className="lab-copy" aria-label="Copy the address" title="Copy the address" onClick={() => { void navigator.clipboard?.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>
              <span>{short(address)}</span>{copied ? <LabCheck size={14} /> : <LabCopy size={14} />}
            </button>
            {explorer.address(address) && <a href={explorer.address(address)} target="_blank" rel="noreferrer" aria-label="Open in the explorer" title="Open in the explorer"><LabArrowOut size={16} /></a>}
          </div>
        </div>
        {you && <Link to={PATHS.me} className="btn">Your portfolio</Link>}
      </header>

      <dl className="lt-figures ls-figures lp-figures">
        <div><dt>Tokens launched</dt><dd>{loading && !data ? "…" : num(mine.length, 0)}</dd></div>
        <div><dt>Market cap, all tokens</dt><dd>{loading && !data ? "…" : usd(cap)}</dd></div>
        <div><dt>24h volume</dt><dd>{act || mine.length === 0 ? usd(day) : "…"}</dd></div>
      </dl>

      <section>
        <div className="ls-sub"><h3>Launched</h3></div>
        {loading && !data ? <Skeleton height={220} /> : mine.length === 0 ? (
          <Empty title="No tokens launched from this address">{you ? <>A launch is one transaction. <Link className="acc" to={PATHS.launch}>Create a token</Link></> : "Tokens this address launches show here."}</Empty>
        ) : (
          <table className="ls-table">
            <thead><tr><th>Token</th><th className="hide-m">Pair</th><th className="r hide-m">Launched</th><th className="r">24h volume</th><th className="r">Market cap</th></tr></thead>
            <tbody>
              {mine.map((c) => (
                <tr key={c.address} onClick={() => nav(PATHS.coin(c.address))}>
                  <td><Link to={PATHS.coin(c.address)} onClick={(e) => e.stopPropagation()}><span className="ls-token"><CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={36} /><span><b>{c.symbol}</b><em>{c.name}</em></span></span></Link></td>
                  <td className="hide-m"><span className="ls-pairof"><AssetDot symbol={c.main.quoteSymbol} />{sym(c.main.quoteSymbol)}</span></td>
                  <td className="r hide-m">{ago(c.createdAt, chainNow())}</td>
                  <td className="r">{act ? usd(vol(c)) : "…"}</td>
                  <td className="r"><b>{usd(c.fdvUsd)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
