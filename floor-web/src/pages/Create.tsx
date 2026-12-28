import { useEffect, useState } from "react";
import { BRAND, RULES } from "../brand";
import { usd } from "../lib/format";
import { Image } from "../components/Icons";
import { useNotLive } from "../components/Preview";

const OPENING_CAP_BNB = 4.2; // planned opening market cap, same value the sample tokens start from

export function Create() {
  const notLive = useNotLive();
  const [name, setName] = useState("");
  const [ticker, setTicker] = useState("");
  const [about, setAbout] = useState("");
  const [fee, setFee] = useState(0);
  const [first, setFirst] = useState("");
  const [img, setImg] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  useEffect(() => () => { if (img) URL.revokeObjectURL(img); }, [img]);

  const firstBuy = Number(first) > 0 ? Number(first) : 0;
  const capBnb = OPENING_CAP_BNB * (RULES.creatorFirstBuyCapPct / 100);
  const errors = {
    img: !img ? "Add a square picture." : "",
    name: !name.trim() ? "Give the token a name." : "",
    ticker: !ticker.trim() ? "Give the token a ticker." : "",
    first: firstBuy > capBnb ? `The first buy is capped at ${capBnb.toFixed(3)} ${BRAND.native}.` : "",
  };
  const bad = Object.values(errors).some(Boolean);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!bad) notLive("Launching");
  };

  return (
    <main className="page create">
      <form className="create-card" onSubmit={submit} noValidate>
        <div className="create-left">
          <label className={"drop" + (img ? " has" : "")}>
            {img ? <img src={img} alt="Token picture preview" /> : (
              <>
                <span className="drop-btn"><Image size={18} />Add image</span>
                <span className="drop-note">Required. Square, PNG, JPEG or WebP</span>
              </>
            )}
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) setImg(URL.createObjectURL(f)); }} />
          </label>
          {tried && errors.img && <p className="err">{errors.img}</p>}
          <dl className="kv plain">
            <div><dt>Supply</dt><dd>{RULES.supply.toLocaleString("en-US")}</dd></div>
            <div><dt>Opening market cap</dt><dd>{usd(OPENING_CAP_BNB)}</dd></div>
            <div><dt>Trade fee</dt><dd>{RULES.baseFeePct + fee}%</dd></div>
            <div className="sum"><dt>You send</dt><dd>{firstBuy ? first : 0} {BRAND.native}</dd></div>
          </dl>
        </div>

        <div className="create-right">
          <div className="create-head"><h1>Launch a token</h1><span>Preview</span></div>

          <Field label="Name" count={`${name.length}/32`} error={tried ? errors.name : ""}>
            <input value={name} maxLength={32} placeholder="Violet Hour" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Ticker" count={`${ticker.length}/10`} error={tried ? errors.ticker : ""}>
            <div className="prefixed"><span>$</span><input value={ticker} maxLength={10} placeholder="VIOLET" onChange={(e) => setTicker(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /></div>
          </Field>
          <Field label="Description" count={`${about.length}/600`}>
            <textarea value={about} maxLength={600} rows={3} placeholder="Optional" onChange={(e) => setAbout(e.target.value)} />
          </Field>

          <div className="field">
            <div className="field-top"><span>Your fee on each trade</span><span>on top of the {RULES.baseFeePct}%</span></div>
            <div className="seg wide" role="group" aria-label="Creator fee">
              {Array.from({ length: RULES.maxCreatorFeePct + 1 }, (_, i) => (<button type="button" key={i} className={fee === i ? "on" : ""} aria-pressed={fee === i} onClick={() => setFee(i)}>{i}%</button>))}
            </div>
            <p className="hint">Set once at launch. It cannot be raised later.</p>
          </div>

          <Field label={`Your first buy, in ${BRAND.native}`} count={`up to ${capBnb.toFixed(3)}`} error={errors.first}>
            <input inputMode="decimal" value={first} placeholder="Optional" onChange={(e) => setFirst(e.target.value.replace(/[^0-9.]/g, ""))} />
          </Field>

          <button className="btn accent wide" type="submit">Continue</button>
        </div>
      </form>
      <p className="create-note">
        Every token: <b>{RULES.supply.toLocaleString("en-US")}</b> supply, all of it in the pool · <b>{RULES.baseFeePct}%</b> trade fee, half of it to the floor · the creator's first buy is capped at <b>{RULES.creatorFirstBuyCapPct}%</b> of the supply. These are the planned rules and can change before the contracts are final.
      </p>
    </main>
  );
}

function Field({ label, count, error, children }: { label: string; count?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className={"field" + (error ? " bad" : "")}>
      <div className="field-top"><span>{label}</span>{count && <span>{count}</span>}</div>
      {children}
      {error && <p className="err">{error}</p>}
    </label>
  );
}
