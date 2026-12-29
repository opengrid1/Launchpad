import { createContext, useContext, type ReactNode } from "react";
import { bnbUsd } from "./data";
import { useLive } from "./hooks";

const Ctx = createContext(0);
/** Dollars per BNB from Chainlink, or 0 until it has loaded. */
export const useRate = () => useContext(Ctx);

export function RateProvider({ children }: { children: ReactNode }) {
  const { data } = useLive(bnbUsd, [], 60_000);
  return <Ctx.Provider value={data ?? 0}>{children}</Ctx.Provider>;
}
