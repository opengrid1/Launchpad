import type { ReactNode } from "react";
import { LabGrid, LabList, LabMark } from "../components/lab/icons";
import { setBoard } from "../lib/labStore";
import { SLIPPAGES, resetSettings, setSettings, useSettings, type LabTheme } from "../lib/labSettings";
import { I18N, LANGS, lang, setLang } from "../lib/i18n";

/** A row of choices where one is in use. */
function Pick<T extends string | number>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="lab-pick2" role="radiogroup">
      {options.map((o) => <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

const THEMES: { value: LabTheme; label: string }[] = [{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "auto", label: "Auto" }];

/** Launchlab's settings: a visitor's own choices, kept in this browser. */
export function LabSettingsPage() {
  const s = useSettings();
  return (
    <main className="page lab-settings">
      <h1>Settings</h1>
      <section className="lab-set">
        <div className="lab-set-group">
          <h2>Appearance</h2>
          <div className="lab-themes" role="radiogroup" aria-label="Theme">
            {THEMES.map((t) => (
              <button key={t.value} type="button" role="radio" aria-checked={s.theme === t.value} className={`lab-theme is-${t.value} ${s.theme === t.value ? "on" : ""}`} onClick={() => setSettings({ theme: t.value })}>
                <span className="lab-theme-stage"><LabMark size={22} /></span>
                <span className="lab-theme-name">{t.label}</span>
              </button>
            ))}
          </div>
          <div className="lab-set-row">
            <span>Launches</span>
            <Pick
              value={s.view} onChange={(v) => { setSettings({ view: v }); setBoard({ view: v }); }}
              options={[{ value: "list", label: <><LabList size={16} />Table</> }, { value: "grid", label: <><LabGrid size={16} />Cards</> }]}
            />
          </div>
        </div>
        {I18N && (
          <div className="lab-set-group">
            <h2>Language</h2>
            <div className="lab-set-row">
              <span>Show the site in</span>
              <span data-no-i18n><Pick value={lang} onChange={setLang} options={LANGS} /></span>
            </div>
          </div>
        )}
        <div className="lab-set-group">
          <h2>Token chart</h2>
          <div className="lab-set-row">
            <span>Show</span>
            <Pick value={s.chartUnit} onChange={(v) => setSettings({ chartUnit: v })} options={[{ value: "mcap", label: "Market cap" }, { value: "price", label: "Price" }]} />
          </div>
          <div className="lab-set-row">
            <span>Style</span>
            <Pick value={s.chartMode} onChange={(v) => setSettings({ chartMode: v })} options={[{ value: "line", label: "Line" }, { value: "candles", label: "Candles" }]} />
          </div>
        </div>
        <div className="lab-set-group">
          <h2>Trading</h2>
          <div className="lab-set-row">
            <span>Slippage a trade starts with</span>
            <Pick value={s.slippage} onChange={(v) => setSettings({ slippage: v })} options={SLIPPAGES.map((b) => ({ value: b, label: `${b / 100}%` }))} />
          </div>
          <p className="lab-set-note">The least you accept from a trade. If the price moves past it before the trade settles, the trade is refused.</p>
        </div>
        <div className="lab-set-end">
          <span>These choices are kept in this browser only.</span>
          <button type="button" className="btn sm" onClick={() => { resetSettings(); setBoard({ view: "grid" }); }}>Reset</button>
        </div>
      </section>
    </main>
  );
}
