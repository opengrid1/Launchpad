import { useState } from "react";

/** A token picture: the image from its metadata, or a generated mark when there is none or it fails to load. */
export function Avatar({ token, size }: { token: { address: string; symbol: string; meta?: { image?: string } }; size: number }) {
  const [broken, setBroken] = useState(false);
  const image = token.meta?.image;
  if (image && !broken) {
    return <img className="avatar" src={image} alt="" width={size} height={size} style={{ width: size, height: size }} onError={() => setBroken(true)} referrerPolicy="no-referrer" />;
  }
  const h = parseInt(token.address.slice(2, 8), 16) % 360;
  const id = "g" + token.address.slice(2, 10);
  const label = token.symbol.slice(0, 6);
  return (
    <svg className="avatar" width={size} height={size} viewBox="0 0 100 100" aria-hidden style={{ width: size, height: size }}>
      <defs>
        <radialGradient id={id} cx="32%" cy="26%" r="90%">
          <stop offset="0" stopColor={`hsl(${h} 92% 78%)`} />
          <stop offset="0.55" stopColor={`hsl(${(h + 18) % 360} 78% 52%)`} />
          <stop offset="1" stopColor={`hsl(${(h + 44) % 360} 70% 24%)`} />
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill={`url(#${id})`} />
      <text x="50" y="52" textAnchor="middle" dominantBaseline="central" fontFamily="'Sora Variable', sans-serif" fontWeight="700" fontSize={[34, 34, 34, 34, 30, 24, 20][Math.min(6, label.length)]} fill="#fff" letterSpacing="-1">{label}</text>
    </svg>
  );
}

/** The small coloured dot shown beside a wallet address. */
export function Dot({ seed, size = 14 }: { seed: string; size?: number }) {
  const n = parseInt(seed.slice(2, 8), 16);
  const a = n % 360;
  const b = (a + 60 + (n % 120)) % 360;
  return <span className="dot" aria-hidden style={{ width: size, height: size, background: `conic-gradient(from ${n % 360}deg, hsl(${a} 90% 60%), hsl(${b} 90% 58%), hsl(${a} 90% 60%))` }} />;
}
