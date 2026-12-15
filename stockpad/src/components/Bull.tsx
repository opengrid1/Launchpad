import { useId } from "react";

/** Stonkyard's mark: a bull's head, drawn as one half and mirrored. */
const SOLID = [
  "M452 262 C566 266 636 222 672 92 C700 252 628 356 524 346 Z", // horn
  "M532 366 C580 354 622 372 644 406 C604 434 560 436 528 422 Z", // ear
  "M400 276 L474 256 L524 344 C526 412 504 462 490 506 C480 536 506 570 504 608 C502 650 452 672 400 672 Z", // head
].join(" ");
const CUT = [
  "M434 414 L506 384 C508 412 492 434 462 436 Z", // eye
  "M434 622 C450 608 472 614 470 630 C466 644 444 644 434 636 Z", // nostril
].join(" ");
const MIRROR = "translate(800 0) scale(-1 1)";

/** `tone` shades the right half a step darker, for the large version. */
export function Bull({ className, tone }: { className?: string; tone?: boolean }) {
  const id = useId();
  return (
    <svg className={className} viewBox="110 70 580 620" role="img" aria-label="Stonkyard">
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="800" height="800">
        <path d={SOLID} fill="#fff" transform={MIRROR} />
        <path d={SOLID} fill={tone ? "#c4c4c4" : "#fff"} />
        <path d={CUT} fill="#000" transform={MIRROR} />
        <path d={CUT} fill="#000" />
      </mask>
      <rect x="0" y="0" width="800" height="800" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  );
}
