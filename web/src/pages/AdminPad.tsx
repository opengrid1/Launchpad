import { useCallback, useEffect, useMemo, useState } from "react";
import { createPublicClient, formatEther, formatUnits, http, parseAbi, parseAbiItem, parseEther, type Address } from "viem";
import { getChainId, getWalletClient, switchChain } from "wagmi/actions";

import { chain, env } from "../lib/env";
import { shortAddr } from "../lib/format";
import { errorText, useWallet } from "../lib/useWallet";
import { wagmiConfig } from "../lib/wagmi";
import { useUi } from "../store";

/**
 * Platform admin console for the pad launchpad (VITE_PROTOCOL=pad).
 *
 * Same sections and the same contract calls as the Octink admin page:
 * launches, fee recipient, flywheel (Furnace), fees and liquidity per coin,
 * pair assets. The contracts check the admin on every call; any other wallet
 * can read this page, and its actions revert.
 */

const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const FACTORY = String(import.meta.env.VITE_FACTORY_ADDRESS ?? ZERO) as Address;
const FURNACE = String(import.meta.env.VITE_PAD_FURNACE ?? "") as Address | "";
const OFFICIAL_COIN = String(import.meta.env.VITE_PAD_OFFICIAL_COIN ?? "") as Address | "";
const CRON_WALLET = String(import.meta.env.VITE_PAD_CRON_WALLET ?? "") as Address | "";
const START_BLOCK = BigInt(String(import.meta.env.VITE_START_BLOCK ?? "0"));

const factoryAbi = parseAbi([
  "function admin() view returns (address)",
  "function owner() view returns (address)",
  "function hook() view returns (address)",
  "function bank() view returns (address)",
  "function holderVault() view returns (address)",
  "function converter() view returns (address)",
  "function feeRecipient() view returns (address)",
  "function launchesPaused() view returns (bool)",
  "function PLATFORM_BPS() view returns (uint16)",
  "function ethUsd8() view returns (uint256)",
  "function totalTokens() view returns (uint256)",
  "function allTokens(uint256) view returns (address)",
  "function quoteCount() view returns (uint256)",
  "function quoteList(uint256) view returns (address)",
  "function quoteAssets(address) view returns (bool approved, bool listed, uint256 usd8, address feed)",
  "function quoteUsd8(address) view returns (uint256)",
  "function listings(address) view returns (address creator, address pair, uint32 modules, uint64 createdAt, bytes32 poolId)",
  "function positions(address) view returns (int24 tickLower, int24 tickUpper, uint128 liquidity)",
  "function marketsOf(address) view returns (address[])",
  "function marketPositions(address token, address quote) view returns (int24 tickLower, int24 tickUpper, uint128 liquidity)",
  "function collectMarket(address token, address quote, uint16 liquidityBps, address recipient) returns (uint256, uint256)",
  "function disablePoolOnly(address token)",
  "function pause()",
  "function resume()",
  "function setFeeRecipient(address)",
  "function setQuoteAsset(address asset, bool approved, uint256 usd8, address feed)",
  "function setPluginHalted(address plugin, bool halted)",
  "function pushPlatformFees(address[] coins)",
  "function collect(address token, uint16 liquidityBps, address recipient) returns (uint256, uint256)",
]);
const bankAbi = parseAbi([
  "function platformFeesOf(address) view returns (uint256)",
  "function platformFeesTotal(address) view returns (uint256)",
]);
const coinAbi = parseAbi(["function poolOnlyActive() view returns (bool)"]);
const erc20Abi = parseAbi([
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function decimals() view returns (uint8)",
]);
const furnaceAbi = parseAbi([
  "function keeper() view returns (address)",
  "function router() view returns (address)",
  "function coin() view returns (address)",
  "function maxPerBurn() view returns (uint256)",
  "function minInterval() view returns (uint256)",
  "function floorBps() view returns (uint16)",
  "function pending() view returns (uint256)",
  "function burned() view returns (uint256)",
  "function spent() view returns (uint256)",
  "function burns() view returns (uint256)",
  "function setKeeper(address)",
  "function setTarget(address,address)",
  "function setLimits(uint256,uint256)",
  "function setFloor(uint16)",
]);
const holderAbi = parseAbi([
  "function pendingRewards(address coin, address holder) view returns (uint256)",
  "function push(address coin, address[] holders)",
]);
const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");

const pc = createPublicClient({ chain, transport: http(env.rpcUrl.split(",")[0].trim()) });
const isAddr = (s: string | undefined): s is Address => /^0x[0-9a-fA-F]{40}$/.test(s ?? "");
const same = (a?: string, b?: string) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

type Info = {
  admin: Address; owner: Address; hook: Address; bank: Address; holderVault: Address; converter: Address;
  feeRecipient: Address; paused: boolean; platformBps: number; ethUsd: number; totalTokens: number;
};
type Coin = {
  address: Address; symbol: string; name: string; pair: Address; pairSymbol: string; pairDecimals: number;
  waiting: bigint; collected: bigint; liquidity: bigint; modules: number; markets: Address[]; poolOnly: boolean;
};
type Pair = { address: Address; symbol: string; name: string; approved: boolean; usd: number; feed: Address; live: number };
type Fly = {
  keeper: Address; router: Address; coin: Address; maxPerBurn: bigint; minInterval: number; floorBps: number;
  pending: bigint; burned: bigint; spent: bigint; burns: bigint;
};

async function loadInfo(): Promise<Info> {
  const names = ["admin", "owner", "hook", "bank", "holderVault", "converter", "feeRecipient", "launchesPaused", "PLATFORM_BPS", "ethUsd8", "totalTokens"] as const;
  const r = await pc.multicall({ allowFailure: false, contracts: names.map((functionName) => ({ address: FACTORY, abi: factoryAbi, functionName })) });
  return {
    admin: r[0] as Address, owner: r[1] as Address, hook: r[2] as Address, bank: r[3] as Address, holderVault: r[4] as Address,
    converter: r[5] as Address, feeRecipient: r[6] as Address, paused: r[7] as boolean, platformBps: Number(r[8]),
    ethUsd: Number(r[9] as bigint) / 1e8, totalTokens: Number(r[10]),
  };
}

async function loadCoins(info: Info): Promise<Coin[]> {
  const n = info.totalTokens;
  if (n === 0) return [];
  const addrs = (await pc.multicall({
    allowFailure: false,
    contracts: Array.from({ length: n }, (_, i) => ({ address: FACTORY, abi: factoryAbi, functionName: "allTokens" as const, args: [BigInt(i)] as const })),
  })) as Address[];
  const per = await pc.multicall({
    allowFailure: false,
    contracts: addrs.flatMap((a) => [
      { address: a, abi: erc20Abi, functionName: "symbol" as const },
      { address: a, abi: erc20Abi, functionName: "name" as const },
      { address: FACTORY, abi: factoryAbi, functionName: "listings" as const, args: [a] as const },
      { address: FACTORY, abi: factoryAbi, functionName: "positions" as const, args: [a] as const },
      { address: info.bank, abi: bankAbi, functionName: "platformFeesOf" as const, args: [a] as const },
      { address: info.bank, abi: bankAbi, functionName: "platformFeesTotal" as const, args: [a] as const },
      { address: FACTORY, abi: factoryAbi, functionName: "marketsOf" as const, args: [a] as const },
      { address: a, abi: coinAbi, functionName: "poolOnlyActive" as const },
    ]),
  });
  const coins = addrs.map((address, i) => {
    const b = i * 8;
    const listing = per[b + 2] as readonly [Address, Address, number, bigint, `0x${string}`];
    const pos = per[b + 3] as readonly [number, number, bigint];
    const waiting = per[b + 4] as bigint;
    return {
      address, symbol: per[b] as string, name: per[b + 1] as string, pair: listing[1], pairSymbol: "", pairDecimals: 18,
      waiting, collected: (per[b + 5] as bigint) - waiting, liquidity: pos[2], modules: Number(listing[2]),
      markets: per[b + 6] as Address[], poolOnly: per[b + 7] as boolean,
    };
  });
  const pairs = [...new Set(coins.map((c) => c.pair))];
  const meta = await pc.multicall({
    allowFailure: true,
    contracts: pairs.flatMap((a) => [
      { address: a, abi: erc20Abi, functionName: "symbol" as const },
      { address: a, abi: erc20Abi, functionName: "decimals" as const },
    ]),
  });
  const bySym = new Map(pairs.map((a, i) => [a, { s: String(meta[i * 2].result ?? "?"), d: Number(meta[i * 2 + 1].result ?? 18) }]));
  return coins.map((c) => ({ ...c, pairSymbol: bySym.get(c.pair)?.s ?? "?", pairDecimals: bySym.get(c.pair)?.d ?? 18 })).reverse();
}

async function loadPairs(): Promise<Pair[]> {
  const n = Number(await pc.readContract({ address: FACTORY, abi: factoryAbi, functionName: "quoteCount" }));
  if (n === 0) return [];
  const addrs = (await pc.multicall({
    allowFailure: false,
    contracts: Array.from({ length: n }, (_, i) => ({ address: FACTORY, abi: factoryAbi, functionName: "quoteList" as const, args: [BigInt(i)] as const })),
  })) as Address[];
  const r = await pc.multicall({
    allowFailure: true,
    contracts: addrs.flatMap((a) => [
      { address: FACTORY, abi: factoryAbi, functionName: "quoteAssets" as const, args: [a] as const },
      { address: FACTORY, abi: factoryAbi, functionName: "quoteUsd8" as const, args: [a] as const },
      { address: a, abi: erc20Abi, functionName: "symbol" as const },
      { address: a, abi: erc20Abi, functionName: "name" as const },
    ]),
  });
  return addrs.map((address, i) => {
    const q = (r[i * 4].result ?? [false, false, 0n, ZERO]) as readonly [boolean, boolean, bigint, Address];
    return {
      address, approved: q[0], usd: Number(q[2]) / 1e8, feed: q[3], live: Number((r[i * 4 + 1].result as bigint | undefined) ?? 0n) / 1e8,
      symbol: String(r[i * 4 + 2].result ?? "?"), name: String(r[i * 4 + 3].result ?? ""),
    };
  });
}

async function loadFly(): Promise<Fly | null> {
  if (!isAddr(FURNACE)) return null;
  const names = ["keeper", "router", "coin", "maxPerBurn", "minInterval", "floorBps", "pending", "burned", "spent", "burns"] as const;
  const r = await pc.multicall({ allowFailure: false, contracts: names.map((functionName) => ({ address: FURNACE as Address, abi: furnaceAbi, functionName })) });
  return {
    keeper: r[0] as Address, router: r[1] as Address, coin: r[2] as Address, maxPerBurn: r[3] as bigint, minInterval: Number(r[4]),
    floorBps: Number(r[5]), pending: r[6] as bigint, burned: r[7] as bigint, spent: r[8] as bigint, burns: r[9] as bigint,
  };
}

/** Every wallet that ever received the coin, read from its Transfer events. */
async function holdersOf(coin: Address): Promise<Address[]> {
  const latest = await pc.getBlockNumber();
  const seen = new Set<Address>();
  const STEP = 50_000n;
  for (let from = START_BLOCK; from <= latest; from += STEP) {
    const to = from + STEP - 1n > latest ? latest : from + STEP - 1n;
    const logs = await pc.getLogs({ address: coin, event: transferEvent, fromBlock: from, toBlock: to });
    for (const l of logs) if (l.args.to) seen.add(l.args.to);
  }
  return [...seen];
}

export function AdminPad() {
  const { address, isConnected, connectFirst } = useWallet();
  const pushToast = useUi((s) => s.pushToast);
  const [info, setInfo] = useState<Info | null>(null);
  const [coins, setCoins] = useState<Coin[] | null>(null);
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [fly, setFly] = useState<Fly | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const [recover, setRecover] = useState<{ coin: Coin | "all"; pct: string; to: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const i = await loadInfo();
      setInfo(i);
      const [c, p, f] = await Promise.all([loadCoins(i), loadPairs(), loadFly()]);
      setCoins(c);
      setPairs(p);
      setFly(f);
    } catch (err) {
      pushToast({ kind: "error", title: "Could not read the contracts", body: errorText(err) });
    }
  }, [pushToast]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 30_000);
    return () => clearInterval(t);
  }, [refresh]);

  const isAdmin = same(info?.admin, address);

  /** Sends one transaction from the connected wallet and waits for it. */
  const send = async (label: string, tx: { address: Address; abi: any; functionName: string; args?: readonly unknown[] }) => {
    if (!isConnected) return connectFirst().then(() => false);
    setBusy(label);
    try {
      if (getChainId(wagmiConfig) !== chain.id) await switchChain(wagmiConfig, { chainId: chain.id });
      const wc = await getWalletClient(wagmiConfig, { chainId: chain.id });
      const hash = await wc.writeContract({ ...tx, args: tx.args ?? [], chain, account: wc.account } as never);
      pushToast({ kind: "info", title: `${label} submitted`, txHash: hash });
      await pc.waitForTransactionReceipt({ hash });
      pushToast({ kind: "success", title: `${label} confirmed`, txHash: hash });
      await refresh();
      return true;
    } catch (err) {
      pushToast({ kind: "error", title: `${label} failed`, body: errorText(err) });
      return false;
    } finally {
      setBusy(null);
    }
  };
  const factoryCall = (label: string, functionName: string, args: readonly unknown[] = []) => () =>
    send(label, { address: FACTORY, abi: factoryAbi, functionName, args });
  const furnaceCall = (label: string, functionName: string, args: readonly unknown[]) => () =>
    send(label, { address: FURNACE as Address, abi: furnaceAbi, functionName, args });

  const withFees = useMemo(() => (coins ?? []).filter((c) => c.waiting > 0n), [coins]);
  const manage = isAddr(form.manage?.trim()) ? coins?.find((c) => same(c.address, form.manage.trim())) : undefined;

  const pushRewards = async (c: Coin) => {
    if (!info) return;
    setBusy(`Reading ${c.symbol} holders`);
    try {
      const holders = await holdersOf(c.address);
      const owed: Address[] = [];
      for (let i = 0; i < holders.length; i += 200) {
        const part = holders.slice(i, i + 200);
        const r = await pc.multicall({
          allowFailure: true,
          contracts: part.map((h) => ({ address: info.holderVault, abi: holderAbi, functionName: "pendingRewards" as const, args: [c.address, h] as const })),
        });
        r.forEach((x, j) => { if (x.status === "success" && (x.result as bigint) > 0n) owed.push(part[j]); });
      }
      setBusy(null);
      if (owed.length === 0) return pushToast({ kind: "info", title: `No ${c.symbol} holder has unclaimed rewards` });
      for (let i = 0; i < owed.length; i += 60) {
        const batch = owed.slice(i, i + 60);
        const ok = await send(`Push ${c.symbol} rewards (${Math.min(i + 60, owed.length)}/${owed.length})`, {
          address: info.holderVault, abi: holderAbi, functionName: "push", args: [c.address, batch],
        });
        if (!ok) return;
      }
    } catch (err) {
      setBusy(null);
      pushToast({ kind: "error", title: "Could not read holders", body: errorText(err) });
    }
  };

  const doRecover = async () => {
    if (!recover || !coins) return;
    const pct = Number(recover.pct);
    const to = recover.to.trim();
    if (!(pct > 0 && pct <= 100) || !isAddr(to)) return;
    const list = recover.coin === "all" ? coins : [recover.coin];
    setRecover(null);
    // one transaction per market: a multi-pair coin has several
    const jobs = list.flatMap((c) => c.markets.map((quote) => ({ c, quote })));
    for (let i = 0; i < jobs.length; i++) {
      const { c, quote } = jobs[i];
      const pos = await pc.readContract({ address: FACTORY, abi: factoryAbi, functionName: "marketPositions", args: [c.address, quote] });
      if (pos[2] === 0n) continue;
      const ok = await send(`Recover ${c.symbol} liquidity${jobs.length > 1 ? ` (${i + 1}/${jobs.length})` : ""}`, {
        address: FACTORY, abi: factoryAbi, functionName: "collectMarket", args: [c.address, quote, Math.round(pct * 100), to],
      });
      if (!ok) return;
    }
  };

  if (!isConnected) {
    return (
      <Shell>
        <p className="text-[13.5px] text-ink-2">Connect the admin wallet.</p>
        <button onClick={connectFirst} className="mt-4 rounded-lg bg-accent px-5 py-2.5 text-[13.5px] font-semibold text-accent-fg">Connect wallet</button>
      </Shell>
    );
  }

  const paceOk = Number(form.max) > 0 && Number(form.max) <= 0.05 && Number(form.mins) >= 5 && Number(form.mins) <= 1440;
  const cronOn = Boolean(fly && isAddr(CRON_WALLET) && same(fly.keeper, CRON_WALLET));
  const coinActions = (c: Coin) => (
    <div className="flex flex-wrap justify-end gap-1.5">
      <Btn small disabled={busy !== null || c.waiting === 0n} onClick={factoryCall(`Collect ${c.symbol} fees`, "pushPlatformFees", [[c.address]])}>Collect fees</Btn>
      {(c.modules & (1 << 14)) !== 0 && <Btn small disabled={busy !== null} onClick={() => void pushRewards(c)}>Push rewards</Btn>}
      <Btn small danger disabled={busy !== null} onClick={() => setRecover({ coin: c, pct: "100", to: address ?? "" })}>Recover LP</Btn>
      {c.poolOnly && (
        <Btn small danger disabled={busy !== null} onClick={() => {
          if (window.confirm(`Switch pool-only off for ${c.symbol}? It becomes a plain token for good and can never be switched back on.`)) {
            void factoryCall(`Switch ${c.symbol} pool-only off`, "disablePoolOnly", [c.address])();
          }
        }}>Pool-only off</Btn>
      )}
    </div>
  );

  return (
    <Shell>
      <div className="flex items-center justify-between">
        <h2 className="text-[14px] font-bold text-ink">Admin · {address ? shortAddr(address) : ""}</h2>
        <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${isAdmin ? "bg-accent text-accent-fg" : "border border-edge text-ink-3"}`}>{isAdmin ? "admin" : "read only"}</span>
      </div>
      {info && !isAdmin && (
        <p className="rounded-lg border border-down/40 bg-down/10 p-3 text-[12.5px] text-down">
          This wallet is not the factory admin. Actions will revert. Admin: {shortAddr(info.admin)}
        </p>
      )}

      <Section title="Contracts">
        <dl className="grid grid-cols-[130px_1fr] gap-y-1.5 text-[12.5px]">
          <Row k="Factory" v={FACTORY} mono />
          <Row k="Hook" v={info?.hook} mono />
          <Row k="Router" v={info?.converter} mono />
          <Row k="Admin" v={info?.admin} mono />
          <Row k="Owner" v={info ? (same(info.owner, ZERO) ? "renounced" : info.owner) : undefined} mono />
          <Row k="Fee recipient" v={info?.feeRecipient} mono />
          <Row k="Launches" v={info ? (info.paused ? "Paused" : "Open") : undefined} />
          <Row k="Fee" v={info ? `1% base · ${100 - info.platformBps / 100}% creator / ${info.platformBps / 100}% platform` : undefined} />
          <Row k="ETH on file" v={info ? `$${info.ethUsd.toLocaleString("en-US")}` : undefined} />
          <Row k="Coins" v={info ? String(info.totalTokens) : undefined} />
        </dl>
      </Section>

      <div className="grid gap-5 sm:grid-cols-2">
        <Section title="Launches" hint="Pausing blocks new launches only. Trading, rewards and claims keep running.">
          {info?.paused
            ? <Btn accent disabled={busy !== null} onClick={factoryCall("Resume launches", "resume")}>Resume launches</Btn>
            : <Btn disabled={busy !== null || !info} onClick={factoryCall("Pause launches", "pause")}>Pause launches</Btn>}
        </Section>
        <Section title="Fee recipient" hint="Where every coin's platform share goes when anyone pushes it.">
          <div className="flex gap-2">
            <Input value={form.feeTo ?? ""} onChange={set("feeTo")} placeholder={info?.feeRecipient ?? "0x…"} />
            <Btn disabled={busy !== null || !isAddr(form.feeTo)} onClick={factoryCall("Set fee recipient", "setFeeRecipient", [form.feeTo])}>Set</Btn>
          </div>
        </Section>
      </div>

      {isAddr(FURNACE) && (
        <Section title="Flywheel" hint={info && fly ? (same(info.feeRecipient, FURNACE) ? "Receiving fees." : "Not receiving fees: the fee recipient is not the Furnace.") : undefined}>
          <dl className="mb-4 grid grid-cols-[130px_1fr] gap-y-1.5 text-[12.5px]">
            <Row k="Furnace" v={FURNACE} mono />
            <Row k="Buys and burns" v={fly ? (same(fly.coin, ZERO) ? "not set" : fly.coin) : undefined} mono />
            <Row k="Router" v={fly ? (same(fly.router, ZERO) ? "not set" : fly.router) : undefined} mono />
            <Row k="Keeper" v={fly ? `${shortAddr(fly.keeper)} · ${cronOn ? "automatic burns on" : "not the cron wallet"}` : undefined} />
            <Row k="Pace" v={fly ? `up to ${formatEther(fly.maxPerBurn)} ETH every ${Math.round(fly.minInterval / 60)} min` : undefined} />
            <Row k="Stock swap floor" v={fly ? `${fly.floorBps / 100}% of the reference price` : undefined} />
            <Row k="Waiting" v={fly ? `${Number(formatEther(fly.pending)).toFixed(6)} ETH` : undefined} />
            <Row k="Burned so far" v={fly ? `${Number(formatEther(fly.burned)).toLocaleString("en-US", { maximumFractionDigits: 0 })} coins · ${Number(formatEther(fly.spent)).toFixed(6)} ETH · ${fly.burns} buys` : undefined} />
          </dl>
          <div className="grid gap-4 sm:grid-cols-2">
            <Step title="Automatic burns" note={isAddr(CRON_WALLET) ? `Makes the cron wallet ${shortAddr(CRON_WALLET)} the Furnace keeper. It can only run the flywheel within its limits; it cannot withdraw anything.` : "Set VITE_PAD_CRON_WALLET to the keeper's wallet."}>
              {cronOn
                ? <p className="text-[12.5px] text-ink-2">On. The cron wallet runs push, convert and burn every 10 minutes.</p>
                : <Btn accent disabled={busy !== null || !isAddr(CRON_WALLET)} onClick={furnaceCall("Turn on automatic burns", "setKeeper", [CRON_WALLET])}>Turn on automatic burns</Btn>}
            </Step>
            {isAddr(OFFICIAL_COIN) && fly && !same(fly.coin, OFFICIAL_COIN) && (
              <Step title="Burn the official coin" note={`From now on the Furnace buys and burns the official coin (${shortAddr(OFFICIAL_COIN)}).`}>
                <Btn accent disabled={busy !== null || !info} onClick={furnaceCall("Point the flywheel at the official coin", "setTarget", [info?.converter, OFFICIAL_COIN])}>Point the flywheel at the official coin</Btn>
              </Step>
            )}
            <Step title="Pace">
              <div className="flex gap-2">
                <Input value={form.max ?? ""} onChange={set("max")} placeholder="max ETH per buy, up to 0.05" />
                <Input value={form.mins ?? ""} onChange={set("mins")} placeholder="minutes apart, 5 or more" />
                <Btn disabled={busy !== null || !paceOk} onClick={furnaceCall("Set flywheel pace", "setLimits", [parseEther(form.max || "0"), BigInt(Math.round(Number(form.mins || 0) * 60))])}>Set</Btn>
              </div>
            </Step>
            <Step title="Stock swap floor">
              <div className="flex gap-2">
                <Input value={form.floor ?? ""} onChange={set("floor")} placeholder="percent of the reference price, 50 to 100" />
                <Btn disabled={busy !== null || !(Number(form.floor) >= 50 && Number(form.floor) <= 100)} onClick={furnaceCall("Set stock swap floor", "setFloor", [Math.round(Number(form.floor) * 100)])}>Set</Btn>
              </div>
            </Step>
            <Step title="After a launchpad redeploy" note="Points this same Furnace at the new router and the coin to buy back (an ETH-paired coin of that launchpad). Then set the new factory's fee recipient to the Furnace.">
              <div className="flex gap-2">
                <Input value={form.router ?? ""} onChange={set("router")} placeholder="new router 0x…" />
                <Input value={form.coin ?? ""} onChange={set("coin")} placeholder="platform coin 0x…" />
                <Btn disabled={busy !== null || !isAddr(form.router) || !isAddr(form.coin)} onClick={furnaceCall("Point the flywheel", "setTarget", [form.router, form.coin])}>Set</Btn>
              </div>
            </Step>
          </div>
        </Section>
      )}

      <Section
        title="Coins"
        hint="Collect fees sends a coin's platform share to the fee recipient; anyone can trigger it, the destination cannot change. Push rewards pays every holder's unclaimed share to their own wallet in the pair asset; anyone can trigger it, you only pay gas. Recover LP is admin-only: it pulls that share of the launch position (coins and pair) to a wallet you choose, and cannot be undone. Fees waiting on a multi-pair coin add up different assets: read the figure as a signal, not an amount."
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-[11.5px] uppercase tracking-wide text-ink-3">{withFees.length} coin{withFees.length === 1 ? "" : "s"} with fees waiting</span>
          <Btn small accent disabled={busy !== null || withFees.length === 0} onClick={factoryCall(`Collect fees from ${withFees.length} coins`, "pushPlatformFees", [withFees.map((c) => c.address)])}>Collect all fees</Btn>
          <Btn small danger disabled={busy !== null || !coins?.length} onClick={() => setRecover({ coin: "all", pct: "100", to: address ?? "" })}>Recover all LP</Btn>
        </div>
        <Input value={form.manage ?? ""} onChange={set("manage")} placeholder="Manage a coin by address (0x…)" />
        {form.manage?.trim() && !isAddr(form.manage.trim()) && <p className="mt-1 text-[12px] text-down">That is not a valid address.</p>}
        {isAddr(form.manage?.trim()) && coins && !manage && <p className="mt-1 text-[12px] text-down">This address is not a coin launched here.</p>}
        {manage && <div className="mt-2 flex items-center justify-between gap-2"><span className="text-[13px] font-bold text-ink">{manage.symbol} <span className="font-normal text-ink-3">{manage.name}</span></span>{coinActions(manage)}</div>}

        {!coins ? <p className="mt-3 text-[12.5px] text-ink-3">Loading coins…</p> : coins.length === 0 ? <p className="mt-3 text-[12.5px] text-ink-3">No coins yet.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-edge text-[9.5px] uppercase tracking-wider text-ink-3">
                  <th className="py-2 pr-3 font-medium">Coin</th><th className="py-2 pr-3 font-medium">Pair</th>
                  <th className="py-2 pr-3 text-right font-medium">Fees waiting</th><th className="py-2 pr-3 text-right font-medium">Collected</th>
                  <th className="py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {coins.map((c) => (
                  <tr key={c.address} className="border-b border-edge/50 last:border-0">
                    <td className="py-2.5 pr-3"><span className="font-bold text-ink">{c.symbol}</span> <span className="text-ink-3">{c.name}</span> <span className="mono text-[11px] text-ink-3">{shortAddr(c.address)}</span>{c.liquidity === 0n && <span className="ml-1 text-[11px] text-down">no liquidity</span>}</td>
                    <td className="py-2.5 pr-3 text-ink-2">{c.pairSymbol}{c.markets.length > 1 ? ` +${c.markets.length - 1}` : ""}{c.poolOnly ? " · pool only" : ""}</td>
                    <td className="mono py-2.5 pr-3 text-right">{Number(formatUnits(c.waiting, c.pairDecimals)).toFixed(5)}</td>
                    <td className="mono py-2.5 pr-3 text-right text-ink-3">{Number(formatUnits(c.collected, c.pairDecimals)).toFixed(4)}</td>
                    <td className="py-2.5">{coinActions(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {recover && (
          <div className="mt-4 rounded-lg border border-down/40 bg-down/5 p-3">
            <p className="text-[13px] font-bold text-ink">{recover.coin === "all" ? "Recover liquidity from every coin" : `Recover ${recover.coin.symbol} liquidity`}</p>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
              Pulls the chosen share of {recover.coin === "all" ? "each coin's" : "the coin's"} launch position (coins and pair asset) to one recipient.
              {recover.coin === "all" ? ` The factory checks the admin on every call, so this is one transaction per market: up to ${coins?.reduce((n, c) => n + c.markets.length, 0) ?? 0} confirmations.` : recover.coin.markets.length > 1 ? ` This coin has ${recover.coin.markets.length} markets: one transaction each.` : ""} Not reversible, and trading on emptied pools stops working.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Input value={recover.pct} onChange={(e) => setRecover({ ...recover, pct: e.target.value })} placeholder="Percent to remove (1–100)" />
              <Input value={recover.to} onChange={(e) => setRecover({ ...recover, to: e.target.value })} placeholder="Recipient 0x…" />
              <Btn onClick={() => setRecover(null)}>Cancel</Btn>
              <Btn danger disabled={busy !== null || !(Number(recover.pct) > 0 && Number(recover.pct) <= 100) || !isAddr(recover.to.trim())} onClick={() => void doRecover()}>Recover</Btn>
            </div>
          </div>
        )}
      </Section>

      <Section title="Pair assets" hint="A Chainlink feed, when set and fresh, overrides the USD price. The price sizes the opening pool of every coin launched on that pair. Retiring stops new launches; existing coins keep trading. ETH cannot be retired.">
        {!pairs ? <p className="text-[12.5px] text-ink-3">Loading pairs…</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-edge text-[9.5px] uppercase tracking-wider text-ink-3">
                  <th className="py-2 pr-3 font-medium">Pair</th><th className="py-2 pr-3 font-medium">Address</th>
                  <th className="py-2 pr-3 text-right font-medium">Price on file</th><th className="py-2 font-medium">Update</th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((q) => {
                  const usd = form[`usd:${q.address}`] ?? "";
                  const feed = form[`feed:${q.address}`] ?? "";
                  return (
                    <tr key={q.address} className="border-b border-edge/50 last:border-0">
                      <td className="py-2.5 pr-3"><span className="font-bold text-ink">{q.symbol}</span> <span className="text-ink-3">{q.name}</span>{!q.approved && <span className="ml-1 text-[11px] text-ink-3">retired</span>}{!same(q.feed, ZERO) && <span className="ml-1 text-[11px] text-ink-3">feed</span>}</td>
                      <td className="mono py-2.5 pr-3 text-ink-3">{shortAddr(q.address)}</td>
                      <td className="mono py-2.5 pr-3 text-right">${q.live.toLocaleString("en-US", { maximumFractionDigits: 6 })}</td>
                      <td className="py-2.5">
                        <div className="flex gap-1.5">
                          <Input value={usd} onChange={set(`usd:${q.address}`)} placeholder="USD" />
                          <Input value={feed} onChange={set(`feed:${q.address}`)} placeholder="feed (opt)" />
                          <Btn small disabled={busy !== null || (!(Number(usd) > 0) && !isAddr(feed))} onClick={factoryCall(`Price ${q.symbol}`, "setQuoteAsset", [q.address, true, BigInt(Math.round(Number(usd || 0) * 1e8)), isAddr(feed) ? feed : ZERO])}>{q.approved ? "Set" : "Approve"}</Btn>
                          {q.approved && <Btn small disabled={busy !== null} onClick={factoryCall(`Retire ${q.symbol}`, "setQuoteAsset", [q.address, false, 0n, ZERO])}>Retire</Btn>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mb-2 mt-4 text-[11.5px] uppercase tracking-wide text-ink-3">Add a pair asset</p>
        <div className="flex flex-wrap gap-2">
          <Input value={form.newAsset ?? ""} onChange={set("newAsset")} placeholder={`ERC20 address on ${env.chainName}`} />
          <Input value={form.newUsd ?? ""} onChange={set("newUsd")} placeholder="USD per token" />
          <Input value={form.newFeed ?? ""} onChange={set("newFeed")} placeholder="Chainlink feed (optional)" />
          <Btn accent disabled={busy !== null || !isAddr(form.newAsset) || (!(Number(form.newUsd) > 0) && !isAddr(form.newFeed))} onClick={factoryCall("Approve pair asset", "setQuoteAsset", [form.newAsset, true, BigInt(Math.round(Number(form.newUsd || 0) * 1e8)), isAddr(form.newFeed) ? form.newFeed : ZERO])}>Approve</Btn>
        </div>
      </Section>

      <Section title="Plugins" hint="Switch a faulty plugin module off. Its pools keep trading without it; switching it back on resumes it.">
        <div className="flex flex-wrap gap-2">
          <Input value={form.plugin ?? ""} onChange={set("plugin")} placeholder="plugin contract 0x…" />
          <Btn danger disabled={busy !== null || !isAddr(form.plugin)} onClick={factoryCall("Halt plugin", "setPluginHalted", [form.plugin, true])}>Halt</Btn>
          <Btn disabled={busy !== null || !isAddr(form.plugin)} onClick={factoryCall("Resume plugin", "setPluginHalted", [form.plugin, false])}>Resume</Btn>
        </div>
      </Section>
      {busy && <p className="text-[12px] text-ink-3">{busy}…</p>}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-5">
      <h1 className="text-[18px] font-bold tracking-tight text-ink">Platform admin</h1>
      <p className="mt-1 text-[12.5px] text-ink-2">{env.chainName}. Liquidity is held by the launchpad contract. It is not locked: the platform admin can remove it.</p>
      <div className="mt-5 space-y-5">{children}</div>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-edge bg-panel p-4">
      <h2 className="text-[13.5px] font-bold text-ink">{title}</h2>
      {hint ? <p className="mb-3 mt-1 text-[11.5px] leading-relaxed text-ink-3">{hint}</p> : <div className="mb-3" />}
      {children}
    </div>
  );
}

function Step({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 text-[12.5px] font-bold text-ink">{title}</h3>
      {children}
      {note && <p className="mt-2 text-[11.5px] leading-relaxed text-ink-3">{note}</p>}
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v?: string; mono?: boolean }) {
  return (
    <>
      <dt className="text-ink-3">{k}</dt>
      <dd className={`break-all text-ink ${mono ? "mono text-[12px]" : ""}`}>{v ?? "…"}</dd>
    </>
  );
}

function Input(props: { value: string; onChange: (e: { target: { value: string } }) => void; placeholder?: string }) {
  return (
    <input {...props} spellCheck={false}
      className="mono h-9 min-w-0 flex-1 rounded-lg border border-edge bg-panel-2/40 px-3 text-[12.5px] text-ink outline-none placeholder:text-ink-3 focus:border-edge-2" />
  );
}

function Btn({ children, onClick, disabled, accent, danger, small }: {
  children: React.ReactNode; onClick: () => void; disabled?: boolean; accent?: boolean; danger?: boolean; small?: boolean;
}) {
  const tone = danger ? "border border-down/40 bg-down/10 text-down" : accent ? "bg-accent text-accent-fg" : "border border-edge bg-panel text-ink";
  return (
    <button disabled={disabled} onClick={onClick}
      className={`shrink-0 rounded-lg font-semibold disabled:opacity-40 ${small ? "px-2.5 py-1.5 text-[11.5px]" : "px-4 py-2 text-[13px]"} ${tone}`}>
      {children}
    </button>
  );
}
