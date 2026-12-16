// crypto.randomUUID only exists on HTTPS or localhost; the demo server uses plain HTTP.
if (!crypto.randomUUID)
  crypto.randomUUID = () =>
    "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
      (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16),
    );
window.ST = window.ST || {};
ST.api = (() => {
  let password = "",
    session = crypto.randomUUID();
  const cloud = "/subjects/cloud";
  async function call(path, body, download = false, method) {
    const pdf = body instanceof File;
    const response = await fetch("/api" + path, {
      method: method || (body ? "POST" : "GET"),
      headers: {
        "X-Password": password,
        "Content-Type": pdf ? "application/pdf" : "application/json",
      },
      body: pdf ? body : body ? JSON.stringify(body) : undefined,
    });
    if (download && response.ok) return response.blob();
    const data = await response.json();
    if (!response.ok)
      throw Error(
        typeof data.detail === "string"
          ? data.detail
          : "Check your input and try again.",
      );
    return data;
  }
  const names = ["images", "containers", "volumes"];
  const positions = [
    [360, 28],
    [520, 213],
    [752, 102],
  ];
  // Course links are authored. Warm-up nodes exist only for records actually recalled.
  const warmups = [
    ["linux-file-permissions", "Permissions", 28, 68, "linux-processes"],
    ["linux-processes", "Processes", 175, 245, "containers"],
    ["cloud-service-models", "Cloud models", 570, -105, "images"],
  ];
  const objectives = [
    [
      "Explain what an image contains",
      "Predict what survives container removal",
      "Run multiple containers from the same image",
    ],
    [
      "Identify the writable layer",
      "Predict whether another instance sees a file change",
    ],
    [
      "Distinguish a volume from a local write",
      "Keep data across container replacement",
    ],
  ];
  const source = (section) => ({ doc: "notes", section });
  async function lessons() {
    return Promise.all(
      names.map(async (concept, i) => {
        const l = await call(cloud + "/lessons/" + concept);
        return {
          id: i + 1,
          concept,
          title: l.name,
          heading: i === 0 ? "Docker Images vs Containers" : l.name,
          minutes: 3,
          objectives: objectives[i],
          body: [l.body],
          featured: i === 0,
          key: l.hint,
          example: l.example,
          source: source(l.section),
        };
      }),
    );
  }
  async function materials(subject) {
    const list = await call("/subjects/" + subject + "/documents");
    return list.map((d) => {
      const sections =
        d.id === "notes"
          ? d.text
              .split("## ")
              .slice(1)
              .map((s) => ({
                id: s.slice(0, 6),
                title: s.split("\n")[0],
                text: s.slice(s.indexOf("\n") + 1),
              }))
          : [{ id: d.id, title: d.title, text: d.text }];
      return {
        id: d.id,
        subject,
        name: d.title,
        state: d.state,
        pdf: d.pdf,
        size: d.size + " bytes",
        sections,
        concepts: d.id === "notes" ? 3 : 0,
        raw: d.text,
      };
    });
  }
  async function library(b) {
    const subjects = await call("/subjects");
    b.documents = (
      await Promise.all(subjects.map((s) => materials(s.id)))
    ).flat();
    const previous = b.subjects?.find((s) => s.id === "cloud");
    b.subjects = subjects.map((s) => ({
      ...s,
      art: ["cloud", "python", "ml", "english"].includes(s.id) ? s.id : "new",
      description:
        s.id === "cloud"
          ? "Docker images, containers and persistent storage."
          : s.example
            ? "Example subject · Personal library"
            : s.description || "Personal library",
      last: "—",
      total: 0,
      progress: 0,
      mastered: 0,
      ...(s.id === "cloud" && previous
        ? {
            last: previous.last,
            total: previous.total,
            progress: previous.progress,
            mastered: previous.mastered,
          }
        : {}),
    }));
  }
  function formatAttempt(a) {
    return {
      ...a,
      when: new Date(a.date).toLocaleDateString("en", { timeZone: "UTC" }),
      chosen: a.answer,
      answer: a.correct ? a.answer : a.solution,
    };
  }
  function update(b, g) {
    b.attempts = g.events.map(formatAttempt).reverse();
    b.concepts = g.nodes.map((n, i) => {
      const blindSpot = n.state === "Possible blind spot",
        last = n.attempts.at(-1);
      const passed = n.attempts.some((a) => a.correct);
      b.lessons[i].passed = passed;
      return {
        ...n,
        label: i === 0 ? "Images" : n.name,
        subject: "cloud",
        x: positions[i][0],
        y: positions[i][1],
        section: n.source,
        docs: ["notes"],
        status: blindSpot ? "struggling" : n.state.toLowerCase(),
        accuracy: n.accuracy ?? null,
        confidence: n.confidence ?? null,
        attempts: n.count,
        blindSpot,
        due: last && !last.correct,
        last: last ? formatAttempt(last).when : "Never",
        advice: b.lessons[i].key,
      };
    });
    b.links = [...g.authored];
    for (const [id, label, x, y, related] of warmups) {
      const a = b.attempts.find((e) => e.concept === id);
      if (!a) continue;
      b.concepts.push({
        id,
        label,
        name: label,
        subject: "cloud",
        x,
        y,
        docs: ["warmup"],
        status: "learning",
        accuracy: a.correct ? 100 : 0,
        confidence: a.confidence,
        gap: a.confidence - (a.correct ? 100 : 0),
        attempts: 1,
        last: a.when,
        warmup: true,
        advice: "Review the warm-up answer in your practice log.",
      });
    }
    for (const [id, , , , related] of warmups) {
      if ([id, related].every((k) => b.concepts.some((c) => c.id === k)))
        b.links.push([id, related]);
    }
    b.roadmapProgress.cloud = b.lessons.filter((l) => l.passed).length;
    const s = b.subjects.find((x) => x.id === "cloud");
    s.total = names.length;
    s.mastered = b.concepts.filter((c) => c.status === "mastered").length;
    s.progress = Math.round((s.mastered * 100) / s.total);
    s.last = b.attempts[0]?.when || "—";
    const days = new Set(g.events.map((a) => a.date.slice(0, 10)));
    const day = (i) => new Date(Date.now() - i * 86400000);
    let streak = 0;
    while (days.has(day(streak).toISOString().slice(0, 10))) streak++;
    b.week = Array.from({ length: 7 }, (_, i) => ({
      day: day(6 - i).toLocaleDateString("en", {
        weekday: "short",
        timeZone: "UTC",
      })[0],
      done: days.has(
        day(6 - i)
          .toISOString()
          .slice(0, 10),
      ),
      today: i === 6,
    }));
    b.stats = {
      learned: b.concepts.filter((c) => c.attempts).length,
      mastery: s.progress,
      streak,
      review: b.concepts.filter((c) => c.due).length,
    };
    b.notifications = b.concepts
      .filter((c) => c.due)
      .map((c) => ({
        id: c.id,
        concept: c.id,
        go: "brain",
        icon: "target",
        title: c.name,
        text: "Review your last answer",
        when: c.last,
      }));
    document.querySelector("#streak-count").textContent = streak;
    document.querySelector("#bell-dot").hidden = !b.notifications.length;
  }
  async function bootstrap(focus) {
    const b = {
      session,
      learner: {
        name: "Alex",
        fullName: "Alex Morgan",
        email: "Synthetic learner",
      },
      roadmaps: { cloud: names },
      roadmapProgress: { cloud: 0 },
      stats: { learned: 0, mastery: 0, review: 0, streak: 0 },
      week: [],
      notifications: [],
      attempts: [],
      concepts: [],
      links: [],
      agent: [],
      result: null,
      challenge: null,
    };
    const [ls, , r] = await Promise.all([
      lessons(),
      library(b),
      call(
        cloud +
          "/review" +
          (focus ? "?focus=" + encodeURIComponent(focus) : ""),
        {},
      ).catch(() => null),
    ]);
    b.lessons = ls;
    if (!r) {
      document.querySelector("#streak-count").textContent = "–";
      document.querySelector("#bell-dot").hidden = true;
      return b;
    }
    update(b, r.graph);
    const a = formatAttempt(r.prior),
      followUp = !a.correct && r.action !== "Initial assessment";
    b.remembered = followUp ? a : null;
    b.challenge = {
      id: r.question_id,
      submission: crypto.randomUUID(),
      concept: r.concept,
      question: r.question,
      options: r.choices.map((text, i) => ({ text, id: String(i) })),
      minutes: 2,
      topic: ls.find((l) => l.concept === r.concept).heading,
      subject: "Cloud Computing",
      followUp,
    };
    b.evidence = {
      kind: followUp ? "remembered" : "initial",
      lead: r.action + ".",
      text: r.reason,
      chosen: a.chosen,
      change: followUp ? r.question : null,
      attempt: a.id,
      source: source(r.section.id),
    };
    b.mode = r.mode;
    b.agent = r.activity.map((x, i) => ({
      title: x.tool,
      detail: [
        r.graph.events.length + " recalled attempts",
        r.section.id,
        r.action,
      ][i],
      ms: x.ms,
    }));
    b.agent.push({
      title: "Updating learning memory",
      detail: "After you answer",
    });
    return b;
  }

  async function submitAnswer(question_id, chosen, confidence) {
    const q = ST.state.boot.challenge;
    const a = await call("/questions/" + question_id + "/attempts", {
      submission_id: q.submission,
      session,
      option: Number(chosen),
      confidence,
    });
    return {
      ...a,
      chosen,
      answer: String(a.answer),
      concept: ST.state.boot.concepts.find((c) => c.id === q.concept),
      attempt: { id: a.id, confidence, chosen: q.options[+chosen].text },
      title: a.correct
        ? "Correct!"
        : confidence >= 80
          ? "Possible blind spot"
          : "Let’s revisit that",
      text: a.feedback,
      explain: "",
    };
  }
  async function confirm(b, retry) {
    const r = b.result;
    if (retry) await call("/attempts/" + r.id + "/retry", {});
    for (let i = 0; i < 115; i++) {
      const a = await call("/attempts/" + r.id);
      if (a.state === "failed") break;
      if (a.state === "searchable") {
        const g = await call(cloud + "/graph");
        if (!g.events.some((e) => e.id === r.id)) break;
        update(b, g);
        r.concept = b.concepts.find((c) => c.id === r.concept.id);
        return;
      }
      await ST.sleep(1000);
    }
    throw Error("Could not verify this attempt.");
  }
  return {
    bootstrap,
    submitAnswer,
    confirm,
    library,
    login: async (value) => {
      password = value;
      await call("/subjects");
    },
    newSession: async () => {
      session = crypto.randomUUID();
      return bootstrap();
    },
    decision: () => call("/decision"),
    createSubject: (title, description, level = "", preferences = "") =>
      call("/subjects", { title, description, level, preferences }),
    deleteSubject: (subject) =>
      call("/subjects/" + encodeURIComponent(subject), undefined, false, "DELETE"),
    goalLesson: (subject) => call("/subjects/" + encodeURIComponent(subject) + "/goal-lesson", {}),
    askLesson: (id, question, previous) => call("/lessons/" + id + "/ask", { question, previous }),
    refineLesson: (id, feedback) => call("/lessons/" + id + "/refine", { feedback }),
    preferences: (subject) => call("/subjects/" + encodeURIComponent(subject) + "/preferences"),
    pdf: (d, path, body) =>
      call("/subjects/" + d.subject + "/pdf/" + d.id + path, body),
    attempt: (id) => call("/attempts/" + id),
    /* Poll until cognee.improve has finished for this attempt, or until it is clear none ran. */
    refinement: async (id, seconds = 150) => {
      for (let i = 0; i < seconds; i++) {
        const a = await call("/attempts/" + id);
        if (a.refined && a.refined.status !== "running") return a.refined;
        if (!a.refined && i >= 6) return null;
        await ST.sleep(1000);
      }
      return { status: "timeout" };
    },
    allLessons: () => call("/lessons"),
    impact: () => call("/impact"),
    lessonProgress: (id, section) => call("/lessons/" + id + "/progress", { section }),
    answerLesson: (id, question, option, confidence) =>
      call("/lessons/" + id + "/answers", { question, option, confidence }),
    finishLesson: (id) => call("/lessons/" + id + "/finish", {}),
    lessons: (subject) =>
      call("/subjects/" + encodeURIComponent(subject) + "/lessons"),
    download: async (d) => {
      const blob = await call(
        "/subjects/" + d.subject + "/pdf/" + d.id,
        undefined,
        true,
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = d.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },
    addMaterial: async ({ subject, name }, file) => {
      if (/\.pdf$/i.test(name)) {
        if (file.size > 5242880) throw Error("PDFs must be 5 MB or smaller.");
        return call(
          "/subjects/" + subject + "/pdf?title=" + encodeURIComponent(name),
          file,
        );
      }
      if (file.size > 6000) throw Error("Use up to 1,500 characters.");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      if (text.length > 1500) throw Error("Use up to 1,500 characters.");
      return call("/subjects/" + subject + "/documents", { title: name, text });
    },
    tutorOpening: async (id) => {
      const b = ST.state.boot,
        l = b.lessons[id - 1],
        a = b.attempts.find((x) => x.concept === l.concept);
      return [
        {
          remembered: !!a,
          text: a
            ? "Your last answer was “" +
              a.chosen +
              "” at " +
              a.confidence +
              "% confidence. " +
              l.key
            : "We’re on " +
              l.heading +
              ". Ask me anything about this lesson, or pick a shortcut below.",
        },
      ];
    },
    askTutor: (id, intent, text) =>
      call("/tutor", {
        concept: names[id - 1],
        question: text,
        previous: ST.state.chat[id].log
          .slice(0, -1)
          .filter((m) => m.text)
          .slice(-6)
          .map((m) => m.who + ": " + m.text),
      }),
  };
})();
