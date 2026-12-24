import { createWalletClient, custom, type Abi, type Address, type Hash } from "viem";
import { chain, DEMO } from "../config";
import { pc } from "./chain";
import { errorText } from "./errors";
import { createStore, refreshData, toast, dismiss, useStore } from "./store";

/** The EIP-1193 surface every browser wallet injects. */
type Provider = {
  request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
  on?(event: string, cb: (...args: any[]) => void): void;
};
export type WalletOption = { id: string; name: string; icon?: string; provider: Provider };

type WalletState = { address?: Address; chainId?: number; name?: string; connecting: boolean; picking: boolean };
export const wallet = createStore<WalletState>({ connecting: false, picking: false });
export const useWallet = () => useStore(wallet);

let provider: Provider | undefined;
const options = new Map<string, WalletOption>();
const LAST = "pad.wallet";

// EIP-6963: every installed wallet announces itself; window.ethereum is the fallback.
if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", ((e: CustomEvent) => {
    const { info, provider: p } = e.detail ?? {};
    if (info?.rdns && p) options.set(info.rdns, { id: info.rdns, name: info.name, icon: info.icon, provider: p });
  }) as EventListener);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

export function walletOptions(): WalletOption[] {
  const list = [...options.values()];
  const injected = (window as unknown as { ethereum?: Provider }).ethereum;
  if (injected && !list.some((o) => o.provider === injected)) {
    list.push({ id: "injected", name: list.length ? "Other browser wallet" : "Browser wallet", provider: injected });
  }
  return list;
}

function listen(p: Provider) {
  p.on?.("accountsChanged", (accounts: string[]) => {
    if (p !== provider) return;
    wallet.set((s) => ({ ...s, address: accounts[0] as Address | undefined }));
    refreshData();
  });
  p.on?.("chainChanged", (id: string) => {
    if (p === provider) wallet.set((s) => ({ ...s, chainId: Number(id) }));
  });
}

async function attach(opt: WalletOption, ask: boolean) {
  const accounts = (await opt.provider.request({ method: ask ? "eth_requestAccounts" : "eth_accounts" })) as string[];
  if (!accounts?.length) return false;
  provider = opt.provider;
  listen(provider);
  const chainId = Number(await provider.request({ method: "eth_chainId" }));
  wallet.set({ address: accounts[0] as Address, chainId, name: opt.name, connecting: false, picking: false });
  localStorage.setItem(LAST, opt.id);
  refreshData();
  return true;
}

/** Opens the wallet picker, or connects straight away when there is only one wallet. */
export async function connect() {
  if (DEMO) {
    toast({ kind: "info", title: "This is a preview", body: "It shows sample data. Wallets and transactions are switched off here." });
    return;
  }
  const list = walletOptions();
  if (list.length === 0) {
    toast({ kind: "err", title: "No wallet found", body: "Install a browser wallet, or open this page in your wallet app's browser." });
    return;
  }
  if (list.length === 1) return connectWith(list[0]);
  wallet.set((s) => ({ ...s, picking: true }));
}

export async function connectWith(opt: WalletOption) {
  wallet.set((s) => ({ ...s, connecting: true }));
  try {
    await attach(opt, true);
  } catch (err) {
    toast({ kind: "err", title: "Could not connect", body: errorText(err) });
  } finally {
    wallet.set((s) => ({ ...s, connecting: false, picking: false }));
  }
}

export function closePicker() {
  wallet.set((s) => ({ ...s, picking: false }));
}

export function disconnect() {
  provider = undefined;
  localStorage.removeItem(LAST);
  wallet.set({ connecting: false, picking: false });
  refreshData();
}

/** Reconnects the wallet used last time, without a prompt. */
export async function reconnect() {
  const last = localStorage.getItem(LAST);
  if (!last || DEMO) return;
  await new Promise((r) => setTimeout(r, 150)); // let wallets announce themselves
  const opt = walletOptions().find((o) => o.id === last);
  if (opt) await attach(opt, false).catch(() => {});
}

async function ensureChain() {
  if (!provider) throw new Error("No wallet connected");
  const current = Number(await provider.request({ method: "eth_chainId" }));
  if (current === chain.id) return;
  const hexId = `0x${chain.id.toString(16)}`;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
  } catch (err) {
    if ((err as { code?: number }).code !== 4902) throw err;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: hexId, chainName: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: chain.rpcUrls.default.http,
        blockExplorerUrls: chain.blockExplorers ? [chain.blockExplorers.default.url] : [],
      }],
    });
  }
  wallet.set((s) => ({ ...s, chainId: chain.id }));
}

export type TxRequest = { address: Address; abi: Abi | readonly unknown[]; functionName: string; args?: readonly unknown[]; value?: bigint };

/**
 * Sends one transaction from the connected wallet: simulates it first (so a
 * refusal shows as a readable message before the wallet opens), then waits for
 * the receipt and refreshes every read on the page. Returns the hash, or null
 * when it did not go through. It never throws.
 */
export async function sendTx(label: string, req: TxRequest): Promise<Hash | null> {
  const account = wallet.get().address;
  if (!provider || !account) {
    await connect();
    return null;
  }
  let pending = 0;
  try {
    await ensureChain();
    const sim = await pc.simulateContract({ ...(req as any), args: req.args ?? [], account });
    const wc = createWalletClient({ account, chain, transport: custom(provider) });
    const hash = await wc.writeContract(sim.request as any);
    pending = toast({ kind: "info", title: `${label}: waiting for confirmation`, tx: hash }, 0);
    const receipt = await pc.waitForTransactionReceipt({ hash });
    dismiss(pending);
    if (receipt.status !== "success") {
      toast({ kind: "err", title: `${label} failed`, tx: hash });
      return null;
    }
    toast({ kind: "ok", title: `${label} confirmed`, tx: hash });
    refreshData();
    return hash;
  } catch (err) {
    if (pending) dismiss(pending);
    toast({ kind: "err", title: `${label} failed`, body: errorText(err) }, 9000);
    return null;
  }
}

/** Dry-runs a call from the connected wallet (or `from`) and returns its result. Throws on a revert. */
export async function simulate<T = unknown>(req: TxRequest, from?: Address): Promise<T> {
  const account = from ?? wallet.get().address;
  const sim = await pc.simulateContract({ ...(req as any), args: req.args ?? [], account });
  return sim.result as T;
}
