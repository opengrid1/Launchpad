import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { formatEther, isAddress, type Address } from "viem";
import { useAccount } from "wagmi";
import { adminCall, reason } from "../chain/actions";
import { ABI, client, EXPLORER, SETS, ZERO } from "../chain/coin";
import { useLiveCoins } from "../coins";
import { AdminFees } from "./AdminFees";
import { eth } from "../format";
import { PAIRS } from "../pairs";
import { openWalletModal, short } from "../wallet";

/** Earlier deployments of the launchpad, replaced and not used by this site. Their admin can close them to new launches. */
const RETIRED: { name: string; factory: Address }[] = [
  { name: "First deployment (wrapped ETH)", factory: "0x5d267b0eeC587CB0020A8f2d9Ff357f7B45F2745" },
  { name: "Second deployment", factory: "0x59209EECA7E8a33043608F8b110f8a5A1280283c" },
  { name: "Third deployment (the first $INKBEAT)", factory: "0x385d4Bd34A8Ef9A8e75b41eC77670AAe184AF4bF" },
];

interface Quote { address: Address; ticker: string; approved: boolean; usd: number; feed: Address }
interface State {
  admin: Address; feeRecipient: Address; paused: boolean; quotes: Quote[];
  fees: Record<string, bigint>; liquidity: Record<string, bigint>; retired: (boolean | null)[];
}

const tickerOf = (a: Address) => (a === ZERO ? "ETH" : PAIRS.find((p) => p.address.toLowerCase() === a.toLowerCase())?.ticker ?? short(a));

/**
 * What the launchpad's admin wallet can do, and nothing else: the contracts have no other powers to show.
 * Anyone can open this page and read it; the buttons work only from the admin wallet (the contract refuses the rest),
 * except sending the platform's fees to their recipient, which anyone may do.
 */
export function Admin() {
  const { address, isConnected } = useAccount();
  const { coins: all } = useLiveCoins();
  // One set of contracts at a time: the one coins are launched on now, or an earlier one whose coins still trade.
  const [which, setWhich] = useState(0);
  const set = SETS[which] ?? SETS[0];
  const factory = { address: set.factory, abi: ABI.admin } as const;
  const coins = all.filter((c) => c.def.factory === set.factory.toLowerCase());
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState("");
  const [said, setSaid] = useState("");
  const [feeTo, setFeeTo] = useState("");
  const [price, setPrice] = useState<Record<string, string>>({});
  const [take, setTake] = useState<Record<string, { pct: string; to: string }>>({});
  const ids = coins.map((c) => c.def.id).join(",");

  const load = useCallback(async () => {
    const read = (functionName: string, args: unknown[] = []) => client.readContract({ ...factory, functionName, args } as any);
    const [admin, feeRecipient, paused, n] = (await Promise.all([read("admin"), read("feeRecipient"), read("launchesPaused"), read("quoteCount")])) as [Address, Address, boolean, bigint];
    const list = (await Promise.all(Array.from({ length: Number(n) }, (_, i) => read("quoteList", [BigInt(i)])))) as Address[];
    const quotes = await Promise.all(list.map(async (a) => {
      const q = (await read("quoteAssets", [a])) as [boolean, bigint, Address];
      return { address: a, ticker: tickerOf(a), approved: q[0], usd: Number(q[1]) / 1e8, feed: q[2] };
    }));
    const tokens = ids ? (ids.split(",") as Address[]) : [];
    const fees: Record<string, bigint> = {}, liquidity: Record<string, bigint> = {};
    await Promise.all(tokens.map(async (t) => {
      fees[t] = (await client.readContract({ address: t, abi: ABI.token, functionName: "platformFees" })) as bigint;
      liquidity[t] = ((await read("positions", [t])) as [number, number, bigint])[2];
    }));
    const retired = await Promise.all(RETIRED.map((r) => (client.readContract({ address: r.factory, abi: ABI.admin, functionName: "launchesPaused" }) as Promise<boolean>).catch(() => null)));
    setS({ admin, feeRecipient, paused, quotes, fees, liquidity, retired });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, set.factory]);
  useEffect(() => { void load().catch(() => setSaid("Ink could not be reached.")); }, [load]);

  const isAdmin = !!address && !!s && address.toLowerCase() === s.admin.toLowerCase();
  const run = (label: string, go: () => Promise<unknown>) => async () => {
    if (!isConnected) return void openWalletModal();
    setSaid(""); setBusy(label);
    try { await go(); setSaid(`${label}: done.`); await load(); } catch (e) { setSaid(`${label}: ${reason(e)}`); } finally { setBusy(""); }
  };
  const call = (label: string, functionName: string, args: unknown[] = [], to: Address = set.factory) => run(label, () => adminCall(to, functionName, args));

  if (!s) return <section className="page narrow"><h1 className="page-h">Admin</h1><p className="empty">{said || "Reading Ink…"}</p></section>;
  const owed = Object.values(s.fees).reduce((n, v) => n + v, 0n), withFees = Object.entries(s.fees).filter(([, v]) => v > 0n).map(([t]) => t);

  return (
    <section className="page admin">
      <header>
        <h1 className="page-h">Admin</h1>
        <p className="lede">
          {!isConnected ? "Connect the admin wallet to act. Reading needs no wallet." : isAdmin ? `Connected as the admin, ${short(address!)}.` : `Connected as ${short(address!)}, which is not the admin: the contract will refuse what only the admin may do.`}
        </p>
        {!isConnected && <p><button className="btn solid" onClick={() => void openWalletModal()}>Connect wallet</button></p>}
        {said && <p className="admin-said" role="status">{said}</p>}
      </header>

      {SETS.length > 1 && (
        <div className="opts admin-sets" role="group" aria-label="Which contracts">
          {SETS.map((x, i) => <button type="button" key={x.factory} className={i === which ? "on" : ""} onClick={() => { setS(null); setWhich(i); }}>{i === 0 ? "Current contracts" : `Earlier contracts ${SETS.length - i}`} · {x.locked ? "liquidity locked" : "liquidity not locked"}</button>)}
        </div>
      )}

      <dl className="facts admin-facts">
        <div><dt>Admin wallet</dt><dd><a href={`${EXPLORER}/address/${s.admin}`} target="_blank" rel="noreferrer">{s.admin}</a></dd></div>
        <div><dt>Factory</dt><dd><a href={`${EXPLORER}/address/${set.factory}`} target="_blank" rel="noreferrer">{set.factory}</a></dd></div>
        <div><dt>Hook</dt><dd><a href={`${EXPLORER}/address/${set.hook}`} target="_blank" rel="noreferrer">{set.hook}</a></dd></div>
        <div><dt>Router</dt><dd><a href={`${EXPLORER}/address/${set.router}`} target="_blank" rel="noreferrer">{set.router}</a></dd></div>
      </dl>

      <h2 className="label">Launches</h2>
      <div className="admin-row">
        <p>New launches are <b>{s.paused ? "paused" : "open"}</b>. Pausing stops new coins only; coins that exist keep trading.</p>
        <button className="btn" disabled={!!busy} onClick={s.paused ? call("Open launches", "resume") : call("Pause launches", "pause")}>{busy === "Pause launches" || busy === "Open launches" ? "Confirm in your wallet" : s.paused ? "Open launches" : "Pause launches"}</button>
      </div>

      <h2 className="label">The platform's fees</h2>
      <div className="admin-row">
        <p><b>{eth(Number(formatEther(owed)), 6)} ETH</b> is waiting in {withFees.length} of {coins.length} coins (20% of every trade fee, and the surcharge of a launch's first 20 seconds). It is paid to <a href={`${EXPLORER}/address/${s.feeRecipient}`} target="_blank" rel="noreferrer">{short(s.feeRecipient)}</a>. Anyone may send it there.</p>
        <button className="btn solid" disabled={!!busy || withFees.length === 0} onClick={call("Send the fees", "pushPlatformFees", [withFees])}>{busy === "Send the fees" ? "Confirm in your wallet" : "Send them to the recipient"}</button>
      </div>
      <div className="admin-row">
        <label className="field"><span>Pay the platform's fees to another wallet</span><input className="mono" value={feeTo} onChange={(e) => setFeeTo(e.target.value.trim())} placeholder="0x…" maxLength={42} /></label>
        <button className="btn" disabled={!!busy || !isAddress(feeTo)} onClick={call("Change the recipient", "setFeeRecipient", [feeTo])}>{busy === "Change the recipient" ? "Confirm in your wallet" : "Change the recipient"}</button>
      </div>

      {!!set.fees && <AdminFees coins={coins} factory={set.factory} recipient={s.feeRecipient} onChange={() => void load()} />}

      <h2 className="label">Coins and their launch liquidity</h2>
      <p className="admin-note">{set.locked
        ? "On these contracts a coin's launch liquidity cannot be taken out: the factory has no function for it, for the admin or for anyone."
        : "On these contracts a coin's launch liquidity is held by the factory and is not locked. Taking it out sends the pool's coins and ETH to the wallet you name, and cannot be undone. With all of it out, the coin cannot be traded and its reserve stops; the reserve itself cannot be taken."}</p>
      {coins.length === 0 ? <p className="empty">No coin has been launched.</p> : (
        <ul className="admin-list">
          {coins.map(({ def }) => {
            const t = take[def.id] ?? { pct: "", to: "" }, pct = Number(t.pct), ok = pct > 0 && pct <= 100 && isAddress(t.to), label = `Take liquidity out of ${def.symbol}`;
            const none = (s.liquidity[def.id] ?? 0n) === 0n;
            return (
              <li key={def.id}>
                <p><Link to={`/c/${def.id}`}><b>${def.symbol}</b> {def.name}</Link> <small>{short(def.address ?? "")} · {def.symbol}/{def.pairTicker} · {def.taxBps / 100}% · waiting fees {eth(Number(formatEther(s.fees[def.id] ?? 0n)), 6)} ETH{none ? " · no launch liquidity left" : ""}</small></p>
                {!set.locked && <div className="admin-take">
                  <input value={t.pct} onChange={(e) => setTake({ ...take, [def.id]: { ...t, pct: e.target.value.replace(/[^0-9.]/g, "") } })} placeholder="% to take" inputMode="decimal" aria-label={`Share of ${def.symbol}'s liquidity to take out, in percent`} />
                  <input className="mono" value={t.to} onChange={(e) => setTake({ ...take, [def.id]: { ...t, to: e.target.value.trim() } })} placeholder="to 0x…" maxLength={42} aria-label="Wallet to send it to" />
                  <button className="btn" disabled={!!busy || !ok || none} onClick={() => { if (window.confirm(`Take ${pct}% of ${def.symbol}'s launch liquidity out of its pool and send it to ${t.to}? This cannot be undone.`)) void call(label, "collect", [def.id, Math.round(pct * 100), t.to])(); }}>{busy === label ? "Confirm in your wallet" : "Take out"}</button>
                </div>}
              </li>
            );
          })}
        </ul>
      )}

      <h2 className="label">What a coin can be paired with</h2>
      <p className="admin-note">The price is in US dollars per whole token. It sets a new coin's starting price (a $3,000 market cap) and, for a stock, how its ETH amounts are scaled. Coins that exist are not changed. ETH follows a Chainlink feed, and its price here is only the fallback.</p>
      <ul className="admin-list">
        {s.quotes.map((q) => {
          const v = price[q.address] ?? "", usd = Number(v), label = `Price ${q.ticker}`;
          return (
            <li key={q.address}>
              <p><b>{q.ticker}</b> <small>{q.address === ZERO ? "native ETH" : short(q.address)} · {q.approved ? "approved" : "retired"} · ${q.usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}{q.feed !== ZERO ? " · Chainlink feed" : ""}</small></p>
              <div className="admin-take">
                <input value={v} onChange={(e) => setPrice({ ...price, [q.address]: e.target.value.replace(/[^0-9.]/g, "") })} placeholder="new price, $" inputMode="decimal" aria-label={`New price of ${q.ticker} in dollars`} />
                <button className="btn" disabled={!!busy || !(usd > 0)} onClick={call(label, "setQuoteAsset", [q.address, true, BigInt(Math.round(usd * 1e8)), q.feed])}>{busy === label ? "Confirm in your wallet" : q.approved ? "Set price" : "Approve at this price"}</button>
                {q.address !== ZERO && q.approved && <button className="btn" disabled={!!busy} onClick={call(`Retire ${q.ticker}`, "setQuoteAsset", [q.address, false, BigInt(Math.round(q.usd * 1e8)), q.feed])}>Retire</button>}
              </div>
            </li>
          );
        })}
      </ul>

      <h2 className="label">Earlier deployments</h2>
      <p className="admin-note">Earlier deployments of the contracts are still on Ink. This site does not use them, but anyone can still launch on them by calling them directly. The same admin wallet can close them to new launches.</p>
      <ul className="admin-list">
        {RETIRED.map((r, i) => (
          <li key={r.factory}>
            <p><b>{r.name}</b> <small><a href={`${EXPLORER}/address/${r.factory}`} target="_blank" rel="noreferrer">{short(r.factory)}</a> · {s.retired[i] === null ? "could not be read" : s.retired[i] ? "launches paused" : "launches still open"}</small></p>
            <div className="admin-take"><button className="btn" disabled={!!busy || s.retired[i] !== false} onClick={call(`Pause ${r.name}`, "pause", [], r.factory)}>{busy === `Pause ${r.name}` ? "Confirm in your wallet" : s.retired[i] ? "Paused" : "Pause its launches"}</button></div>
          </li>
        ))}
      </ul>

      <h2 className="label">What the admin cannot do</h2>
      <p className="admin-note">Take or move a reserve, change a coin's fee or how it is divided, change a rule of the reserve, stop a coin from being traded other than by taking its liquidity out, or edit a coin's name, picture or links. The contracts have no function for any of it. See the <Link to="/disclosures">Disclosures</Link>.</p>
    </section>
  );
}
