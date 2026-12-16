/* App shell: state, routing, global actions, the demo guide and startup. */
(() => {
  const { ui, esc, icon, $, $$, sleep } = ST;
  const ROUTES = ["dashboard", "subjects", "library", "lessons", "study", "quiz", "lesson", "brain"];

  const freshChallenge = () => ({
    status: "loading",
    chosen: null,
    confidence: 50,
    why: false,
    memory: "saved",
  });
  const S = (ST.state = {
    boot: null,
    route: "dashboard",
    subject: "cloud",
    lesson: 1,
    node: null,
    filter: "cloud",
    uploads: [],
    chat: {},
    changed: null,
    ch: freshChallenge(),
    agentAt: { done: 0, running: 0 },
    sawWhy: false,
  });

  ST.load = async (quiet) => {
    try {
      S.boot = await ST.api.bootstrap();
      return true;
    } catch (e) {
      if (!quiet) throw e;
      ui.toast("Couldn't refresh. Showing what's already loaded.", "bad");
      return false;
    }
  };

  /* ---- Routing: plain #names, so links keep working inside any host page ---- */
  if (localStorage.getItem("st-side-mini")) {
    document.body.classList.add("side-mini");
    const t = document.querySelector(".side-toggle");
    t?.setAttribute("aria-pressed", "true");
    t?.setAttribute("aria-label", "Expand sidebar");
  }
  ST.go = (route) => {
    if (location.hash === "#" + route) show(route);
    else location.hash = route;
  };
  function show(route) {
    if (!S.boot) return;
    S.route = ROUTES.includes(route) ? route : "dashboard";
    const page = ST.pages[S.route];
    ui.close();
    closePop();
    document.body.classList.remove("nav-open");
    ST.graph?.destroy();
    ST.graph = null;
    if (S.route === "lesson") S.subject = "cloud";
    if (!S.boot.challenge && ["brain", "dashboard"].includes(S.route)) {
      $("#main").innerHTML =
        '<div class="page">' +
        ui.error(
          "Personalized review unavailable",
          "Check Cognee and retry. You can still read your materials.",
          "boot-again",
        ) +
        "</div>";
      return;
    }
    $("#main").innerHTML = page.render();
    $("#main").dataset.page = S.route;
    $("#main").scrollTop = 0;
    scrollTo(0, 0);
    document.title = page.title + " | Shadow Tutor";
    $("#crumbs").innerHTML = page
      .crumbs()
      .map(
        ([t, to], i, a) =>
          `<li>${to ? `<a href="#${to}">${esc(t)}</a>` : `<span${i === a.length - 1 ? ' aria-current="page"' : ""}>${esc(t)}</span>`}</li>`,
      )
      .join("");
    const nav = S.route === "library" ? "subjects" : ["study", "quiz"].includes(S.route) ? "lessons" : S.route;
    $$("#nav a").forEach((a) =>
      a.getAttribute("href") === "#" + nav
        ? a.setAttribute("aria-current", "page")
        : a.removeAttribute("aria-current"),
    );
    page.mount?.();
    ST.guide();
  }

  ST.guide = () => {
    $("#guide").innerHTML =
      '<div class="guide-head"><b>Learning memory</b></div><p>Alex · Cognee</p><div class="guide-btns"><button data-act="fresh-session">Fresh session</button><button data-act="decision">How was I built?</button></div>';
  };
  /* ---- Fresh session ---- */
  async function freshSession(focus) {
    if (S.ch.memory === "saving" || S.ch.status === "submitting")
      return ui.toast("Wait for indexing before switching sessions.");
    ui.close();
    const o = document.createElement("div");
    o.className = "session-screen";
    o.setAttribute("role", "status");
    o.innerHTML = `<div>${ui.logo(64)}<h2>${focus ? "Preparing practice" : "Starting a fresh session"}</h2><p>Recalling your learning history from Cognee.</p><div class="carry" hidden></div></div>`;
    document.body.append(o);
    const fast = ST.calm();
    let boot;
    try {
      boot = focus ? await ST.api.bootstrap(focus) : await ST.api.newSession();
    } catch (e) {
      o.remove();
      ui.toast("The new session didn't start. Try again.", "bad");
      return;
    }
    $("#main").innerHTML = "";
    const r = boot.remembered;
    $("h2", o).textContent = focus ? "Practice ready" : "Fresh session";
    $("p", o).textContent = boot.challenge
      ? "Your practice is ready."
      : "Personalized review unavailable.";
    if (r) {
      const c = $(".carry", o);
      c.hidden = false;
      c.innerHTML = `<small>${icon("save", 16)}Recalled from memory</small><b>${esc(r.concept)}</b><span>“${esc(r.chosen)}”</span><span>Incorrect, ${r.confidence}% confident</span>`;
    }
    await sleep(fast ? 0 : r ? 1600 : 300);
    Object.assign(S, {
      boot,
      node: null,
      chat: {},
      uploads: [],
      changed: null,
      ch: freshChallenge(),
      agentAt: { done: 0, running: 0 },
      agentBusy: false,
      agentToken: null,
      sawWhy: false,
    });
    ST.go("dashboard");
    o.classList.add("leaving");
    setTimeout(() => o.remove(), 350);
  }

  /* ---- Popovers and search ---- */
  const closePop = () => {
    $("#pop")?.remove();
    $$("[aria-expanded=true][data-pop]").forEach((b) =>
      b.setAttribute("aria-expanded", "false"),
    );
  };
  function pop(anchor, html) {
    const same = anchor.getAttribute("aria-expanded") === "true";
    closePop();
    if (same) return;
    anchor.setAttribute("aria-expanded", "true");
    const p = document.createElement("div");
    p.id = "pop";
    p.className = "pop";
    p.innerHTML = html;
    document.body.append(p);
    const r = anchor.getBoundingClientRect();
    p.style.top = r.bottom + 8 + "px";
    p.style.left =
      Math.max(
        12,
        Math.min(r.right - p.offsetWidth, innerWidth - p.offsetWidth - 12),
      ) + "px";
  }
  function search(q) {
    const box = $("#search-results");
    q = q.trim().toLowerCase();
    if (!q) {
      box.hidden = true;
      return;
    }
    const b = S.boot,
      hit = (t) => t.toLowerCase().includes(q);
    const rows = [
      ...b.concepts
        .filter((c) => hit(c.name))
        .map((c) => [icon("brain", 17), c.name, "Concept", "open-node", c.id]),
      ...b.lessons
        .filter((l) => hit(l.heading || l.title))
        .map((l) => [
          icon("book", 17),
          l.heading || l.title,
          "Lesson",
          "open-lesson",
          l.id,
        ]),
      ...b.subjects
        .filter((s) => hit(s.title))
        .map((s) => [
          icon("subjects", 17),
          s.title,
          "Subject",
          "open-subject",
          s.id,
        ]),
      ...b.documents
        .filter((d) => hit(d.name))
        .map((d) => [icon("doc", 17), d.name, "Document", "open-doc", d.id]),
    ].slice(0, 8);
    box.hidden = false;
    box.innerHTML = rows.length
      ? rows
          .map(
            ([i, t, k, act, id]) =>
              `<button type="button" data-act="${act}" data-id="${esc(id)}">${i}<span>${esc(t)}</span><small>${k}</small></button>`,
          )
          .join("")
      : `<p>Nothing matches “${esc(q)}”. Try a concept, lesson or file name.</p>`;
  }

  /* ---- Panels ---- */
  const openAttempt = (id) => {
    const a = S.boot.attempts.find((x) => x.id === id),
      c = S.boot.concepts.find((x) => x.id === a.concept);
    ui.dialog({
      kind: "drawer",
      title: "Previous attempt",
      sub: `${c?.name || a.concept} · ${a.when} · ${a.id}`,
      body: `<h3 class="question">${esc(a.question)}</h3>
      <div class="answer ${a.correct ? "ok" : "no"}"><small>${icon(a.correct ? "check" : "x", 15)}Your answer</small><p>${esc(a.chosen)}</p></div>${a.correct || !a.answer ? "" : `<div class="answer ok"><small>${icon("check", 15)}Correct answer</small><p>${esc(a.answer)}</p></div>`}
      <div class="attempt-conf"><b>${a.confidence}%</b><span>confident when you answered</span></div>${ui.progress(a.confidence, "Confidence")}`,
      foot: !c
        ? ""
        : ui.button("Show this concept in My Brain", {
            act: "open-node",
            data: `data-id="${c.id}"`,
            ico: "brain",
          }),
    });
  };
  const openHistory = (only) => {
    if (!S.boot.challenge)
      return ui.toast("History unavailable. Retry Cognee recall.", "bad");
    const list = S.boot.attempts.filter(
      (a) =>
        only === "all" ||
        (only === "mistakes" ? !a.correct : a.session === S.boot.session),
    );
    const tab = (k, t) =>
      `<button type="button" data-act="history" data-id="${k}" aria-pressed="${k === only}">${t}</button>`;
    ui.dialog({
      kind: "drawer",
      title: "Learning history",
      sub: "Sample attempts plus the ones you make here.",
      body: `<div class="filters">${tab("all", "All attempts")}${tab("mistakes", "Mistakes")}${tab("session", "This session")}</div>
      ${list.length ? `<div class="attempts">${list.map(ui.attempt).join("")}</div>` : ui.empty("history", "Nothing here yet", "Answer today's challenge and it shows up here.", ui.button("Go to the challenge", { act: "go-dashboard", kind: "primary" }))}`,
    });
  };
  const openSettings = () => {
    const row = (act, title, text, on) =>
      `<div class="setting"><div><b>${title}</b><p>${text}</p></div><button type="button" role="switch" aria-checked="${on}" aria-label="${title}" data-act="${act}" class="switch"><i></i></button></div>`;
    ui.dialog({
      title: "Settings",
      body:
        row(
          "toggle-calm",
          "Reduce motion",
          "Skips animations and shortens waits.",
          document.documentElement.classList.contains("calm"),
        ) + ui.button("Sign out", { act: "logout" }),
    });
  };

  /* ---- Actions: every data-act in the markup ends here ---- */
  const D = ST.pages.dashboard,
    L = ST.pages.library,
    T = ST.pages.lesson,
    B = ST.pages.brain;
  const act = {
    "toggle-why": () => {
      S.ch.why = !S.ch.why;
      if (S.ch.why) S.sawWhy = true;
      D.refresh.challenge();
      $(".why-toggle").focus({ preventScroll: true });
    },
    "submit-again": () => D.submit(),
    "fresh-session": () => freshSession(),
    logout: () => location.reload(),
    "retry-write": () => D.finish(true),
    decision: async () => {
      try {
        const d = await ST.api.decision();
        ui.dialog({
          title: "How was I built?",
          sub: "Entire checkpoint " + d.id + (d.via ? " · recalled through the " + d.via : ""),
          body: '<div class="file-text">' + esc(d.text) + "</div>",
        });
      } catch {
        ui.toast("Development memory unavailable", "bad");
      }
    },
    "see-brain": () => {
      S.node = S.boot.result?.concept.id || S.changed?.id || null;
      if (S.node) S.filter = "cloud";
      ST.go("brain");
    },
    "open-review": () =>
      ui.dialog({
        kind: "drawer",
        title: "Needs review",
        sub: "Concepts that are due or that you recently missed.",
        body:
          S.boot.concepts
            .filter((c) => c.due)
            .map(
              (c) =>
                `<button type="button" class="attempt" data-act="open-node" data-id="${c.id}"><span class="attempt-text"><b>${esc(c.name)}</b><small>Last practiced ${esc(c.last.toLowerCase())}</small></span>${ui.status(c.status, c.blindSpot ? "Possible blind spot" : "")}</button>`,
            )
            .join("") ||
          ui.empty("check", "All caught up", "Nothing is due today."),
      }),
    "go-dashboard": () => ST.go("dashboard"),
    "go-subjects": () => ST.go("subjects"),
    "go-lesson": () => {
      S.lesson =
        S.boot.lessons.find((l) => l.concept === S.boot.challenge?.concept)
          ?.id || 1;
      ST.go("lesson");
    },
    "open-subject": (e) => {
      S.subject = e.dataset.id;
      ST.go("library");
    },
    "open-cloud": () => {
      S.subject = "cloud";
      ST.go("library");
    },
    "new-subject": () => ST.pages.subjects.newSubject(),
    "open-lesson": (e) => {
      S.lesson = +e.dataset.id;
      ST.go("lesson");
    },
    "open-doc": (e) => L.openDoc(e.dataset.id, e.dataset.section),
    "open-pdf-lesson": (e) => L.openLesson(e.dataset.id),
    "open-any-lesson": (e) => ST.pages.lessons.open(e.dataset.id),
    "reload-all-lessons": () => ST.pages.lessons.reload(),
    "reload-lessons": () => L.loadLessons(),
    "open-attempt": (e) => openAttempt(e.dataset.id),
    "open-node": (e) => {
      S.node = e.dataset.id;
      ST.go("brain");
    },
    "retry-doc": (e) => {
      const d = S.boot.documents.find((x) => x.id === e.dataset.id);
      ui.close();
      L.upload(d.name, d.size, new File([d.raw], d.name));
    },
    "pick-file": () => $("#file").click(),
    "sample-upload": () => L.sample(),
    "paste-text": () => L.paste(),
    "dismiss-upload": (e) => {
      S.uploads = S.uploads.filter((u) => u.id !== e.dataset.id);
      e.closest("li").remove();
    },
    "lab-run": () => T.labDo("run"),
    "lab-write": (e) => T.labDo("write", +e.dataset.n),
    "lab-delete": (e) => T.labDo("delete", +e.dataset.n),
    "copy-code": async (e) => {
      try {
        await navigator.clipboard.writeText($("#code-text").textContent);
        ui.toast("Code copied");
      } catch (x) {
        ui.toast("Copying is blocked here. Select the code instead.", "bad");
      }
    },
    "tutor-quick": (e) =>
      e.dataset.intent === "quiz"
        ? freshSession(S.boot.lessons[S.lesson - 1].concept)
        : T.ask(e.dataset.intent, e.textContent),
    "tutor-retry": () => T.retry(),
    "select-node": (e) => B.select(e.dataset.id),
    "close-node": () => B.select(null),
    filter: (e) => {
      B.select(null);
      B.setFilter(e.dataset.id);
    },
    "zoom-in": () => ST.graph.zoom(1.3),
    "zoom-out": () => ST.graph.zoom(1 / 1.3),
    "zoom-fit": () => ST.graph.fit(true),
    practice: (e) => freshSession(e.dataset.id),
    "close-dialog": () => ui.close(),
    history: (e) => openHistory(e.dataset.id || "all"),
    settings: openSettings,
    "toggle-calm": (e) =>
      e.setAttribute(
        "aria-checked",
        document.documentElement.classList.toggle("calm"),
      ),
    "toggle-nav": () => document.body.classList.toggle("nav-open"),
    "toggle-side": (e) => {
      const mini = document.body.classList.toggle("side-mini");
      localStorage.setItem("st-side-mini", mini ? "1" : "");
      e.setAttribute("aria-pressed", mini);
      e.setAttribute("aria-label", mini ? "Expand sidebar" : "Collapse sidebar");
    },
    "open-streak": (e) =>
      pop(
        e,
        `<h3>${S.boot.stats.streak}-day streak</h3><p>Days with practice in the last week (UTC).</p><div class="week-row">${S.boot.week.map((d) => `<span class="${d.done ? "on" : ""} ${d.today ? "today" : ""}"><i>${d.done ? icon("check", 14) : ""}</i>${d.day}</span>`).join("")}</div>`,
      ),
    "open-notes": (e) => {
      pop(
        e,
        `<h3>Notifications</h3>${S.boot.notifications.length ? "" : "No pending reviews."}${S.boot.notifications.map((n) => `<button type="button" class="note" data-act="note" data-id="${n.id}">${icon(n.icon, 18)}<span><b>${esc(n.title)}</b><small>${esc(n.text)}</small><small>${esc(n.when)}</small></span></button>`).join("")}`,
      );
      $("#bell-dot").hidden = true;
    },
    note: (e) => {
      const n = S.boot.notifications.find((x) => x.id === e.dataset.id);
      if (n.concept) S.node = n.concept;
      if (n.go === "library") S.subject = "cloud";
      closePop();
      ST.go(n.go);
    },
    "open-user": (e) =>
      pop(
        e,
        `<h3>${esc(S.boot.learner.fullName)}</h3><p>${esc(S.boot.learner.email)}</p><button type="button" class="note" data-act="history" data-id="all">${icon("history", 18)}<span><b>Learning history</b></span></button><button type="button" class="note" data-act="settings">${icon("settings", 18)}<span><b>Settings</b></span></button>`,
      ),
    "boot-again": () => start(),
  };

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-act]");
    if (
      !e.target.closest("#pop") &&
      !(t && t.hasAttribute("data-pop")) &&
      t?.dataset.act !== "open-streak"
    )
      closePop();
    if (!e.target.closest(".search")) $("#search-results").hidden = true;
    if (e.target.closest(".scrim")) document.body.classList.remove("nav-open");
    if (!t || t.disabled) return;
    if (t.closest("#search-results")) {
      $("#search-results").hidden = true;
      $("#search").value = "";
    }
    if (t.closest("#pop") && t.dataset.act !== "note") closePop();
    if (t.closest("#nav")) document.body.classList.remove("nav-open");
    if (S.boot || t.dataset.act === "boot-again")
      (act[t.dataset.act] || ST.pageActions?.[t.dataset.act])?.(t);
  });
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.type === "range") {
      t.style.setProperty("--v", t.value + "%");
      $("#" + t.id + "-out").textContent = t.value + "%";
      if (t.id === "confidence") {
        S.ch.confidence = +t.value;
        ST.guide();
      }
    }
    if (S.boot && t.id === "search") search(t.value);
  });
  document.addEventListener("change", (e) => {
    if (e.target.name === "answer") {
      S.ch.chosen = e.target.value;
      if (S.ch.needsAnswer) {
        S.ch.needsAnswer = false;
        $(".field-error")?.remove();
      }
      ST.guide();
    }
  });
  document.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target,
      data = Object.fromEntries(new FormData(f));
    if (f.id === "challenge-form") D.submit();
    if (f.id === "ask-form") {
      const q = data.q.trim();
      if (q) {
        f.reset();
        T.ask("free", q);
      }
    }
    if (f.id === "subject-form") {
      const title = data.title.trim(),
        err = $("#subject-error");
      if (
        !title ||
        S.boot.subjects.some(
          (s) => s.title.toLowerCase() === title.toLowerCase(),
        )
      ) {
        err.hidden = false;
        err.textContent = title
          ? "You already have a subject with that name."
          : "Give your subject a name.";
        $("#subject-title").focus();
        return;
      }
      const btn = $("#dialog footer .primary");
      btn.disabled = true;
      try {
        const s = await ST.api.createSubject(title, data.description.trim(), data.level || "", (data.preferences || "").trim());
        await ST.api.library(S.boot);
        S.subject = s.id;
        ui.toast(title + " created");
        if (data.level && data.description.trim()) {
          await ST.learn.load();
          ST.go("lessons");
        } else ST.go("library");
      } catch (x) {
        btn.disabled = false;
        err.hidden = false;
        err.textContent =
          "The subject wasn't created because the connection dropped. Try again.";
      }
    }
    if (f.id === "paste-form") {
      if (!data.text.trim()) {
        const err = $("#paste-error");
        err.hidden = false;
        err.textContent = "Paste some text first.";
        $("#paste-body").focus();
        return;
      }
      ui.close();
      L.upload(
        (data.title.trim() || "Pasted note") + ".txt",
        Math.max(1, Math.round(data.text.length / 1024)) + " KB",
        new File([data.text], "note.txt", { type: "text/plain" }),
      );
    }
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      $("#search").focus();
    }
    if (e.key === "Escape") {
      closePop();
      $("#search-results").hidden = true;
      document.body.classList.remove("nav-open");
    }
  });
  addEventListener("hashchange", () => show(location.hash.slice(1)));

  async function start() {
    $("#main").innerHTML =
      `<div class="page">${ui.skeleton(3)}<div class="card" style="margin-top:28px">${ui.skeleton(5)}</div></div>`;
    try {
      await ST.load();
    } catch (e) {
      $("#main").innerHTML =
        `<div class="page">${ui.error("Shadow Tutor didn't load", "Check the connection to the backend, then try again.", "boot-again")}</div>`;
      return;
    }
    S.ch = freshChallenge();
    S.changed = null;
    S.node = null;
    show(location.hash.slice(1) || "dashboard");
  }
  $$("[data-icon]").forEach(
    (n) => (n.outerHTML = icon(n.dataset.icon, +n.dataset.size || 19)),
  );
  const login = document.createElement("div");
  login.className = "signin";
  login.innerHTML = `<section class="card">${ui.logo(48)}<h1>Welcome back, Alex</h1><p class="muted">Shadow Tutor · Synthetic learner</p><form class="form"><label for="pass">Demo password</label><input id="pass" type="password" required autocomplete="current-password"><p class="field-error" role="alert"></p><button class="btn primary" type="submit">Sign in</button></form></section>`;
  document.body.append(login);
  $("form", login).onsubmit = async (e) => {
    e.preventDefault();
    const input = $("#pass"),
      btn = $("button", login);
    const password = input.value
      .trim()
      .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");
    try {
      if (!password || /[^\x20-\x7E]/.test(password))
        throw Error("Paste only the demo password.");
      btn.disabled = true;
      await ST.api.login(password);
      login.remove();
      document.body.classList.remove("locked");
      await start();
    } catch (err) {
      btn.disabled = false;
      $(".field-error", login).textContent = err.message;
      input.select();
    }
  };
})();
