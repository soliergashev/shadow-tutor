/* Page: Lessons. Every lesson in one place, grouped by subject. */
window.ST = window.ST || {};
ST.pages = ST.pages || {};
(() => {
  const { ui, esc, icon, $ } = ST;
  const S = () => ST.state;
  let generated = null,
    error = "";

  const status = (l) =>
    !l.answer
      ? ["now", "Not answered"]
      : l.correct
        ? ["done", "Correct · " + l.answer.confidence + "% confident"]
        : [
            "next",
            (l.answer.confidence >= 80 ? "Possible blind spot" : "Wrong") +
              " · " +
              l.answer.confidence +
              "% confident",
          ];

  const row = (st, mark, title, sub, act, id) =>
    `<li class="${st}"><button type="button" data-act="${act}" data-id="${esc(id)}"><span class="road-mark">${mark}</span><span class="road-text"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${icon("right", 16)}</button></li>`;

  const cloud = () => {
    const list = S().boot.lessons || [];
    const now = list.findIndex((l) => !l.passed);
    return list
      .map((l, i) =>
        row(
          l.passed ? "done" : i === now ? "now" : "next",
          l.passed ? icon("check", 15) : i + 1,
          l.title,
          (l.passed ? "Completed" : i === now ? "Current lesson" : "Upcoming") +
            (l.minutes ? ", " + l.minutes + " min" : ""),
          "open-lesson",
          l.id,
        ),
      )
      .join("");
  };

  const body = () => {
    if (error)
      return ui.error("Lessons unavailable", error, "reload-all-lessons");
    if (generated === null) return '<p class="muted">Loading lessons…</p>';
    const groups = S()
      .boot.subjects.map((s) => {
        const items =
          s.id === "cloud"
            ? cloud()
            : generated
                .filter((l) => l.subject === s.id)
                .map((l, i, a) => {
                  const [st, word] = status(l);
                  return row(
                    st,
                    l.answer ? icon(l.correct ? "check" : "x", 15) : a.length - i,
                    l.title,
                    word + " · " + l.source,
                    "open-any-lesson",
                    l.id,
                  );
                })
                .join("");
        if (!items) return "";
        return `<section class="card road-card"><div class="panel-head"><h2 class="card-title">${esc(s.title)}</h2>${s.id === "cloud" ? ui.sample("Course outline") : `<button type="button" class="link" data-act="open-subject" data-id="${esc(s.id)}">Open subject →</button>`}</div><ol class="roadmap">${items}</ol></section>`;
      })
      .join("");
    return (
      groups ||
      ui.empty(
        "list",
        "No lessons yet",
        "Create a subject, upload a text PDF, then generate a lesson and quiz from it.",
        ui.button("Go to My Subjects", { act: "go-subjects", kind: "primary" }),
      )
    );
  };

  async function load() {
    try {
      generated = await ST.api.allLessons();
      error = "";
    } catch (e) {
      error = e.message;
    }
    const box = S().route === "lessons" && $("#all-lessons");
    if (box) box.innerHTML = body();
  }

  ST.pages.lessons = {
    title: "Lessons",
    crumbs: () => [["Lessons"]],
    render() {
      return `<div class="page"><header class="page-head"><div><h1>Lessons</h1><p>Every lesson you have, including the ones generated from your PDFs. Open one to review it or take its quiz.</p></div></header><div id="all-lessons" class="lesson-groups">${body()}</div></div>`;
    },
    mount: load,
    reload: load,
    open(id) {
      const l = (generated || []).find((x) => x.id === id);
      const d = l && S().boot.documents.find((x) => x.id === l.document);
      if (l && d) ST.pages.library.showLesson(d, l);
      else ui.toast("Lesson unavailable. Reload the page.", "bad");
    },
  };
})();
