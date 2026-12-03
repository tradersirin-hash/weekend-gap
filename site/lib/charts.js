// Small SVG charts with hover tooltips. No dependencies.
// Marks follow one spec: 2px lines, >=8px dots with a 2px surface ring, bars <=24px with a 4px rounded data end,
// hairline gridlines, text in ink colours (never the series colour).
import { esc } from "./format.js";

const NS = "http://www.w3.org/2000/svg";

// ---------- tooltip ----------
let tipEl;
function tip() {
  if (!tipEl) {
    tipEl = document.createElement("div");
    tipEl.className = "tip";
    tipEl.setAttribute("role", "status");
    document.body.append(tipEl);
  }
  return tipEl;
}
export function showTip(html, clientX, clientY) {
  const t = tip();
  t.innerHTML = html;
  t.style.display = "block";
  const r = t.getBoundingClientRect();
  let x = clientX + 14;
  let y = clientY + 14;
  if (x + r.width > window.innerWidth - 8) x = clientX - r.width - 14;
  if (y + r.height > window.innerHeight - 8) y = clientY - r.height - 14;
  t.style.left = `${Math.max(8, x)}px`;
  t.style.top = `${Math.max(8, y)}px`;
}
export function hideTip() {
  if (tipEl) tipEl.style.display = "none";
}
export function tipRows(title, rows) {
  return `<b>${esc(title)}</b>${rows.map(([k, v]) => `<div class="row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join("")}`;
}

// ---------- helpers ----------
function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.append(n);
  return n;
}

export function niceStep(span, target = 5) {
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
}
function ticks(lo, hi, target) {
  const step = niceStep(hi - lo, target);
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return out;
}

/** Re-render on container resize. */
function responsive(container, draw) {
  let w = 0;
  const run = () => {
    const nw = Math.round(container.clientWidth);
    if (nw && nw !== w) {
      w = nw;
      container.innerHTML = "";
      draw(nw);
    }
  };
  run();
  if ("ResizeObserver" in window) new ResizeObserver(() => requestAnimationFrame(run)).observe(container);
}

function svgRoot(container, w, h, label) {
  const svg = el("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: "img", "aria-label": label });
  container.append(svg);
  return svg;
}

// ---------- scatter: weekend move vs Monday gap ----------
/**
 * @param {HTMLElement} container
 * @param {{x:number,y:number,label:string,tip:string}[]} pts   fractions
 */
export function scatter(container, pts, { xTitle, yTitle, ariaLabel, labelTop = 3, diagLabel = "Weekend price = reopening price" } = {}) {
  responsive(container, (W) => {
    const H = Math.round(Math.min(460, Math.max(300, W * 0.68)));
    const m = { l: 52, r: 16, t: 14, b: 46 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const ext = Math.max(0.004, ...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) * 1.12;
    const tk = ticks(-ext, ext, W < 480 ? 4 : 6);
    const lo = Math.min(-ext, tk[0]);
    const hi = Math.max(ext, tk[tk.length - 1]);
    const sx = (v) => m.l + ((v - lo) / (hi - lo)) * iw;
    const sy = (v) => m.t + ih - ((v - lo) / (hi - lo)) * ih;
    const svg = svgRoot(container, W, H, ariaLabel);

    // same-direction quadrants
    el("rect", { x: sx(0), y: sy(hi), width: sx(hi) - sx(0), height: sy(0) - sy(hi), fill: "var(--surface-2)" }, svg);
    el("rect", { x: sx(lo), y: sy(0), width: sx(0) - sx(lo), height: sy(lo) - sy(0), fill: "var(--surface-2)" }, svg);
    const q = el("text", { x: sx(0) + 6, y: sy(hi) + 16 }, svg);
    q.textContent = "Same direction";
    const q2 = el("text", { x: sx(0) - 6, y: sy(lo) - 8, "text-anchor": "end" }, svg);
    q2.textContent = "Same direction";

    const g = el("g", { class: "grid" }, svg);
    for (const v of tk) {
      if (v === 0) continue;
      el("line", { x1: sx(v), x2: sx(v), y1: m.t, y2: m.t + ih }, g);
      el("line", { x1: m.l, x2: m.l + iw, y1: sy(v), y2: sy(v) }, g);
    }
    el("line", { class: "axis", x1: sx(0), x2: sx(0), y1: m.t, y2: m.t + ih }, svg);
    el("line", { class: "axis", x1: m.l, x2: m.l + iw, y1: sy(0), y2: sy(0) }, svg);
    for (const v of tk) {
      const tx = el("text", { x: sx(v), y: m.t + ih + 16, "text-anchor": "middle" }, svg);
      tx.textContent = fmtPct(v);
      const ty = el("text", { x: m.l - 8, y: sy(v) + 4, "text-anchor": "end" }, svg);
      ty.textContent = fmtPct(v);
    }
    // perfect-call diagonal
    el("line", { x1: sx(lo), y1: sy(lo), x2: sx(hi), y2: sy(hi), stroke: "var(--axis)", "stroke-width": 1 }, svg);
    const dl = el("text", { x: sx(lo * 0.97) + 8, y: sy(lo * 0.97) - 10 }, svg);
    dl.textContent = diagLabel;

    const xt = el("text", { x: m.l + iw / 2, y: H - 6, "text-anchor": "middle", class: "lbl" }, svg);
    xt.textContent = xTitle;
    const yt = el("text", { x: 12, y: m.t + ih / 2, "text-anchor": "middle", class: "lbl", transform: `rotate(-90 12 ${m.t + ih / 2})` }, svg);
    yt.textContent = yTitle;

    const top = new Set([...pts].sort((a, b) => Math.abs(b.y) - Math.abs(a.y)).slice(0, labelTop));
    for (const p of pts) {
      el("circle", { cx: sx(p.x), cy: sy(p.y), r: 5, fill: "var(--series-1)", stroke: "var(--surface-1)", "stroke-width": 2 }, svg);
    }
    for (const p of top) {
      const right = sx(p.x) < m.l + iw - 60;
      const t = el("text", { x: sx(p.x) + (right ? 9 : -9), y: sy(p.y) + 4, "text-anchor": right ? "start" : "end", class: "lbl" }, svg);
      t.textContent = p.label;
    }
    hoverNearest(svg, pts.map((p) => ({ x: sx(p.x), y: sy(p.y), html: p.tip })), W);
  });
}

function hoverNearest(svg, targets, W) {
  const ring = el("circle", { r: 8, fill: "none", stroke: "var(--text-primary)", "stroke-width": 1.5, visibility: "hidden" }, svg);
  svg.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const k = W / r.width;
    const x = (e.clientX - r.left) * k;
    const y = (e.clientY - r.top) * k;
    let best = null;
    let bd = 22 * k;
    for (const t of targets) {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    if (best) {
      ring.setAttribute("cx", best.x);
      ring.setAttribute("cy", best.y);
      ring.setAttribute("visibility", "visible");
      showTip(best.html, e.clientX, e.clientY);
    } else {
      ring.setAttribute("visibility", "hidden");
      hideTip();
    }
  });
  svg.addEventListener("pointerleave", () => {
    ring.setAttribute("visibility", "hidden");
    hideTip();
  });
}

function fmtPct(v) {
  const p = v * 100;
  const d = Math.abs(p) >= 10 || Math.abs(p - Math.round(p)) < 1e-9 ? 0 : Math.abs(p * 2 - Math.round(p * 2)) < 1e-9 ? 1 : 2;
  return (p > 0 ? "+" : p < 0 ? "−" : "") + Math.abs(p).toFixed(d) + "%";
}

// ---------- columns: one value per break, diverging from zero ----------
/**
 * @param {{value:number,label:string,tip:string}[]} items  in display order
 */
// floor: values below it are drawn down to the floor and labelled with their real value, so one extreme bar does
// not flatten the rest.
export function columns(container, items, { ariaLabel, height = 230, fmt = fmtPct, floor = -Infinity } = {}) {
  responsive(container, (W) => {
    const H = height;
    const m = { l: 48, r: 8, t: 12, b: 30 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const vals = items.map((d) => d.value).filter(Number.isFinite).map((v) => Math.max(v, floor));
    const tk = ticks(Math.min(0, ...vals), Math.max(0, ...vals, 0.01), 4);
    const lo = Math.min(tk[0], ...vals, 0);
    const hi = Math.max(tk[tk.length - 1], ...vals, 0);
    const sy = (v) => m.t + ih - ((v - lo) / (hi - lo || 1)) * ih;
    const band = iw / Math.max(1, items.length);
    const bw = Math.max(3, Math.min(24, band - 2));
    const svg = svgRoot(container, W, H, ariaLabel);
    const g = el("g", { class: "grid" }, svg);
    for (const v of tk) {
      if (v !== 0) el("line", { x1: m.l, x2: m.l + iw, y1: sy(v), y2: sy(v) }, g);
      const t = el("text", { x: m.l - 8, y: sy(v) + 4, "text-anchor": "end" }, svg);
      t.textContent = fmt(v);
    }
    const targets = [];
    items.forEach((d, i) => {
      if (!Number.isFinite(d.value)) return;
      const x = m.l + i * band + (band - bw) / 2;
      const y0 = sy(0);
      const y1 = sy(Math.max(d.value, floor));
      el("path", { d: colPath(x, y0, y1, bw, 4), fill: d.value >= 0 ? "var(--pos)" : "var(--neg)" }, svg);
      if (d.value < floor) {
        const t = el("text", { x: x + bw + 4, y: y1 - 2, "text-anchor": "start" }, svg);
        t.textContent = fmt(d.value);
      }
      targets.push({ x0: m.l + i * band, x1: m.l + (i + 1) * band, html: d.tip, cx: x + bw / 2, cy: y1 });
    });
    el("line", { class: "axis", x1: m.l, x2: m.l + iw, y1: sy(0), y2: sy(0) }, svg);
    const every = Math.ceil(items.length / Math.max(1, Math.floor(iw / 64)));
    items.forEach((d, i) => {
      if (i % every !== 0 && i !== items.length - 1) return;
      if (i !== items.length - 1 && items.length - 1 - i < every) return;
      const t = el("text", { x: m.l + i * band + band / 2, y: H - 8, "text-anchor": "middle" }, svg);
      t.textContent = d.label;
    });
    const hl = el("rect", { y: m.t, height: ih, fill: "var(--text-primary)", opacity: 0.05, visibility: "hidden" }, svg);
    svg.addEventListener("pointermove", (e) => {
      const r = svg.getBoundingClientRect();
      const x = (e.clientX - r.left) * (W / r.width);
      const t = targets.find((q) => x >= q.x0 && x < q.x1);
      if (t) {
        hl.setAttribute("x", t.x0);
        hl.setAttribute("width", t.x1 - t.x0);
        hl.setAttribute("visibility", "visible");
        showTip(t.html, e.clientX, e.clientY);
      } else {
        hl.setAttribute("visibility", "hidden");
        hideTip();
      }
    });
    svg.addEventListener("pointerleave", () => {
      hl.setAttribute("visibility", "hidden");
      hideTip();
    });
  });
}

function colPath(x, y0, y1, w, r) {
  const h = Math.abs(y0 - y1);
  if (h < 0.5) return `M${x},${y0}h${w}`;
  r = Math.min(r, h, w / 2);
  if (y1 < y0) return `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`;
  return `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
}

// ---------- line chart with shaded closed-market bands ----------
/**
 * @param {{name:string,color:string,points:[number,number][]}[]} series  points [tsSeconds, price]
 * @param {{from:number,to:number}[]} bands  ms ranges to shade (market closed)
 * @param {(ms:number)=>string} timeLabel  tooltip time label
 * @param {{at:number,label:string}[]} marks  vertical markers (ms)
 */
export function lineChart(container, series, { bands = [], marks = [], ariaLabel, timeLabel, yFmt = (v) => v.toFixed(2), height = 320 } = {}) {
  responsive(container, (W) => {
    const H = height;
    const m = { l: 56, r: 12, t: 12, b: 30 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const all = series.flatMap((s) => s.points);
    if (!all.length) return;
    const x0 = Math.min(...all.map((p) => p[0])) * 1000;
    const x1 = Math.max(...all.map((p) => p[0])) * 1000;
    let y0 = Math.min(...all.map((p) => p[1]));
    let y1 = Math.max(...all.map((p) => p[1]));
    const pad = (y1 - y0) * 0.06 || y1 * 0.01;
    y0 -= pad;
    y1 += pad;
    const tk = ticks(y0, y1, 5);
    const sx = (t) => m.l + ((t - x0) / (x1 - x0 || 1)) * iw;
    const sy = (v) => m.t + ih - ((v - y0) / (y1 - y0 || 1)) * ih;
    const svg = svgRoot(container, W, H, ariaLabel);

    for (const b of bands) {
      const a = Math.max(x0, b.from);
      const z = Math.min(x1, b.to);
      if (z > a) el("rect", { x: sx(a), y: m.t, width: sx(z) - sx(a), height: ih, fill: "var(--tint-closed)" }, svg);
    }
    const g = el("g", { class: "grid" }, svg);
    for (const v of tk) {
      if (sy(v) < m.t - 1 || sy(v) > m.t + ih + 1) continue;
      el("line", { x1: m.l, x2: m.l + iw, y1: sy(v), y2: sy(v) }, g);
      const t = el("text", { x: m.l - 8, y: sy(v) + 4, "text-anchor": "end" }, svg);
      t.textContent = yFmt(v);
    }
    // x labels: one per week (Mondays, UTC date)
    const DAY = 86400e3;
    const weekStep = iw / ((x1 - x0) / DAY) < 9 ? 14 : 7;
    for (let d = Math.ceil(x0 / DAY) * DAY; d <= x1; d += DAY) {
      const dt = new Date(d);
      if (dt.getUTCDay() !== 1) continue;
      if (weekStep === 14 && Math.round((d - x0) / DAY / 7) % 2) continue;
      const t = el("text", { x: sx(d), y: H - 8, "text-anchor": "middle" }, svg);
      t.textContent = dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    }
    el("line", { class: "axis", x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih }, svg);

    for (const mk of marks) {
      if (mk.at < x0 || mk.at > x1) continue;
      el("line", { x1: sx(mk.at), x2: sx(mk.at), y1: m.t, y2: m.t + ih, stroke: "var(--baseline)", "stroke-width": 1 }, svg);
    }
    for (const s of series) {
      const d = s.points.map((p, i) => `${i ? "L" : "M"}${sx(p[0] * 1000).toFixed(1)},${sy(p[1]).toFixed(1)}`).join("");
      el("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    }

    const cross = el("line", { y1: m.t, y2: m.t + ih, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden" }, svg);
    const dots = series.map((s) => el("circle", { r: 4, fill: s.color, stroke: "var(--surface-1)", "stroke-width": 2, visibility: "hidden" }, svg));
    svg.addEventListener("pointermove", (e) => {
      const r = svg.getBoundingClientRect();
      const x = (e.clientX - r.left) * (W / r.width);
      if (x < m.l || x > m.l + iw) return;
      const t = x0 + ((x - m.l) / iw) * (x1 - x0);
      cross.setAttribute("x1", x);
      cross.setAttribute("x2", x);
      cross.setAttribute("visibility", "visible");
      const rows = [];
      series.forEach((s, i) => {
        const p = nearest(s.points, t / 1000);
        if (!p || Math.abs(p[0] * 1000 - t) > 3 * 3600e3) {
          dots[i].setAttribute("visibility", "hidden");
          return;
        }
        dots[i].setAttribute("cx", sx(p[0] * 1000));
        dots[i].setAttribute("cy", sy(p[1]));
        dots[i].setAttribute("visibility", "visible");
        rows.push([s.name, yFmt(p[1])]);
      });
      showTip(tipRows(timeLabel ? timeLabel(t) : new Date(t).toISOString(), rows.length ? rows : [["", "no trades"]]), e.clientX, e.clientY);
    });
    svg.addEventListener("pointerleave", () => {
      cross.setAttribute("visibility", "hidden");
      dots.forEach((d) => d.setAttribute("visibility", "hidden"));
      hideTip();
    });
  });
}

function nearest(points, ts) {
  let lo = 0;
  let hi = points.length - 1;
  if (hi < 0) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] < ts) lo = mid;
    else hi = mid;
  }
  return Math.abs(points[lo][0] - ts) <= Math.abs(points[hi][0] - ts) ? points[lo] : points[hi];
}

// ---------- tall segmented bar ----------
/** parts: [{label, value (0..1), color, text}] */
export function segbar(parts, ariaLabel, { legend = true } = {}) {
  const visible = parts.filter((p) => p.value > 0);
  const name = `${ariaLabel}: ${parts.map((p) => `${p.label} ${p.text}`).join(", ")}`;
  return `<div class="segbar" role="img" aria-label="${esc(name)}">${visible
    .map((p) => `<div style="flex:${p.value} 1 0;background:${p.color}" title="${esc(`${p.label}: ${p.text}`)}">${p.value >= 0.09 ? esc(p.text) : ""}</div>`)
    .join("")}</div>
  ${legend ? segLegend(parts) : ""}`;
}

export function segLegend(parts) {
  return `<div class="legend">${parts.map((p) => `<span><i class="box" style="background:${p.color}"></i>${esc(p.label)}</span>`).join("")}</div>`;
}
