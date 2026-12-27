import { OK } from "./skin";
import { createAppKit } from "@reown/appkit";
import { EthersAdapter } from "@reown/appkit-adapter-ethers";
import { defineChain, ink } from "@reown/appkit/networks";
import { BRAND, chain, DEMO } from "../config";
import { adopt, release, REOWN_ID, type Provider } from "./wallet";

/**
 * Sign-in for Launchlab, through Reown's AppKit: with X, with an email address, or with a wallet.
 * A person who signs in with X or email is given a wallet of their own; a person with a wallet connects it.
 * Either way the site ends up with one EIP-1193 provider, which is handed to the wallet store.
 * This file is loaded only when someone signs in or has signed in before, so the bar stays light.
 */
const network =
  DEMO || chain.id === ink.id
    ? ink
    : defineChain({ id: chain.id, caipNetworkId: `eip155:${chain.id}`, chainNamespace: "eip155", name: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: chain.rpcUrls, blockExplorers: chain.blockExplorers });

/** Set once someone has signed in on this device, so the next visit restores them without a click. */
export const SEEN = "pad.signin";

let kit: ReturnType<typeof createAppKit> | undefined;

function start() {
  if (kit) return kit;
  const origin = location.origin;
  kit = createAppKit({
    adapters: [new EthersAdapter()],
    networks: [network],
    defaultNetwork: network,
    projectId: REOWN_ID,
    metadata: { name: BRAND.name, description: BRAND.tagline, url: origin, icons: [`${origin}/${OK ? "icon-ok.png" : "icon-lab.png"}`] },
    features: { email: true, socials: ["x", "google", "apple", "discord"], emailShowWallets: true, connectMethodsOrder: ["social", "email", "wallet"], analytics: false, swaps: false, onramp: false },
    themeMode: "dark",
    themeVariables: { "--apkt-accent": "#7132f5", "--apkt-font-family": '"Plus Jakarta Sans Variable", ui-sans-serif, system-ui, sans-serif', "--apkt-z-index": 200 },
    termsConditionsUrl: `${origin}/terms`,
    privacyPolicyUrl: `${origin}/privacy`,
    enableNetworkSwitch: false,
  });
  kit.subscribeAccount((a) => {
    if (a.isConnected && a.address) {
      const p = kit?.getWalletProvider() as Provider | undefined;
      if (!p) return;
      // someone who signed in with X or email is shown by that name; a wallet by its own
      const who = a.embeddedWalletInfo?.user;
      const label = who?.username ? `@${String(who.username).replace(/^@/, "")}` : who?.email ? String(who.email) : undefined;
      localStorage.setItem(SEEN, "1");
      void adopt(p, a.address as `0x${string}`, kit?.getWalletInfo()?.name ?? "Wallet", label);
    } else if (a.status === "disconnected") {
      release();
    }
  }, "eip155");
  return kit;
}

/** Restores whoever signed in last time. */
export function restore() {
  start();
}

/** Opens the sign-in window; when someone is signed in already, their account. */
export async function open(view: "Connect" | "Account" = "Connect") {
  await start().open({ view });
}

/** Signs out, and forgets the device was signed in. */
export async function signOut() {
  localStorage.removeItem(SEEN);
  await kit?.disconnect("eip155").catch(() => {});
  release();
}
