import { BLUE, LAB, say } from "../lib/skin";
import { toast } from "../lib/store";
import { LabForm, labDefaults } from "../components/launch/LabForm";
import { BASE_PAIRS } from "../lib/pairs";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { parseEventLogs, type Address } from "viem";
import { agentPassAbi, erc20Abi, factoryAbi, nftStrategyAbi } from "../abi";
import { FeeLines, Preview, StepCoin, StepFees, StepPair, StepPot, StepProtection, type Facts } from "../components/launch/steps";
import { Badge, Bar, Button, Card, Empty, KV, Notice, Skeleton } from "../components/ui";
import { Num } from "../components/launch/fields";
import { A, DEMO, FEES, FLOOR, LIVE, LP, PLUGINS, ZERO, NATIVE } from "../config";
import { lpAbi, lpLaunch } from "../lib/lp";
import { PAD, SEED, floorAbi, nativeUsd } from "../lib/floor";
import { pc } from "../lib/chain";
import { amount, isAddress, usd } from "../lib/format";
import {
  PLUGIN_KEYS, blocked, buildParams, check, defaultForm, facts, modulesOfParams, parseWallets, potRows, toBps,
  type LaunchCtx, type LaunchForm, type QuoteInfo, type Step,
} from "../lib/launch";
import { M, modulesOf } from "../lib/modules";
import { useLoad } from "../lib/query";
import { allowanceSeen, connect, sendTx, useWallet } from "../lib/wallet";
import "./launch.css";
import { PATHS } from "../lib/paths";

type View = "coin" | "protection" | "tokenomics" | "fees" | "pot" | "review";
const STEPS: { key: View; label: string; lead: string }[] = [
  { key: "coin", label: "Coin & pair", lead: "Name your coin and pick its pair." },
  { key: "protection", label: "Protection", lead: "Stop bots, cap trade size, choose who buys first." },
  { key: "tokenomics", label: "Tokenomics", lead: "Where the hook pot goes: burns, a floor, holders, games, or back to you." },
  { key: "fees", label: "Trading fees", lead: "What fills the hook pot: a fixed tax, dynamic fees, or a fee on dumps." },
  { key: "pot", label: "Fee split", lead: "Give every hook you picked its share of the pot." },
  { key: "review", label: "Review & launch", lead: "Check everything. Nothing is sent until you press Launch." },
];
/** The page of the form a step of the checks belongs to. */
const viewOf = (s: Step): View => (s === "pair" ? "coin" : s);
/** The page where a problem is fixed: shares on the Fee split page, a module's own settings where it is picked. */
const viewOfProblem = (p: { step: Step; text: string }): View => {
  if (p.step === "pot") return /share|add up|assign|too little/i.test(p.text) && !/^Fee Forward/.test(p.text) ? "pot" : "tokenomics";
  if (p.step === "fees") return /Evolve|DAO|vest|Creator → Hook|holder|airdrop|split/i.test(p.text) ? "tokenomics" : "fees";
  return viewOf(p.step);
};

/** What opening the form from a module's page switches on, and the step it lands on. */
function preset(key: string, form: LaunchForm): { patch: Partial<LaunchForm>; step: View } | undefined {
  const funded = form.feeMode === "none" && !form.velocity && !form.creatorToHook ? { feeMode: "fixed" as const } : {};
  const plugin = (k: "boss" | "king" | "ath" | "forward" | "builder" | "nft" | "memory") => ({ patch: { ...funded, [k]: { ...form[k], on: true } } as Partial<LaunchForm>, step: "tokenomics" as View });
  switch (key) {
    case "ANTI_SNIPE": return { patch: { antiSnipe: true }, step: "protection" };
    case "ANTI_MEV": return { patch: { antiMev: true }, step: "protection" };
    case "MAX_TX": return { patch: { maxTx: true }, step: "protection" };
    case "GATED_BUY": return { patch: { gate: "list" }, step: "protection" };
    case "AGENT_ONLY": return { patch: { gate: "agents" }, step: "protection" };
    case "POOL_ONLY": return { patch: { poolOnly: true }, step: "coin" };
    case "MULTI_PAIR": return { patch: {}, step: "coin" };
    case "FIXED_FEES": return { patch: { feeMode: "fixed" }, step: "fees" };
    case "DYNAMIC_FEES": return { patch: { feeMode: "dynamic" }, step: "fees" };
    case "EVOLVE": return { patch: { feeMode: "evolve" }, step: "tokenomics" };
    case "DAO": return { patch: { feeMode: "evolve", dao: true }, step: "tokenomics" };
    case "VELOCITY_FEE": return { patch: { velocity: true }, step: "fees" };
    case "CREATOR_TO_HOOK": return { patch: { creatorToHook: true }, step: "tokenomics" };
    case "BUYBACK_VESTING": return { patch: { vesting: true }, step: "tokenomics" };
    case "BOSS_RAID": return plugin("boss");
    case "KING_OF_HILL": return plugin("king");
    case "ATH_BREAKER": return plugin("ath");
    case "FEE_FORWARD": return plugin("forward");
    case "BUILDER_CODE": return plugin("builder");
    case "NFT_STRATEGY": return plugin("nft");
    case "MEMORY": return plugin("memory");
    case "AUTO_BURN": return { patch: { ...funded, burnPct: form.burnPct.trim() || "0" }, step: "tokenomics" };
    case "DEEPEN_LPS": return { patch: { ...funded, deepenPct: form.deepenPct.trim() || "0" }, step: "tokenomics" };
    case "BACKED_FLOOR": case "LOAN": return { patch: { ...funded, floorPct: form.floorPct.trim() || "0" }, step: "tokenomics" };
    case "HOLDER_AIRDROP": return { patch: { ...funded, airdropPct: form.airdropPct.trim() || "0" }, step: "tokenomics" };
    case "HOOK_TO_CREATOR": return { patch: { ...funded, creatorPct: form.creatorPct.trim() || "0" }, step: "tokenomics" };
  }
}
const PLUGIN_BITS = [M.GATED_BUY, M.AGENT_ONLY, M.NFT_STRATEGY, M.FEE_FORWARD, M.BOSS_RAID, M.KING_OF_HILL, M.ATH_BREAKER, M.MEMORY, M.BUILDER_CODE, M.VELOCITY_FEE];
const DRAFT = LAB ? "lab.launch.draft.v1" : "pad.launch.draft.v1";
/** An empty form. Launchlab's starts with its fixed protection switched on. */
const fresh = () => (LAB ? labDefaults(defaultForm()) : defaultForm());
const p100 = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** In the Bluepad preview, which runs on sample data, the pair step shows the assets Base will list. */
const PREVIEW_QUOTES: QuoteInfo[] = DEMO && BLUE
  ? BASE_PAIRS.map((q) => ({ address: q.kind === "native" ? A.weth : q.address, symbol: q.symbol, decimals: q.decimals, usd8: BigInt(Math.round((q.kind === "native" ? 1584 : q.usd) * 1e8)) }))
  : [];

/** What the factory allows right now: pair assets, the launch fee, whether launches are open. */
async function loadChain() {
  if (FLOOR) {
    // the floor backend has one pair, the native coin; it opens every token at one price and takes no launch fee
    const pad = { address: PAD(), abi: floorAbi } as const;
    const [paused, start, usd] = LP ? await Promise.all([
      pc.readContract({ address: PAD(), abi: lpAbi, functionName: "launchesPaused" }).catch(() => false),
      Promise.resolve(null),
      pc.readContract({ address: PAD(), abi: lpAbi, functionName: "ethUsdPrice" }).then((v) => Number(v) / 1e8).catch(() => 0),
    ]) : await Promise.all([
      pc.readContract({ address: PAD(), abi: [{ type: "function", name: "launchesPaused", stateMutability: "view", inputs: [], outputs: [{ type: "bool" }] }] as const, functionName: "launchesPaused" }).catch(() => false),
      pc.readContract({ ...pad, functionName: "startTick" }),
      nativeUsd(),
    ]);
    return {
      quotes: [{ address: A.weth, symbol: NATIVE, decimals: 18, usd8: BigInt(Math.round(usd * 1e8)) }] as QuoteInfo[],
      // the "lp" backend opens every token at $3,000, worked out from the native coin's price at launch
      launchFee: 0n, paused, startMcapUsd: start === null ? 3_000 : (1e9 / Math.pow(1.0001, Number(start))) * usd,
      missingPlugins: [...PLUGIN_BITS],
    };
  }
  const f = { address: A.factory, abi: factoryAbi } as const;
  const [count, launchFee, paused, startMcapUsd8, ...pluginAddrs] = await Promise.all([
    pc.readContract({ ...f, functionName: "quoteCount" }),
    pc.readContract({ ...f, functionName: "LAUNCH_FEE" }),
    pc.readContract({ ...f, functionName: "launchesPaused" }),
    pc.readContract({ ...f, functionName: "INITIAL_MARKET_CAP_USD_8" }),
    ...PLUGIN_BITS.map((bit) => pc.readContract({ ...f, functionName: "pluginOf", args: [bit] })),
  ]);
  const addrs = await Promise.all(Array.from({ length: Number(count) }, (_, i) => pc.readContract({ ...f, functionName: "quoteList", args: [BigInt(i)] })));
  const all = await Promise.all(addrs.map(async (address): Promise<QuoteInfo | null> => {
    const [asset, usd8, symbol, decimals] = await Promise.all([
      pc.readContract({ ...f, functionName: "quoteAssets", args: [address] }),
      pc.readContract({ ...f, functionName: "quoteUsd8", args: [address] }),
      pc.readContract({ address, abi: erc20Abi, functionName: "symbol" }).catch(() => "?"),
      pc.readContract({ address, abi: erc20Abi, functionName: "decimals" }).catch(() => 18),
    ]);
    // approved, and priced: an asset with no price cannot open a pool
    return asset[0] && usd8 > 0n ? { address, symbol: String(symbol), decimals: Number(decimals), usd8 } : null;
  }));
  return {
    quotes: all.filter((q): q is QuoteInfo => q !== null),
    launchFee, paused, startMcapUsd: Number(startMcapUsd8) / 1e8,
    missingPlugins: PLUGIN_BITS.filter((_, i) => (pluginAddrs[i] as string).toLowerCase() === ZERO),
  };
}

/** What the connected wallet holds, and whether it is an AI agent. */
async function loadMe(who: Address, pair: Address) {
  const isEth = pair.toLowerCase() === A.weth.toLowerCase();
  const [native, isAgent, pairBalance, allowance] = await Promise.all([
    pc.getBalance({ address: who }),
    pc.readContract({ address: A.agentPass, abi: agentPassAbi, functionName: "isAgent", args: [who] }).catch(() => false),
    isEth ? Promise.resolve(undefined) : pc.readContract({ address: pair, abi: erc20Abi, functionName: "balanceOf", args: [who] }).catch(() => undefined),
    isEth ? Promise.resolve(undefined) : pc.readContract({ address: pair, abi: erc20Abi, functionName: "allowance", args: [who, A.factory] }).catch(() => undefined),
  ]);
  return { native, isAgent, pairBalance, allowance };
}

function loadDraft(): LaunchForm {
  const d = fresh();
  try {
    const raw = sessionStorage.getItem(DRAFT);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<LaunchForm>;
    const out = { ...d, ...s } as LaunchForm;
    for (const k of PLUGIN_KEYS) (out as Record<string, unknown>)[k] = { ...d[k], ...(s[k] ?? {}) };
    return out;
  } catch {
    return d;
  }
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function Launch() {
  const w = useWallet();
  const navigate = useNavigate();
  const [form, setForm] = useState<LaunchForm>(loadDraft);
  const [step, setStep] = useState<View>("coin");
  const [shown, setShown] = useState<View[]>([]); // steps whose problems are on screen
  const set = useCallback((patch: Partial<LaunchForm>) => setForm((prev) => ({ ...prev, ...patch })), []);

  // arriving from a module's page: switch that module on and open its step
  const [query, setQuery] = useSearchParams();
  const wanted = query.get("hook") ?? query.get("module");
  useEffect(() => {
    if (!wanted) return;
    const pre = preset(wanted, form);
    if (pre) { set(pre.patch); setStep(pre.step); }
    setQuery({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);

  // the draft survives a reload of the tab
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT, JSON.stringify(form));
    } catch {
      /* private mode: the draft just does not persist */
    }
  }, [form]);

  const chain = useLoad(LIVE ? ["launch-chain"] : null, loadChain, { every: 30_000 });
  const pairAddr = ((form.multi ? form.markets[0]?.quote : form.quote) || A.weth) as Address;
  const me = useLoad(LIVE && w.address && isAddress(pairAddr) ? ["launch-me", w.address, pairAddr] : null, () => loadMe(w.address!, pairAddr), { every: 20_000 });
  const collection = form.nft.collection;
  const nft = useLoad(LIVE && form.nft.on && isAddress(collection) ? ["launch-nft", collection.toLowerCase()] : null, () =>
    pc.readContract({ address: PLUGINS.NftStrategy, abi: nftStrategyAbi, functionName: "collectionListed", args: [collection as Address] }));

  const ctx: LaunchCtx = useMemo(() => ({
    weth: A.weth,
    quotes: PREVIEW_QUOTES.length ? PREVIEW_QUOTES : chain.data?.quotes ?? [],
    launchFee: chain.data?.launchFee ?? 0n,
    startMcapUsd: chain.data?.startMcapUsd,
    paused: chain.data?.paused,
    missingPlugins: chain.data?.missingPlugins,
    creator: w.address,
    creatorIsAgent: w.address ? me.data?.isAgent : undefined,
    nftListed: isAddress(collection) ? nft.data : undefined,
    nativeBalance: w.address ? me.data?.native : undefined,
    pairBalance: w.address ? me.data?.pairBalance : undefined,
  }), [chain.data, me.data, nft.data, w.address, collection]);

  const f = useMemo(() => facts(form, ctx), [form, ctx]);
  const why = useMemo(() => blocked(form, ctx), [form, ctx]);
  const problems = useMemo(() => check(form, ctx), [form, ctx]);
  const built = useMemo(() => buildParams(form, ctx), [form, ctx]);

  const steps = STEPS.filter((s) => s.key !== "pot" || f.funded);
  const at = Math.max(0, steps.findIndex((s) => s.key === step));
  const go = (s: Step | View) => {
    setStep(viewOf(s as Step));
    window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    if (step === "pot" && !f.funded) setStep("fees");
  }, [step, f.funded]);
  // on a phone the row of steps scrolls sideways: keep the current one in view
  useEffect(() => {
    document.querySelector(".lsteps button.on")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [step, chain.data]);

  if (!LIVE) {
    return <main className="page"><Empty title="Launching is not open yet">The contracts are not live on this network. Check back soon.</Empty></main>;
  }
  if (!chain.data) {
    return (
      <main className="page">
        {chain.error ? <Empty title="Could not load the launch settings">{chain.error}</Empty> : <div className="col"><Skeleton height={60} /><Skeleton height={380} /></div>}
      </main>
    );
  }

  const here = problems.filter((p) => viewOfProblem(p) === step);
  const showHere = shown.includes(step) && here.length > 0;
  const next = () => {
    if (!shown.includes(step)) setShown((s) => [...s, step]);
    if (here.length === 0 && at < steps.length - 1) go(steps[at + 1].key);
  };
  const props = { form, set, ctx, f, why };

  const launch = async () => {
    if (!w.address) return connect();
    // Launchlab does not launch a token without a picture, whichever way the button was reached
    if (LAB && !/^https:\/\/\S+$/i.test(form.image.trim())) {
      toast({ kind: "err", title: "Add a picture first", body: "Every token needs a picture. Upload one on the first step." });
      return;
    }
    const { params, value } = buildParams(form, ctx);
    if (FLOOR) {
      // one call makes the token and its pool; the opening buy rides in the same transaction, with the seed every launch sends
      if (LP) {
        // the opening buy, if any, becomes the creator's first liquidity position
        const sent = await sendTx(`Launch ${params.symbol}`, lpLaunch(params.name, params.symbol, params.metadataURI, params.devBuy));
        if (!sent) return;
        const [born] = parseEventLogs({ abi: lpAbi, eventName: "Launched", logs: (await pc.getTransactionReceipt({ hash: sent })).logs });
        sessionStorage.removeItem(DRAFT);
        navigate(born ? PATHS.coin(born.args.coin) : PATHS.home);
        return;
      }
      const hash = await sendTx(`Launch ${params.symbol}`, { address: PAD(), abi: floorAbi, functionName: "create", args: [params.name, params.symbol, params.metadataURI, 0n], value: SEED + params.devBuy });
      if (!hash) return;
      const receipt = await pc.getTransactionReceipt({ hash });
      const [made] = parseEventLogs({ abi: floorAbi, eventName: "Created", logs: receipt.logs });
      sessionStorage.removeItem(DRAFT);
      navigate(made ? PATHS.coin(made.args.token) : PATHS.home);
      return;
    }
    // a dev buy in another asset than ETH is pulled from the wallet: the factory needs an allowance first
    if (!f.pairIsWeth && params.devBuy > 0n) {
      const allowance = await pc.readContract({ address: params.quote, abi: erc20Abi, functionName: "allowance", args: [w.address, A.factory] });
      if (allowance < params.devBuy) {
        const ok = await sendTx(`Approve ${f.symbol}`, { address: params.quote, abi: erc20Abi, functionName: "approve", args: [A.factory, params.devBuy] });
        if (!ok) return;
        await allowanceSeen(params.quote, w.address, A.factory, params.devBuy);
      }
    }
    const hash = await sendTx(`Launch ${params.symbol}`, { address: A.factory, abi: factoryAbi, functionName: "launch", args: [params], value });
    if (!hash) return;
    const receipt = await pc.getTransactionReceipt({ hash });
    const [launched] = parseEventLogs({ abi: factoryAbi, eventName: "Launched", logs: receipt.logs });
    sessionStorage.removeItem(DRAFT);
    navigate(launched ? PATHS.coin(launched.args.token) : PATHS.home);
  };

  if (LAB) {
    return (
      <LabForm
        form={form} set={set} ctx={ctx} f={f} problems={problems} value={built.value} onLaunch={launch} connected={!!w.address}
        paused={chain.data.paused} startMcapUsd={chain.data.startMcapUsd} reset={() => setForm(fresh())}
      />
    );
  }

  return (
    <main className="page">
      <div className="spread wrap lhead">
        <div>
          <h1 className="title ltitle">{say("Launch a coin", "Create a coin")}</h1>
          <p className="sub llead">{STEPS.find((s) => s.key === step)?.lead}</p>
        </div>
        <button
          type="button" className="btn sm ghost"
          onClick={() => {
            setForm(fresh());
            setShown([]);
            go("coin");
          }}
        >Start over</button>
      </div>

      {chain.data.paused && <div className="mt"><Notice kind="warn">New launches are paused right now. You can fill in the form, but you cannot launch until they resume. Trading on existing coins is not affected.</Notice></div>}

      <nav className="lsteps" aria-label="Steps">
        {STEPS.map((s, i) => {
          const skipped = s.key === "pot" && !f.funded;
          const bad = !skipped && (shown.includes(s.key) || step === "review") && problems.some((p) => viewOfProblem(p) === s.key);
          return (
            <button
              key={s.key} type="button" disabled={skipped} className={`${s.key === step ? "on" : ""} ${bad ? "bad" : ""}`} onClick={() => go(s.key)}
              title={skipped ? "Nothing fills the pot yet. Pick a trading fee, or Creator → Hook in Tokenomics." : undefined}
            >
              <i>{bad ? "!" : i + 1}</i>{s.label}{skipped ? " · skipped" : ""}
            </button>
          );
        })}
      </nav>

      <div className="split">
        <div>
          {step === "coin" && <div className="stack"><StepCoin {...props} startMcapUsd={chain.data.startMcapUsd} /><StepPair {...props} /></div>}
          {step === "protection" && <StepProtection {...props} />}
          {step === "tokenomics" && <div className="stack"><StepPot {...props} view="pick" /><StepFees {...props} part="tokenomics" /></div>}
          {step === "fees" && <StepFees {...props} part="fees" />}
          {step === "pot" && <StepPot {...props} view="split" />}
          {step === "review" && (
            <Review form={form} set={set} ctx={ctx} f={f} problems={problems} built={built} go={go} onLaunch={launch} connected={!!w.address} balance={me.data} />
          )}

          {showHere && (
            <div className="mt">
              <Notice kind="danger">
                <b>Fix this before you go on:</b>
                <ul className="lproblems" style={{ marginTop: 4 }}>{[...new Set(here.map((p) => p.text))].map((t) => <li key={t}>{t}</li>)}</ul>
              </Notice>
            </div>
          )}
          {(step === "tokenomics" || step === "fees") && !f.funded && (
            <div className="mt"><Notice>Nothing fills the pot yet, so the Fee split step is skipped. {step === "fees" ? "Pick a trading fee above" : "Pick a trading fee in the next step, or Creator → Hook here,"} to use burns, floors, airdrops and the games.</Notice></div>
          )}
          <div className="lnav">
            <button type="button" className="btn" disabled={at === 0} onClick={() => go(steps[at - 1].key)}>Back</button>
            {step !== "review" && <button type="button" className="btn primary" onClick={next}>Next: {steps[at + 1]?.label}</button>}
          </div>
        </div>

        <aside className={`lsum stack ${step === "review" ? "on-review" : ""}`}>
          <Summary form={form} ctx={ctx} f={f} problems={problems.length} built={built} />
        </aside>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// The live summary
// ---------------------------------------------------------------------------

type Built = ReturnType<typeof buildParams>;

function PotBars({ form, ctx }: { form: LaunchForm; ctx: LaunchCtx }) {
  const rows = potRows(form, ctx);
  if (rows.length === 0) return <p className="muted small">No destination yet.</p>;
  return (
    <div className="col gap-s">
      {rows.map((r) => (
        <div key={r.key}>
          <div className="spread small"><span>{r.label}</span><span className="num">{p100(r.bps)}</span></div>
          <Bar value={r.bps / 10_000} />
        </div>
      ))}
    </div>
  );
}

function pairText(form: LaunchForm, ctx: LaunchCtx, f: Facts): string {
  if (!f.multi) return f.symbol;
  return form.markets.map((m) => `${f.pairSymbol(ctx.quotes.find((q) => q.address.toLowerCase() === (m.quote || ctx.weth).toLowerCase()))} ${m.pct || "0"}%`).join(" · ");
}

function Summary({ form, ctx, f, problems, built }: { form: LaunchForm; ctx: LaunchCtx; f: Facts; problems: number; built: Built }) {
  const mods = modulesOf(modulesOfParams(built.params));
  return (
    <>
      <Card title="Your launch" right={problems === 0 ? <Badge kind="up">Ready</Badge> : <Badge kind="warn">{problems} to fix</Badge>}>
        <Preview form={form} ctx={ctx} />
        <hr className="divider" />
        <KV rows={[
          [f.multi ? "Pairs" : "Pair", <span>{pairText(form, ctx, f)}</span>],
          ["Supply", <span className="num">1,000,000,000</span>],
          ["Creator fees", <span>{form.creatorToHook ? "go to the pot" : form.vesting ? "vested" : `${FEES.creatorPct}% of the base fee`}</span>],
        ]} />
        <hr className="divider" />
        <p className="caps" style={{ marginBottom: 8 }}>What a trade pays</p>
        <FeeLines form={form} f={f} />
        {f.funded && (
          <>
            <hr className="divider" />
            <p className="caps" style={{ marginBottom: 8 }}>Where the pot goes</p>
            <PotBars form={form} ctx={ctx} />
          </>
        )}
      </Card>
      <Card title="Hooks" hint={mods.length === 0 ? undefined : "Fixed at launch."}>
        {mods.length === 0 ? <p className="muted small">None yet. A coin with no hooks pays the 1% base fee only.</p> : (
          <div className="chips">{mods.map((m) => <Badge key={m.key} title={m.blurb} kind={m.group === "Launch option" ? "accent" : undefined}>{m.name}</Badge>)}</div>
        )}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------
// 6. Review
// ---------------------------------------------------------------------------

function Review(p: {
  form: LaunchForm; set: (patch: Partial<LaunchForm>) => void; ctx: LaunchCtx; f: Facts; problems: { step: Step; text: string }[]; built: Built;
  go: (s: Step | View) => void; onLaunch: () => unknown; connected: boolean; balance?: { native: bigint; pairBalance?: bigint };
}) {
  const { form, ctx, f, built } = p;
  const params = built.params;
  const symbol = form.symbol.trim() || "coin";
  const wallets = parseWallets(form.gateWallets).wallets.length;
  const mods = modulesOf(modulesOfParams(params));
  const edit = (s: Step) => <button type="button" className="btn sm ghost" onClick={() => p.go(s)}>Edit</button>;
  const schedule = (mode: "time" | "fdv", time: string, rungs: LaunchForm["vestRungs"]) =>
    mode === "time" ? time : `at FDV targets: ${rungs.map((r) => `$${r.fdv || "?"}M → ${r.pct || "0"}%`).join(", ")}`;

  const protection: [ReactNode, ReactNode][] = [];
  if (form.antiSnipe) protection.push(["Anti-Snipe", `${form.snipePct}% on buys, fading to zero over ${form.snipeSeconds} seconds`]);
  if (form.antiMev) protection.push(["Anti-MEV", "no buy and sell by one wallet in the same block"]);
  if (form.maxTx) protection.push(["Max Tx", form.maxTxPct + "% of the supply per trade, " + ((form.maxTxLiftUsd ?? "").trim() ? "lifts at a $" + Number(form.maxTxLiftUsd).toLocaleString("en-US") + " market cap" : "for the life of the coin")]);
  if (form.gate === "list") protection.push(["Gated Buy", `${wallets} listed ${wallets === 1 ? "wallet" : "wallets"} for the first ${form.gateMinutes} minutes${form.gateCap.trim() ? `, ${form.gateCap} ${f.symbol} each at most` : ""}`]);
  if (form.gate === "agents") protection.push(["AI agent only", `only AI agents for the first ${form.gateMinutes} minutes`]);

  const fees: [ReactNode, ReactNode][] = [];
  if (form.feeMode === "none") fees.push(["Hook tax", "none"]);
  if (form.feeMode === "fixed") fees.push(["Hook tax", `fixed, ${p100(f.taxBps)}`]);
  if (form.feeMode === "dynamic") fees.push(["Hook tax", `dynamic, ${p100(f.taxBps)} to ${p100(f.maxTaxBps)}, full at ${form.dynSatPct}% of the pool's depth`]);
  if (f.evo) {
    fees.push(["Evolve fee", `${p100(f.taxBps)} at launch, ${p100(f.maxTaxBps)} at most`]);
    fees.push(["Split at launch", `burn ${form.evoBurn || 0}%, Deepen LPs ${form.evoDeepen || 0}%, holders ${form.evoHolders || 0}%, creator ${form.evoCreator || 0}%`]);
    fees.push(["Who decides after launch", form.dao ? `the holders, by vote (${form.daoProposePct}% of supply to propose, ${form.daoQuorumPct}% quorum)` : "you, the launching wallet"]);
    fees.push(["Holders are paid", schedule(form.airdropMode, `every ${form.airdropMinutes} minutes`, form.airdropRungs)]);
  }
  if (form.velocity) fees.push(["Velocity Fee", `up to ${p100(f.malusBps)} extra on sells that dump`]);
  fees.push(["Your cut of the base fee", form.creatorToHook ? "goes into the pot (Creator → Hook)" : form.vesting ? `vested: ${schedule(form.vestMode, `unlocks over ${form.vestDays} days`, form.vestRungs)}` : `${FEES.creatorPct}%, claimable at any time`]);

  const pot: [ReactNode, ReactNode][] = [];
  if (f.funded) {
    for (const r of potRows(form, ctx)) {
      let extra = "";
      if (r.key === "floor" && f.loan) extra = ", with loans";
      if (r.key === "airdrop") extra = `, released ${schedule(form.airdropMode, `every ${form.airdropMinutes} minutes`, form.airdropRungs)}`;
      if (r.key === "boss") extra = `, first boss ${form.boss.hp} ${f.symbol}`;
      if (r.key === "king") extra = `, ${form.king.countdown / 60} minute countdown`;
      if (r.key === "forward") extra = `, to ${form.forward.targets.length} ${form.forward.targets.length === 1 ? "address" : "addresses"}`;
      if (r.key === "builder") extra = `, code ${form.builder.code}`;
      if (r.key === "nft") extra = form.nft.mode === 0 ? ", raffled to holders" : ", resold and burned";
      pot.push([r.label, <span><span className="num">{p100(r.bps)}</span>{extra}</span>]);
    }
    if (form.memory.on && f.evo && (toBps(form.memory.share) ?? 0) === 0) pot.push(["Memory", "on, with no share"]);
  }

  const devBuy = params.devBuy;
  const short = p.balance && p.connected ? (f.pairIsWeth ? p.balance.native : p.balance.pairBalance) : undefined;
  const list = [...new Set(p.problems.map((x) => x.text))];

  return (
    <div className="stack">
      <Card title="Coin" right={edit("coin")}>
        <Preview form={form} ctx={ctx} size={56} />
        <div className="mt">
          <KV rows={[
            ["Supply", <span className="num">1,000,000,000, all in the pool</span>],
            [f.multi ? "Pairs" : "Pair", <span>{pairText(form, ctx, f)}</span>],
            form.poolOnly && ["Pool only", "trades on its own pool and nowhere else"],
            ["Logo", form.image.trim() ? "from your link" : "a coloured mark with its first letter"],
          ]} />
        </div>
      </Card>

      <Card title="Protection" right={edit("protection")}>
        {protection.length === 0 ? <p className="muted small">None. Anyone can buy any amount from the first block.</p> : <KV rows={protection} />}
      </Card>

      <Card title="Fees" right={edit("fees")}>
        <KV rows={fees} />
        <hr className="divider" />
        <FeeLines form={form} f={f} />
      </Card>

      {f.funded && (
        <Card title="Where the pot goes" right={edit("pot")}>
          {pot.length === 0 ? <p className="muted small">No destination yet.</p> : <KV rows={pot} />}
        </Card>
      )}

      <Card title="Hooks on this coin" hint="This set is fixed in the launch transaction. It cannot be changed afterwards.">
        {mods.length === 0 ? <p className="muted small">No hooks: the 1% base fee only.</p> : (
          <div className="chips">{mods.map((m) => <Badge key={m.key} title={m.blurb} kind={m.group === "Launch option" ? "accent" : undefined}>{m.name}</Badge>)}</div>
        )}
      </Card>

      <Card title="Dev buy" hint={`Optional. Buy your own coin inside the launch transaction, before anyone else can trade. It pays the base fee and the hook tax, but not the opening tax, and no gate or size cap applies to it.${f.multi ? " It is made on the first pair." : ""}`}>
        <div className="grid2">
          <Num label="Amount to spend" note={short != null ? `you hold ${amount(short, f.decimals)} ${f.symbol}` : "optional"} value={form.devBuy} onChange={(v) => p.set({ devBuy: v })} suffix={f.symbol} placeholder="0" wide />
        </div>
        {!f.pairIsWeth && devBuy > 0n && <p className="hint mt-s">Your wallet will ask twice: first to let the launch contract take {form.devBuy} {f.symbol}, then to launch.</p>}
      </Card>

      <Card title="What you pay now">
        <KV rows={[
          ["Launch fee", <span className="num">{ctx.launchFee === 0n ? "Free" : `${amount(ctx.launchFee, 18, 6)} ${NATIVE}`}</span>],
          devBuy > 0n && ["Dev buy", <span className="num">{amount(devBuy, f.decimals, 6)} {f.symbol}</span>],
          ["Sent with the launch", <b className="num">{amount(built.value, 18, 6)} {NATIVE}</b>],
        ]} />
        <p className="hint mt-s">Plus the network's gas. A launch with many hooks or several pairs uses more gas.{f.primary && f.pairIsWeth && built.value > 0n ? ` About ${usd((Number(built.value) / 1e18) * (Number(f.primary.usd8) / 1e8))}.` : ""}</p>

        {list.length > 0 && (
          <div className="mt">
            <Notice kind="danger">
              <b>{list.length === 1 ? "1 thing to fix before you can launch" : `${list.length} things to fix before you can launch`}</b>
              <ul className="lproblems" style={{ marginTop: 4 }}>
                {list.map((t) => {
                  const s = viewOfProblem(p.problems.find((x) => x.text === t)!);
                  return <li key={t}>{t}{s !== "review" && <> <button type="button" className="llink" style={{ color: "inherit", fontSize: "inherit", textDecoration: "underline" }} onClick={() => p.go(s)}>Go to {STEPS.find((x) => x.key === s)?.label}</button></>}</li>;
                })}
              </ul>
            </Notice>
          </div>
        )}

        <div className="mt">
          <Button block large kind="primary" onClick={p.onLaunch} disabled={p.connected && (list.length > 0 || !!ctx.paused)}>
            {!p.connected ? "Connect wallet" : `Launch ${symbol}`}
          </Button>
        </div>
        <p className="hint mt-s">
          A launch cannot be undone or edited. <Link className="acc" to="/how#control">Who controls what</Link>
        </p>
      </Card>
    </div>
  );
}
