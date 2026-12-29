import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { A, PERMANENT } from "../../config";
import { factoryAbi, holderAbi } from "../../abi";
import { Addr, Badge, Button, Card, CoinLogo, Empty, Field, Input, Modal, Notice, Seg, Skeleton } from "../ui";
import { amount, isAddress, num, units } from "../../lib/format";
import { M, has } from "../../lib/modules";
import { toast } from "../../lib/store";
import { sendTx, useWallet } from "../../lib/wallet";
import { holdersOwed, type AdminCoin } from "./data";
import { ADMIN_ONLY, Confirm } from "./parts";
import { PATHS } from "../../lib/paths";

const SHOWN = 60;
const factoryCall = (label: string, functionName: string, args: readonly unknown[]) =>
  sendTx(label, { address: A.factory, abi: factoryAbi, functionName, args });

/** Sends each coin's waiting platform share to the fee recipient. Anyone may call it. */
async function collectFees(coins: AdminCoin[]) {
  for (let i = 0; i < coins.length; i += 100) {
    const part = coins.slice(i, i + 100);
    const label = coins.length === 1 ? `Collect ${coins[0].symbol} fees` : `Collect fees from ${part.length} coins`;
    if (!(await factoryCall(label, "pushPlatformFees", [part.map((c) => c.address)]))) return;
  }
}

/** Pays every holder with unclaimed rewards, straight to their wallet. Anyone may call it. */
async function pushRewards(c: AdminCoin) {
  let owed: `0x${string}`[];
  try {
    owed = await holdersOwed(c);
  } catch (e) {
    toast({ kind: "err", title: `Could not read ${c.symbol} holders`, body: e instanceof Error ? e.message.split("\n")[0] : String(e) });
    return;
  }
  if (owed.length === 0) {
    toast({ kind: "info", title: `No ${c.symbol} holder has unclaimed rewards` });
    return;
  }
  for (let i = 0; i < owed.length; i += 60) {
    const batch = owed.slice(i, i + 60);
    const label = `Push ${c.symbol} rewards to ${batch.length} ${batch.length === 1 ? "holder" : "holders"}${owed.length > 60 ? ` (${Math.min(i + 60, owed.length)}/${owed.length})` : ""}`;
    if (!(await sendTx(label, { address: A.holderVault, abi: holderAbi, functionName: "push", args: [c.address, batch] }))) return;
  }
}

/** Removes a share of a coin's launch liquidity, one transaction per market. */
function Recover({ coin, onClose }: { coin: AdminCoin; onClose: () => void }) {
  const w = useWallet();
  const live = coin.markets.filter((m) => m.launchLiquidity > 0n);
  const [which, setWhich] = useState<string>(live.length === 1 ? live[0].quote : "all");
  const [percent, setPercent] = useState("");
  const [to, setTo] = useState<string>(w.address ?? "");
  const [sure, setSure] = useState(false);
  const p = Number(percent);
  const bps = Math.round(p * 100);
  const picked = which === "all" ? live : live.filter((m) => m.quote === which);
  const ok = percent !== "" && bps >= 1 && bps <= 10_000 && isAddress(to.trim()) && sure && picked.length > 0;

  const run = async () => {
    for (const m of picked) {
      const label = `Recover ${percent}% of ${coin.symbol} / ${m.quoteSymbol} liquidity`;
      if (!(await factoryCall(label, "collectMarket", [coin.address, m.quote, bps, to.trim()]))) return;
    }
    onClose();
  };

  return (
    <Modal title={`Recover ${coin.symbol} liquidity`} onClose={onClose}>
      <div className="col">
        <Notice kind="danger">
          This cannot be undone. It takes the chosen share of the launch liquidity out of the pool and sends the coins and the pair asset to the recipient.
          With less liquidity every trade moves the price more. At 100% the pool is empty and trading on it stops.
        </Notice>
        {live.length === 0 ? <p className="muted small">This coin has no launch liquidity left.</p> : (
          <>
            {live.length > 1 && (
              <Field label="Market" note={which === "all" ? `one transaction per market: ${live.length}` : undefined}>
                <Seg block value={which} onChange={setWhich} options={[...live.map((m) => ({ value: m.quote as string, label: m.quoteSymbol })), { value: "all", label: "All" }]} />
              </Field>
            )}
            <p className="hint">
              In the pool now: {picked.map((m) => `${num(units(m.quoteReserve, m.quoteDecimals))} ${m.quoteSymbol}`).join(" · ")}, plus the unsold coins.
            </p>
            <Field label="Share to remove" error={percent !== "" && (bps < 1 || bps > 10_000) ? "Enter 0.01 to 100." : null}>
              <Input value={percent} onChange={setPercent} numeric placeholder="1 to 100" suffix="%" />
            </Field>
            <Field label="Recipient" note="gets the coins and the pair asset" error={to.trim() !== "" && !isAddress(to.trim()) ? "That is not a valid address." : null}>
              <Input value={to} onChange={setTo} placeholder="0x…" />
            </Field>
            <label className="row small" style={{ cursor: "pointer" }}>
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
              <span>I understand this cannot be undone.</span>
            </label>
          </>
        )}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="danger" disabled={!ok} onClick={run}>Recover {ok ? `${percent}%` : "liquidity"}</Button>
        </div>
      </div>
    </Modal>
  );
}

export function Coins({ coins, isAdmin, error }: { coins?: AdminCoin[]; isAdmin: boolean; error?: string }) {
  const [q, setQ] = useState("");
  const [recover, setRecover] = useState<AdminCoin | null>(null);
  const [poolOnly, setPoolOnly] = useState<AdminCoin | null>(null);
  const withFees = useMemo(() => (coins ?? []).filter((c) => c.feesWaiting), [coins]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (coins ?? []).filter((c) => !needle || `${c.name} ${c.symbol} ${c.address}`.toLowerCase().includes(needle));
  }, [coins, q]);
  const why = isAdmin ? undefined : ADMIN_ONLY;

  return (
    <section className="card flush">
      <div style={{ padding: "16px 16px 12px" }}>
        <div className="card-h">
          <h3>Coins</h3>
          <span className="faint small">{coins ? `${coins.length} launched` : ""}</span>
        </div>
        <p className="hint" style={{ marginTop: -6 }}>
          Collect fees sends a coin's platform share to the fee recipient. Push rewards pays every holder their unclaimed share in the pair asset, to their own wallet.
          Anyone can run those two and only pays gas. {PERMANENT ? "Pool-only off is for the admin only, and cannot be undone. Launch liquidity cannot be taken out by anyone." : "Recover LP and Pool-only off are for the admin only, and neither can be undone."}
        </p>
        <div className="row wrap mt">
          <div className="grow" style={{ minWidth: 200, maxWidth: 380 }}>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a coin by name, ticker or address" aria-label="Find a coin" />
          </div>
          <span className="caps">{withFees.length} with fees waiting</span>
          <Button kind="primary" disabled={withFees.length === 0} title="Sends the waiting platform share of every coin to the fee recipient" onClick={() => collectFees(withFees)}>
            Collect all fees
          </Button>
        </div>
      </div>

      {error && !coins ? <Empty title="Could not load the coins">{error}</Empty>
        : !coins ? <div className="col" style={{ padding: 14 }}><Skeleton height={44} /><Skeleton height={44} /></div>
        : list.length === 0 ? <Empty title={q ? `No coin matches "${q}"` : "No coins yet"} />
        : (
          <div className="table" style={{ borderTop: "1px solid var(--line)" }}>
            <table>
              <thead>
                <tr><th>Coin</th><th>Pairs</th><th className="r">Platform fees waiting</th><th className="r">Collected so far</th><th className="r">Actions</th></tr>
              </thead>
              <tbody>
                {list.slice(0, SHOWN).map((c) => {
                  const waiting = c.markets.filter((m) => m.platformFees > 0n);
                  const empty = c.markets.every((m) => m.launchLiquidity === 0n);
                  const left = c.unlockAt - Math.floor(Date.now() / 1000); // seconds until its launch liquidity unlocks
                  return (
                    <tr key={c.address}>
                      <td>
                        <div className="coincell">
                          <CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={28} />
                          <div>
                            <b><Link to={PATHS.coin(c.address)}>{c.name}</Link> <span className="muted" style={{ fontWeight: 400 }}>${c.symbol}</span></b>
                            <small><Addr value={c.address} /></small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="chips">
                          <span className="muted">{c.markets.map((m) => m.quoteSymbol).join(" · ")}</span>
                          {c.poolOnly && <Badge kind="accent">pool only</Badge>}
                          {empty && <Badge kind="down">no liquidity</Badge>}
                        </div>
                      </td>
                      <td className="r num">
                        {waiting.length === 0 ? <span className="faint">0</span> : waiting.map((m) => (
                          <span key={m.poolId} style={{ display: "block" }}>{amount(m.platformFees, m.quoteDecimals, 6)} {m.quoteSymbol}</span>
                        ))}
                      </td>
                      <td className="r num faint">
                        {c.markets.length === 1
                          ? `${amount(c.collected, c.main.quoteDecimals, 6)} ${c.main.quoteSymbol}`
                          : <span title="This coin is paid in several pair assets; the contract keeps one mixed total.">mixed assets</span>}
                      </td>
                      <td className="r">
                        <div className="row gap-s" style={{ justifyContent: "flex-end" }}>
                          <Button small disabled={!c.feesWaiting} title="Sends this coin's waiting platform share to the fee recipient" onClick={() => collectFees([c])}>Collect fees</Button>
                          {has(c.modules, M.HOLDER_AIRDROP) && (
                            <Button small title="Finds the holders from the coin's transfers and pays each one their unclaimed rewards" onClick={() => pushRewards(c)}>Push rewards</Button>
                          )}
                          {PERMANENT ? null : left > 0
                            ? <Button small disabled title={`This coin's launch liquidity is locked until ${new Date(c.unlockAt * 1000).toLocaleTimeString()}`}>Locked {left >= 3600 ? `${Math.ceil(left / 3600)}h` : `${Math.ceil(left / 60)}m`}</Button>
                            : <Button small kind="danger" disabled={!isAdmin || empty} title={why ?? "Removes a share of this coin's launch liquidity"} onClick={() => setRecover(c)}>Recover LP</Button>}
                          {c.poolOnly && (
                            <Button small kind="danger" disabled={!isAdmin} title={why ?? "Lets this coin trade outside its own pool, for good"} onClick={() => setPoolOnly(c)}>Pool-only off</Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      {list.length > SHOWN && <p className="hint" style={{ padding: "10px 16px 14px" }}>Showing the {SHOWN} newest of {list.length}. Search to find an older coin.</p>}

      {recover && <Recover coin={recover} onClose={() => setRecover(null)} />}
      {poolOnly && (
        <Confirm
          danger title={`Switch pool-only off for ${poolOnly.symbol}?`} action="Switch pool-only off" onClose={() => setPoolOnly(null)}
          onConfirm={() => factoryCall(`Switch ${poolOnly.symbol} pool-only off`, "disablePoolOnly", [poolOnly.address])}
        >
          {poolOnly.symbol} becomes an ordinary token that can trade on any pool, including pools that pay none of its fees. This cannot be switched back on.
        </Confirm>
      )}
    </section>
  );
}
