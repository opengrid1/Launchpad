/* Motion for the Base launchpad's pages: sections rise into view as they scroll in, and figures marked data-n count up
   when they appear. Only containers are watched (never the rows the live updates replace), so a refresh of the
   figures does not replay anything. Nothing moves for visitors who ask for reduced motion, and without this script
   everything is simply shown. */
(function () {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.documentElement.classList.add('mo');
  const SEL = '.lsh,.lhead,.kpis,.hot,.exbar,.board,.lgrid,.tstats2,.tgrid,.more,.tgrid2,.car,.steps4,.routes,.feed,.rules4,.cta2';
  const count = (el) => {
    const n = Number(el.dataset.n), t0 = performance.now(), dur = 1600;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4); el.textContent = Math.round(n * e).toLocaleString('en-US'); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in'); io.unobserve(e.target);
    e.target.querySelectorAll('[data-n]').forEach(count);
  }), { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
  const scan = () => document.querySelectorAll(SEL).forEach((el) => { if (el.dataset.mo) return; el.dataset.mo = '1'; io.observe(el); });
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; scan(); }); }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', scan);
})();
