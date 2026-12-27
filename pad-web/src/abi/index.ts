import * as v1 from "./v1";
import * as v2 from "./v2";

/**
 * The contracts' ABIs. A site reads the ABI of the build its contracts were deployed from: Origink and Bluepad
 * run the first build, Launchlab a later one whose pool settings carry two more fields. Reading a later
 * contract with the earlier ABI puts every field after those two in the wrong place.
 * The names and types here are the first build's; the later build has all of them.
 * The test is written out on each line so a build keeps only the one it uses.
 */
export const factoryAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.factoryAbi : v1.factoryAbi) as typeof v1.factoryAbi;
export const lensAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.lensAbi : v1.lensAbi) as typeof v1.lensAbi;
export const routerAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.routerAbi : v1.routerAbi) as typeof v1.routerAbi;
export const hookAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.hookAbi : v1.hookAbi) as typeof v1.hookAbi;
export const bankAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.bankAbi : v1.bankAbi) as typeof v1.bankAbi;
export const coinAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.coinAbi : v1.coinAbi) as typeof v1.coinAbi;
export const furnaceAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.furnaceAbi : v1.furnaceAbi) as typeof v1.furnaceAbi;
export const floorAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.floorAbi : v1.floorAbi) as typeof v1.floorAbi;
export const holderAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.holderAbi : v1.holderAbi) as typeof v1.holderAbi;
export const vestAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.vestAbi : v1.vestAbi) as typeof v1.vestAbi;
export const evolveAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.evolveAbi : v1.evolveAbi) as typeof v1.evolveAbi;
export const daoAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.daoAbi : v1.daoAbi) as typeof v1.daoAbi;
export const agentPassAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.agentPassAbi : v1.agentPassAbi) as typeof v1.agentPassAbi;
export const gatedBuyAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.gatedBuyAbi : v1.gatedBuyAbi) as typeof v1.gatedBuyAbi;
export const agentGateAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.agentGateAbi : v1.agentGateAbi) as typeof v1.agentGateAbi;
export const feeForwardAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.feeForwardAbi : v1.feeForwardAbi) as typeof v1.feeForwardAbi;
export const builderCodeAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.builderCodeAbi : v1.builderCodeAbi) as typeof v1.builderCodeAbi;
export const bossRaidAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.bossRaidAbi : v1.bossRaidAbi) as typeof v1.bossRaidAbi;
export const kingOfHillAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.kingOfHillAbi : v1.kingOfHillAbi) as typeof v1.kingOfHillAbi;
export const athBreakerAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.athBreakerAbi : v1.athBreakerAbi) as typeof v1.athBreakerAbi;
export const velocityFeeAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.velocityFeeAbi : v1.velocityFeeAbi) as typeof v1.velocityFeeAbi;
export const memoryHookAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.memoryHookAbi : v1.memoryHookAbi) as typeof v1.memoryHookAbi;
export const nftStrategyAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.nftStrategyAbi : v1.nftStrategyAbi) as typeof v1.nftStrategyAbi;
export const poolManagerAbi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.poolManagerAbi : v1.poolManagerAbi) as typeof v1.poolManagerAbi;
export const erc20Abi = ((import.meta.env.VITE_SKIN === "launchlab" || import.meta.env.VITE_SKIN === "okpad") && import.meta.env.VITE_DEMO !== "1" ? v2.erc20Abi : v1.erc20Abi) as typeof v1.erc20Abi;
