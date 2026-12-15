/* Interactive SVG knowledge graph.
   Disc size = accuracy. Shadow size = confidence. When someone is surer than
   they are right, the shadow outgrows the disc, which is how a blind spot looks. */
window.ST = window.ST || {};
ST.Graph = class {
  constructor(host, { concepts, links, filter = "cloud", mini = false, onSelect = () => {}, labels = null }) {
    Object.assign(this, { host, links, filter, mini, onSelect, labels });
    this.nodes = new Map();
    this.view = { k: 1, x: 0, y: 0 };
    this.goal = null;
    this.selected = null;
    this.hover = null;
    this.query = "";
    this.t0 = performance.now();
    const NS = this.NS = "http://www.w3.org/2000/svg";
    this.svg = document.createElementNS(NS, "svg");
    this.svg.setAttribute("class", "graph" + (mini ? " mini" : ""));
    this.svg.setAttribute("role", "group");
    this.svg.setAttribute("aria-label", "Knowledge graph");
    this.world = document.createElementNS(NS, "g");
    this.edgeLayer = document.createElementNS(NS, "g");
    this.pulseLayer = document.createElementNS(NS, "g");
    this.nodeLayer = document.createElementNS(NS, "g");
    this.world.append(this.edgeLayer, this.pulseLayer, this.nodeLayer);
    this.svg.append(this.world);
    host.replaceChildren(this.svg);
    this.build(concepts);
    this.bind();
    this.resize = new ResizeObserver(() => this.fit(this.started));
    this.resize.observe(host);
    this.fit(false);
    this.started = true;
    const loop = (t) => { if (!this.svg.isConnected && this.ticked) return this.destroy(); this.ticked = true; this.tick(t); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  el(tag, attrs = {}, parent) {
    const n = document.createElementNS(this.NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.append(n);
    return n;
  }

  radius(c) {
    const m = this.mini ? 1.75 : 1;
    if (c.accuracy === null) return { disc: 21 * m, shadow: 0 };
    const size = (v) => (14 + v * 0.3 + (c.hub ? 5 : 0)) * m;
    return { disc: size(c.accuracy), shadow: size(c.confidence) };
  }

  build(concepts) {
    concepts.forEach((c, i) => {
      const r = this.radius(c);
      const g = this.el("g", { class: "node", tabindex: "0", role: "button", "data-id": c.id }, this.nodeLayer);
      const shadow = this.el("circle", { class: "n-shadow" }, g);
      const ring = this.el("circle", { class: "n-ring" }, g);
      const disc = this.el("circle", { class: "n-disc" }, g);
      const glyph = this.el("g", { class: "n-glyph" }, g);
      const name = this.el("text", { class: "n-name", "text-anchor": "middle" }, g);
      const state = this.el("text", { class: "n-state", "text-anchor": "middle" }, g);
      this.nodes.set(c.id, { id: c.id, subject: c.subject, x: c.x, y: c.y, px: c.x, py: c.y, g, shadow, ring, disc, glyph, name, state, r: r.disc, s: r.shadow, phase: i * 1.7 });
      this.paint(c);
    });
    this.edges = this.links.map(([a, b], i) => ({ a: this.nodes.get(a), b: this.nodes.get(b), bend: i % 2 ? 0.1 : -0.1,
      path: this.el("path", { class: "edge", pathLength: "1", style: `--i:${i}` }, this.edgeLayer),
      dot: this.el("circle", { class: "edge-dot", r: this.mini ? 6 : 3.5 }, this.edgeLayer) }));
    this.applyFilter();
  }

  paint(c) {
    const n = this.nodes.get(c.id);
    n.c = c;
    const r = this.radius(c);
    n.rGoal = r.disc; n.sGoal = r.shadow;
    const label = ST.STATUS[c.status].label;
    n.g.dataset.status = c.status;
    n.g.classList.toggle("blind", !!c.blindSpot);
    n.g.setAttribute("aria-label", `${c.name}: ${c.blindSpot ? "possible blind spot" : label}`);
    n.glyph.innerHTML = ST.icons[ST.STATUS[c.status].icon];
    n.name.textContent = c.label;
    n.state.textContent = label;
  }

  /* Update one concept and play the change. */
  update(c, animate = true) {
    const n = this.nodes.get(c.id);
    const changed = n.c.status !== c.status;
    this.paint(c);
    if (animate && changed && !ST.calm()) {
      for (let i = 0; i < 2; i++) {
        const p = this.el("circle", { class: "pulse", cx: n.px, cy: n.py, r: n.rGoal, "data-status": c.status, style: `animation-delay:${i * 260}ms` }, this.pulseLayer);
        setTimeout(() => p.remove(), 1900);
      }
    }
  }

  applyFilter() {
    this.nodes.forEach((n) => { n.on = this.filter === "all" || n.subject === this.filter; n.g.classList.toggle("off", !n.on); });
    this.edges.forEach((e) => { e.on = e.a.on && e.b.on; e.path.classList.toggle("off", !e.on); });
    this.highlight();
  }
  setFilter(f) { this.filter = f; this.applyFilter(); this.fit(true); }
  setQuery(q) { this.query = q.trim().toLowerCase(); this.highlight(); return [...this.nodes.values()].filter((n) => n.on && this.matches(n)); }
  matches(n) { return (n.c.label + " " + n.c.name).toLowerCase().includes(this.query); }

  highlight() {
    const focus = this.hover || this.selected;
    const near = new Set(focus ? [focus] : []);
    this.edges.forEach((e) => {
      e.hot = e.on && focus && (e.a.id === focus || e.b.id === focus);
      if (e.hot) { near.add(e.a.id); near.add(e.b.id); }
      e.path.classList.toggle("hot", !!e.hot);
      e.dot.classList.toggle("hot", !!e.hot);
    });
    this.nodes.forEach((n) => {
      n.g.classList.toggle("dim", this.query ? !this.matches(n) : !!focus && !near.has(n.id));
      n.g.classList.toggle("selected", n.id === this.selected);
    });
  }

  select(id, center = false) {
    this.selected = id;
    this.highlight();
    if (id && center) {
      const n = this.nodes.get(id), b = this.host.getBoundingClientRect();
      this.goal = { k: this.view.k, x: b.width / 2 - n.x * this.view.k, y: b.height / 2 - n.y * this.view.k };
    }
  }

  fit(animate = true) {
    const b = this.host.getBoundingClientRect();
    if (!b.width || !b.height) return;
    const on = [...this.nodes.values()].filter((n) => n.on);
    if (!on.length) return;
    const pad = this.mini ? [135, 136] : b.width < 600 ? [135, 110] : [85, 80];
    const xs = on.map((n) => n.x), ys = on.map((n) => n.y);
    const x0 = Math.min(...xs) - pad[0], x1 = Math.max(...xs) + pad[0], y0 = Math.min(...ys) - pad[1], y1 = Math.max(...ys) + pad[1] + 14;
    const insetT = this.mini || b.width < 700 ? 0 : 8, insetB = this.mini || b.width < 700 ? 0 : 66;
    const k = Math.min(b.width / (x1 - x0), (b.height - insetT - insetB) / (y1 - y0), 1.45);
    const goal = { k, x: (b.width - (x0 + x1) * k) / 2, y: insetT + (b.height - insetT - insetB - (y0 + y1) * k) / 2 };
    if (animate && !ST.calm()) this.goal = goal; else { this.view = goal; this.goal = null; }
  }

  zoom(factor, cx, cy) {
    const b = this.host.getBoundingClientRect();
    cx ??= b.width / 2; cy ??= b.height / 2;
    const v = this.goal || this.view;
    const k = Math.min(3, Math.max(0.25, v.k * factor)), f = k / v.k;
    this.goal = { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
  }

  screenPos(id) {
    const n = this.nodes.get(id), b = this.host.getBoundingClientRect();
    return { x: b.left + this.view.x + n.px * this.view.k, y: b.top + this.view.y + n.py * this.view.k };
  }

  bind() {
    const s = this.svg;
    const nodeOf = (e) => { const g = e.target.closest?.(".node"); return g && this.nodes.get(g.dataset.id); };
    s.addEventListener("pointerover", (e) => { if (this.drag) return; const n = nodeOf(e); if ((n && n.id) !== (this.hover || undefined)) { this.hover = n ? n.id : null; this.highlight(); } });
    s.addEventListener("pointerleave", () => { this.hover = null; this.highlight(); });
    s.addEventListener("keydown", (e) => { const n = nodeOf(e); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); this.onSelect(n.id); } });
    s.addEventListener("focusin", (e) => { const n = nodeOf(e); if (n && n.g.matches(":focus-visible")) { this.hover = n.id; this.highlight(); } });
    if (this.mini) { s.addEventListener("click", (e) => { const n = nodeOf(e); this.onSelect(n ? n.id : null); }); return; }

    const points = new Map();
    s.addEventListener("wheel", (e) => {
      e.preventDefault();
      const b = this.host.getBoundingClientRect();
      this.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.005), e.clientX - b.left, e.clientY - b.top);
    }, { passive: false });
    s.addEventListener("pointerdown", (e) => {
      points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      s.setPointerCapture(e.pointerId);
      this.drag = { node: nodeOf(e), x: e.clientX, y: e.clientY, moved: false };
      if (points.size === 2) { const [p, q] = [...points.values()]; this.pinch = Math.hypot(p.x - q.x, p.y - q.y); }
    });
    s.addEventListener("pointermove", (e) => {
      if (!this.drag || !points.has(e.pointerId)) return;
      points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (points.size === 2) {
        const [p, q] = [...points.values()], d = Math.hypot(p.x - q.x, p.y - q.y), b = this.host.getBoundingClientRect();
        this.zoom(d / this.pinch, (p.x + q.x) / 2 - b.left, (p.y + q.y) / 2 - b.top);
        this.pinch = d; this.drag.moved = true; return;
      }
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      if (!this.drag.moved && Math.hypot(dx, dy) < 4) return;
      this.drag.moved = true; this.drag.x = e.clientX; this.drag.y = e.clientY; this.goal = null;
      s.classList.add("dragging");
      if (this.drag.node) { this.drag.node.x += dx / this.view.k; this.drag.node.y += dy / this.view.k; }
      else { this.view.x += dx; this.view.y += dy; }
    });
    const end = (e) => {
      points.delete(e.pointerId);
      if (points.size) return;
      const d = this.drag; this.drag = null; s.classList.remove("dragging");
      if (d && !d.moved && e.type === "pointerup") this.onSelect(d.node ? d.node.id : null);
    };
    s.addEventListener("pointerup", end);
    s.addEventListener("pointercancel", end);
  }

  tick(now) {
    const t = (now - this.t0) / 1000, calm = ST.calm();
    if (this.goal) {
      const v = this.view, g = this.goal, e = calm ? 1 : 0.16;
      v.k += (g.k - v.k) * e; v.x += (g.x - v.x) * e; v.y += (g.y - v.y) * e;
      if (Math.abs(g.k - v.k) < 0.0005 && Math.abs(g.x - v.x) < 0.2 && Math.abs(g.y - v.y) < 0.2) { this.view = { ...g }; this.goal = null; }
    }
    const { k, x, y } = this.view;
    this.world.setAttribute("transform", `translate(${x} ${y}) scale(${k})`);
    const fs = Math.max(this.mini ? 0 : 15, 13 / k);
    const big = this.mini ? 1.6 : 1;
    this.nodes.forEach((n) => {
      const amp = calm || this.drag?.node === n ? 0 : 3;
      n.px = n.x + Math.sin(t * 0.7 + n.phase) * amp;
      n.py = n.y + Math.cos(t * 0.55 + n.phase) * amp;
      const e = calm ? 1 : 0.09;
      n.r += (n.rGoal - n.r) * e; n.s += (n.sGoal - n.s) * e;
      n.g.setAttribute("transform", `translate(${n.px.toFixed(2)} ${n.py.toFixed(2)})`);
      n.disc.setAttribute("r", n.r.toFixed(2));
      n.ring.setAttribute("r", (n.r + 6 * big).toFixed(2));
      n.shadow.setAttribute("r", n.s.toFixed(2));
      const off = 9 * big;
      n.shadow.setAttribute("cx", off); n.shadow.setAttribute("cy", off);
      const gs = (n.r * 0.95) / 24;
      n.glyph.setAttribute("transform", `scale(${gs.toFixed(3)}) translate(-12 -12)`);
      const bottom = Math.max(n.r, n.s ? n.s + off : 0);
      const show = !this.labels || this.labels.includes(n.id);
      n.name.style.display = show ? "" : "none";
      n.state.style.display = this.mini || k < 0.42 ? "none" : "";
      n.name.setAttribute("y", (bottom + fs * 1.15).toFixed(1)); n.name.setAttribute("font-size", fs.toFixed(2));
      n.state.setAttribute("y", (bottom + fs * 2.3).toFixed(1)); n.state.setAttribute("font-size", (fs * 0.9).toFixed(2));
    });
    this.edges.forEach((e, i) => {
      const { a, b } = e, mx = (a.px + b.px) / 2 - (b.py - a.py) * e.bend, my = (a.py + b.py) / 2 + (b.px - a.px) * e.bend;
      e.path.setAttribute("d", `M${a.px.toFixed(1)} ${a.py.toFixed(1)}Q${mx.toFixed(1)} ${my.toFixed(1)} ${b.px.toFixed(1)} ${b.py.toFixed(1)}`);
      if (e.hot && !calm) {
        const from = (this.hover || this.selected) === b.id ? [b, a] : [a, b], u = (t * 0.45 + i * 0.13) % 1, w = 1 - u;
        e.dot.setAttribute("cx", w * w * from[0].px + 2 * w * u * mx + u * u * from[1].px);
        e.dot.setAttribute("cy", w * w * from[0].py + 2 * w * u * my + u * u * from[1].py);
      }
    });
  }
  destroy() { cancelAnimationFrame(this.raf); this.resize.disconnect(); }
};
