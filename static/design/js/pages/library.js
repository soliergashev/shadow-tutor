/* Page 3: Subject Library. */
window.ST = window.ST || {};
ST.pages = ST.pages || {};
(() => {
  const { ui, esc, icon, $, sleep } = ST;
  const S = () => ST.state;
  const subject = () =>
    S().boot.subjects.find((s) => s.id === S().subject) || S().boot.subjects[0];
  const uploads = () => S().uploads.filter((u) => u.subject === subject().id);
  const docList = () => {
    const docs = S().boot.documents.filter((d) => d.subject === subject().id);
    const ups = uploads();
    if (!docs.length && !ups.length)
      return ui.empty(
        "doc",
        "No materials yet",
        "Upload a text PDF to generate a lesson and quiz, or paste a short note.",
        ui.button("Add a sample file", { act: "sample-upload", ico: "plus" }),
      );
    return `<ul class="docs">${ups
      .map((u) =>
        u.error
          ? `<li class="doc failed"><span class="doc-icon">${icon("alert", 20)}</span><div><b>${esc(u.name)}</b><small>${esc(u.error)}</small></div><button type="button" class="btn secondary" data-act="dismiss-upload" data-id="${u.id}"><span>Remove</span></button></li>`
          : `<li class="doc busy"><span class="doc-icon"><i class="spin"></i></span><div><b>${esc(u.name)}</b><small>Uploading to library</small></div></li>`,
      )
      .join("")}
      ${docs
        .slice()
        .sort((a, b) => !!b.uploaded - !!a.uploaded)
        .map(
          (d) =>
            `<li><button type="button" class="doc" data-act="open-doc" data-id="${d.id}"><span class="doc-icon">${icon("doc", 20)}</span><span class="doc-text"><b>${esc(d.name)}</b><small>${esc(d.size)}</small></span><span class="doc-state">${icon(d.state === "ready" ? "check" : d.state === "failed" ? "alert" : "clock", 14)}${esc(d.state)}${d.pdf && d.state === "ready" ? "<small>Lesson &amp; quiz →</small>" : ""}</span></button></li>`,
        )
        .join("")}</ul>`;
  };

  const conceptList = () => {
    const s = subject();
    const known = S().boot.concepts.filter(
      (c) => c.subject === s.id && !c.warmup,
    );

    if (!known.length)
      return ui.empty(
        "brain",
        "No concepts yet",
        "Open a ready PDF to study it. PDF quizzes are separate from the Docker graph.",
      );
    return `<div class="chips">${known.map((c) => `<button type="button" class="concept-chip" data-act="open-node" data-id="${c.id}" data-status="${c.status}">${icon(ST.STATUS[c.status].icon, 14)}<span>${esc(c.name)}</span><small>${ST.STATUS[c.status].label}</small></button>`).join("")}
      </div>${known.length && s.total > known.length ? `<p class="muted small">Showing the ${known.length} core concepts of ${s.total}.</p>` : ""}`;
  };

  const roadmap = () => {
    const s = subject(),
      list = S().boot.roadmaps[s.id];
    if (!list)
      return ui.empty(
        "list",
        "Your roadmap starts here",
        "Upload a text PDF, then open it to generate a lesson and quiz.",
      );

    return `<ol class="roadmap">${list
      .map((x, i) => {
        const l = s.id === "cloud" ? S().boot.lessons[i] : null,
          title = l ? l.title : x;
        const st = l?.passed
            ? "done"
            : i === S().boot.lessons.findIndex((l) => !l.passed)
              ? "now"
              : "next",
          word = { done: "Completed", now: "Current lesson", next: "Upcoming" }[
            st
          ];
        const inner = `<span class="road-mark">${st === "done" ? icon("check", 15) : i + 1}</span><span class="road-text"><b>${esc(title)}</b><small>${word}${l ? `, ${l.minutes} min` : ""}</small></span>`;
        return `<li class="${st}">${l ? `<button type="button" data-act="open-lesson" data-id="${l.id}">${inner}${icon("right", 16)}</button>` : `<div>${inner}</div>`}</li>`;
      })
      .join("")}</ol>`;
  };

  const verdict = (correct, confidence, solution, feedback, note) =>
    `<h3>${correct ? "Correct!" : confidence >= 80 ? "Possible blind spot" : "Review this answer"}</h3>
    <p><b>${esc(solution)}</b> · ${esc(feedback)}</p><small>${esc(note)}</small>`;

  // Generated PDF lessons for custom subjects. Cloud Computing keeps its authored roadmap.
  let lessons = null,
    lessonsFor = null,
    lessonsError = "";
  const lessonStatus = (l) => [
    l.status === "done" ? "done" : l.status === "new" ? "next" : "now",
    ST.LESSON[l.status].label +
      (l.score ? ` · ${l.score.correct} of ${l.score.total} correct` : ""),
  ];
  const lessonList = () => {
    if (lessonsError)
      return ui.error("Lessons unavailable", lessonsError, "reload-lessons");
    if (lessons === null || lessonsFor !== subject().id)
      return '<p class="muted small">Loading lessons…</p>';
    if (!lessons.length) {
      const ready = S().boot.documents.find(
        (d) => d.subject === subject().id && d.pdf && d.state === "ready",
      );
      return ui.empty(
        "list",
        "No lessons yet",
        ready
          ? "Open a ready PDF and choose Generate lesson & quiz. Every lesson you generate is kept here."
          : "Upload a text PDF. When it is ready, generate a lesson and quiz from it.",
        ready
          ? ui.button("Generate from " + ready.name, {
              act: "open-doc",
              kind: "primary",
              data: 'data-id="' + esc(ready.id) + '"',
            })
          : "",
      );
    }
    return `<ol class="roadmap">${lessons
      .map((l, i) => {
        const [st, word] = lessonStatus(l);
        const mark = l.status === "done" ? icon("check", 15) : i + 1;
        return `<li class="${st}"><button type="button" data-act="open-pdf-lesson" data-id="${esc(l.id)}"><span class="road-mark">${mark}</span><span class="road-text"><b>${esc(l.title)}</b><small>${esc(word)} · ${esc(l.sourceName)}</small></span>${icon("right", 16)}</button></li>`;
      })
      .join("")}</ol>`;
  };
  async function loadLessons() {
    const id = subject().id;
    if (id === "cloud") return ST.pages.lessons?.reload();
    try {
      const list = await ST.api.lessons(id);
      if (subject().id !== id) return;
      lessons = list;
      lessonsFor = id;
      lessonsError = "";
    } catch (e) {
      lessonsError = e.message;
    }
    ST.pages.lessons?.reload();
    const box = S().route === "library" && $("#lesson-list");
    if (box) box.innerHTML = lessonList();
    const count = S().route === "library" && $("#lesson-count");
    if (count && lessonsFor === id) count.textContent = lessons.length ? lessons.length + " generated" : "";
  }

  const refresh = () => {
    if (S().route !== "library") return;
    $("#doc-list").innerHTML = docList();
    $("#concept-list").innerHTML = conceptList();
    $("#lib-head").innerHTML = head();
  };

  const head = () => {
    const s = subject();
    return `<img src="/static/design/assets/subject-${s.art}.svg" alt="" width="220" height="132"><div class="lib-title"><h1>${esc(s.title)}</h1><p>${esc(s.description)}</p>
      <div class="lib-progress">${ui.progress(s.progress, "Subject progress")}<span>${s.total ? `<b>${s.progress}%</b> mastered, ${s.mastered} of ${s.total} concepts` : "No concepts yet"}</span></div></div>
      <div class="lib-actions">${ui.button("Upload materials", { act: "pick-file", kind: "primary", ico: "upload" })}${ui.button("Paste text", { act: "paste-text", ico: "paste" })}${s.id === "cloud" ? "" : ui.button("Delete subject", { act: "delete-subject", kind: "secondary danger", ico: "x", data: `data-id="${esc(s.id)}"` })}</div>`;
  };

  async function upload(name, size, file) {
    const u = {
      id: "u" + Math.random().toString(36).slice(2),
      subject: subject().id,
      name,
      stage: 0,
    };
    S().uploads.unshift(u);
    refresh();
    try {
      if (!/\.(md|txt|pdf)$/i.test(name))
        throw Error("Choose a PDF, .md or .txt file.");
      await ST.api.addMaterial({ subject: u.subject, name }, file);
      S().uploads = S().uploads.filter((x) => x !== u);
      await ST.api.library(S().boot);
      refresh();
      watch();
    } catch (e) {
      u.error = e.message;
      refresh();
    }
  }
  let timer;
  function watch() {
    clearTimeout(timer);
    if (S().boot.documents.some((d) => d.state === "pending")) {
      timer = setTimeout(async () => {
        try {
          await ST.api.library(S().boot);
          refresh();
          watch();
        } catch {
          ui.toast("Reload to check indexing.", "bad");
        }
      }, 2000);
    }
  }

  ST.pages.library = {
    title: "Subject Library",
    crumbs: () => [["My Subjects", "subjects"], [subject().title]],
    render() {
      return `<div class="page"><section class="lib-head" id="lib-head">${head()}</section>
        <div class="lib-grid"><div class="lib-main">
          <section><h2 class="section-title">Materials</h2>
            <div class="drop" id="drop"><input type="file" id="file" multiple accept=".pdf,.md,.txt" class="sr" tabindex="-1" aria-label="Upload materials">${icon("upload", 22)}<p><b>Drop files here</b> or <button type="button" class="link" data-act="pick-file">choose from your computer</button></p><small>Text PDF · 5 MB, 20 pages, 12,000 characters max. UTF-8 .md or .txt · 1,500 characters max. Synthetic notes only. Claude and Cognee process uploaded text.</small>
              <button type="button" class="link" data-act="sample-upload">Use a sample file</button></div>
            <div id="doc-list">${docList()}</div></section>
          <section><h2 class="section-title">Course concepts</h2><div id="concept-list">${conceptList()}</div></section></div>
          ${
            subject().id === "cloud"
              ? `<section class="card road-card"><div class="panel-head"><h2 class="card-title">Learning roadmap</h2>${ui.sample("Course outline")}</div>${roadmap()}</section>`
              : `<section class="card road-card"><div class="panel-head"><h2 class="card-title">Lessons</h2><span class="muted small" id="lesson-count"></span></div><div id="lesson-list">${lessonList()}</div></section>`
          }</div></div>`;
    },
    mount() {
      watch();
      loadLessons();
      const d = $("#drop");
      ["dragenter", "dragover"].forEach((t) =>
        d.addEventListener(t, (e) => {
          e.preventDefault();
          d.classList.add("over");
        }),
      );
      ["dragleave", "drop"].forEach((t) =>
        d.addEventListener(t, (e) => {
          e.preventDefault();
          d.classList.remove("over");
        }),
      );
      d.addEventListener("drop", (e) => this.files(e.dataTransfer.files));
      $("#file").addEventListener("change", (e) => {
        this.files(e.target.files);
        e.target.value = "";
      });
    },
    files(list) {
      [...list].forEach((f) =>
        upload(f.name, Math.max(1, Math.round(f.size / 1024)) + " KB", f),
      );
    },
    sample() {
      const text =
        "Docker networking connects containers over a shared network.";
      upload("Docker networking.md", "", new File([text], "notes.md"));
    },
    paste() {
      ui.dialog({
        title: "Paste text",
        sub: "It's added to " + subject().title + " as a note.",
        body: `<form id="paste-form" class="form" novalidate><label for="paste-title">Title</label><input id="paste-title" name="title" maxlength="48" autocomplete="off" placeholder="For example, Lecture 4 notes"><label for="paste-body">Text</label><textarea id="paste-body" maxlength="1500" name="text" rows="7"></textarea><p class="field-error" id="paste-error" role="alert" hidden></p></form>`,
        foot:
          ui.button("Cancel", { act: "close-dialog" }) +
          `<button class="btn primary" type="submit" form="paste-form"><span>Add note</span></button>`,
      });
    },
    upload,
    loadLessons,
    async pdf(d) {
      const dlg = ui.dialog({
        kind: "drawer",
        title: d.name,
        sub: "PDF · " + d.state,
        body: `<div class="file-text">${esc(d.raw)}</div>`,
        foot: `<button class="btn secondary" id="download">Download original</button>
        <button class="btn primary" id="study">${d.state === "failed" ? "Retry indexing" : d.state === "ready" ? "Generate lesson & quiz" : "Check status"}</button>`,
      });
      $("#download", dlg).onclick = async () => {
        try {
          await ST.api.download(d);
        } catch {
          ui.toast("Download unavailable", "bad");
        }
      };
      $("#study", dlg).onclick = async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          if (d.state !== "ready") {
            if (d.state === "failed") await ST.api.pdf(d, "/retry", {});
            await ST.api.library(S().boot);
            refresh();
            watch();
            if (dlg.open)
              this.pdf(S().boot.documents.find((x) => x.id === d.id));
            return;
          }
          btn.textContent = "Recalling PDF and teaching with Claude…";
          const l = await ST.api.pdf(d, "/lesson", {});
          if (!dlg.open) return;
          await ST.learn.load();
          ST.learn.open(l.id);
          return;
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Try again";
          ui.toast(err.message, "bad");
        }
      };
    },
    showLesson(d, l) {
      const answered = !!l.answer,
        right = answered ? l.choices.indexOf(l.solution) : -1;
      const view = ui.dialog({
            kind: "drawer",
            title: l.title,
            sub: "Claude · " + d.name,
            body: `
            <p>${esc(l.explanation)}</p>
            <section class="doc-section"><h3>Example</h3><p>${esc(l.example)}</p></section>
            <details><summary>Source from Cognee</summary><p>${esc(l.quote)}</p></details>
            <form id="pdf-quiz" class="form"><h3 class="question">${esc(l.question)}</h3>
            ${ui.options(
              l.choices.map((text, i) => ({ id: String(i), text })),
              answered
                ? {
                    name: "pdf-option",
                    result: {
                      answer: String(right),
                      chosen: String(l.answer.option),
                      correct: l.correct,
                    },
                  }
                : { name: "pdf-option" },
            )}
            ${ui.confidence(answered ? l.answer.confidence : 50, "pdf-confidence", answered)}
            ${answered ? "" : '<button type="submit" class="btn primary">Check answer</button>'}</form>
            <div id="pdf-feedback" aria-live="polite">${answered ? verdict(l.correct, l.answer.confidence, l.solution, l.feedback, l.memory === "searchable" ? "Saved to Cognee · " + l.attempt : "Memory " + (l.memory || "pending")) : ""}</div>`,
            foot: '<button class="btn secondary" id="pdf-return">Back to PDF</button>',
          });
          $("#pdf-return", view).onclick = () => this.pdf(d);
          if (answered) return;
          $("#pdf-quiz", view).onsubmit = async (ev) => {
            ev.preventDefault();
            const form = ev.target,
              feedback = $("#pdf-feedback", view);
            const pick = $("input:checked", form);
            if (!pick) {
              feedback.textContent = "Choose an answer first.";
              return;
            }
            const answer = {
              option: +pick.value,
              confidence: +$("#pdf-confidence", form).value,
            };
            const submit = $("button", form);
            submit.disabled = true;
            try {
              const result = await ST.api.pdf(
                d,
                "/lesson/" + l.id + "/answer",
                answer,
              );
              form
                .querySelectorAll("input")
                .forEach((el) => (el.disabled = true));
              submit.hidden = true;
              feedback.innerHTML = verdict(result.correct, answer.confidence, result.solution, result.feedback, "Confirming memory…");
              loadLessons();
              feedback.scrollIntoView({ block: "nearest" });
              const status = $("small", feedback);
              for (let i = 0; i < 110 && view.open; i++) {
                const a = await ST.api.attempt(result.id);
                if (a.state === "searchable") {
                  status.textContent = "Saved to Cognee · " + result.id;
                  loadLessons();
                  return;
                }
                if (a.state === "failed") break;
                await ST.sleep(1000);
              }
              status.textContent = "Graded · Memory confirmation unavailable";
            } catch (err) {
              if (submit.hidden)
                $("small", feedback).textContent =
                  "Memory confirmation unavailable";
              else {
                feedback.textContent = err.message;
                submit.disabled = false;
              }
            }
          };
    },
    openLesson(id) {
      ST.learn.open(id);
    },
    async openDoc(id, section) {
      const d = S().boot.documents.find((x) => x.id === id);
      if (d.pdf) return this.pdf(d);
      if (!section) {
        ui.dialog({
          kind: "drawer",
          title: d.name,
          sub: d.size + " · " + d.state,
          body: '<div class="file-text">' + esc(d.raw) + "</div>",
          foot:
            d.state === "failed"
              ? ui.button("Retry indexing", {
                  act: "retry-doc",
                  data: 'data-id="' + d.id + '"',
                })
              : "",
        });
        return;
      }
      const body = d.sections
        ? d.sections
            .map(
              (s) =>
                `<section class="doc-section ${s.id === section ? "marked" : ""}" id="sec-${s.id}">${s.id === section ? `<span class="cited">${icon("link", 14)}Used for your question</span>` : ""}<h3>${esc(s.title)}</h3><p>${esc(s.text)}</p>${s.key ? `<p class="${s.id === section ? "hl" : ""}">${s.id === section ? `<mark>${esc(s.key)}</mark>` : esc(s.key)}</p>` : ""}</section>`,
            )
            .join("")
        : "";
      ui.dialog({ kind: "drawer", title: d.name, sub: d.size, body });
      if (section)
        requestAnimationFrame(() =>
          $("#sec-" + section)?.scrollIntoView({ block: "center" }),
        );
    },
  };

  /* Delete a subject: forget it in Cognee, then remove its lessons, answers and files. */
  ST.pageActions = Object.assign(ST.pageActions || {}, {
    "delete-subject": (e) => {
      const s = S().boot.subjects.find((x) => x.id === e.dataset.id);
      if (!s) return;
      ui.dialog({
        title: "Delete " + s.title + "?",
        sub: "This can't be undone.",
        body: `<p>Shadow Tutor will forget this subject in Cognee and remove its files, lessons, quiz answers and preferences.</p>`,
        foot:
          ui.button("Cancel", { act: "close-dialog" }) +
          ui.button("Delete subject", { act: "confirm-delete-subject", kind: "primary danger", ico: "x", data: `data-id="${esc(s.id)}"` }),
      });
    },
    "confirm-delete-subject": async (e) => {
      const id = e.dataset.id,
        s = S().boot.subjects.find((x) => x.id === id);
      e.disabled = true;
      e.innerHTML = '<i class="spin"></i><span>Forgetting in Cognee…</span>';
      try {
        await ST.api.deleteSubject(id);
        ui.close();
        await ST.api.library(S().boot);
        await ST.learn?.load?.();
        if (S().subject === id) S().subject = "cloud";
        ui.toast((s ? s.title : "Subject") + " deleted and forgotten");
        ST.go("subjects");
      } catch (err) {
        e.disabled = false;
        e.textContent = "Delete subject";
        ui.toast(err.message, "bad");
      }
    },
  });
})();
