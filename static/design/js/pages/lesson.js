/* Page 4: Interactive Lesson with the AI Tutor. */
window.ST = window.ST || {};
ST.pages = ST.pages || {};
(() => {
  const { ui, esc, icon, $ } = ST;
  const S = () => ST.state;
  const lesson = () => S().boot.lessons.find((l) => l.id === S().lesson);
  const rich = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

  /* ---- Layer lab: run and delete containers, watch the image stay ---- */
  const lab = {
    items: [{ n: 1, files: 1 }],
    next: 2,
    note: "One container is running from this image.",
  };
  const labView = () => `<div class="lab-stage">
      <div class="lab-image"><b>nginx image</b><div class="stack"><i>Web server settings</i><i>nginx program</i><i>Base Linux files</i></div><small>${icon("lock", 14)}3 layers, read-only</small></div>
      <div class="lab-containers">${
        lab.items
          .map(
            (
              c,
            ) => `<div class="lab-container"><b>web-${c.n}</b><div class="writable">${c.files ? `${c.files} changed ${c.files === 1 ? "file" : "files"}` : "Writable layer, empty"}</div><div class="borrowed">Borrows the image's 3 layers</div>
        <div class="lab-btns"><button type="button" class="btn small" data-act="lab-write" data-n="${c.n}">Edit a file</button><button type="button" class="btn small danger" data-act="lab-delete" data-n="${c.n}" aria-label="Delete container web-${c.n}">Delete</button></div></div>`,
          )
          .join("") ||
        `<div class="lab-none">No containers. The image is still here.</div>`
      }</div></div>
    <div class="lab-foot"><p aria-live="polite">${esc(lab.note)}</p>${ui.button("Run a container", { act: "lab-run", ico: "play", disabled: lab.items.length >= 3 })}</div>`;
  const labDo = (kind, n) => {
    if (kind === "run") {
      lab.items.push({ n: lab.next, files: 0 });
      lab.note = `web-${lab.next} started from the same image with its own empty writable layer.`;
      lab.next++;
    }
    if (kind === "write") {
      lab.items.find((c) => c.n === n).files++;
      lab.note = `The edit went into web-${n}'s writable layer. The image didn't change.`;
    }
    if (kind === "delete") {
      lab.items = lab.items.filter((c) => c.n !== n);
      lab.note = `web-${n} and its writable layer are gone. The image still has all 3 layers.`;
    }
    $("#lab").innerHTML = labView();
  };

  const outline = () => {
    const done = S().boot.roadmapProgress.cloud;
    return `<nav class="outline" aria-label="Course outline"><h2 class="card-title">Cloud Computing</h2><div class="row"><span>${done} of 3 lessons done</span></div>${ui.progress(Math.round((done / 3) * 100), "Course progress")}
      <ol>${S()
        .boot.lessons.map(
          (l, i) =>
            `<li><button type="button" class="${l.id === S().lesson ? "active" : ""} ${l.passed ? "done" : ""}" data-act="open-lesson" data-id="${l.id}"${l.id === S().lesson ? ' aria-current="page"' : ""}><span class="road-mark">${l.passed ? icon("check", 14) : l.id}</span><span>${esc(l.title)}<small>${l.passed ? "Completed" : i === S().boot.lessons.findIndex((l) => !l.passed) ? "Current" : "Upcoming"}</small></span></button></li>`,
        )
        .join("")}</ol></nav>`;
  };

  const content = () => {
    const l = lesson(),
      all = S().boot.lessons;
    const doc = S().boot.documents.find((d) => d.id === l.source.doc),
      sec = doc.sections.find((s) => s.id === l.source.section);
    const prev = all[l.id - 2],
      next = all[l.id];
    return `<article class="lesson"><header><p class="muted">Lesson ${l.id} of 3, about ${l.minutes} minutes</p><h1>${esc(l.heading || l.title)}</h1></header>
      <section class="objectives"><h2>After this lesson you can</h2><ul>${l.objectives.map((o) => `<li>${icon("target", 17)}${esc(o)}</li>`).join("")}</ul></section>
      ${l.body.map((p) => `<p>${rich(p)}</p>`).join("")}
      ${l.featured ? `<figure class="lab"><figcaption><b>Try it: what survives a delete?</b></figcaption><div id="lab">${labView()}</div></figure>` : ""}
      <aside class="key">${icon("spark", 20)}<div><b>Key concept</b><p>${esc(l.key)}</p></div></aside>
      ${l.code ? `<section class="code"><header><b>${esc(l.code.label)}</b><button type="button" class="btn small" data-act="copy-code">${icon("copy", 15)}<span>Copy</span></button></header><pre tabindex="0"><code id="code-text">${esc(l.code.text).replace(/(#.*)$/gm, '<span class="c">$1</span>')}</code></pre></section>` : ""}
      <section class="practical"><h2>In practice</h2><p>${esc(l.example)}</p></section>
      <section class="source"><h2>Original source</h2><button type="button" class="ref" data-act="open-doc" data-id="${doc.id}" data-section="${sec.id}">${icon("doc", 18)}<span><b>${esc(sec.title)}</b><small>${esc(doc.name)}</small></span>${icon("right", 16)}</button></section>
      <footer>${prev ? `<button type="button" class="btn secondary" data-act="open-lesson" data-id="${prev.id}">${icon("left", 17)}<span>Previous lesson</span></button>` : "<span></span>"}${next ? `<button type="button" class="btn primary" data-act="open-lesson" data-id="${next.id}"><span>Next lesson</span>${icon("right", 17)}</button>` : `<button type="button" class="btn primary" data-act="open-cloud"><span>Finish and go to the library</span></button>`}</footer></article>`;
  };

  /* ---- Tutor ---- */
  const chat = () =>
    (S().chat[S().lesson] ||= {
      log: [],
      busy: false,
      turns: {},
      opened: false,
    });
  const bubble = (m, i) => {
    if (m.error)
      return `<li class="from-tutor">${ui.error("No answer came back", "The connection dropped.", "tutor-retry")}</li>`;
    return `<li class="from-${m.who} ${m.remembered ? "remembered" : ""}">${m.remembered ? `<span class="from-memory">${icon("save", 14)}From your learning memory</span>` : ""}<p>${esc(m.text)}</p></li>`;
  };
  const paintChat = () => {
    const n = $("#chat-log");
    if (!n) return;
    const c = chat();
    n.innerHTML =
      c.log.map(bubble).join("") +
      (c.busy
        ? `<li class="from-tutor typing" aria-label="Tutor is typing"><i></i><i></i><i></i></li>`
        : "");
    n.scrollTop = n.scrollHeight;
  };
  async function open() {
    const c = chat();
    if (c.opened) return paintChat();
    c.opened = true;
    c.busy = true;
    paintChat();
    try {
      (await ST.api.tutorOpening(S().lesson)).forEach((m) =>
        c.log.push({ who: "tutor", ...m }),
      );
    } catch (e) {
      c.log.push({
        who: "tutor",
        text: "Ask me anything about this lesson, or pick a shortcut below.",
      });
    }
    c.busy = false;
    paintChat();
  }
  async function ask(intent, text, silent) {
    const c = chat(),
      id = S().lesson;
    if (c.busy) return;
    if (!silent) c.log.push({ who: "learner", text });
    c.last = [intent, text];
    c.busy = true;
    if (!silent) c.turns[intent] = (c.turns[intent] || 0) + 1;
    paintChat();
    try {
      c.log.push({
        who: "tutor",
        ...(await ST.api.askTutor(id, intent, text, c.turns[intent])),
      });
    } catch (e) {
      c.log.push({ who: "tutor", error: true });
    }
    c.busy = false;
    paintChat();
  }

  ST.pages.lesson = {
    title: "AI Tutor",
    crumbs: () => [
      ["My Subjects", "subjects"],
      ["Cloud Computing", "library"],
      [lesson().heading || lesson().title],
    ],
    render: () => `<div class="lesson-grid">${outline()}${content()}
      <aside class="tutor" aria-label="Personal AI Tutor"><header>${ui.logo(30)}<div><h2 class="card-title">Your AI Tutor</h2><small>Claude · Cognee</small></div></header>
        <ul id="chat-log" class="chat" aria-live="polite"></ul>
        <div class="quick">${[
          ["simple", "Explain simply"],
          ["example", "Give me an example"],
          ["hint", "Give me a hint"],
          ["quiz", "Quiz me"],
        ]
          .map(
            ([k, t]) =>
              `<button type="button" data-act="tutor-quick" data-intent="${k}">${t}</button>`,
          )
          .join("")}</div>
        <form id="ask-form" class="ask"><label class="sr" for="ask">Ask a question</label><input id="ask" name="q" maxlength="600" autocomplete="off" placeholder="Ask a question"><button type="submit" class="send" aria-label="Send question">${icon("send", 18)}</button></form></aside></div>`,
    mount() {
      open();
    },
    ask,
    labDo,
    retry() {
      const c = chat();
      c.log.pop();
      ask(c.last[0], c.last[1], true);
    },
  };
})();
