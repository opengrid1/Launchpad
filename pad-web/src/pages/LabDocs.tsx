import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { LabArrow, LabChevron, LabClose, LabSearch } from "../components/lab/icons";
import { DOCS, DOC_GROUPS, docBySlug } from "../lib/labDocs";

/** Where the old one-page guide's sections now live. */
const OLD: Record<string, string> = { launch: "how-it-works", trading: "first-trade", fees: "fees", earning: "holder-fee-sharing", fixed: "what-is-fixed", control: "risks", risks: "risks", contracts: "contracts" };

/** The old address of the docs: it leads to the page that took over the section asked for. */
export function LabHowRedirect() {
  const { hash } = useLocation();
  return <Navigate to={`/docs/${OLD[hash.slice(1)] ?? "introduction"}`} replace />;
}

/**
 * Launchlab's docs. The pages are listed on the left by group, the page is in the middle, and its
 * sections are listed on the right, with the one on screen marked. On a narrow screen the list of
 * pages opens from a button above the page.
 */
export function LabDocs() {
  // ?next=1 keeps the reading copy of the docs in this browser, ?next=0 gives it up; either way the page reloads once
  const asked = new URLSearchParams(location.search).get("next");
  if (asked === "1" || asked === "0") {
    if (asked === "1") localStorage.setItem("lab.docs", "next"); else localStorage.removeItem("lab.docs");
    location.replace(location.pathname);
  }
  const { slug } = useParams();
  const page = docBySlug(slug);
  const i = DOCS.indexOf(page), prev = DOCS[i - 1], next = DOCS[i + 1];
  const [at, setAt] = useState(page.sections[0]?.id ?? "");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState(false);

  // a new page starts at its top, or at the section the address names
  useEffect(() => {
    setOpen(false);
    const el = location.hash ? document.getElementById(location.hash.slice(1)) : null;
    if (el) el.scrollIntoView(); else window.scrollTo(0, 0);
    document.title = `${page.title} · Docs`;
  }, [page.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  // the list on the right follows the section on screen
  useEffect(() => {
    setAt(page.sections[0]?.id ?? "");
    const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setAt(e.target.id); }, { rootMargin: "-18% 0px -68% 0px" });
    page.sections.forEach((s) => { const el = document.getElementById(s.id); if (el) seen.observe(el); });
    return () => seen.disconnect();
  }, [page]);

  // the box above the list narrows it to pages whose title, summary or section names hold what is typed
  const q = find.trim().toLowerCase();
  const shown = useMemo(() => (q ? DOCS.filter((p) => `${p.title} ${p.lead} ${p.sections.map((s) => s.title).join(" ")}`.toLowerCase().includes(q)) : DOCS), [q]);
  // a page that was taken out leads to the one that now holds what it said
  if (slug && page.slug !== slug) return <Navigate to={`/docs/${slug === "admin-powers" ? "risks" : "introduction"}`} replace />;

  const list = (
    <>
      <label className="ld-find">
        <LabSearch size={16} />
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search the docs" aria-label="Search the docs" spellCheck={false} autoComplete="off" />
        {find && <button type="button" aria-label="Clear" onClick={() => setFind("")}><LabClose size={14} /></button>}
      </label>
      {shown.length === 0 && <p className="ld-none">No page matches “{find.trim()}”.</p>}
      {DOC_GROUPS.map((g) => {
        const pages = shown.filter((p) => p.group === g);
        return pages.length === 0 ? null : (
          <div key={g} className="ld-group">
            <h2>{g}</h2>
            {pages.map((p) => <Link key={p.slug} to={`/docs/${p.slug}`} className={p.slug === page.slug ? "on" : ""} aria-current={p.slug === page.slug ? "page" : undefined}>{p.title}</Link>)}
          </div>
        );
      })}
    </>
  );

  return (
    <main className="page lab-docs2">
      <button type="button" className="ld-menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}><span>{page.group}</span><b>{page.title}</b><LabChevron size={16} /></button>
      <div className="ld-cols">
        <nav className={`ld-side ${open ? "open" : ""}`} aria-label="Docs">{list}</nav>
        <article className="ld-page">
          <p className="ld-eyebrow">{page.group}</p>
          <h1>{page.title}</h1>
          <p className="ld-lead">{page.lead}</p>
          {page.sections.map((s) => (
            <section key={s.id} id={s.id}>
              <h2><a href={`#${s.id}`}>{s.title}</a></h2>
              {s.body}
            </section>
          ))}
          <nav className="ld-turn" aria-label="More pages">
            {prev ? <Link to={`/docs/${prev.slug}`} className="prev"><span>Previous</span><b>{prev.title}</b></Link> : <span />}
            {next ? <Link to={`/docs/${next.slug}`} className="next"><span>Next</span><b>{next.title}<LabArrow size={16} /></b></Link> : <span />}
          </nav>
        </article>
        <aside className="ld-toc" aria-label="On this page">
          <h2>On this page</h2>
          {page.sections.map((s) => <a key={s.id} href={`#${s.id}`} className={at === s.id ? "on" : ""} onClick={() => setTimeout(() => setAt(s.id), 60)}>{s.title}</a>)}
        </aside>
      </div>
    </main>
  );
}
