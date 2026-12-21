/** The site's name is a working title, set by VITE_BRAND_NAME in .env; nothing else names it. */
export const BRAND = String(import.meta.env.VITE_BRAND_NAME ?? "Keel");
export const CHAIN = "Ink";
