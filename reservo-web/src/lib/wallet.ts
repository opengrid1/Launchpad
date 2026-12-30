import { createWalletClient, custom, type Abi, type Address, type Hash } from "viem";
import { chain, DEMO } from "../config";
import { LAB } from "./skin";
import { pc } from "./chain";
import { errorText } from "./errors";
import { createStore, refreshData, toast, dismiss, useStore } from "./store";

/** The EIP-1193 surface every browser wallet injects. */
export type Provider = {
  request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
  on?(event: string, cb: (...args: any[]) => void): void;
};
export type WalletOption = { id: string; name: string; icon?: string; provider: Provider };

/**
 * `signed` and `label` are who is signed in, for showing: the address, and an X name or email when they signed in
 * with one. In a preview build that is all a sign-in gives: `address` stays empty there, because the preview has
 * no data of the person's own to read and sends no transactions.
 */
type WalletState = { address?: Address; chainId?: number; name?: string; signed?: Address; label?: string; connecting: boolean; picking: boolean };

/** Launchlab signs people in through Reown when a project ID is set: with X, an email address, or a wallet. */
export const REOWN_ID = LAB ? String(import.meta.env.VITE_REOWN_PROJECT_ID ?? "") : "";
export const SIGN_IN = REOWN_ID !== "";
const reown = () => import("./reown");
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

/** The provider a sign-in gave: it becomes the site's wallet. In a preview build only who it is is kept. */
export async function adopt(p: Provider, address: Address, name: string, label?: string) {
  if (DEMO) {
    wallet.set((s) => ({ ...s, signed: address, label, name, connecting: false, picking: false }));
    return;
  }
  if (provider !== p) { provider = p; listen(p); }
  const chainId = Number(await p.request({ method: "eth_chainId" }).catch(() => chain.id));
  wallet.set({ address, signed: address, label, chainId, name, connecting: false, picking: false });
  refreshData();
}

/** The sign-in ended. */
export function release() {
  const had = !!wallet.get().address;
  provider = undefined;
  wallet.set({ connecting: false, picking: false });
  if (had) refreshData();
}

/** Opens the signed-in person's account: their address, their balance, and signing out. */
export async function openAccount() {
  if (SIGN_IN) await (await reown()).open("Account");
}

/** Opens the wallet picker, or connects straight away when there is only one wallet. */
export async function connect() {
  if (SIGN_IN) {
    if (DEMO && wallet.get().signed) {
      toast({ kind: "info", title: "This is a preview", body: "You are signed in. Trading and launching are switched off here: the preview shows sample data." });
      return;
    }
    wallet.set((s) => ({ ...s, connecting: true }));
    try {
      await (await reown()).open(wallet.get().signed ? "Account" : "Connect");
    } catch (err) {
      toast({ kind: "err", title: "Could not open sign-in", body: errorText(err) });
    } finally {
      wallet.set((s) => ({ ...s, connecting: false }));
    }
    return;
  }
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
  if (SIGN_IN) { void reown().then((r) => r.signOut()); return; }
  provider = undefined;
  localStorage.removeItem(LAST);
  wallet.set({ connecting: false, picking: false });
  refreshData();
}

/** Reconnects the wallet used last time, without a prompt. */
export async function reconnect() {
  if (SIGN_IN) {
    // whoever signed in on this device last time is restored; nobody else pays for loading the sign-in code
    if (localStorage.getItem("pad.signin")) void reown().then((r) => r.restore()).catch(() => {});
    return;
  }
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

const allowanceAbi = [{ type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "o", type: "address" }, { name: "s", type: "address" }], outputs: [{ type: "uint256" }] }] as const;

/**
 * An approval has confirmed, but the next step is checked against whichever node answers the read, and a public
 * RPC has more than one: the one asked may not have the approval's block yet, and the step would be refused with
 * "approve the token first". This waits until the allowance reads as given, twice in a row, or gives up after a
 * few seconds and lets the step be tried anyway.
 */
export async function allowanceSeen(token: Address, owner: Address, spender: Address, need: bigint) {
  let seen = 0;
  for (let i = 0; i < 30 && seen < 2; i++) {
    try {
      const has = await pc.readContract({ address: token, abi: allowanceAbi, functionName: "allowance", args: [owner, spender] });
      seen = has >= need ? seen + 1 : 0;
    } catch {
      seen = 0;
    }
    if (seen < 2) await new Promise((r) => setTimeout(r, 400));
  }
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
