/** What a coin's metadataURI carries. */
export type CoinMeta = { description?: string; image?: string; website?: string; x?: string; telegram?: string };

const cache = new Map<string, CoinMeta>();
const gateway = (uri: string) => (uri.startsWith("ipfs://") ? `https://ipfs.io/ipfs/${uri.slice(7)}` : uri);

function clean(raw: unknown): CoinMeta {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.length < 100_000 ? v : undefined);
  const link = (v: unknown) => {
    const s = str(v);
    return s && /^https?:\/\//i.test(s) ? s : undefined;
  };
  const image = str(o.image);
  return {
    description: str(o.description)?.slice(0, 600),
    // only images: an http(s) or ipfs URL, or an inline image
    image: image && /^(https?:\/\/|ipfs:\/\/|data:image\/)/i.test(image) ? gateway(image) : undefined,
    website: link(o.website), x: link(o.x) ?? link(o.twitter), telegram: link(o.telegram),
  };
}

/** Reads the metadata synchronously when it is inline (a data: URI), else returns what is cached. */
export function metaNow(uri: string): CoinMeta {
  if (cache.has(uri)) return cache.get(uri)!;
  // a token launched from a script can carry its metadata as plain JSON text, with no "data:" in front
  if (uri.trimStart().startsWith("{")) {
    try { const m = clean(JSON.parse(uri)); cache.set(uri, m); return m; } catch { cache.set(uri, {}); return {}; }
  }
  if (uri.startsWith("data:application/json")) {
    try {
      const body = uri.slice(uri.indexOf(",") + 1);
      const text = uri.includes(";base64") ? new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0))) : decodeURIComponent(body);
      const m = clean(JSON.parse(text));
      cache.set(uri, m);
      return m;
    } catch {
      cache.set(uri, {});
    }
  }
  return {};
}

/** Loads metadata kept off chain (https or ipfs). Inline metadata resolves at once. */
export async function loadMeta(uri: string): Promise<CoinMeta> {
  if (!uri || uri.startsWith("data:") || uri.trimStart().startsWith("{") || cache.has(uri)) return metaNow(uri);
  try {
    const res = await fetch(gateway(uri), { signal: AbortSignal.timeout(6000) });
    const m = clean(await res.json());
    cache.set(uri, m);
    return m;
  } catch {
    cache.set(uri, {});
    return {};
  }
}

/** Packs metadata into the inline form the launch form stores on chain. */
export function encodeMeta(m: CoinMeta): string {
  const o: Record<string, string> = {};
  for (const [k, v] of Object.entries(m)) if (v) o[k] = v;
  if (Object.keys(o).length === 0) return "";
  const bytes = new TextEncoder().encode(JSON.stringify(o));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return "data:application/json;base64," + btoa(bin);
}
