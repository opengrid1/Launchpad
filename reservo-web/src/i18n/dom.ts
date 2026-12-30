import { RULES, ZH } from "./zh";

/**
 * Chinese, put into the page as it is drawn. The site's words are written in English in its components; here
 * each piece of text the page shows is looked up (the whole piece, exactly) and swapped for its Chinese. Text
 * that is not in the list is left as it is, so a token's name, an address or a number is never touched.
 *
 * Why this way: the pages are shared by four sites, and three of them are English only. Swapping the words where
 * they land keeps every component as it is. The docs are the exception: whole paragraphs with links inside them
 * do not translate piece by piece, so they have Chinese pages of their own (lib/labDocs.zh.tsx).
 *
 * A part of the page that must be left alone carries data-no-i18n.
 */
const ATTRS = ["placeholder", "title", "aria-label", "alt"];
const SKIP = new Set(["SCRIPT", "STYLE", "CODE", "TEXTAREA", "NOSCRIPT"]);
/** What was last written to a node, so our own write is not looked up again. */
const written = new WeakMap<Node, string>();
/** English the page showed that had no Chinese. Read it from the console (window.__okMissing) to find gaps. */
const missing = new Set<string>();

function rule(s: string): string | undefined {
  for (const [re, to] of RULES) {
    const m = re.exec(s);
    if (m) return typeof to === "function" ? to(m, say) : s.replace(re, to);
  }
  return undefined;
}

/** The Chinese for a piece of text, or the text itself when there is none. Space around it is kept. */
export function say(text: string): string {
  const core = text.trim();
  if (!core || !/[A-Za-z]/.test(core)) return text;
  const hit = ZH[core] ?? rule(core);
  if (hit === undefined) {
    if (missing.size < 4000 && /[A-Za-z]{2}/.test(core) && !/[\u4e00-\u9fff]/.test(core)) missing.add(core);
    return text;
  }
  return text.replace(core, () => hit);
}

/** Whether the text inside an element is left alone: code, a field's own text, or a part marked data-no-i18n. */
const left = (el: Element | null) => !!el && (SKIP.has(el.tagName) || !!el.closest("[data-no-i18n]"));
/** Whether an element's own captions (its placeholder, title and the like) are left alone. */
const kept = (el: Element) => !!el.closest("[data-no-i18n]");

function text(node: Node) {
  const v = node.nodeValue;
  if (v == null || written.get(node) === v || left(node.parentElement)) return;
  const zh = say(v);
  if (zh !== v) { written.set(node, zh); node.nodeValue = zh; }
}

function attrs(el: Element) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (!v) continue;
    const zh = say(v);
    if (zh !== v) el.setAttribute(a, zh);
  }
}

function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) return text(root);
  if (root.nodeType !== Node.ELEMENT_NODE || kept(root as Element)) return;
  attrs(root as Element);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) text(n);
    else if (!kept(n as Element)) attrs(n as Element);
  }
}

/** Translates what is on the page now and everything drawn from here on. */
export function translatePage() {
  (window as unknown as { __okMissing?: Set<string> }).__okMissing = missing;
  walk(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") text(m.target);
      else if (m.type === "attributes") { if (!kept(m.target as Element)) attrs(m.target as Element); }
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
