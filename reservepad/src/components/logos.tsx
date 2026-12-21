import type { Pair } from "../pairs";

/** Ether's mark: the white diamond on its blue disc. */
export function EthLogo({ size = 22 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="Ether">
      <circle cx="16" cy="16" r="16" fill="#627EEA" />
      <g fill="#FFF">
        <path fillOpacity=".602" d="M16.498 4v8.87l7.497 3.35z" />
        <path d="M16.498 4 9 16.22l7.498-3.35z" />
        <path fillOpacity=".602" d="M16.498 21.968v6.027L24 17.616z" />
        <path d="M16.498 27.995v-6.028L9 17.616z" />
        <path fillOpacity=".2" d="m16.498 20.573 7.497-4.353-7.497-3.348z" />
        <path fillOpacity=".602" d="m9 16.22 7.498 4.353v-7.701z" />
      </g>
    </svg>
  );
}

/** A stock has no logo here: a tile in a hue of its own with its ticker, so two stocks are told apart at a glance. */
function StockTile({ ticker, size }: { ticker: string; size: number }) {
  let hue = 0;
  for (const c of ticker) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  return <span className="logo stock-tile" style={{ width: size, height: size, fontSize: size * (ticker.length > 3 ? 0.3 : 0.36), background: `oklch(0.32 0.08 ${hue})`, color: `oklch(0.9 0.08 ${hue})` }} aria-hidden="true">{ticker}</span>;
}

export function PairLogo({ pair, size = 22 }: { pair: Pair; size?: number }) {
  return pair.kind === "native" ? <EthLogo size={size} /> : <StockTile ticker={pair.ticker} size={size} />;
}
