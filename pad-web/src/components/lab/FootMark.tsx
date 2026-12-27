import { useEffect, useRef } from "react";
import { OK } from "../../lib/skin";

const SWEEP = 11000; // ms for the light to cross once

/**
 * The name, large and made of dots, in the corner of the footer: one word to a line. A soft light crosses it slowly.
 * It is drawn on a canvas: the letters are set once, read back as a grid, and each cell that falls
 * inside a letter becomes a dot. Nothing is drawn while the footer is off screen.
 */
export function LabFootMark({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let dots: { x: number; y: number; d: number; last: boolean }[] = [];
    let w = 0, h = 0, raf = 0, seen = false, alive = true, grain = 7;

    const lay = () => {
      const box = canvas.getBoundingClientRect(), ratio = Math.min(2, window.devicePixelRatio || 1);
      w = Math.round(box.width); h = Math.round(box.height);
      if (w < 40 || h < 20) { dots = []; return; }
      canvas.width = w * ratio; canvas.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      // set the name once, off screen, as wide as the space, standing on the bottom edge
      const off = document.createElement("canvas");
      off.width = w; off.height = h;
      const o = off.getContext("2d", { willReadFrequently: true });
      if (!o) return;
      const family = getComputedStyle(canvas).fontFamily, n = lines.length, lead = 0.84, weight = OK ? 900 : 700;
      o.font = `${weight} 200px ${family}`;
      const widest = Math.max(1, ...lines.map((t) => o.measureText(t).width));
      const size = Math.min((200 * w) / widest, h / (lead * (n - 1) + 0.8));
      o.font = `${weight} ${size}px ${family}`;
      o.textBaseline = "alphabetic";
      o.fillStyle = "#000";
      const base = h - size * 0.06;
      lines.forEach((t, i) => o.fillText(t, -size * 0.04, base - (n - 1 - i) * size * lead));
      const split = base - size * (lead - 0.04); // above this line of the canvas, every dot belongs to an earlier word
      const cell = Math.max(4, Math.min(7, size / 26));
      const data = o.getImageData(0, 0, w, h).data;
      dots = [];
      for (let y = cell / 2; y < h; y += cell) for (let x = cell / 2; x < w; x += cell) {
        if (data[(Math.floor(y) * w + Math.floor(x)) * 4 + 3] > 110) dots.push({ x, y, d: y / h, last: n < 2 || y > split });
      }
      grain = cell;
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, w, h);
      const light = still.matches ? w * 0.7 : ((now % SWEEP) / SWEEP) * (w + 520) - 260;
      for (const p of dots) {
        const near = Math.max(0, 1 - Math.abs(p.x - light) / 260);
        ctx.globalAlpha = Math.min(1, (p.last ? 0.4 : 0.22) + p.d * 0.36 + near * 0.34);
        // the last word is the lilac of the name's second half; the rest is a pale grey
        const grey = Math.round((p.last ? 236 : 150) + near * (p.last ? 19 : 70));
        ctx.fillStyle = OK ? `rgb(${grey}, ${grey}, ${grey})` : p.last ? `rgb(${Math.round(183 + near * 60)}, ${Math.round(155 + near * 80)}, 255)` : `rgb(${Math.round(214 + near * 30)}, ${Math.round(208 + near * 36)}, ${Math.round(236 + near * 16)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, grain * (0.2 + p.d * 0.17 + near * 0.07), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    const loop = (now: number) => {
      if (!alive) return;
      draw(now);
      raf = seen && !still.matches ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };

    const again = () => { lay(); kick(); };
    again();
    void document.fonts?.ready.then(() => { if (alive) again(); });
    const ro = new ResizeObserver(again);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) kick(); }, { rootMargin: "80px" });
    io.observe(canvas);
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.join("/")]);
  return <canvas ref={ref} className="lab-foot-mark" aria-hidden />;
}
