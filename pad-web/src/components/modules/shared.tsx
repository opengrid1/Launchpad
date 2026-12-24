import type { ReactNode } from "react";
import { getAddress, type Address, type Hex } from "viem";
import { A, PLUGINS, dep } from "../../config";
import { pc } from "../../lib/chain";
import type { Account, Coin, CoinDetail, Market } from "../../lib/coins";
import { amount, duration, num, sameAddr, short } from "../../lib/format";
import { MODULES } from "../../lib/modules";
import { connect, useWallet } from "../../lib/wallet";
import { Addr, Badge, Button, Card, Notice, Skeleton } from "../ui";

/** What every module card needs: the coin, its first market, and the connected wallet. */
export type Ctx = {
  detail: CoinDetail;
  account?: Account;
  coin: Coin;
  market: Market;
  /** Pool id of the first market: plugin state is keyed by it. */
  id: Hex;
  /** The connected wallet, checksummed. */
  me?: Address;
  /** Symbol and decimals of the pair asset. */
  sym: string;
  dec: number;
  /** True when the pair asset is wrapped ETH. */
  isWeth: boolean;
};

export function makeCtx(detail: CoinDetail, account: Account | undefined, wallet: string | undefined): Ctx | null {
  const market = detail.coin.markets[0];
  if (!market) return null;
  let me: Address | undefined;
  try {
    me = wallet ? getAddress(wallet) : undefined;
  } catch {
    me = undefined;
  }
  return {
    detail, account, coin: detail.coin, market, id: market.poolId, me,
    sym: market.quoteSymbol, dec: market.quoteDecimals, isWeth: sameAddr(market.quote, A.weth),
  };
}

export const MAX_UINT = 2n ** 256n - 1n;
export const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
export const isZero = (a?: string) => !a || /^0x0{40}$/i.test(a);

/** Price ticks: higher always means a dearer coin, whichever side of the pool the coin sits on. */
export const priceTick = (m: Market) => (m.coinIs0 ? m.tick : -m.tick);
/** The price change, as a fraction, of moving `ticks` price ticks (1 tick = 0.01%). */
export const tickMove = (ticks: number) => Math.pow(1.0001, ticks) - 1;
/** A fraction as a signed percentage: +4.2% */
export const signedPct = (f: number, digits = 1) => `${f > 0 ? "+" : f < 0 ? "−" : ""}${Math.abs(f * 100).toFixed(digits)}%`;

/** An amount of the pair asset with its symbol. */
export function Q(p: { c: Ctx; v: bigint | undefined | null; digits?: number; className?: string }) {
  return <span className={`num ${p.className ?? ""}`}>{amount(p.v, p.c.dec, p.digits ?? 5)} {p.c.sym}</span>;
}
/** An amount of the coin with its symbol. */
export function Coins(p: { c: Ctx; v: bigint | undefined | null }) {
  return <span className="num">{amount(p.v, 18, 2)} {p.c.coin.symbol}</span>;
}
export const N = (p: { children: ReactNode; className?: string }) => <span className={`num ${p.className ?? ""}`}>{p.children}</span>;

/** Time left until a chain timestamp, or `done` once it has passed. */
export function left(until: number, now: number, done = "now"): string {
  return until > now ? duration(until - now) : done;
}

export function Who(p: { c: Ctx; value?: string }) {
  if (isZero(p.value)) return <span className="faint">nobody</span>;
  return (
    <span className="mod-who">
      <Addr value={p.value} />
      {sameAddr(p.value, p.c.me) && <Badge kind="accent">you</Badge>}
    </span>
  );
}

/** Name of a plugin contract, when it is one of the listed modules. */
export function pluginName(addr: string): string {
  const hit = Object.entries(PLUGINS).find(([, a]) => sameAddr(a, addr));
  if (!hit) return short(addr);
  return MODULES.find((m) => m.plugin === hit[0])?.name ?? hit[0];
}

type Kind = "default" | "primary" | "buy" | "sell" | "danger" | "ghost";
/** A button that sends a transaction. With no wallet connected it offers to connect one instead. */
export function Act(p: { children: ReactNode; onClick: () => unknown; kind?: Kind; small?: boolean; block?: boolean; disabled?: boolean; title?: string }) {
  const w = useWallet();
  if (!w.address) return <Button small={p.small} block={p.block} onClick={connect}>Connect wallet</Button>;
  return <Button kind={p.kind} small={p.small} block={p.block} disabled={p.disabled} title={p.title} onClick={p.onClick}>{p.children}</Button>;
}

/** The part of a card that is about the connected wallet. */
export function Mine(p: { children: ReactNode; ask?: string; title?: string }) {
  const w = useWallet();
  return (
    <>
      <hr className="divider" />
      <p className="caps" style={{ marginBottom: 8 }}>{p.title ?? "Your wallet"}</p>
      {w.address ? p.children : (
        <div className="spread">
          <span className="hint">{p.ask ?? "Connect a wallet to see your part."}</span>
          <Button small onClick={connect}>Connect wallet</Button>
        </div>
      )}
    </>
  );
}

/** One claimable amount with its button. */
export function ClaimLine(p: { c: Ctx; label: ReactNode; value: bigint | undefined; action: string; onClaim: () => unknown; note?: ReactNode }) {
  const v = p.value ?? 0n;
  return (
    <div>
      <div className="spread">
        <div>
          <div className="small muted">{p.label}</div>
          <div className={v > 0n ? "num up" : "num"}>{amount(v, p.c.dec, 6)} {p.c.sym}</div>
        </div>
        <Act small kind={v > 0n ? "primary" : "default"} disabled={v === 0n} onClick={p.onClaim}>{p.action}</Act>
      </div>
      {p.note && <p className="hint mt-s">{p.note}</p>}
    </div>
  );
}

/** A module card whose body waits for its chain read. */
export function Panel<T>(p: {
  title: string; right?: ReactNode; hint?: ReactNode; state: { data?: T; error?: string }; children: (data: T) => ReactNode;
}) {
  return (
    <Card title={p.title} right={p.right} hint={p.hint}>
      {p.state.data !== undefined ? p.children(p.state.data)
        : p.state.error ? <Notice kind="warn">Could not read this module from the chain. {p.state.error}</Notice>
        : <Skeleton height={72} />}
    </Card>
  );
}

/** A named line with a status on the right and one sentence under it. */
export function Line(p: { name: ReactNode; right?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mod-line">
      <div className="spread">
        <b className="small">{p.name}</b>
        {p.right}
      </div>
      {p.children && <p className="hint" style={{ marginTop: 2 }}>{p.children}</p>}
    </div>
  );
}

export const coinsText = (n: number) => num(n, 2);

/** Rounds a token amount up to `sig` significant digits, so a "smallest amount" shown is never a hair too small. */
export function roundUp(v: bigint, sig = 4): bigint {
  const digits = v.toString().length;
  if (digits <= sig) return v;
  const step = 10n ** BigInt(digits - sig);
  return ((v + step - 1n) / step) * step;
}

/** A length of time fixed in a setting, in whole units: 5 minutes, 30 days. */
export function span(seconds: number): string {
  const sizes: [number, string][] = [[86400, "day"], [3600, "hour"], [60, "minute"], [1, "second"]];
  for (const [size, name] of sizes) {
    if (seconds >= size && seconds % size === 0) {
      const n = seconds / size;
      return `${n} ${name}${n === 1 ? "" : "s"}`;
    }
  }
  return duration(seconds);
}

// ---------------------------------------------------------------------------
// Events: each key only fetches the blocks it has not seen yet.
// ---------------------------------------------------------------------------

const STEP = 9_000n;
const seen = new Map<string, { upTo: bigint; logs: unknown[] }>();

/**
 * Collects event logs from the deployment's start block (at most `maxBlocks`
 * back on the first call), in chunks an RPC accepts, and remembers them.
 */
export async function eventsSince<T>(key: string, fetch: (from: bigint, to: bigint) => Promise<T[]>, maxBlocks = 400_000): Promise<T[]> {
  // no cache: right after a transaction the new block must be seen
  const latest = await pc.getBlockNumber({ cacheTime: 0 });
  const prev = seen.get(key);
  const floor = latest > BigInt(maxBlocks) ? latest - BigInt(maxBlocks) : 0n;
  const start = BigInt(dep.startBlock) > floor ? BigInt(dep.startBlock) : floor;
  const from = prev ? prev.upTo + 1n : start;
  const logs = [...((prev?.logs as T[] | undefined) ?? [])];
  for (let a = from; a <= latest; a += STEP) {
    const b = a + STEP - 1n > latest ? latest : a + STEP - 1n;
    logs.push(...(await fetch(a, b)));
  }
  seen.set(key, { upTo: latest, logs });
  return logs;
}
