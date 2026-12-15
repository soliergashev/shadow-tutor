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
        "Upload or paste a short text note to index it in Cognee.",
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
            `<li><button type="button" class="doc" data-act="open-doc" data-id="${d.id}"><span class="doc-icon">${icon("doc", 20)}</span><span class="doc-text"><b>${esc(d.name)}</b><small>${esc(d.size)}</small></span><span class="doc-state">${icon(d.state === "ready" ? "check" : d.state === "failed" ? "alert" : "clock", 14)}${esc(d.state)}</span></button></li>`,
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
        "This subject has a document library. Assessed lessons are available in Cloud Computing.",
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
        "Use this subject to store study materials. Cloud Computing has interactive lessons.",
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
      <div class="lib-actions">${ui.button("Upload materials", { act: "pick-file", kind: "primary", ico: "upload" })}${ui.button("Paste text", { act: "paste-text", ico: "paste" })}</div>`;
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
      if (!/\.(md|txt)$/i.test(name))
        throw Error("Use a UTF-8 .md or .txt file.");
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
            <div class="drop" id="drop"><input type="file" id="file" multiple accept=".md,.txt" class="sr" tabindex="-1" aria-label="Upload materials">${icon("upload", 22)}<p><b>Drop files here</b> or <button type="button" class="link" data-act="pick-file">choose from your computer</button></p><small>UTF-8 .md or .txt · 1,500 characters max. Synthetic notes only. Claude and Cognee process uploaded text.</small>
              <button type="button" class="link" data-act="sample-upload">Use a sample file</button></div>
            <div id="doc-list">${docList()}</div></section>
          <section><h2 class="section-title">Course concepts</h2><div id="concept-list">${conceptList()}</div></section></div>
          <section class="card road-card"><div class="panel-head"><h2 class="card-title">Learning roadmap</h2>${ui.sample("Course outline")}</div>${roadmap()}</section></div></div>`;
    },
    mount() {
      watch();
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
    async openDoc(id, section) {
      const d = S().boot.documents.find((x) => x.id === id);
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
})();
