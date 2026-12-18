import { useQuery } from "@tanstack/react-query";
import { parseAbi, type Address } from "viem";

import { Copy } from "../components/Copy";
import { publicClient } from "../lib/client";
import { ADDRESSES, env, FEES, FURNACE } from "../lib/env";
import { hype, num, short, wei } from "../lib/format";

const FURNACE_ABI = parseAbi([
  "function coin() view returns (address)",
  "function totalBurned() view returns (uint256)",
  "function totalEthSpent() view returns (uint256)",
  "function burns() view returns (uint256)",
  "function pending() view returns (uint256)",
  "function lastBurn() view returns (uint256)",
]);
const COIN_ABI = parseAbi(["function symbol() view returns (string)"]);
const FACTORY_ABI = parseAbi(["function feeRecipient() view returns (address)"]);

export type FurnaceView = { address: Address; coin: Address; symbol: string; burned: bigint; spent: bigint; burns: number; pending: bigint; lastBurn: number; running: boolean };

/** The Furnace, read on-chain. `running` only while the factory sends the platform share to it. */
export function useFurnace() {
  return useQuery({
    queryKey: ["furnace", FURNACE],
    enabled: !!FURNACE,
    refetchInterval: 60_000,
    queryFn: async (): Promise<FurnaceView> => {
      const f = FURNACE as Address;
      const [coin, burned, spent, burns, pending, lastBurn, recipient] = (await publicClient.multicall({ allowFailure: false, contracts: [
        { address: f, abi: FURNACE_ABI, functionName: "coin" },
        { address: f, abi: FURNACE_ABI, functionName: "totalBurned" },
        { address: f, abi: FURNACE_ABI, functionName: "totalEthSpent" },
        { address: f, abi: FURNACE_ABI, functionName: "burns" },
        { address: f, abi: FURNACE_ABI, functionName: "pending" },
        { address: f, abi: FURNACE_ABI, functionName: "lastBurn" },
        { address: ADDRESSES.factory, abi: FACTORY_ABI, functionName: "feeRecipient" },
      ] })) as [Address, bigint, bigint, bigint, bigint, bigint, Address];
      const symbol = (await publicClient.readContract({ address: coin, abi: COIN_ABI, functionName: "symbol" }).catch(() => "")) as string;
      return { address: f, coin, symbol, burned, spent, burns: Number(burns), pending, lastBurn: Number(lastBurn), running: recipient.toLowerCase() === f.toLowerCase() };
    },
  });
}

const STEPS = [
  ["Every trade pays the fee", `On every coin, ${FEES.platformPct}% of the fee is the platform share.`],
  ["The Furnace collects it", "A contract receives the platform share. Fees paid in a stock are swapped to ETH first, at no less than 90% of the reference price."],
  ["It buys the platform coin", "In small buys spaced out over time: at most 0.05 ETH a buy and at least 5 minutes apart, so each buy moves the price less and is harder to front-run."],
  ["And burns it", "Every coin it buys is destroyed. The Furnace has no function to withdraw its ETH or coins."],
] as const;

/** The flywheel explained, with the Furnace's live numbers when it is set up. */
export function Flywheel({ compact = false }: { compact?: boolean }) {
  const { data: f } = useFurnace();
  const sym = f?.symbol ? `$${f.symbol}` : "the platform coin";
  return (
    <section className={"k-fixed k-fly" + (compact ? " compact" : "")}>
      <h2>The flywheel</h2>
      <p className="k-fly-lead">The platform's {FEES.platformPct}% of every fee, on every coin, buys {sym} and burns it. More trading on Inkreum means more of it bought and burned.</p>
      {f && (
        <dl className="k-fly-nums">
          <div><dt>Burned</dt><dd>{num(wei(f.burned))} {f.symbol}</dd></div>
          <div><dt>ETH spent on buybacks</dt><dd>{hype(wei(f.spent), 5)} ETH</dd></div>
          <div><dt>Buybacks</dt><dd>{num(f.burns, 0)}</dd></div>
          <div><dt>Waiting for the next buy</dt><dd>{hype(wei(f.pending), 5)} ETH</dd></div>
        </dl>
      )}
      {!compact && <ol className="k-fly-steps">{STEPS.map(([b, s]) => <li key={b}><b>{b}</b><span>{s}</span></li>)}</ol>}
      {f && (
        <p className="k-note">
          Furnace <a className="acc" href={`${env.explorerUrl}/address/${f.address}`} target="_blank" rel="noreferrer">{short(f.address)}</a>
          {f.running ? ` · receiving the platform share · buying ${sym}` : " · not yet receiving the platform share"}
          {f.symbol === "INU" ? ". It is being tested with INU, the test coin, until the Inkreum coin launches." : "."}
        </p>
      )}
    </section>
  );
}

/** Contract row for the docs. */
export function FurnaceAddress() {
  if (!FURNACE) return null;
  return <div><dt>Furnace</dt><dd><Copy value={FURNACE} full /></dd></div>;
}
