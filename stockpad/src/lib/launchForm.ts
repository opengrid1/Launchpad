import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { parseEther, type Address } from "viem";
import { useAccount } from "wagmi";

import { client, type LaunchMods } from "./client";
import { PAD2, PAD3 } from "./contracts";
import { FEES, INK } from "./env";
import { friendlyError, runTx, setToast, useEthUsd, useQuotes } from "./hooks";
import { WETH } from "./stocks";
import { ensureWallet, openWalletModal } from "./wallet";

export type Mech = { tax: number; creator: number; holders: number; burn: number; lp: number; maxTx: number; antiMev: boolean };
/** The modular set's choices, as the form holds them: `tax` is the hook tax in percent on top of
 *  the 1% base fee; burn / lp / holders / creator are percent of the pot; `snipe` is the extra a
 *  buy pays at the first second, in percent, falling to zero over `snipeSeconds`. */
export type Mods3 = { tax: number; burn: number; lp: number; holders: number; creator: number; creatorToPot: boolean; maxTx: number; antiMev: boolean; snipe: number; snipeSeconds: number; vestDays: number };
const NO_MODS: Mods3 = { tax: 0, burn: 0, lp: 0, holders: 0, creator: 0, creatorToPot: false, maxTx: 0, antiMev: false, snipe: 0, snipeSeconds: 0, vestDays: 0 };
export const PRESETS3: { name: string; say: string; m: Mods3 }[] = [
  { name: "Plain", say: "The 1% base fee and nothing else.", m: NO_MODS },
  { name: "Burner", say: "A 2% hook tax that buys the coin back and burns it, with launch protection.", m: { ...NO_MODS, tax: 2, burn: 100, antiMev: true, snipe: 50, snipeSeconds: 30 } },
  { name: "Holders", say: "A 3% hook tax, most of it paid out to holders; swaps capped at 1%.", m: { ...NO_MODS, tax: 3, holders: 80, lp: 20, maxTx: 1 } },
  { name: "Deep pool", say: "A 2% hook tax split between deeper liquidity and burn.", m: { ...NO_MODS, tax: 2, lp: 60, burn: 40, antiMev: true } },
  { name: "Builder", say: "A 2% hook tax to the creator, unlocking over 90 days.", m: { ...NO_MODS, tax: 2, creator: 100, vestDays: 90 } },
  { name: "No-tax burn", say: "No extra fee: the creator's own part of the base fee burns the coin.", m: { ...NO_MODS, creatorToPot: true, burn: 100 } },
];
/** The form's choices as the factory takes them. A pot nothing feeds has no shares. */
export function toLaunchMods(m: Mods3): LaunchMods {
  const fed = m.tax > 0 || m.creatorToPot;
  const bps = (n: number) => (fed ? Math.round(n * 100) : 0);
  return {
    taxBps: Math.round(m.tax * 100), burnBps: bps(m.burn), lpBps: bps(m.lp), holderBps: bps(m.holders), creatorBps: m.creatorToPot ? 0 : bps(m.creator), creatorToPot: m.creatorToPot,
    maxTxBps: Math.round(m.maxTx * 100), antiMev: m.antiMev, snipeBps: m.snipe > 0 ? Math.round(m.snipe * 100) : 0, snipeSeconds: m.snipe > 0 ? m.snipeSeconds : 0, vestSeconds: Math.round(m.vestDays * 86_400),
  };
}

/** Everything the launch form keeps and does, apart from how it looks. */
export function useLaunchForm() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { isConnected, address: me } = useAccount();
  const { data: ethUsd = 0 } = useEthUsd();
  const { data: quotes } = useQuotes();
  // "/launch?pair=0x..." opens the form with that asset picked (the Stocks page links here).
  const [pairAddr, setPairAddr] = useState<Address>(() => {
    const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("pair") : null;
    return (q && /^0x[0-9a-fA-F]{40}$/.test(q) ? q.toLowerCase() : WETH) as Address;
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ name: "", symbol: "", description: "", website: "", twitter: "", telegram: "", devBuy: "" });
  const [logo, setLogo] = useState("");
  const [busy, setBusy] = useState(false);
  // Second contract set: the creator picks the trade fee, divides what is left after the
  // platform's share, and may switch on the two protections. All of it is fixed at launch.
  const SHARE = 100 - FEES.platformPct;
  const PRESETS: { name: string; say: string; m: Mech }[] = [
    { name: "Balanced", say: "A bit of everything: holders, you, burn and deeper liquidity.", m: { tax: 2, creator: 20, holders: 20, burn: 20, lp: SHARE - 60, maxTx: 0, antiMev: true } },
    { name: "Holders", say: "Most of the fee is paid out to holders; whales capped at 1% a swap.", m: { tax: 2, creator: 10, holders: SHARE - 10, burn: 0, lp: 0, maxTx: 1, antiMev: false } },
    { name: "Deflation", say: "Half burns the coin, half deepens the pool.", m: { tax: 3, creator: 0, holders: 0, burn: SHARE / 2, lp: SHARE / 2, maxTx: 0, antiMev: true } },
    { name: "Builder", say: "Funds the team, with part of it going into liquidity.", m: { tax: 2, creator: SHARE - 20, holders: 0, burn: 0, lp: 20, maxTx: 0, antiMev: false } },
    { name: "Simple", say: "A plain coin: 1% fee, nothing else going on.", m: { tax: 1, creator: SHARE, holders: 0, burn: 0, lp: 0, maxTx: 0, antiMev: false } },
  ];
  // Inkreum: the creator picks 1% or 3%; the creator gets everything but the platform's share.
  const [mech, setMech] = useState<Mech>(INK ? { tax: 1, creator: SHARE, holders: 0, burn: 0, lp: 0, maxTx: 0, antiMev: false } : PRESETS[0].m);
  const [sample, setSample] = useState(0.1);
  // Modular set: the modules, and whether the pot's shares add up (only when something feeds it).
  const [mods, setMods] = useState<Mods3>(PRESETS3[1].m);
  const potFed = mods.tax > 0 || mods.creatorToPot;
  const potSum = mods.burn + mods.lp + mods.holders + (mods.creatorToPot ? 0 : mods.creator);
  const assigned = mech.creator + mech.holders + mech.burn + mech.lp;
  const splitOk = PAD3 ? !potFed || potSum === 100 : !PAD2 || assigned === SHARE;
  const SHARES = [["holders", "Holders", "sent automatically"], ["creator", "You, the creator", "claim any time"], ["burn", "Buyback and burn", "bought back and destroyed"], ["lp", "Deeper liquidity", "added to the pool for good"]] as const;
  const samePreset = (m: Mech) => (Object.keys(m) as (keyof Mech)[]).every((k) => m[k] === mech[k]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const render = (bmp: ImageBitmap, size: number, q: number) => {
    const c = document.createElement("canvas"); c.width = size; c.height = size;
    const ctx = c.getContext("2d")!; const side = Math.min(bmp.width, bmp.height);
    ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
    const w = c.toDataURL("image/webp", q); return w.startsWith("data:image/webp") ? w : c.toDataURL("image/jpeg", q);
  };
  const onFile = async (file: File) => {
    try {
      const bmp = await createImageBitmap(file);
      let out = render(bmp, 128, 0.7);
      if (out.length > 12_000) out = render(bmp, 96, 0.62);
      if (out.length > 12_000) out = render(bmp, 72, 0.6);
      setLogo(out);
    } catch { setToast({ kind: "err", text: "Could not read that image. Try a PNG or JPG." }); }
  };

  const symbol = (f.symbol || f.name).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10) || "COIN";
  const pairs = (quotes ?? []).filter((q) => q.approved);
  const pair = pairs.find((q) => q.address.toLowerCase() === pairAddr.toLowerCase()) ?? pairs.find((q) => q.isNative);
  const pairSym = pair?.symbol ?? "ETH";
  const isEth = !pair || pair.isNative;
  const canDevBuy = !pair || pair.ethRoute;
  const dev = Number(f.devBuy) > 0 ? f.devBuy.trim() : "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConnected) return openWalletModal();
    if (!pair) return;
    setBusy(true);
    try {
      await ensureWallet();
      const meta: Record<string, string> = { description: f.description.trim() };
      if (f.website.trim()) meta.website = /^https?:/i.test(f.website.trim()) ? f.website.trim() : `https://${f.website.trim()}`;
      if (f.twitter.trim()) meta.twitter = /^https?:/i.test(f.twitter.trim()) ? f.twitter.trim() : `https://x.com/${f.twitter.trim().replace(/^@/, "")}`;
      if (f.telegram.trim()) meta.telegram = /^https?:/i.test(f.telegram.trim()) ? f.telegram.trim() : `https://t.me/${f.telegram.trim().replace(/^@/, "")}`;
      if (logo) meta.logo = logo;
      const devWei = dev ? parseEther(dev as `${number}`) : 0n;
      const p = { name: f.name.trim(), symbol, metadataURI: JSON.stringify(meta), pair: pair.address, devBuyWei: devWei, mods: PAD3 ? toLaunchMods(mods) : undefined, fees: PAD3 ? undefined : PAD2 ? { taxBps: mech.tax * 100, creatorBps: mech.creator * 100, holderBps: mech.holders * 100, burnBps: mech.burn * 100, lpBps: mech.lp * 100, maxTxBps: Math.round(mech.maxTx * 100), antiMev: mech.antiMev } : undefined };
      try { await client.estimateLaunch(p, me!); } catch (err) { setToast({ kind: "err", text: friendlyError(err) }); return; }
      let created: `0x${string}` | null = null;
      const ok = await runTx(`Launch ${symbol}`, () => client.createToken(p), async () => {
        const list = await client.getTokens({ limit: 5 });
        created = (list.find((t) => t.creator.toLowerCase() === me!.toLowerCase() && t.symbol === symbol)?.address ?? list[0]?.address ?? null) as `0x${string}` | null;
        await qc.invalidateQueries({ queryKey: ["tokens"] });
      });
      if (ok && created) nav(`/t/${created}`);
    } finally { setBusy(false); }
  };

  /** A chain with no stock to pair with: the coin pairs with ETH and the picker is left out. */
  const onlyEth = pairs.filter((p) => p.approved).length <= 1;
  const cta = !isConnected ? "Connect wallet" : busy ? "Launching…" : `Launch ${symbol}`;
  return { mods, setMods, potFed, potSum, f, setF, set, logo, setLogo, onFile, fileRef, busy, mech, setMech, PRESETS, SHARE, SHARES, samePreset, assigned, splitOk, sample, setSample,
    symbol, pairs, pair, pairSym, isEth, canDevBuy, dev, submit, onlyEth, cta, ethUsd, setPairAddr, isConnected };
}
