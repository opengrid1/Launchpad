import { pairName } from "../../lib/pairs";
import { useEffect, useMemo, type MutableRefObject } from "react";
import { isAddress } from "viem";
import { AssetDot, CoinLogo } from "../ui";
import { chainNow } from "../../lib/clock";
import { loadCoins, type Coin } from "../../lib/coins";
import { ago, num, short, usd } from "../../lib/format";
import { loadVolumes } from "../../lib/history";
import { useLoad } from "../../lib/query";
import { LabChevron, LabRise } from "./icons";
import { LabFace, LabSpark } from "./Spark";

const SHOWN = 5;

function Move({ v, big }: { v: number | null | undefined; big?: boolean }) {
  if (v == null) return null;
  const flat = Math.abs(v) < 0.0005;
  return (
    <span className={`ls-move ${big ? "big" : ""} ${flat ? "flat" : v > 0 ? "up" : "down"}`}>
      {!flat && <i aria-hidden><LabRise size={11} /></i>}
      <span className="sr-only">{flat ? "No change, " : v > 0 ? "Up " : "Down "}</span>{(Math.abs(v) * 100).toFixed(Math.abs(v) >= 1 ? 0 : 1)}%
    </span>
  );
}

/**
 * What the search box opens under the bar. With nothing typed it lists the tokens trading most; with
 * something typed, the tokens that match. Beside the list, the token the arrow keys are on.
 * `picked` always holds that token's address, for the box's Enter key.
 */
export function LabSearchPanel({ text, at, setAt, picked, onOpen, onAll }: {
  text: string; at: number; setAt: (i: number) => void; picked: MutableRefObject<string | null>; onOpen: (address: string) => void; onAll: () => void;
}) {
  const { data } = useLoad(["coins"], () => loadCoins(0, 200), { every: 20_000 });
  const coins = data?.coins;
  const { data: act } = useLoad(
    coins ? ["activity", coins.length] : null,
    () => {
      const pools = new Map<string, { coin: `0x${string}`; quoteUsd: number; quoteDecimals: number }>();
      for (const c of coins!) for (const m of c.markets) pools.set(m.poolId.toLowerCase(), { coin: c.address, quoteUsd: m.quoteUsd, quoteDecimals: m.quoteDecimals });
      return loadVolumes(pools);
    },
    { every: 60_000 },
  );
  const of = (c: Coin) => act?.get(c.address.toLowerCase());
  const q = text.trim().toLowerCase();
  const { list, more } = useMemo(() => {
    const all = (coins ?? []).slice().sort((a, b) => (of(b)?.usd ?? 0) - (of(a)?.usd ?? 0) || b.fdvUsd - a.fdvUsd);
    const hits = q ? all.filter((c) => `${c.name} ${c.symbol} ${c.address}`.toLowerCase().includes(q)) : all;
    return { list: hits.slice(0, q ? SHOWN + 1 : SHOWN), more: hits.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coins, act, q]);
  const i = Math.min(at, Math.max(0, list.length - 1));
  const on = list[i];
  // an address typed whole opens that token even when it is not in the list
  picked.current = on?.address ?? (isAddress(text.trim()) ? text.trim() : null);
  useEffect(() => { if (at !== i) setAt(i); }, [at, i, setAt]);
  const a = on ? of(on) : undefined;

  return (
    <div className="lab-sp" role="dialog" aria-label="Search" onMouseDown={(e) => e.preventDefault()}>
      <div className="ls-list">
        <div className="ls-head"><span>{q ? "Tokens" : "Trending"}</span><span>24h</span></div>
        {!coins ? [0, 1, 2, 3, 4].map((k) => <div key={k} className="ls-row wait"><i /><span><b /><em /></span></div>)
          : list.length === 0 ? <p className="ls-none">Nothing matches “{text.trim()}”.</p> : (
            <ul role="listbox" aria-label={q ? "Tokens" : "Trending"}>
              {list.map((c, k) => (
                <li key={c.address} role="option" aria-selected={k === i} className={`ls-row ${k === i ? "on" : ""}`} onMouseMove={() => k !== i && setAt(k)} onClick={() => onOpen(c.address)}>
                  <CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={36} />
                  <span className="ls-id"><b>{c.name}</b><em>{c.symbol}</em></span>
                  <strong>{usd(c.fdvUsd)}</strong>
                  <Move v={of(c)?.change} />
                </li>
              ))}
            </ul>
          )}
        {q && more > list.length && <button type="button" className="ls-all" onClick={onAll}>See all {more} results<LabChevron size={16} /></button>}
      </div>
      <div className="ls-peek" aria-live="polite">
        {on && (
          <>
            <div className="ls-peek-id">
              <CoinLogo address={on.address} uri={on.metadataURI} symbol={on.symbol} size={44} />
              <span className="ls-id"><b>{on.name}</b><em>{on.symbol}</em></span>
              <span className="ls-pair"><AssetDot symbol={on.main.quoteSymbol} />{pairName(on.main.quoteSymbol)}</span>
            </div>
            <p className="ls-by"><LabFace address={on.creator} size={14} />{short(on.creator, 3)}<time>{ago(on.createdAt, chainNow())} ago</time></p>
            <small>Market cap</small>
            <div className="ls-cap"><b>{usd(on.fdvUsd)}</b><Move v={a?.change} big /><i>24h</i></div>
            <LabSpark points={a?.spark ?? []} height={56} />
            <dl><div><dt>24h volume</dt><dd>{a ? usd(a.usd) : "…"}</dd></div><div><dt>Trades</dt><dd>{a ? num(a.trades, 0) : "…"}</dd></div></dl>
          </>
        )}
        <p className="ls-keys"><kbd>Enter</kbd>Open<kbd>Esc</kbd>{text ? "Clear" : "Close"}</p>
      </div>
    </div>
  );
}
