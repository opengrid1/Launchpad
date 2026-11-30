/* Launchport on Base, from the browser: launching a coin, buying and selling it through the native router, quotes, and
   the creator's fees. Reads go through the public RPC; writes go through the connected wallet (switched to Base).
   ethers is loaded on first use. Only ETH pairs launch for now: pairs with a Base token need a signed launch rate and
   Pair tokens need their price service, both coming next. */
(function () {
  const C = window.CFG, U = window.UI;
  const ETHERS = 'https://cdnjs.cloudflare.com/ajax/libs/ethers/6.13.4/ethers.umd.min.js';
  const MIN_SQRT = 4295128740n, MAX_SQRT = 1461446703485210103287273052203988822378723970341n;
  const ABI = {
    factory: ['function launch((string name,string symbol,string metadataURI,bytes32 metadataHash,address quoteAsset,uint8 quoteDecimals,uint256 quotePerETH,uint16 creatorTaxBps,address creatorRecipient,bytes32 salt,uint256 devBuyAmount,uint256 minTokensOut,uint256 deadline,address[] exemptions,bytes economicsSignature) p) payable returns (address token, address curve, bytes32 id, uint256 bought)',
      'function poolKey(address token, address quote) view returns (tuple(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks))',
      'event CurveLaunched(address indexed token, address indexed curve, address indexed creator, bytes32 poolId, address quoteAsset, uint8 quoteDecimals, uint256 quotePerETH, uint256 phantomQuote, uint256 graduationThreshold, uint16 creatorTaxBps, address creatorRecipient, string metadataURI, bytes32 metadataHash)'],
    router: ['function swap((tuple(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) key, tuple(bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96) params, address payer, address recipient, uint256 maxInput, uint256 minOutput, uint256 deadline, bytes hookData) t) payable returns (uint256 input, uint256 output)',
      'function quote((tuple(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) key, tuple(bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96) params, address payer, address recipient, uint256 maxInput, uint256 minOutput, uint256 deadline, bytes hookData) t) returns (uint256 input, uint256 output)'],
    vault: ['function claimable(bytes32, address) view returns (uint256)', 'function claim(bytes32 id, address recipient) returns (uint256)'],
    erc20: ['function balanceOf(address) view returns (uint256)', 'function allowance(address, address) view returns (uint256)', 'function approve(address, uint256) returns (bool)'],
  };
  let readP = null;
  const load = () => window.ethers ? Promise.resolve(window.ethers) : new Promise((ok, no) => { const s = document.createElement('script'); s.src = ETHERS; s.onload = () => ok(window.ethers); s.onerror = no; document.head.appendChild(s); });
  async function reader() { const E = await load(); if (!readP) readP = new E.JsonRpcProvider(C.chain.rpc, C.chain.id, { staticNetwork: true }); return readP; }
  async function signer() {
    const E = await load();
    if (!window.ethereum) throw new Error('No wallet found. Open this page in a wallet app or install one.');
    if (!U.W.address) await U.W.connect();
    const prov = new E.BrowserProvider(window.ethereum);
    const net = await prov.getNetwork();
    if (Number(net.chainId) !== C.chain.id) {
      try { await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: C.chain.hex }] }); }
      catch (e) { await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [{ chainId: C.chain.hex, chainName: 'Base', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: [C.chain.rpc], blockExplorerUrls: [C.chain.explorer] }] }); }
    }
    return (new E.BrowserProvider(window.ethereum)).getSigner();
  }
  const errText = (e) => { const m = (e && (e.shortMessage || e.reason || (e.info && e.info.error && e.info.error.message) || e.message)) || 'Failed'; return /user rejected|denied/i.test(m) ? 'Cancelled in the wallet' : m.slice(0, 160); };

  async function key(coin) { const E = await load(); const f = new E.Contract(C.contracts.factory, ABI.factory, await reader()); const k = await f.poolKey(coin.addr, coin.pair.native ? E.ZeroAddress : coin.pair.contract); return { currency0: k[0], currency1: k[1], fee: k[2], tickSpacing: k[3], hooks: k[4] }; }
  // a trade: buy spends `amount` of the pair (ETH), sell spends `amount` of the coin; exact input either way
  async function trade(coin, buy, amount, me) {
    const E = await load(), k = await key(coin), quoteIs0 = k.currency0.toLowerCase() === (coin.pair.native ? E.ZeroAddress : coin.pair.contract).toLowerCase();
    const zeroForOne = buy ? quoteIs0 : !quoteIs0;
    return { key: k, params: { zeroForOne, amountSpecified: -amount, sqrtPriceLimitX96: zeroForOne ? MIN_SQRT : MAX_SQRT }, payer: me, recipient: me, maxInput: amount, minOutput: 0n, deadline: Math.floor(Date.now() / 1000) + 600, hookData: '0x' };
  }

  window.CHAIN = {
    load, errText,
    // the coin's details go to the Blob store first; the launch transaction carries their URL and hash
    async launch(f) {
      const E = await load(), s = await signer(), me = await s.getAddress();
      U.toast('Uploading the image and details…');
      const r = await fetch('/api/launch-meta', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: f.name, symbol: f.symbol, description: f.desc, image: f.image, x: f.x, telegram: f.tg, website: f.web }) });
      const m = await r.json(); if (!r.ok) throw new Error(m.error || 'Upload failed');
      const dev = f.first ? E.parseEther(String(f.first)) : 0n;
      const p = { name: f.name.trim(), symbol: f.symbol.trim().toUpperCase(), metadataURI: m.uri, metadataHash: m.hash, quoteAsset: E.ZeroAddress, quoteDecimals: 18, quotePerETH: E.parseEther('1'), creatorTaxBps: f.fee, creatorRecipient: me, salt: E.hexlify(E.randomBytes(32)), devBuyAmount: dev, minTokensOut: dev > 0n ? 1n : 0n, deadline: Math.floor(Date.now() / 1000) + 600, exemptions: [], economicsSignature: '0x' };
      const F = new E.Contract(C.contracts.factory, ABI.factory, s);
      U.toast('Confirm the launch in your wallet');
      const tx = await F.launch(p, { value: dev }); U.toast('Launching…');
      const rc = await tx.wait();
      for (const l of rc.logs) { try { const e = F.interface.parseLog(l); if (e && e.name === 'CurveLaunched') return e.args.token; } catch (x) { /* other contract */ } }
      return null;
    },
    async quote(coin, buy, amountStr) {
      const E = await load(); const amount = buy ? E.parseEther(String(amountStr)) : E.parseUnits(String(amountStr), 18);
      if (amount <= 0n) return null;
      const R = new E.Contract(C.contracts.nativeRouter, ABI.router, await reader());
      const me = U.W.address || '0x000000000000000000000000000000000000dEaD';
      const [, out] = await R.quote.staticCall(await trade(coin, buy, amount, me));
      return { out, text: buy ? E.formatUnits(out, 18) : E.formatEther(out) };
    },
    async swap(coin, buy, amountStr, slipBps) {
      const E = await load(), s = await signer(), me = await s.getAddress();
      const amount = buy ? E.parseEther(String(amountStr)) : E.parseUnits(String(amountStr), 18);
      const R = new E.Contract(C.contracts.nativeRouter, ABI.router, s), t = await trade(coin, buy, amount, me);
      if (!buy) { const T = new E.Contract(coin.addr, ABI.erc20, s); if ((await T.allowance(me, C.contracts.nativeRouter)) < amount) { U.toast('Approve the sale in your wallet'); await (await T.approve(C.contracts.nativeRouter, E.MaxUint256)).wait(); } }
      const [, out] = await (new E.Contract(C.contracts.nativeRouter, ABI.router, await reader())).quote.staticCall({ ...t, payer: me });
      t.minOutput = out * BigInt(10000 - slipBps) / 10000n;
      U.toast('Confirm in your wallet');
      const tx = await R.swap(t, { value: buy ? amount : 0n }); U.toast(buy ? 'Buying…' : 'Selling…');
      await tx.wait(); return tx.hash;
    },
    async balance(token, who) { const E = await load(); if (!token) return (await reader()).getBalance(who); return new E.Contract(token, ABI.erc20, await reader()).balanceOf(who); },
    async claimable(poolId, who) { const E = await load(); return new E.Contract(C.contracts.feeVault, ABI.vault, await reader()).claimable(poolId, who); },
    async claim(poolId) { const E = await load(), s = await signer(), me = await s.getAddress(); const tx = await new E.Contract(C.contracts.feeVault, ABI.vault, s).claim(poolId, me); await tx.wait(); return tx.hash; },
  };
})();
