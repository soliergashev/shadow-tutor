/* Page 5: My Brain, the knowledge graph. */
window.ST = window.ST || {};
ST.pages = ST.pages || {};
(() => {
  const { ui, esc, icon, $ } = ST;
  const S = () => ST.state;
  const find = (id) => S().boot.concepts.find((c) => c.id === id);

  const panel = (c) => {
    const b = S().boot,
      known = c.accuracy !== null;
    const tries = b.attempts.filter((a) => a.concept === c.id),
      wrong = tries.filter((a) => !a.correct);
    const related = b.links
      .filter((l) => l.includes(c.id))
      .map((l) => find(l[0] === c.id ? l[1] : l[0]));
    const docs = c.docs.map((id) => b.documents.find((d) => d.id === id));
    const gap =
      c.gap > 0
        ? `${c.gap} percentage points`
        : c.gap < 0
          ? `${-c.gap} points under`
          : "None";
    return `<header><div><h2>${esc(c.name)}</h2>${ui.status(c.status)}</div>${ui.iconButton("Close details", "x", "close-node")}</header>
      <div class="node-body">
      ${
        known
          ? `${ui.shadowBar(c.accuracy, c.confidence)}<dl class="metrics"><div><dt>Status</dt><dd>${c.blindSpot ? "Possible blind spot" : ST.STATUS[c.status].label}</dd></div><div><dt>Average confidence</dt><dd>${c.confidence}%</dd></div><div><dt>Accuracy</dt><dd>${c.accuracy}%</dd></div><div><dt>Confidence gap</dt><dd>${gap}</dd></div><div><dt>Attempts (last 5)</dt><dd>${c.attempts}</dd></div></dl>`
          : ui.empty(
              "circle",
              "Not assessed yet",
              "Answer one question and this concept gets its first color.",
            )
      }
      <section class="advice">${icon("spark", 18)}<div><b>Recommendation</b><p>${esc(c.advice)}</p></div></section>
      ${c.warmup ? ui.button("View warm-up", { act: "open-attempt", data: `data-id="${tries[0].id}"`, kind: "primary wide" }) : ui.button("Practice this concept", { act: "practice", kind: "primary wide", ico: "target", data: `data-id="${c.id}"` })}
      <section><h3>Previous mistakes</h3>${wrong.length ? wrong.map(ui.attempt).join("") : `<p class="muted">${known ? "No saved mistakes to show." : "Nothing here yet."}</p>`}</section>
      <section><h3>Related concepts</h3><div class="chips">${related.map((r) => `<button type="button" class="concept-chip" data-status="${r.status}" data-act="select-node" data-id="${r.id}">${icon(ST.STATUS[r.status].icon, 14)}<span>${esc(r.label)}</span><small>${ST.STATUS[r.status].label}</small></button>`).join("")}</div></section>
      <section><h3>Learning history</h3>${tries.length ? `<ol class="timeline">${tries.map((a) => `<li class="${a.correct ? "ok" : "no"}"><span>${icon(a.correct ? "check" : "x", 13)}</span><b>${esc(a.when)}</b><small>${a.correct ? "Correct" : "Incorrect"}, ${a.confidence}% confident</small></li>`).join("")}</ol>` : `<p class="muted">${known ? `Last practiced ${esc(c.last.toLowerCase())}. Single attempts aren't part of the sample data.` : "No attempts yet."}</p>`}</section>
      <section><h3>Source documents</h3>${docs.length ? docs.map((d) => `<button type="button" class="ref" data-act="open-doc" data-id="${d.id}" data-section="${d.id === c.docs[0] ? c.section || "" : ""}">${icon("doc", 18)}<span><b>${esc(d.name)}</b><small>${esc(d.size)}</small></span>${icon("right", 16)}</button>`).join("") : `<p class="muted">No document covers this yet. Upload one to get questions about it.</p>`}</section></div>`;
  };

  const select = (id, center = true) => {
    S().node = id;
    const n = $("#node-panel");
    if (!n) return;
    const c = id && find(id);
    if (c && S().filter !== "all" && c.subject !== S().filter)
      setFilter(c.subject);
    n.innerHTML = c ? panel(c) : "";
    n.scrollTop = 0;
    const was = $(".brain").classList.contains("has-panel");
    $(".brain").classList.toggle("has-panel", !!c);
    ST.graph.select(id || null, center && was && !!c && ST.graph.view.k > 1.2);
  };
  const setFilter = (f) => {
    S().filter = f;
    ST.graph.setFilter(f);
    ST.$$(".filters button").forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.id === f),
    );
    caption();
  };
  const caption = () => {
    const s = S().boot.subjects.find((x) => x.id === S().filter),
      shown = S().boot.concepts.filter(
        (c) => S().filter === "all" || c.subject === S().filter,
      ).length;
    $("#brain-count").textContent = s
      ? `${shown} concepts · Authored links`
      : `${shown} core concepts`;
  };

  ST.pages.brain = {
    title: "My Brain",
    crumbs: () => [["My Brain"]],
    render() {
      const b = S().boot,
        withNodes = b.subjects.filter((s) =>
          b.concepts.some((c) => c.subject === s.id),
        );
      return `<div class="brain"><div class="brain-main"><header class="brain-head"><div><h1>My Brain</h1><p id="brain-count"></p></div>
          <div class="filters" role="group" aria-label="Filter by subject">${[{ id: "all", title: "All subjects" }, ...withNodes].map((s) => `<button type="button" data-act="filter" data-id="${s.id}" aria-pressed="${s.id === S().filter}">${esc(s.title)}</button>`).join("")}</div>
          <div class="brain-search">${icon("search", 17)}<label class="sr" for="node-search">Find a concept</label><input id="node-search" type="search" placeholder="Find a concept" autocomplete="off"></div></header>
        <div class="canvas"><div id="graph-host" class="graph-host"></div><p class="no-match" id="no-match" hidden>No concept matches. Try another word or choose All subjects.</p>
          <div class="legend"><div class="legend-status">${["mastered", "improving", "learning", "struggling", "unassessed"].map((s) => `<span data-status="${s}"><i></i>${ST.STATUS[s].label}</span>`).join("")}</div>
            <p><svg width="34" height="26" viewBox="0 0 34 26" aria-hidden="true"><circle cx="19" cy="14" r="11.500" class="lg-shadow"/><circle cx="12" cy="10" r="7" class="lg-disc"/></svg>Disc is accuracy, shadow is confidence. A big shadow means you're surer than you are right.</p></div>
          <div class="zoomer">${ui.iconButton("Zoom in", "plus", "zoom-in")}${ui.iconButton("Zoom out", "minus", "zoom-out")}${ui.iconButton("Fit to screen", "fit", "zoom-fit")}</div></div></div>
        <aside class="node-panel" id="node-panel" aria-label="Concept details"></aside></div>`;
    },
    mount() {
      const s = S(),
        ch = s.changed;
      /* If a status changed since the map was last open, show the old one first, then play the change. */
      const start = s.boot.concepts.map((c) =>
        ch && c.id === ch.id && ch.from !== c.status
          ? { ...c, status: ch.from, blindSpot: false }
          : c,
      );
      if (s.node && s.filter !== "all") s.filter = find(s.node).subject;
      ST.graph = new ST.Graph($("#graph-host"), {
        concepts: start,
        links: s.boot.links,
        filter: s.filter,
        onSelect: (id) => select(id, false),
      });
      if (s.node) select(s.node, false);
      caption();
      if (ch) {
        s.changed = null;
        setTimeout(
          () => {
            if (s.route === "brain") ST.graph.update(find(ch.id));
          },
          ST.calm() ? 0 : 900,
        );
      }
      const input = $("#node-search");
      input.addEventListener("input", () => {
        const hits = ST.graph.setQuery(input.value);
        $("#no-match").hidden = !input.value || hits.length > 0;
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          const h = input.value.trim() && ST.graph.setQuery(input.value)[0];
          if (h) {
            input.value = "";
            ST.graph.setQuery("");
            select(h.id);
          }
        }
      });
    },
    select,
    setFilter,
  };
})();
