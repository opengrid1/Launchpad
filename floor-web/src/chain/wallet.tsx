import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { getAddress, type Address } from "viem";
import { ensureBnbChain, hasWallet, reason } from "./client";

type Wallet = { address: Address | null; connecting: boolean; error: string; connect: () => Promise<Address | null>; disconnect: () => void };
const Ctx = createContext<Wallet>({ address: null, connecting: false, error: "", connect: async () => null, disconnect: () => {} });
export const useWallet = () => useContext(Ctx);

const KEY = "floorlab.connected";

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<Address | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");

  const take = (accounts: unknown) => {
    const a = Array.isArray(accounts) && typeof accounts[0] === "string" ? getAddress(accounts[0]) : null;
    setAddress(a);
    return a;
  };

  useEffect(() => {
    if (!hasWallet()) return;
    // Come back connected only if this browser connected before; never open a wallet prompt on load.
    if (localStorage.getItem(KEY)) window.ethereum!.request({ method: "eth_accounts" }).then(take).catch(() => {});
    const onAccounts = (a: unknown) => take(a);
    window.ethereum!.on?.("accountsChanged", onAccounts);
    return () => window.ethereum!.removeListener?.("accountsChanged", onAccounts);
  }, []);

  const connect = useCallback(async () => {
    setError("");
    if (!hasWallet()) { setError("No wallet found. Open this site in your wallet's browser, or install a wallet extension."); return null; }
    setConnecting(true);
    try {
      const a = take(await window.ethereum!.request({ method: "eth_requestAccounts" }));
      await ensureBnbChain();
      if (a) localStorage.setItem(KEY, "1");
      return a;
    } catch (e) {
      setError(reason(e));
      return null;
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(() => { localStorage.removeItem(KEY); setAddress(null); }, []);

  return <Ctx.Provider value={{ address, connecting, error, connect, disconnect }}>{children}</Ctx.Provider>;
}
