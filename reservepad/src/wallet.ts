import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { defineChain } from "@reown/appkit/networks";
import { http } from "viem";
import type { Config } from "wagmi";
import { BRAND } from "./brand";

/** Ink mainnet. */
const ink = defineChain({
  id: 57073,
  caipNetworkId: "eip155:57073",
  chainNamespace: "eip155",
  name: "Ink",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc-gel.inkonchain.com"] } },
  blockExplorers: { default: { name: "Ink Explorer", url: "https://explorer.inkonchain.com" } },
});

/** The WalletConnect project the other launchpad sites use. */
const PROJECT_ID = "e1bda672d5deb56579fe084dddfb9174";

const adapter = new WagmiAdapter({ networks: [ink], projectId: PROJECT_ID, transports: { [ink.id]: http(ink.rpcUrls.default.http[0]) } });

export const wagmiConfig = adapter.wagmiConfig as Config;

let modal: Promise<{ open: () => void }> | null = null;

/**
 * Open the wallet picker; its interface loads on first use. The preview only reads the address that
 * connects: it never asks a wallet to sign or send, and the picker's own send, swap and buy screens are off.
 */
export function openWalletModal(): Promise<void> {
  if (!modal) {
    modal = import("@reown/appkit/react").then(({ createAppKit }) =>
      createAppKit({
        adapters: [adapter],
        networks: [ink],
        defaultNetwork: ink,
        projectId: PROJECT_ID,
        metadata: { name: BRAND, description: "A launchpad on Ink where every coin has a reserve that trades it.", url: window.location.origin, icons: [`${window.location.origin}/icon.svg`] },
        themeMode: "dark",
        themeVariables: { "--w3m-accent": "#7132F5", "--w3m-border-radius-master": "2px", "--w3m-font-family": "Geist, system-ui, sans-serif" },
        features: { analytics: false, email: false, socials: [], swaps: false, onramp: false, send: false, receive: false, history: false, pay: false },
      }),
    );
  }
  return modal.then((m) => m.open());
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
