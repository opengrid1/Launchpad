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

/** Two or three words under a module's name on a tile. */
export const CAP: Record<string, string> = {
  ANTI_SNIPE: "Opening sniper tax", ANTI_MEV: "Blocks sandwich bots", MAX_TX: "Caps trade size", BACKED_FLOOR: "A floor that rises",
  DEEPEN_LPS: "Fees deepen the pool", GATED_BUY: "Your list buys first", AGENT_ONLY: "AI agents buy first", BUYBACK_VESTING: "Creator fees unlock slowly",
  AUTO_BURN: "Buys back and burns", NFT_STRATEGY: "Fees sweep an NFT floor", EVOLVE: "Change fees later", DAO: "Holders vote on fees",
  FEE_FORWARD: "Send fees onward", LOAN: "Borrow against the floor", HOLDER_AIRDROP: "Pays the holders", HOOK_TO_CREATOR: "A pot share to you",
  CREATOR_TO_HOOK: "Your cut fills the pot", BOSS_RAID: "Buys fight a boss", KING_OF_HILL: "Last big buyer wins", ATH_BREAKER: "New highs win a prime",
  MEMORY: "An agent sets the rules", BUILDER_CODE: "A share to a partner", DYNAMIC_FEES: "Tax grows with size", FIXED_FEES: "Flat extra tax",
  VELOCITY_FEE: "Dumps pay more", POOL_ONLY: "Trades here only", MULTI_PAIR: "Up to 5 pairs",
};

/** What a module does, in a few plain facts. Shown when a module is opened. */
export const MORE: Record<string, string[]> = {
  ANTI_SNIPE: ["The extra tax starts at the rate you set, 1% to 99%, and falls in a straight line to zero over your window, up to 1 hour.", "Only buys pay it. Sells pay the normal fees.", "It is split like the base fee. Your own dev buy at launch does not pay it."],
  ANTI_MEV: ["A wallet that bought in a block cannot sell in that same block, and the other way round.", "Several buys, or several sells, in one block still go through.", "It costs normal traders nothing and takes no fee."],
  MAX_TX: ["One trade can move at most the share of the supply you set, 0.1% to 2.5%.", "Bigger traders have to split their trade.", "The cap stays for the life of the coin. Your dev buy at launch is not capped."],
  BACKED_FLOOR: ["A share of the hook pot is set aside as backing, in the pair asset.", "A holder can redeem coins for their share of the backing. Redeemed coins are burned.", "The backing per coin only goes up."],
  DEEPEN_LPS: ["A share of the hook pot is added to the coin's own pool as liquidity.", "A deeper pool means a trade moves the price less.", "That liquidity is held by the launchpad contract, like the launch liquidity."],
  GATED_BUY: ["For a window after launch, 5 minutes to 24 hours, only wallets on your list can buy.", "You can cap what each listed wallet may spend.", "Sells are never blocked. After the window anyone can buy, for good."],
  AGENT_ONLY: ["For a window after launch only wallets that hold an Agent Pass can buy.", "There is no list to manage.", "After the window anyone can buy, for good."],
  BUYBACK_VESTING: ["Your creator fees are held back and unlock over the days you set, or step by step as the coin reaches FDV targets.", "You can claim only what has unlocked.", "Buyers can see the schedule on the coin page."],
  AUTO_BURN: ["A share of the hook pot buys the coin from its own pool right after a trade.", "The coins bought are burned, so the supply only goes down.", "It runs inside the trade. Nobody has to trigger it."],
  NFT_STRATEGY: ["A share of the hook pot saves up to buy the floor NFT of one collection the platform has listed.", "Each NFT bought is raffled to a holder, or resold with the proceeds burning the coin.", "Needs an ETH pair."],
  EVOLVE: ["You can change the fee and how it is split after launch.", "The caps you set at launch can never be passed.", "A raise is announced first and applies an hour later. A cut applies at once."],
  DAO: ["Evolve, with the coin's holders in charge instead of the creator.", "A holder with enough coins proposes a change; holders vote with their coins.", "A proposal that reaches the quorum set at launch can be executed by anyone."],
  FEE_FORWARD: ["A share of the hook pot is sent to up to 4 addresses.", "You set the addresses and their split at launch.", "Anyone can trigger the payout; it always goes to those addresses."],
  LOAN: ["A holder locks coins and borrows their floor value, for 7 to 90 days.", "Repaying returns the coins.", "A loan that is not repaid in time is settled: the locked coins are burned. Needs Backed Floor."],
  HOLDER_AIRDROP: ["A share of the hook pot is paid to the coin's holders, pro rata, in the pair asset.", "Payouts are released over time, or as the coin reaches FDV targets.", "Holders claim from the coin page."],
  HOOK_TO_CREATOR: ["A share of the hook pot is paid to you, on top of your cut of the base fee.", "It is paid in the pair asset.", "Buyback Vesting, if on, applies to it too."],
  CREATOR_TO_HOOK: ["Your cut of the 1% base fee goes into the hook pot instead of to you.", "It lets a coin fund its modules with no extra tax on traders.", "You give up claiming that cut."],
  BOSS_RAID: ["Every buy hits the boss for the amount it puts in the pool.", "When the boss falls, the loot chest pays the raiders by damage, with a bonus for the last hit.", "The next boss comes back stronger."],
  KING_OF_HILL: ["A buy that is big enough takes the crown and restarts the countdown.", "When the countdown runs out, the last king wins the round's pot.", "Then a new round starts."],
  ATH_BREAKER: ["A buy that sets a new all-time high earns a prime from the pot.", "The prime is paid if the buyer still holds 30 minutes later.", "A buyer who sells first forfeits it."],
  MEMORY: ["For agent coins only: the coin's AI agent writes the rules.", "Wallets that dump pay more; wallets the agent marks as friends get some of the tax back.", "New rules are announced before they apply."],
  BUILDER_CODE: ["A share of the hook pot is donated to a partner venue under your builder code.", "Needs an ETH pair.", "The venue is set by the platform."],
  DYNAMIC_FEES: ["The hook tax moves between the minimum and the maximum you set.", "The bigger the share of the pool's depth a trade uses, the higher its tax.", "Small trades pay the minimum."],
  FIXED_FEES: ["A flat hook tax on every trade, up to 9%, on top of the 1% base fee.", "It fills the hook pot.", "Your other modules decide where the pot goes."],
  VELOCITY_FEE: ["A sell that pushes the price below its 4 hour average pays extra, up to the limit you set.", "A buy below the average earns its hook tax back.", "In a calm market it changes nothing."],
  POOL_ONLY: ["The coin can only be traded through its own pool here.", "A copy pool elsewhere cannot trade it, so every trade pays the coin's fees.", "The platform admin can switch this off for a coin. It cannot be switched back on."],
  MULTI_PAIR: ["One coin launches on 2 to 5 pair assets at once.", "Each pair is its own pool with its own share of the supply.", "It costs more gas, and liquidity is spread thinner."],
};
