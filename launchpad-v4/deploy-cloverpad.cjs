#!/usr/bin/env node
/* Deploys Cloverpad's launch contracts (clover/contracts: the Launchport stack with holder rewards and an anti-snipe
   fee) on Ethereum mainnet:
     PairReleaseDeployer -> PairFeeVault -> PairPositionLocker -> PairNativeRouter -> PairLaunchHook (CREATE2, mined so
     its address carries the hook permission bits 0x28CC) -> PairV4Factory -> PairHolderRewards (the implementation
     every coin's distributor is a clone of) -> PairTokenDeployer; then enables launches, offers the factory's
     administration to ADMIN (who accepts on /admin) and seals the release deployer.
   Build first: (cd clover/contracts && forge build).
   Env:
     RPC        JSON-RPC url (default https://ethereum-rpc.publicnode.com)   KEYFILE  file with PRIVATE_KEY= (the deployer)
     ADMIN      final administrator, offered at the end                LOCKER_OWNER  owner of the liquidity locker (default ADMIN)
     TREASURY   the fee vault's platform recipient (permanent)         SIGNER   launch-economics signer address (permanent)
     START_ETH / GRAD_ETH  opening and graduation market caps in ETH (permanent, default 2.5 / 4.3)
     TIP_GWEI   priority fee (default 0.05)                            OUT      the deployment record (default deployments/cloverpad-ethereum.json) */
const { ethers } = require('ethers'); const fs = require('fs'), path = require('path');
const E = process.env;
const RPC = E.RPC || 'https://ethereum-rpc.publicnode.com';
const OUT = E.OUT || path.join(__dirname, 'deployments', 'cloverpad-ethereum.json');
// Uniswap v4 by chain: Base (Launchport) and Ethereum mainnet (Cradle)
const UNIS = {
  8453: { poolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b', positionManager: '0x7C5f5A4bBd8fD63184577525326123B519429bDc', universalRouter: '0x6fF5693b99212Da76ad316178A184AB56D299b43' },
  1: { poolManager: '0x000000000004444c5dc75cB358380D2e3dE08A90', positionManager: '0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e', universalRouter: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af' },
};
let UNI;
const HOOK_BITS = 0x28CCn; // the hook's permission flags, read by the pool manager from the low 14 bits of its address
const art = (n) => { const j = JSON.parse(fs.readFileSync(path.join(__dirname, 'clover', 'contracts', 'out', `${n}.sol`, `${n}.json`), 'utf8')); return { abi: j.abi, bytecode: j.bytecode.object }; };
const need = (k) => { const v = E[k]; if (!v || !ethers.isAddress(v)) { console.error(`${k} must be an address`); process.exit(1); } return ethers.getAddress(v); };
const key = () => { const m = fs.readFileSync(E.KEYFILE, 'utf8').match(/PRIVATE_KEY=(0x[0-9a-fA-F]{64})/); if (!m) throw new Error('no PRIVATE_KEY in KEYFILE'); return m[1]; };

(async () => {
  const ADMIN = need('ADMIN'), TREASURY = need('TREASURY'), SIGNER = need('SIGNER'), LOCKER_OWNER = E.LOCKER_OWNER ? need('LOCKER_OWNER') : ADMIN;
  const START = ethers.parseEther(E.START_ETH || '2.5'), GRAD = ethers.parseEther(E.GRAD_ETH || '4.3');
  const provider = new ethers.JsonRpcProvider(RPC), net = await provider.getNetwork();
  const base = new ethers.Wallet(key(), provider), me = base.address;
  const wallet = new ethers.NonceManager(base); // counts nonces itself: public RPCs can lag behind just-mined transactions
  UNI = UNIS[Number(net.chainId)]; if (!UNI) throw new Error(`no Uniswap v4 addresses for chain ${net.chainId}`);
  console.log(`chain ${net.chainId} · deployer ${me} · balance ${ethers.formatEther(await provider.getBalance(me))} ETH`);
  console.log(`admin ${ADMIN} · locker owner ${LOCKER_OWNER} · treasury ${TREASURY} · signer ${SIGNER} · open ${ethers.formatEther(START)} ETH · graduate ${ethers.formatEther(GRAD)} ETH`);
  for (const [k, a] of Object.entries(UNI)) if ((await provider.getCode(a)) === '0x') throw new Error(`${k} has no code on this chain`);

  // fees from the latest block: twice its base fee plus a small tip (libraries default to a 1 gwei tip, far above Base's)
  const fees = async () => { const b = await provider.getBlock('latest'); const tip = ethers.parseUnits(E.TIP_GWEI || '0.05', 'gwei'); return { maxPriorityFeePerGas: tip, maxFeePerGas: b.baseFeePerGas * 2n + tip }; };
  const send = async (label, txp) => { const tx = await txp; const r = await tx.wait(1); console.log(`  ${label}: ${tx.hash} · gas ${r.gasUsed}`); return r; };
  const code = (name, args) => new ethers.ContractFactory(art(name).abi, art(name).bytecode).getDeployTransaction(...args).then((t) => t.data);

  // 1. the release deployer, which places every contract (and the hook with CREATE2)
  const RD = art('PairReleaseDeployer');
  const rdF = new ethers.ContractFactory(RD.abi, RD.bytecode, wallet);
  const rdC = await rdF.deploy(me, await fees()); const rdR = await rdC.deploymentTransaction().wait(1); const rd = await rdC.getAddress();
  console.log(`  release deployer ${rd} · gas ${rdR.gasUsed}`);
  // addresses it will give: CREATE uses its nonce (from 1); CREATE2 also bumps it
  const at = (n) => ethers.getCreateAddress({ from: rd, nonce: n });
  const vAddr = at(1), lAddr = at(2), rAddr = at(3), fAddr = at(5), riAddr = at(6), tdAddr = at(7);

  // 2. mine the hook's salt
  const hookCode = await code('PairLaunchHook', [UNI.poolManager, fAddr, rAddr, vAddr, UNI.universalRouter]);
  const hash = ethers.keccak256(hookCode);
  let salt, hAddr;
  for (let i = 0n; ; i++) { salt = ethers.toBeHex(i, 32); hAddr = ethers.getCreate2Address(rd, salt, hash); if ((BigInt(hAddr) & 0x3fffn) === HOOK_BITS) break; }
  console.log(`  hook will be ${hAddr} (salt ${BigInt(salt)})`);

  // 3. place the contracts in order and check each landed where expected
  const R = new ethers.Contract(rd, RD.abi, wallet);
  const place = async (label, c, s, det, expect) => { await send(label, R.deploy(c, s, det, await fees())); if ((await provider.getCode(expect)) === '0x') throw new Error(`${label} not at ${expect}`); return expect; };
  await place('fee vault', await code('PairFeeVault', [UNI.poolManager, fAddr, hAddr, TREASURY]), ethers.ZeroHash, false, vAddr);
  await place('locker', await code('PairPositionLocker', [UNI.poolManager, fAddr, UNI.positionManager, LOCKER_OWNER]), ethers.ZeroHash, false, lAddr);
  await place('router', await code('PairNativeRouter', [UNI.poolManager, fAddr, hAddr]), ethers.ZeroHash, false, rAddr);
  await place('hook', hookCode, salt, true, hAddr);
  await place('factory', await code('PairV4Factory', [UNI.poolManager, hAddr, rAddr, vAddr, lAddr, riAddr, tdAddr, me, SIGNER, START, GRAD]), ethers.ZeroHash, false, fAddr);
  await place('holder rewards', await code('PairHolderRewards', [fAddr, UNI.poolManager, hAddr, rAddr, vAddr, lAddr, UNI.positionManager]), ethers.ZeroHash, false, riAddr);
  await place('token deployer', await code('PairTokenDeployer', [fAddr]), ethers.ZeroHash, false, tdAddr);

  // 4. open launches, offer administration to ADMIN, seal the release deployer
  const F = new ethers.Contract(fAddr, art('PairV4Factory').abi, wallet);
  await send('enable launches', F.enableLaunches(await fees()));
  if (ADMIN.toLowerCase() !== me.toLowerCase()) await send('offer administration', F.transferAdministration(ADMIN, await fees()));
  await send('seal release deployer', R.seal(await fees()));

  const L = new ethers.Contract(lAddr, art('PairPositionLocker').abi, provider), V = new ethers.Contract(vAddr, art('PairFeeVault').abi, provider);
  const check = { launchesEnabled: await F.launchesEnabled(), administrator: await F.administrator(), pendingAdministrator: await F.pendingAdministrator(), lockerOwner: await L.owner(), platformRecipient: await V.platformRecipient(), START_QUOTE: ethers.formatEther(await F.START_QUOTE()), GRADUATION_QUOTE: ethers.formatEther(await F.GRADUATION_QUOTE()), economicsSigner: await F.economicsSigner() };
  console.log(check);
  const rec = { chain: Number(net.chainId) === 1 ? 'ethereum' : String(net.chainId), chainId: Number(net.chainId), deployer: me, deployedAt: new Date().toISOString(), block: await provider.getBlockNumber(), uniswap: UNI,
    contracts: { releaseDeployer: rd, factory: fAddr, launchHook: hAddr, feeVault: vAddr, locker: lAddr, nativeRouter: rAddr, holderRewards: riAddr, tokenDeployer: tdAddr }, hookSalt: salt,
    settings: { admin: ADMIN, lockerOwner: LOCKER_OWNER, treasury: TREASURY, economicsSigner: SIGNER, startEth: ethers.formatEther(START), graduateEth: ethers.formatEther(GRAD) }, check };
  fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(rec, null, 2));
  console.log(`record -> ${OUT} · balance left ${ethers.formatEther(await provider.getBalance(me))} ETH`);
})().catch((e) => { console.error('FAILED:', e.shortMessage || e.message); process.exit(1); });
