import { useState } from "react";

/** A stable hue for a coin with no artwork. */
const hue = (s: string) => { let h = 11; for (const c of s) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h % 360; };

/** A coin's artwork, square. Without any, a coloured tile with its ticker. */
export function Cover({ src, name, symbol, className = "", wide }: { src?: string; name: string; symbol: string; className?: string; wide?: boolean }) {
  const [bad, setBad] = useState(false);
  if (src && !bad && wide) return <div className={"k-cover wide " + className}><img className="bg" src={src} alt="" loading="lazy" /><img className="fg" src={src} alt="" loading="lazy" onError={() => setBad(true)} /></div>;
  if (src && !bad) return <div className={"k-cover " + className}><img src={src} alt="" loading="lazy" onError={() => setBad(true)} /></div>;
  const h = hue(name + symbol);
  return (
    <div className={"k-cover none " + (wide ? "wide " : "") + className} style={{ background: `radial-gradient(120% 120% at 25% 15%, hsl(${h} 72% 46%) 0%, hsl(${h} 60% 13%) 78%)` }}>
      <span>{symbol.slice(0, 5)}</span>
    </div>
  );
}
