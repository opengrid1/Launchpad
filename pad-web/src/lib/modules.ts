/** The modules a coin can be launched with: bit, name, group and one line on what it does. */
export type ModuleGroup = "Protection" | "Tokenomics" | "Rewards" | "Trading fees" | "Launch option";
export type ModuleInfo = { key: string; bit: number; name: string; group: ModuleGroup; blurb: string; plugin?: string };

export const M = {
  ANTI_SNIPE: 1 << 0, ANTI_MEV: 1 << 1, MAX_TX: 1 << 2, BACKED_FLOOR: 1 << 3, DEEPEN_LPS: 1 << 4, GATED_BUY: 1 << 5,
  AGENT_ONLY: 1 << 6, BUYBACK_VESTING: 1 << 7, AUTO_BURN: 1 << 8, NFT_STRATEGY: 1 << 9, EVOLVE: 1 << 10, DAO: 1 << 11,
  FEE_FORWARD: 1 << 12, LOAN: 1 << 13, HOLDER_AIRDROP: 1 << 14, HOOK_TO_CREATOR: 1 << 15, CREATOR_TO_HOOK: 1 << 16,
  BOSS_RAID: 1 << 17, KING_OF_HILL: 1 << 18, ATH_BREAKER: 1 << 19, MEMORY: 1 << 20, BUILDER_CODE: 1 << 21,
  DYNAMIC_FEES: 1 << 22, FIXED_FEES: 1 << 23, VELOCITY_FEE: 1 << 24, POOL_ONLY: 1 << 25, MULTI_PAIR: 1 << 26,
} as const;

/** Where a share of the hook pot goes (the contracts' SinkKind). */
export const SINK = { BURN: 0, DEEPEN: 1, FLOOR: 2, AIRDROP: 3, CREATOR: 4, PLUGIN: 5 } as const;
export const SINK_NAME = ["Buy back and burn", "Deepen LPs", "Backed floor", "Holder airdrop", "Creator", "Plugin"];

export const MODULES: ModuleInfo[] = [
  { key: "ANTI_SNIPE", bit: M.ANTI_SNIPE, name: "Anti-Snipe", group: "Protection", blurb: "A high extra tax on buys at the open that fades to zero over a window you set." },
  { key: "ANTI_MEV", bit: M.ANTI_MEV, name: "Anti-MEV", group: "Protection", blurb: "One wallet cannot buy then sell, or sell then buy, in the same block." },
  { key: "MAX_TX", bit: M.MAX_TX, name: "Max Tx", group: "Protection", blurb: "Caps one trade at 0.1% to 2.5% of the supply." },
  { key: "BACKED_FLOOR", bit: M.BACKED_FLOOR, name: "Backed Floor", group: "Protection", blurb: "A share of the pot backs a floor holders can redeem. It only goes up." },
  { key: "DEEPEN_LPS", bit: M.DEEPEN_LPS, name: "Deepen LPs", group: "Protection", blurb: "A share of the pot is added to the pool as extra liquidity." },
  { key: "GATED_BUY", bit: M.GATED_BUY, name: "Gated Buy", group: "Protection", blurb: "For a window after launch only the wallets on your list can buy. Sells stay open.", plugin: "GatedBuy" },
  { key: "AGENT_ONLY", bit: M.AGENT_ONLY, name: "AI agent only", group: "Protection", blurb: "For a window after launch only AI agents with an Agent Pass can buy.", plugin: "AgentGate" },
  { key: "BUYBACK_VESTING", bit: M.BUYBACK_VESTING, name: "Buyback Vesting", group: "Tokenomics", blurb: "The creator's fees unlock over time or when the coin reaches an FDV target." },
  { key: "AUTO_BURN", bit: M.AUTO_BURN, name: "Auto-Burn", group: "Tokenomics", blurb: "A share of the pot buys the coin from its own pool and burns it after each trade." },
  { key: "NFT_STRATEGY", bit: M.NFT_STRATEGY, name: "NFT Strategy", group: "Tokenomics", blurb: "Fees sweep the floor of one NFT collection; each NFT is raffled to a holder or resold.", plugin: "NftStrategy" },
  { key: "EVOLVE", bit: M.EVOLVE, name: "Evolve", group: "Tokenomics", blurb: "The creator can move the fee and its split after launch, inside caps fixed at launch." },
  { key: "DAO", bit: M.DAO, name: "DAO", group: "Tokenomics", blurb: "Evolve where the coin's holders vote on every change instead of the creator." },
  { key: "FEE_FORWARD", bit: M.FEE_FORWARD, name: "Fee Forward", group: "Tokenomics", blurb: "A share of the pot is forwarded to up to 4 addresses you choose.", plugin: "FeeForward" },
  { key: "LOAN", bit: M.LOAN, name: "Loan", group: "Tokenomics", blurb: "Holders lock coins and borrow their floor value for 7 to 90 days." },
  { key: "HOLDER_AIRDROP", bit: M.HOLDER_AIRDROP, name: "Holder Airdrop", group: "Rewards", blurb: "A share of the pot is paid to the coin's holders, pro rata, in the pair asset." },
  { key: "HOOK_TO_CREATOR", bit: M.HOOK_TO_CREATOR, name: "Hook → Creator", group: "Rewards", blurb: "A share of the pot is paid to the creator." },
  { key: "CREATOR_TO_HOOK", bit: M.CREATOR_TO_HOOK, name: "Creator → Hook", group: "Rewards", blurb: "The creator's cut of the base fee fills the pot instead of being claimed." },
  { key: "BOSS_RAID", bit: M.BOSS_RAID, name: "Boss Raid", group: "Rewards", blurb: "Every buy hits the boss. The kill pays the raiders, with a bonus for the last hit.", plugin: "BossRaid" },
  { key: "KING_OF_HILL", bit: M.KING_OF_HILL, name: "King of the Hill", group: "Rewards", blurb: "A big enough buy takes the crown. When the countdown ends, the last king wins the pot.", plugin: "KingOfHill" },
  { key: "ATH_BREAKER", bit: M.ATH_BREAKER, name: "ATH Breaker", group: "Rewards", blurb: "A buy that sets a new all-time high wins a prime, paid if the buyer still holds 30 minutes later.", plugin: "AthBreaker" },
  { key: "MEMORY", bit: M.MEMORY, name: "Memory", group: "Rewards", blurb: "An AI agent's rules charge dumpers more and give back to friends. Agent coins only.", plugin: "MemoryHook" },
  { key: "BUILDER_CODE", bit: M.BUILDER_CODE, name: "Builder Code", group: "Rewards", blurb: "A share of the pot is donated to a partner venue under your builder code.", plugin: "BuilderCode" },
  { key: "DYNAMIC_FEES", bit: M.DYNAMIC_FEES, name: "Dynamic Fees", group: "Trading fees", blurb: "The hook tax grows with the share of the pool's depth a trade uses." },
  { key: "FIXED_FEES", bit: M.FIXED_FEES, name: "Fixed Fees", group: "Trading fees", blurb: "A flat hook tax on every trade, on top of the 1% base." },
  { key: "VELOCITY_FEE", bit: M.VELOCITY_FEE, name: "Velocity Fee", group: "Trading fees", blurb: "Sells that dump the price below its 4 h average pay extra. Dip buys earn hook tax back.", plugin: "VelocityFee" },
  { key: "POOL_ONLY", bit: M.POOL_ONLY, name: "Pool only", group: "Launch option", blurb: "The coin trades on its own pool and nowhere else, so every trade pays its fees." },
  { key: "MULTI_PAIR", bit: M.MULTI_PAIR, name: "Multi-pair", group: "Launch option", blurb: "One coin on 2 to 5 pair assets, each its own pool." },
];

export const has = (modules: number | bigint, bit: number) => (Number(modules) & bit) !== 0;
export const modulesOf = (modules: number | bigint) => MODULES.filter((m) => has(modules, m.bit));
