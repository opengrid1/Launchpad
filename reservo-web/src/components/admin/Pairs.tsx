import { useState } from "react";
import { A, ZERO, chain } from "../../config";
import { factoryAbi } from "../../abi";
import { Addr, Badge, Button, Empty, Input, Skeleton } from "../ui";
import { isAddress, parseAmount, sameAddr, usd } from "../../lib/format";
import { sendTx } from "../../lib/wallet";
import { BASE_CHAIN_ID, BASE_PAIRS, INK_CHAIN_ID, INK_PAIRS } from "../../lib/pairs";
import { hasPoolPrice, poolPriceUsd } from "../../lib/venue";
import type { Pair } from "./data";
import { ADMIN_ONLY, Confirm, Line, Slot } from "./parts";

const setQuote = (label: string, asset: string, approved: boolean, usd8: bigint, feed: string) =>
  sendTx(label, { address: A.factory, abi: factoryAbi, functionName: "setQuoteAsset", args: [asset, approved, usd8, feed] });

/** A price as text for the form: cents for a stock, more digits for something small. */
const priceText = (v: number) => (v >= 100 ? v.toFixed(2) : v >= 1 ? v.toFixed(4) : v.toPrecision(6));

/** Reads an asset's price from its pools and hands it over as text; says so when there is none. */
async function fromPools(asset: string, decimals: number, set: (text: string) => void, say: (note: string) => void) {
  say("Reading the price from the pools…");
  try {
    const v = await poolPriceUsd(asset, decimals);
    if (v === null) return say("The pools gave no price for this asset. Type one.");
    set(priceText(v));
    say(`$${priceText(v)} is the price in the Uniswap pools on ${chain.name} right now. Check it against the market before you approve.`);
  } catch {
    say("Could not read the pools. Type a price.");
  }
}

/** A USD price typed by the admin, in the contracts' 8 decimals; null when the box is empty or not a number. */
const usd8Of = (text: string) => (text.trim() === "" ? null : parseAmount(text, 8));

function PairRow({ q, isAdmin, onRetire }: { q: Pair; isAdmin: boolean; onRetire: () => void }) {
  const [price, setPrice] = useState("");
  const [feed, setFeed] = useState("");
  const [note, setNote] = useState("");
  const typed = usd8Of(price);
  const feedOk = isAddress(feed.trim());
  // an empty box keeps what is on file
  const usd8 = typed ?? q.fileUsd8;
  const nextFeed = feedOk ? feed.trim() : q.feed;
  const changed = (typed !== null && typed > 0n) || feedOk;
  const valid = changed && (usd8 > 0n || !sameAddr(nextFeed, ZERO)) && (feed.trim() === "" || feedOk);
  const isEth = sameAddr(q.address, A.weth);
  const hasFeed = !sameAddr(q.feed, ZERO);
  const why = isAdmin ? undefined : ADMIN_ONLY;
  return (
    <tr>
      <td>
        <div className="row gap-s">
          <b>{q.symbol}</b><span className="faint">{q.name}</span>
          {!q.approved && <Badge kind="warn">retired</Badge>}
          {hasFeed && <Badge title={`Price feed ${q.feed}`}>feed</Badge>}
        </div>
      </td>
      <td><Addr value={q.address} /></td>
      <td className="r num">
        {usd(q.fileUsd, false)}
        {hasFeed && <span className="faint small" style={{ display: "block" }}>in use {usd(q.liveUsd, false)}</span>}
      </td>
      <td>
        <div className="row gap-s">
          <div style={{ width: 120 }}><Input value={price} onChange={setPrice} numeric placeholder="USD price" /></div>
          {!hasFeed && hasPoolPrice(q.address) && (
            <Button small title={note || "Fills the box with the price in the pools right now"} onClick={() => fromPools(q.address, q.decimals, setPrice, setNote)}>Pool price</Button>
          )}
          <div style={{ width: 170 }}><Input value={feed} onChange={setFeed} placeholder="Feed 0x… (optional)" /></div>
          <Button small disabled={!isAdmin || !valid} title={why ?? (q.approved ? "Stores the new price or feed for this pair asset" : "Allows new launches on this pair asset again")}
            onClick={async () => { if (await setQuote(q.approved ? `Set ${q.symbol} price` : `Approve ${q.symbol}`, q.address, true, usd8, nextFeed)) { setPrice(""); setFeed(""); } }}>
            {q.approved ? "Set price" : "Approve"}
          </Button>
          {q.approved && (
            <Button small kind="danger" disabled={!isAdmin || isEth} title={isEth ? "ETH cannot be retired" : why ?? "Stops new launches on this pair asset"} onClick={onRetire}>Retire</Button>
          )}
        </div>
      </td>
    </tr>
  );
}

export function Pairs({ pairs, isAdmin, error }: { pairs?: Pair[]; isAdmin: boolean; error?: string }) {
  const [retire, setRetire] = useState<Pair | null>(null);
  const [asset, setAsset] = useState("");
  const [price, setPrice] = useState("");
  const [feed, setFeed] = useState("");
  const [note, setNote] = useState("");
  const newUsd8 = usd8Of(price) ?? 0n;
  const newFeedOk = isAddress(feed.trim());
  const known = pairs?.some((p) => sameAddr(p.address, asset.trim()));
  // on Ink, the assets we know and the admin has not listed yet
  const catalog = chain.id === INK_CHAIN_ID ? INK_PAIRS : chain.id === BASE_CHAIN_ID ? BASE_PAIRS : [];
  const presets = pairs ? catalog.filter((k) => !pairs.some((q) => sameAddr(q.address, k.address))) : [];
  const canAdd = isAddress(asset.trim()) && !known && (newUsd8 > 0n || newFeedOk) && (feed.trim() === "" || newFeedOk);

  return (
    <section className="card flush">
      <div style={{ padding: "16px 16px 12px" }}>
        <div className="card-h"><h3>Pair assets</h3><span className="faint small">{pairs ? `${pairs.filter((p) => p.approved).length} approved` : ""}</span></div>
        <p className="hint" style={{ marginTop: -6 }}>
          The assets a coin can be launched against. The USD price sizes the opening pool of every coin launched on that pair, so keep it close to the market.
          A Chainlink-style feed, when set and fresh, is used instead of the price on file. Leave a box empty to keep its current value; enter the zero address to remove a feed.
          Retiring stops new launches on the asset. Coins already trading on it keep trading. ETH cannot be retired.
        </p>
      </div>
      {error && !pairs ? <Empty title="Could not load the pair assets">{error}</Empty>
        : !pairs ? <div style={{ padding: 14 }}><Skeleton height={44} /></div>
        : (
          <div className="table" style={{ borderTop: "1px solid var(--line)" }}>
            <table>
              <thead><tr><th>Pair asset</th><th>Address</th><th className="r">Price on file</th><th>Update</th></tr></thead>
              <tbody>{pairs.map((q) => <PairRow key={q.address} q={q} isAdmin={isAdmin} onRetire={() => setRetire(q)} />)}</tbody>
            </table>
          </div>
        )}
      <div className="col gap-s" style={{ padding: 16, borderTop: "1px solid var(--line)" }}>
        <h4 className="h3">Add a pair asset</h4>
        {presets.length > 0 && (
          <div>
            <p className="hint" style={{ marginBottom: 8 }}>Known assets on {chain.name}, each traded against in a fork test. Tap one to fill the form, check it, then approve. An asset with no price feed is filled with the price in its pools.</p>
            <div className="chips">
              {presets.map((k) => (
                <button key={k.address} type="button" className="chip tap" onClick={() => {
                  setAsset(k.address); setFeed(k.feed); setPrice(k.usd > 0 ? String(k.usd) : ""); setNote("");
                  // no feed: take the price from the asset's pools, where the site knows them
                  if (!k.feed && hasPoolPrice(k.address)) void fromPools(k.address, k.decimals, setPrice, setNote);
                }}>
                  {k.symbol}{!k.feed && (hasPoolPrice(k.address) ? <span className="faint">pool price</span> : <span className="warn">needs a price</span>)}
                </button>
              ))}
            </div>
          </div>
        )}
        <Line>
          <Slot min={220}><Input value={asset} onChange={setAsset} placeholder={`ERC-20 address on ${chain.name}`} /></Slot>
          <Slot min={120}><Input value={price} onChange={setPrice} numeric placeholder="USD per token" /></Slot>
          <Slot min={200}><Input value={feed} onChange={setFeed} placeholder="Price feed 0x… (optional)" /></Slot>
          <Button kind="primary" disabled={!isAdmin || !canAdd} title={isAdmin ? "Lets coins launch against this asset" : ADMIN_ONLY}
            onClick={async () => { if (await setQuote("Approve pair asset", asset.trim(), true, newUsd8, newFeedOk ? feed.trim() : ZERO)) { setAsset(""); setPrice(""); setFeed(""); } }}>
            Approve pair asset
          </Button>
        </Line>
        {note && <p className="hint">{note}</p>}
        {known && <p className="hint">This asset is already in the table above. Update it there.</p>}
        <p className="hint">Give a USD price, a feed, or both. With both, the price on file is the fallback when the feed is stale. An asset with no feed opens every coin at the price on file, so keep it current.</p>
      </div>

      {retire && (
        <Confirm
          title={`Retire ${retire.symbol}?`} action={`Retire ${retire.symbol}`} danger onClose={() => setRetire(null)}
          onConfirm={() => setQuote(`Retire ${retire.symbol}`, retire.address, false, 0n, ZERO)}
        >
          New launches on {retire.symbol} stop. Coins already trading on it keep trading. Its price and feed on file are cleared, so coins on this pair show no USD value until you approve it again with a price.
        </Confirm>
      )}
    </section>
  );
}
