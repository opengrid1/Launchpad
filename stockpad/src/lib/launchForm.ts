import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { parseEther, type Address } from "viem";
import { useAccount } from "wagmi";

import { client } from "./client";
import { PAD2 } from "./contracts";
import { FEES, LP_ON } from "./env";
import { friendlyError, runTx, setToast, useEthUsd, useQuotes } from "./hooks";
import { WETH } from "./stocks";
import { ensureWallet, openWalletModal } from "./wallet";

export type Mech = { tax: number; creator: number; holders: number; burn: number; lp: number; maxTx: number; antiMev: boolean };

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
  // "holders": the creator picks the fee and what it does. "lp": an LP coin (buying gives a liquidity position).
  const [kind, setKind] = useState<"holders" | "lp">(() => (LP_ON && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("type") === "lp" ? "lp" : "holders"));
  const lpMode = LP_ON && kind === "lp";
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
  const [mech, setMech] = useState<Mech>(PRESETS[0].m);
  const [sample, setSample] = useState(0.1);
  const assigned = mech.creator + mech.holders + mech.burn + mech.lp;
  const splitOk = !PAD2 || assigned === SHARE;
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
    if (!pair && !lpMode) return;
    setBusy(true);
    try {
      await ensureWallet();
      const meta: Record<string, string> = { description: f.description.trim() };
      if (f.website.trim()) meta.website = /^https?:/i.test(f.website.trim()) ? f.website.trim() : `https://${f.website.trim()}`;
      if (f.twitter.trim()) meta.twitter = /^https?:/i.test(f.twitter.trim()) ? f.twitter.trim() : `https://x.com/${f.twitter.trim().replace(/^@/, "")}`;
      if (f.telegram.trim()) meta.telegram = /^https?:/i.test(f.telegram.trim()) ? f.telegram.trim() : `https://t.me/${f.telegram.trim().replace(/^@/, "")}`;
      if (logo) meta.logo = logo;
      const devWei = dev ? parseEther(dev as `${number}`) : 0n;
      if (lpMode) {
        const lp = { name: f.name.trim(), symbol, metadataURI: JSON.stringify(meta), devBuyWei: devWei };
        try { await client.lpEstimateLaunch(lp, me!); } catch (err) { setToast({ kind: "err", text: friendlyError(err) }); return; }
        let made: `0x${string}` | null = null;
        const done = await runTx(`Launch ${symbol}`, () => client.lpLaunch(lp), async () => {
          await qc.invalidateQueries({ queryKey: ["tokens"] });
          const list = await client.getTokens({ limit: 5 });
          made = (list.find((t) => t.creator.toLowerCase() === me!.toLowerCase() && t.symbol === symbol)?.address ?? null) as `0x${string}` | null;
        });
        if (done && made) nav(`/t/${made}`);
        return;
      }
      const p = { name: f.name.trim(), symbol, metadataURI: JSON.stringify(meta), pair: pair!.address, devBuyWei: devWei, fees: PAD2 ? { taxBps: mech.tax * 100, creatorBps: mech.creator * 100, holderBps: mech.holders * 100, burnBps: mech.burn * 100, lpBps: mech.lp * 100, maxTxBps: Math.round(mech.maxTx * 100), antiMev: mech.antiMev } : undefined };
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
  return { f, setF, set, logo, setLogo, onFile, fileRef, busy, mech, setMech, PRESETS, SHARE, SHARES, samePreset, assigned, splitOk, sample, setSample,
    symbol, pairs, pair, pairSym, isEth, canDevBuy, dev, submit, onlyEth, cta, ethUsd, setPairAddr, isConnected, kind, setKind, lpMode };
}
