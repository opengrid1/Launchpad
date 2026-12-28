import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 16, p: P) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  ...p,
});

export const Search = ({ size, ...p }: P) => (<svg {...base(size, p)}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>);
export const Wallet = ({ size, ...p }: P) => (<svg {...base(size, p)}><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10h18M16 14.5h1.5" /></svg>);
export const Left = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="m14.5 6-6 6 6 6" /></svg>);
export const Right = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="m9.5 6 6 6-6 6" /></svg>);
export const UpRight = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="M8 16 16 8M9 8h7v7" /></svg>);
export const DownRight = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="m8 8 8 8M16 9v7H9" /></svg>);
export const Copy = ({ size, ...p }: P) => (<svg {...base(size, p)}><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A1.5 1.5 0 0 1 6.5 5H15" /></svg>);
export const Grid = ({ size, ...p }: P) => (<svg {...base(size, p)}><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></svg>);
export const List = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01" /></svg>);
export const Menu = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="M5 9h14M5 15h14" /></svg>);
export const Close = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="m6 6 12 12M18 6 6 18" /></svg>);
export const Image = ({ size, ...p }: P) => (<svg {...base(size, p)}><rect x="4" y="5" width="16" height="14" rx="3" /><circle cx="9" cy="10" r="1.4" /><path d="m5 17 4.5-4 3.5 3 2.5-2 3.5 3" /></svg>);
export const Shield = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="M12 3.5 5 6v5.5c0 4.2 2.8 7.6 7 9 4.2-1.4 7-4.8 7-9V6l-7-2.5Z" /><path d="m9 12 2.2 2.2L15 10.4" /></svg>);
export const Steps = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="M4 19h4v-4h4v-4h4V7h4" /></svg>);
