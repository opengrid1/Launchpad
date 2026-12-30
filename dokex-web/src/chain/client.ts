import { createPublicClient, createWalletClient, custom, fallback, http, type Address, type EIP1193Provider } from "viem";
import { xLayer } from "viem/chains";
import { CHAIN_ID, RPCS } from "./config";

// X Layer's RPCs answer only part of a bundled batch, so every question travels alone; reads made in
// the same moment are joined into one call through Multicall3 instead.
export const publicClient = createPublicClient({
  chain: xLayer,
  transport: fallback(RPCS.map((url) => http(url, { timeout: 15_000, batch: false, retryCount: 0 })), { retryCount: 2 }),
  batch: { multicall: { wait: 16 } },
});

declare global {
  interface Window { ethereum?: EIP1193Provider & { on?: (event: string, fn: (...a: unknown[]) => void) => void; removeListener?: (event: string, fn: (...a: unknown[]) => void) => void } }
}

export const hasWallet = () => typeof window !== "undefined" && !!window.ethereum;

export function walletClient(account: Address) {
  if (!window.ethereum) throw new Error("No wallet found in this browser.");
  return createWalletClient({ account, chain: xLayer, transport: custom(window.ethereum) });
}

/** Asks the wallet to be on X Layer, adding the network if the wallet does not know it. */
export async function ensureBnbChain() {
  const eth = window.ethereum!;
  const current = (await eth.request({ method: "eth_chainId" })) as string;
  if (parseInt(current, 16) === CHAIN_ID) return;
  const hex = "0x" + CHAIN_ID.toString(16);
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: hex, chainName: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: [RPCS[0]], blockExplorerUrls: ["https://www.oklink.com/x-layer"] }],
    });
  }
}

/** A short, plain reason for a failed call, from whatever the wallet or the node sent back. */
export function reason(e: unknown): string {
  const x = e as { shortMessage?: string; message?: string; code?: number; cause?: { data?: { errorName?: string }; code?: number } };
  if (x?.code === 4001 || x?.cause?.code === 4001 || /user rejected|denied/i.test(x?.message ?? "")) return "You cancelled it in your wallet.";
  const name = x?.cause?.data?.errorName;
  const known: Record<string, string> = {
    Slippage: "The price moved more than your limit allows. Try again.",
    TooMuch: "That is more than the pool can take at once, or above the 3% launch buy limit.",
    Expired: "The request took too long. Try again.",
    LaunchesPaused: "New launches are paused right now.",
    Zero: "Enter an amount above zero.",
    NotCreator: "Only the token's creator can do that.",
    NotProtocolAdmin: "Only the admin wallet can do that.",
    InvalidParams: "The contract refused those values.",
    LiquidityLocked: "That token's liquidity is still locked.",
  };
  if (name && known[name]) return known[name];
  if (/insufficient funds/i.test(x?.message ?? "")) return "Your wallet does not have enough OKB for this and the network fee.";
  return x?.shortMessage || x?.message || "Something went wrong.";
}
