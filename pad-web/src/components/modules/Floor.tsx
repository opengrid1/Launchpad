import { useState } from "react";
import { formatUnits, type Address } from "viem";
import { A } from "../../config";
import { erc20Abi, floorAbi } from "../../abi";
import { lc, pc } from "../../lib/chain";
import { amount, duration, parseAmount, pct, units, num } from "../../lib/format";
import { useLoad, useNow } from "../../lib/query";
import { toast } from "../../lib/store";
import { sendTx } from "../../lib/wallet";
import { Badge, Card, Input, KV, Notice, Seg } from "../ui";
import { Act, Coins, eventsSince, isZero, Q, type Ctx } from "./shared";

type Loan = { id: bigint; collateral: bigint; principal: bigint; due: number };

async function loadLoans(coin: Address, me: Address): Promise<Loan[]> {
  const logs = await eventsSince(`loans:${coin}:${me}`, (fromBlock, toBlock) =>
    lc.getContractEvents({ address: A.floorVault, abi: floorAbi, eventName: "Borrowed", args: { coin, borrower: me }, fromBlock, toBlock }));
  const ids = [...new Set(logs.map((l) => l.args.loanId!))];
  const rows = await Promise.all(ids.map((id) => pc.readContract({ address: A.floorVault, abi: floorAbi, functionName: "loans", args: [id] })));
  // a repaid or settled loan is deleted on chain: its borrower reads as zero
  return ids.map((id, i) => ({ id, borrower: rows[i][0], collateral: rows[i][2], principal: rows[i][3], due: Number(rows[i][4]) }))
    .filter((l) => !isZero(l.borrower))
    .sort((a, b) => a.due - b.due);
}

/** Backed Floor, with loans when the coin has them. */
export function FloorCard({ c }: { c: Ctx }) {
  const f = c.detail.floor;
  const backing = f.cash + f.lent;
  const supply = c.coin.totalSupply;
  const worth = (v: bigint) => (supply === 0n ? 0n : (v * backing) / supply);
  const [tab, setTab] = useState<"redeem" | "borrow" | "loans">("redeem");
  const loans = useLoad(f.loans && c.me ? ["mod-loans", c.coin.address, c.me] : null, () => loadLoans(c.coin.address, c.me!), { every: 20_000 });
  const count = loans.data?.length ?? 0;
  const perMillion = f.priceX18 * 1_000_000n;
  const marketPerMillion = c.market.price * 1e6;

  return (
    <Card title="Backed Floor" right={f.loans ? <Badge>loans on</Badge> : undefined}>
      <KV rows={[
        ["Floor per 1M coins", <Q c={c} v={perMillion} />],
        ["Market price per 1M", <span className="num">{num(marketPerMillion)} {c.sym}</span>],
        ["Backing", <Q c={c} v={backing} />],
        f.loans && ["of it out on loans", <Q c={c} v={f.lent} />],
        f.loans && ["Cash in the vault", <Q c={c} v={f.cash} />],
      ]} />
      <p className="hint mt-s">A share of the fees backs every coin. The floor per coin only goes up: fees and burns raise it.</p>

      <hr className="divider" />
      {c.me && c.account && (
        <KV rows={[
          ["Your coins", <Coins c={c} v={c.account.coinBalance} />],
          ["Worth at the floor", <Q c={c} v={worth(c.account.coinBalance)} digits={6} />],
        ]} />
      )}

      {f.loans && (
        <div className="mt">
          <Seg
            block value={tab} onChange={setTab}
            options={[{ value: "redeem", label: "Redeem" }, { value: "borrow", label: "Borrow" }, { value: "loans", label: count ? `My loans (${count})` : "My loans" }]}
          />
        </div>
      )}
      <div className="mt">
        {tab === "redeem" && <RedeemForm c={c} worth={worth} />}
        {tab === "borrow" && <BorrowForm c={c} worth={worth} onDone={() => setTab("loans")} />}
        {tab === "loans" && <Loans c={c} loans={loans.data} error={loans.error} />}
      </div>
    </Card>
  );
}

/** Approves the floor vault for exactly `amt` coins when the allowance is short. */
async function approveCoin(c: Ctx, amt: bigint): Promise<boolean> {
  if ((c.account?.coinAllowanceFloor ?? 0n) >= amt) return true;
  return !!(await sendTx(`Approve ${c.coin.symbol}`, { address: c.coin.address, abi: erc20Abi, functionName: "approve", args: [A.floorVault, amt] }));
}

function AmountInput({ c, text, setText }: { c: Ctx; text: string; setText: (t: string) => void }) {
  const bal = c.account?.coinBalance;
  return (
    <>
      <div className="spread small">
        <span className="muted">Coins</span>
        <span className="faint">Balance <span className="num">{bal != null ? amount(bal, 18, 2) : "—"}</span></span>
      </div>
      <div className="mt-s">
        <Input
          numeric value={text} onChange={setText} placeholder="0.0"
          suffix={<><span>{c.coin.symbol}</span><button type="button" className="btn sm ghost" style={{ padding: "0 6px", height: 24 }} disabled={!bal} onClick={() => bal != null && setText(formatUnits(bal, 18))}>Max</button></>}
        />
      </div>
    </>
  );
}

function RedeemForm({ c, worth }: { c: Ctx; worth: (v: bigint) => bigint }) {
  const [text, setText] = useState("");
  const amt = parseAmount(text, 18);
  const bal = c.account?.coinBalance;
  const out = amt ? worth(amt) : 0n;
  const tooMuch = bal != null && amt != null && amt > bal;
  const noCash = out > c.detail.floor.cash;
  const needsApprove = !!amt && (c.account?.coinAllowanceFloor ?? 0n) < amt;

  const submit = async () => {
    if (!amt) return;
    if (!(await approveCoin(c, amt))) return;
    if (await sendTx(`Redeem ${c.coin.symbol}`, { address: A.floorVault, abi: floorAbi, functionName: "redeem", args: [c.coin.address, amt] })) setText("");
  };

  return (
    <div>
      <AmountInput c={c} text={text} setText={setText} />
      <dl className="kv mod-kv">
        <dt>You receive</dt>
        <dd><Q c={c} v={out} digits={6} /></dd>
      </dl>
      {noCash && <div className="mt-s"><Notice kind="warn">The vault holds {amount(c.detail.floor.cash, c.dec)} {c.sym} in cash right now. The rest is out on loans. Redeem less.</Notice></div>}
      <div className="mt">
        <Act block kind="primary" onClick={submit} disabled={!amt || tooMuch || noCash || out === 0n}>
          {tooMuch ? `Not enough ${c.coin.symbol}` : needsApprove ? "Approve, then redeem" : "Redeem at the floor"}
        </Act>
      </div>
      <p className="hint mt-s">Redeeming burns the coins and pays their share of the backing in {c.sym}. It cannot be undone.</p>
    </div>
  );
}

function BorrowForm({ c, worth, onDone }: { c: Ctx; worth: (v: bigint) => bigint; onDone: () => void }) {
  const [text, setText] = useState("");
  const [days, setDays] = useState(30);
  const now = useNow(30_000);
  const fee = useLoad(["mod-loan-fee", days], () => pc.readContract({ address: A.floorVault, abi: floorAbi, functionName: "loanFeeBps", args: [BigInt(days)] }));
  const amt = parseAmount(text, 18);
  const bal = c.account?.coinBalance;
  const principal = amt ? worth(amt) : 0n;
  const feeBps = fee.data;
  const feeAmt = feeBps != null ? (principal * feeBps) / 10_000n : 0n;
  const receive = principal - feeAmt;
  const tooMuch = bal != null && amt != null && amt > bal;
  const noCash = receive > c.detail.floor.cash;
  const needsApprove = !!amt && (c.account?.coinAllowanceFloor ?? 0n) < amt;

  const submit = async () => {
    if (!amt) return;
    if (!(await approveCoin(c, amt))) return;
    if (await sendTx("Borrow", { address: A.floorVault, abi: floorAbi, functionName: "borrow", args: [c.coin.address, amt, BigInt(days)] })) {
      setText("");
      onDone();
    }
  };

  return (
    <div>
      <AmountInput c={c} text={text} setText={setText} />
      <div className="spread small mt">
        <span className="muted">Term</span>
        <span className="num">{days} days</span>
      </div>
      <input className="mod-range mt-s" type="range" min={7} max={90} step={1} value={days} aria-label="Loan term in days" onChange={(e) => setDays(Number(e.target.value))} />
      <dl className="kv mod-kv">
        <dt>Loan (to repay)</dt>
        <dd><Q c={c} v={principal} digits={6} /></dd>
        <dt>Fee, taken now</dt>
        <dd className="num">{feeBps != null ? `${pct(feeBps)} · ${amount(feeAmt, c.dec, 6)} ${c.sym}` : "…"}</dd>
        <dt>You receive</dt>
        <dd><Q c={c} v={receive} digits={6} /></dd>
        <dt>Repay by</dt>
        <dd className="num">{new Date((now + days * 86400) * 1000).toLocaleDateString()}</dd>
      </dl>
      {noCash && <div className="mt-s"><Notice kind="warn">The vault holds {amount(c.detail.floor.cash, c.dec)} {c.sym} in cash right now. Borrow less.</Notice></div>}
      <div className="mt">
        <Act block kind="primary" onClick={submit} disabled={!amt || tooMuch || noCash || receive === 0n || feeBps == null}>
          {tooMuch ? `Not enough ${c.coin.symbol}` : needsApprove ? "Approve, then borrow" : `Lock coins and borrow for ${days} days`}
        </Act>
      </div>
      <p className="hint mt-s">
        Your coins are locked in the vault and you borrow their floor value. The fee is 1% for 7 days up to 7% for 90 days.
        Repay the loan in full by the date to get the coins back. A loan not repaid in time can be settled by anyone: its coins are burned.
      </p>
    </div>
  );
}

function Loans({ c, loans, error }: { c: Ctx; loans?: Loan[]; error?: string }) {
  const now = useNow();
  const [step, setStep] = useState<string | null>(null);

  const repay = async (l: Loan) => {
    if (!c.me) return;
    const me = c.me;
    try {
      const [bal, allowance] = await Promise.all([
        pc.readContract({ address: c.market.quote, abi: erc20Abi, functionName: "balanceOf", args: [me] }),
        pc.readContract({ address: c.market.quote, abi: erc20Abi, functionName: "allowance", args: [me, A.floorVault] }),
      ]);
      const missing = l.principal > bal ? l.principal - bal : 0n;
      if (missing > 0n && !c.isWeth) {
        toast({ kind: "err", title: `Not enough ${c.sym}`, body: `Repaying takes ${amount(l.principal, c.dec, 6)} ${c.sym}. This wallet holds ${amount(bal, c.dec, 6)}.` });
        return;
      }
      const steps: { say: string; run: () => Promise<unknown> }[] = [];
      if (missing > 0n) {
        steps.push({
          say: `wrapping ${amount(missing, 18, 6)} ETH into WETH`,
          run: () => sendTx("Wrap ETH", { address: A.weth, abi: erc20Abi, functionName: "deposit", value: missing }),
        });
      }
      if (allowance < l.principal) {
        steps.push({
          say: `approving ${amount(l.principal, c.dec, 6)} ${c.sym} for the floor vault`,
          run: () => sendTx(`Approve ${c.sym}`, { address: c.market.quote, abi: erc20Abi, functionName: "approve", args: [A.floorVault, l.principal] }),
        });
      }
      steps.push({
        say: "repaying the loan",
        run: () => sendTx(`Repay loan #${l.id}`, { address: A.floorVault, abi: floorAbi, functionName: "repay", args: [l.id] }),
      });
      for (let i = 0; i < steps.length; i++) {
        setStep(`Step ${i + 1} of ${steps.length}: ${steps[i].say}. Confirm it in your wallet.`);
        if (!(await steps[i].run())) return;
      }
    } finally {
      setStep(null);
    }
  };

  if (!c.me) return <div><p className="hint" style={{ marginBottom: 10 }}>Connect a wallet to see its loans.</p><Act block onClick={() => {}}>Connect wallet</Act></div>;
  if (!loans) return <p className="hint">{error ?? "Looking for your loans…"}</p>;
  if (loans.length === 0) return <p className="hint">This wallet has no open loan on this coin.</p>;

  return (
    <div>
      {step && <div style={{ marginBottom: 10 }}><Notice>{step}</Notice></div>}
      {loans.map((l) => {
        const expired = now > l.due;
        return (
          <div key={String(l.id)} className="mod-sub">
            <div className="spread" style={{ marginBottom: 8 }}>
              <b className="small">Loan #{String(l.id)}</b>
              {expired ? <Badge kind="down">expired</Badge> : <Badge>{duration(l.due - now)} left</Badge>}
            </div>
            <KV rows={[
              ["Coins locked", <Coins c={c} v={l.collateral} />],
              ["To repay", <Q c={c} v={l.principal} digits={6} />],
              ["Due", <span className="num">{new Date(l.due * 1000).toLocaleDateString()}</span>],
            ]} />
            <div className="row mt-s">
              <div className="grow"><Act block small kind="primary" disabled={!!step} onClick={() => repay(l)}>Repay and unlock</Act></div>
              {expired && (
                <Act small kind="danger" disabled={!!step} title="Burns the locked coins and closes the loan"
                  onClick={() => sendTx(`Settle loan #${l.id}`, { address: A.floorVault, abi: floorAbi, functionName: "seize", args: [l.id] })}>
                  Settle
                </Act>
              )}
            </div>
            {expired && <p className="hint mt-s">This loan is past its date. You can still repay it until someone settles it. Settling burns the locked coins and you keep what you borrowed.</p>}
          </div>
        );
      })}
      <p className="hint mt-s">
        Repaying pulls {c.sym} from your wallet{c.isWeth ? ". If you hold ETH instead, it is wrapped first, then approved, then repaid: up to three confirmations" : ", after an approval"}.
        {" "}You have <span className="num">{amount(c.account?.quoteBalances[0], c.dec)} {c.sym}</span>{c.isWeth && <> and <span className="num">{num(units(c.account?.nativeBalance))} ETH</span></>}.
      </p>
    </div>
  );
}
