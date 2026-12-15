/* Page 1: Dashboard, including the challenge card that drives the demo. */
window.ST = window.ST || {};
ST.pages = ST.pages || {};
(() => {
  const { ui, esc, icon, $, sleep } = ST;
  const S = () => ST.state;

  const whyPanel = () => {
    const e = S().boot.evidence,
      open = S().ch.why,
      r = e.kind === "remembered";
    const doc = S().boot.documents.find((d) => d.id === e.source.doc);
    const section = doc.sections.find((s) => s.id === e.source.section);
    return `<section class="why ${open ? "open" : ""} ${r ? "remembered" : ""}">
      <button type="button" class="why-toggle" data-act="toggle-why" aria-expanded="${!!open}" aria-controls="why-body">${icon("save", 18)}<span>Why this question?</span>${r ? `<em>${e.change ? "From a saved mistake" : "Mistake saved"}</em>` : ""}${icon("chevron", 18)}</button>
      <div class="why-body" id="why-body"${open ? "" : " hidden"}>
        <p class="why-lead"><b>${esc(e.lead)}</b> ${esc(e.text)}</p>
        ${e.change ? `<div class="then-now"><div><small>You answered</small><p>${esc(e.chosen)}</p></div><div><small>What's different now</small><p>${esc(e.change)}</p></div></div>` : ""}
        <div class="refs">
          <button type="button" class="ref" data-act="open-attempt" data-id="${e.attempt}">${icon("history", 18)}<span><b>Previous attempt</b><small>${esc(e.attempt)}</small></span>${icon("right", 16)}</button>
          <button type="button" class="ref" data-act="open-doc" data-id="${doc.id}" data-section="${section.id}">${icon("doc", 18)}<span><b>${esc(section.title)}</b><small>${esc(doc.name)}</small></span>${icon("right", 16)}</button>
        </div>
      </div></section>`;
  };

  const memoryBox = (r) => {
    const st = S().ch.memory; // "saving" | "saved"
    const a = r.attempt;
    const rows = [
      ["Attempt", a.id],
      ["Concept", r.concept.name],
      ["Your answer", a.chosen],
      ["Confidence", a.confidence + "%"],
      [
        "Now marked as",
        st !== "saved"
          ? "Awaiting recall"
          : r.concept.blindSpot
            ? "Possible blind spot"
            : ST.STATUS[r.concept.status].label,
      ],
    ];
    return `<div class="memory ${st}" id="memory-box" aria-live="polite">
      <div class="memory-head">${icon("save", 18)}<b>${st === "saved" ? "Saved to learning memory" : st === "failed" ? "Memory confirmation failed" : "Saving to learning memory"}</b></div>
      <dl>${rows.map(([k, v], i) => `<div style="--i:${i}"><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></div>`;
  };

  const resultPanel = (r, q) => {
    const c = r.concept,
      tone = r.correct ? "good" : "bad";
    let actions;
    actions =
      S().ch.memory === "failed"
        ? ui.button("Retry indexing", { act: "retry-write" })
        : S().ch.memory === "saved"
          ? ui.button("Start a fresh session", {
              act: "fresh-session",
              kind: "primary",
              ico: "session",
            }) +
            ui.button("See it in My Brain", {
              act: "see-brain",
              ico: "brain",
            }) +
            ui.button("Review the lesson", { act: "go-lesson", ico: "book" })
          : "";
    return `<div class="diagnosis ${tone}" id="diagnosis" tabindex="-1">
        <div class="diagnosis-text"><h3>${icon(r.correct ? "check" : "alert", 20)}${esc(r.title)}</h3>
          <p>${esc(r.text)}</p><p>${r.slip ? esc(r.slip) + " " : ""}${r.correct ? esc(r.explain) : ""}</p></div>
        ${S().ch.memory === "saved" ? `<div class="diagnosis-data"><b>${esc(c.name)}</b>${ui.status(c.status, c.blindSpot ? "Possible blind spot" : "")}${ui.shadowBar(c.accuracy, c.confidence)}</div>` : ""}
      </div>${memoryBox(r)}
      <div class="actions">${actions}</div>`;
  };

  const challengeCard = () => {
    const { ch, boot } = S(),
      q = boot.challenge;
    if (ch.status === "loading")
      return `<div class="challenge-in"><h2 class="card-title">Today's personalized challenge</h2><p class="muted">Choosing a question from your learning history.</p>${ui.skeleton(5)}</div>`;
    const r = boot.result,
      busy = ch.status === "submitting";
    return `<div class="challenge-in">
      <div class="challenge-head"><h2 class="card-title">Today's personalized challenge</h2><span class="time">${icon("clock", 16)}About ${q.minutes} minutes</span></div>
      <p class="topic"><b>${esc(q.topic)}</b><span>${esc(q.subject)}</span>${q.followUp ? `<em>${icon("save", 14)}New question, chosen from a mistake you made</em>` : ""}</p>
      <form id="challenge-form">
        <h3 class="question">${esc(q.question)}</h3>
        ${ui.options(q.options, { name: "answer", chosen: r ? r.chosen : ch.chosen, result: r, disabled: busy })}
        ${ch.needsAnswer ? `<p class="field-error" role="alert">${icon("alert", 16)}Choose an answer first.</p>` : ""}
        ${
          r
            ? ""
            : `<div class="answer-row">${ui.confidence(ch.confidence, "confidence", busy)}
          <button class="btn primary big" type="submit"${busy ? " disabled" : ""}>${busy ? `<i class="spin"></i><span>Checking</span>` : "<span>Submit answer</span>"}</button></div>`
        }
        ${ch.status === "error" ? ui.error("Your answer wasn't sent", "The connection dropped. Your choice and confidence are still here.", "submit-again") : ""}
      </form>
      ${r ? resultPanel(r, q) : ""}${whyPanel()}</div>`;
  };

  const agentPanel = () => {
    const { boot, agentAt } = S();
    return `<div class="panel-head"><h2 class="card-title">AI agent activity</h2>${ui.sample(boot.mode)}</div>
      <ol class="agent">${boot.agent
        .map((s, i) => {
          const state =
            i < agentAt.done
              ? "done"
              : i === agentAt.running
                ? "running"
                : "waiting";
          const detail =
            i === boot.agent.length - 1 && state === "done" && boot.result
              ? `Saved: ${boot.result.concept.name}, ${boot.result.correct ? "correct" : "incorrect"}`
              : s.detail;
          return ui.agentStep({ ...s, detail }, state);
        })
        .join("")}</ol>`;
  };

  const statStrip = () => {
    const s = S().boot.stats;
    const item = (v, k, act, extra = "") =>
      `<button type="button" data-act="${act}"><b>${v}</b><span>${k}</span>${extra}</button>`;
    return (
      item(s.learned, "concepts assessed", "go-subjects") +
      item(
        s.mastery + "%",
        "overall mastery",
        "see-brain",
        `<i class="meter"><i style="width:${s.mastery}%"></i></i>`,
      ) +
      item(
        s.streak + (s.streak === 1 ? " day" : " days"),
        "learning streak",
        "open-streak",
        `<i class="week">${S()
          .boot.week.filter((d) => d.done)
          .map(() => "<i></i>")
          .join("")}</i>`,
      ) +
      item(
        s.review,
        s.review === 1 ? "concept needs review" : "concepts need review",
        "open-review",
      )
    );
  };

  const refresh = {
    challenge: () => {
      const n = $("#challenge");
      if (n) n.innerHTML = challengeCard();
      ST.guide();
    },
    agent: () => {
      const n = $("#agent");
      if (n) n.innerHTML = agentPanel();
    },
    stats: () => {
      const n = $("#stats");
      if (n) n.innerHTML = statStrip();
    },
  };

  async function flyToGraph(status) {
    const from = $("#memory-box"),
      g = ST.graph;
    if (!from || !g || ST.calm()) return;
    const a = from.getBoundingClientRect(),
      b = g.screenPos(S().boot.challenge.concept);
    const dot = document.createElement("div");
    dot.className = "flying";
    dot.dataset.status = status;
    document.body.append(dot);
    const x0 = a.right - 60,
      y0 = a.top + 22,
      mx = (x0 + b.x) / 2,
      my = Math.min(y0, b.y) - 70;
    const frames = Array.from({ length: 25 }, (_, i) => {
      const t = i / 24,
        u = 1 - t;
      return {
        transform: `translate(${u * u * x0 + 2 * u * t * mx + t * t * b.x}px,${u * u * y0 + 2 * u * t * my + t * t * b.y}px) scale(${1.1 - t * 0.35})`,
      };
    });
    await dot
      .animate(frames, { duration: 850, easing: "cubic-bezier(.45,0,.3,1)" })
      .finished.catch(() => {});
    dot.remove();
  }

  async function submit() {
    const s = S(),
      { ch } = s,
      q = s.boot.challenge;
    if (!q || s.boot.result || ch.status === "submitting") return;
    if (!ch.chosen) {
      ch.needsAnswer = true;
      refresh.challenge();
      return;
    }
    ch.status = "submitting";
    ch.needsAnswer = false;
    refresh.challenge();
    let r;
    try {
      r = await ST.api.submitAnswer(q.id, ch.chosen, ch.confidence);
    } catch (e) {
      ch.status = "error";
      refresh.challenge();
      return;
    }
    ch.status = "done";
    ch.memory = "saving";
    ch.why = false;
    s.boot.result = r;
    s.chat = {};
    refresh.challenge();
    $("#diagnosis")?.focus({ preventScroll: true });
    await finish(false);
  }
  /* Memory that learns: after a belief-changing answer, cognee.improve reviews the graph. */
  async function showRefinement(id) {
    const s = S(),
      t0 = performance.now(),
      step = { title: "cognee.improve · refining graph", detail: "Reviewing conflicting facts" };
    let ref;
    try {
      const first = await ST.api.attempt(id);
      if (!first.refined) {
        await ST.sleep(2500);
        if (!(await ST.api.attempt(id)).refined) return;
      }
      s.boot.agent.push(step);
      s.agentAt = { done: s.boot.agent.length - 1, running: s.boot.agent.length - 1 };
      refresh.agent();
      ref = await ST.api.refinement(id);
    } catch {
      ref = { status: "failed" };
    }
    if (!ref) return;
    const at = ref.at ? new Date(ref.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    const ok = ["completed", "skipped"].includes(ref.status);
    step.title = ok ? "cognee.improve · graph refined" : "cognee.improve · refinement unavailable";
    step.detail = ok ? `Graph refined ${at}` : "Grading and memory are unaffected";
    step.ms = performance.now() - t0;
    s.agentAt = { done: s.boot.agent.length, running: -1 };
    if (S().route === "dashboard") refresh.agent();
  }

  async function finish(retry) {
    const s = S(),
      { ch, boot } = s,
      r = boot.result;
    const before = r.concept.status,
      start = performance.now();
    ch.memory = "saving";
    refresh.challenge();
    s.agentAt = { done: boot.agent.length - 1, running: boot.agent.length - 1 };
    refresh.agent();
    try {
      await ST.api.confirm(boot, retry);
    } catch {
      ch.memory = "failed";
      s.agentAt.running = -1;
      boot.agent.at(-1).detail = "Confirmation failed";
      refresh.challenge();
      refresh.agent();
      return;
    }
    ch.memory = "saved";
    boot.agent.at(-1).ms = performance.now() - start;
    s.agentAt = { done: boot.agent.length, running: -1 };
    refresh.agent();
    showRefinement(r.id);
    refresh.challenge();
    if (s.route !== "dashboard") {
      ST.go(s.route);
      return;
    }
    await flyToGraph(r.concept.status);
    s.changed = { id: r.concept.id, from: before };
    if (ST.graph && s.route === "dashboard")
      ST.graph.update(s.boot.concepts.find((c) => c.id === r.concept.id));
    refresh.stats();
    await sleep(ST.calm() ? 0 : 900);
    const next = $("#challenge .actions");
    if (next && next.getBoundingClientRect().bottom > innerHeight - 16)
      scrollBy({
        top: next.getBoundingClientRect().bottom - innerHeight + 24,
        behavior: ST.calm() ? "auto" : "smooth",
      });
  }

  /* Impact: confident errors a plain quiz score would hide, from stored attempts. */
  async function paintImpact() {
    const box = $("#impact");
    if (!box) return;
    let m;
    try {
      m = await ST.api.impact();
    } catch {
      box.querySelector("p").textContent = "Impact numbers unavailable right now.";
      return;
    }
    if (!$("#impact")) return;
    const head = '<div class="panel-head"><h2 class="card-title">What a plain score hides</h2></div>';
    if (!m.attempts) {
      box.innerHTML = head + '<p class="muted small">Answer a question to see what a plain score would miss.</p>';
      return;
    }
    box.innerHTML = `${head}
      <dl class="impact-grid"><div><dt>Plain quiz score</dt><dd>${m.score}%</dd></div><div class="hl"><dt>Confident errors it hides</dt><dd>${m.confident_errors}</dd></div>
      <div><dt>Fixed after review</dt><dd>${m.fixed} of ${m.confident_errors}</dd></div><div><dt>Attempts to fix</dt><dd>${m.attempts_to_fix ?? "–"}</dd></div></dl>
      <p class="small">${m.confident_errors ? `${m.confident_share}% of your wrong answers were given at 80% confidence or more. A score alone treats them like guesses; Shadow Tutor remembers them and comes back to them.` : "No confident errors so far."} Confidence runs ${Math.abs(m.gap)} points ${m.gap >= 0 ? "above" : "below"} accuracy.</p>
      <p class="muted small">From ${m.attempts} graded ${m.attempts === 1 ? "attempt" : "attempts"} stored for Alex.</p>`;
  }

  ST.pages.dashboard = {
    title: "Dashboard",
    crumbs: () => [["Dashboard"]],
    render() {
      const b = S().boot;
      return `<div class="page dash">
        <header class="greet"><div><h1>Welcome back, ${esc(b.learner.name)}!</h1><p>I've prepared something for you based on your learning history.</p></div>
          ${b.remembered ? `<span class="session-tag">${icon("session", 16)}Recalled from memory</span>` : ""}</header>
        <section class="stats" id="stats" aria-label="Learning overview">${statStrip()}</section>
        <div class="dash-grid">
          <section class="challenge" id="challenge" aria-label="Today's personalized challenge">${challengeCard()}</section>
          <div class="dash-side">
            <section class="card mini-brain"><div class="panel-head"><h2 class="card-title">My Brain</h2><button type="button" class="link" data-act="see-brain">Open full map</button></div><div class="mini-host" id="mini-graph"></div></section>
            <section class="card impact" id="impact" aria-live="polite"><div class="panel-head"><h2 class="card-title">What a plain score hides</h2></div><p class="muted small">Counting your stored attempts…</p></section>
            <section class="card" id="agent">${agentPanel()}</section>
          </div>
        </div>
        <section class="continue"><div class="panel-head"><h2 class="section-title">Continue learning</h2><button type="button" class="link" data-act="go-subjects">All subjects</button></div>
          <div class="subject-grid compact">${b.subjects
            .slice(0, 4)
            .map((s) => ui.subjectCard(s, true))
            .join("")}</div></section></div>`;
    },
    mount() {
      const s = S();
      paintImpact();
      ST.graph = new ST.Graph($("#mini-graph"), {
        concepts: s.boot.concepts,
        links: s.boot.links,
        mini: true,
        labels: null,
        onSelect: (id) => {
          s.node = id;
          ST.go("brain");
        },
      });
      if (s.ch.status === "loading") {
        s.ch.status = "question";
        s.agentAt = { done: s.boot.agent.length - 1, running: -1 };
        refresh.challenge();
        refresh.agent();
      }
    },
    finish,
    refresh,
    submit,
  };
})();
