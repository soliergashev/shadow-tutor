// crypto.randomUUID only exists on HTTPS or localhost; the demo server uses plain HTTP.
if (!crypto.randomUUID)
  crypto.randomUUID = () =>
    "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
      (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16),
    );
const $ = (s) => document.querySelector(s),
  app = $("#app"),
  dialog = $("dialog");
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
let password = "",
  session = crypto.randomUUID(),
  version = 0,
  network,
  docs = [],
  current,
  subject;
const cloud = "/subjects/cloud";
async function api(path, body) {
  const res = await fetch("/api" + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Password": password, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "Check your input and try again.",
    );
  return data;
}
function modal(html) {
  $("article").innerHTML = html;
  dialog.showModal();
}
function login() {
  password = "";
  version++;
  dialog.close();
  app.innerHTML =
    '<section id="login" class="focus"><div class="tag">Shadow Tutor · Demo</div><h2>Welcome back, Alex.</h2><form><label>Demo password<input type="password" autocomplete="current-password" required></label><p role="alert"></p><button class="primary">Sign in →</button></form></section>';
  $("#login form").onsubmit = async (e) => {
    e.preventDefault();
    const input = $("#login input");
    const candidate = input.value.trim().replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");
    if (!candidate || /[^\x20-\x7E]/.test(candidate)) {
      $("#login p").textContent =
        "Paste only the demo password. It uses standard English keyboard characters.";
      input.select();
      return;
    }
    password = candidate;
    try {
      await api("/subjects");
      session = crypto.randomUUID();
      render();
    } catch (err) {
      password = "";
      $("#login p").textContent = err.message;
    }
  };
}
$("#logout").onclick = login;
function showError(err) {
  app.innerHTML =
    "<section><h2>" +
    esc(err.message) +
    '</h2><button data-action="refresh">Retry</button><a href="#library/cloud"> Open library →</a></section>';
}
const palette = {
  "Possible blind spot": "#ed7457",
  Improving: "#8061e8",
  Mastered: "#18ab89",
  Learning: "#d69a26",
  Unassessed: "#a2a8bf",
};
function map(g) {
  network = g;
  return `<section><div class="row"><h2>Knowledge map</h2><a class="push" href="#brain">Explore ↗</a></div><small>Authored prerequisites · Select a concept for recalled evidence</small>
 <svg class="map" viewBox="0 0 440 192" aria-label="Docker learning path"><path d="M83 62L220 114L357 62" stroke="#c8cbe3" stroke-width="2" fill="none"/>${g.nodes.map((n, i) => `<g transform="translate(${83 + i * 137},${i === 1 ? 114 : 62})" tabindex="0" role="button" data-node="${i}"><circle r="30" fill="${palette[n.state]}" opacity=".17"/><circle r="22" fill="${palette[n.state]}" stroke="white" stroke-width="3"/><text y="44">${n.name}</text><text y="61" style="font-size:12px">${n.state}</text></g>`).join("")}</svg></section>`;
}
function metrics(g) {
  return (
    '<section class="space"><h2>Confidence vs. accuracy</h2><small>Last five answers per concept · Gap in percentage points</small>' +
    g.nodes
      .map(
        (n) =>
          `<div class="line"><b>${n.name} · ${n.count}</b><span>${n.count ? n.confidence + "% confidence · " + n.accuracy + "% correct · " + (n.gap > 0 ? "+" : "") + n.gap + " pts" : ""}</span><span class="badge">${n.state}</span></div>`,
      )
      .join("") +
    "</section>"
  );
}
function eventText(a) {
  return `<p>${esc(a.question)}<br><b>${esc(a.answer)}</b> · ${a.confidence}% confident · ${a.correct ? "Correct" : "Incorrect"}<br><small>${esc(a.id)}</small></p>`;
}
function node(i) {
  const n = network.nodes[i];
  modal(
    `<div class="tag">${n.state}</div><h2>${n.name}</h2><p>Course prerequisite · ${network.nodes[i - 1]?.name || "None"}</p>${n.attempts.slice().reverse().map(eventText).join("") || "<p>No attempts yet.</p>"}<a href="#lesson/${n.id}">Practice this lesson →</a>`,
  );
}
function challenge(r) {
  current = r;
  const id = crypto.randomUUID();
  return `<section class="focus"><div class="tag">✦ Today’s focus · ${r.action}</div><h2>${esc(r.question)}</h2>
 <form id="answer" data-id="${id}">${r.choices.map((c, i) => `<label class="answer"><input type="radio" name="option" value="${i}" required>${esc(c)}</label>`).join("")}
 <label>How sure are you? <b id="value">75%</b><input name="confidence" type="range" value="75" min="0" max="100"></label>
 <button class="primary">Submit answer →</button></form><div id="feedback" role="status"></div>
 <details><summary>Why this question?</summary><p>${esc(r.reason)}</p><button data-action="prior">View prior attempt · ${esc(r.prior.id)}</button>${eventText(r.prior)}<a href="#lesson/${r.concept}">${r.section.id} · Open lesson →</a><p>${esc(r.section.text)}</p></details></section>`;
}
async function dashboard(v, focus) {
  const r = await api(
    cloud + "/review" + (focus ? "?focus=" + encodeURIComponent(focus) : ""),
    {},
  );
  if (v !== version) return;
  app.innerHTML = `<div class="row"><h1>Welcome back, Alex.</h1><a class="cta push" href="#subjects">Explore my subjects →</a></div><p>Cloud Computing · Docker essentials</p>
 <div class="grid">${challenge(r)}<div class="stack"><div id="map">${map(r.graph)}</div><section><h2>Agent activity</h2><small>${r.mode}</small>${r.activity.map((a) => `<div class="line"><span>✓ ${a.tool}</span><small>${a.ms} ms</small></div>`).join("")}<button data-action="decision">How was I built?</button></section></div></div><div id="metrics">${metrics(r.graph)}</div>`;
  $("[type=range]").oninput = (e) =>
    ($("#value").textContent = e.target.value + "%");
  $("#answer").onsubmit = (e) => {
    e.preventDefault();
    submit(e.target, v);
  };
}
async function submit(form, v) {
  const data = new FormData(form);
  form.querySelector("button").disabled = true;
  try {
    const a = await api("/questions/" + current.question_id + "/attempts", {
      session,
      submission_id: form.dataset.id,
      option: +data.get("option"),
      confidence: +data.get("confidence"),
    });
    if (v !== version) return;
    form.hidden = true;
    $("#feedback").innerHTML =
      `<h3>${a.correct ? "Correct!" : "Let’s revisit that."}</h3><p>${esc(a.feedback)}</p><small>${a.id}</small><p id="status"></p>`;
    await poll(a.id, v);
  } catch (err) {
    if (v === version) {
      form.querySelector("button").disabled = false;
      $("#feedback").textContent = err.message;
    }
  }
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function poll(id, v) {
  const status = $("#status");
  status.textContent = "Memory pending · Checking Cognee…";
  try {
    for (let i = 0; i < 120 && v === version; i++) {
      const a = await api("/attempts/" + id);
      if (a.state === "searchable") {
        const g = await api(cloud + "/graph");
        if (v !== version) return;
        $("#map").innerHTML = map(g);
        $("#metrics").innerHTML = metrics(g);
        status.innerHTML =
          '✓ Searchable in Cognee<button class="primary" data-action="next">Next challenge →</button>';
        return;
      }
      if (a.state === "failed") break;
      await pause(1000);
    }
  } catch (e) {
    status.textContent = e.message;
  }
  status.innerHTML =
    'Memory confirmation unavailable. <button data-retry="' +
    id +
    '">Retry</button>';
}
const covers = [
  [
    "Infrastructure",
    "#e7e1ff",
    "#6347cf",
    "M26 82a21 21 0 0 1 4-42 35 35 0 0 1 67-3 24 24 0 1 1 5 45Z M63 65V34m-14 14 14-14 14 14",
  ],
  [
    "Programming",
    "#d9f4ed",
    "#147d69",
    "M40 25 10 50l30 25M94 25l30 25-30 25M79 10 55 90",
  ],
  [
    "Language",
    "#ffe7d8",
    "#b35321",
    "M5 13h90v55H40L18 85V68H5Z M103 40h25v45h-15v10L98 85H64 M22 31h54M22 48h32",
  ],
  [
    "Data science",
    "#dbeaff",
    "#346bc3",
    "M8 10v80h119M20 72l27-28 32 13 38-38m-20 0h20v20",
  ],
];
function subjects(list) {
  app.innerHTML =
    '<h1>My subjects</h1><p>Pick up where you left off or explore a new topic.</p><div class="pair">' +
    list
      .map((s, i) => {
        const [label, bg, ink, path] = covers[i];
        return `<a href="#library/${s.id}" class="course"><div class="cover" style="background:${bg};color:${ink}"><strong class="tag" style="color:inherit">${label}</strong><svg viewBox="0 0 135 100" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="6"/></svg></div><div class="pad"><h2>${s.title}</h2><p>${s.documents} documents · ${s.example ? "Example subject" : s.completed + " of 3 lessons passed"}</p>${s.example ? "" : `<progress aria-label="Lessons passed" max="3" value="${s.completed}"></progress>`}Open library →</div></a>`;
      })
      .join("") +
    "</div>";
}
const outline = {
  images: "Docker images",
  containers: "Containers",
  volumes: "Volumes",
};
function links(items) {
  return Object.entries(items)
    .map(
      ([id, title], i) =>
        `<a class="line" href="#lesson/${id}">0${i + 1}　${title} →</a>`,
    )
    .join("");
}
async function libraryPage(v, id, list) {
  const s = list.find((x) => x.id === id);
  if (!s) throw Error("Subject unavailable");
  subject = id;
  app.innerHTML = `<a href="#subjects">← My subjects</a><h1 class="space">${s.title}</h1><div class="pair"><section><h2>Documents</h2>
 <div class="drop"><b>Drop your study materials here</b><p>Sample text only · Up to 1,500 characters · Processed with Claude</p>
 <input type="file" accept=".md,.txt" aria-label="Upload notes"><form id="paste"><textarea rows="3" required maxlength="1500" aria-label="Study notes" placeholder="Paste your notes here…"></textarea><button>Add notes</button></form><p id="message" role="status"></p></div><div id="docs"></div></section>
 <section><h2>Learning path</h2>${s.example ? "<p>Example subject · Library only</p>" : links(outline) + '<a href="#brain">Explore My Brain ↗</a>'}</section></div>`;
  const drop = $(".drop");
  drop.ondragover = (e) => e.preventDefault();
  drop.ondrop = (e) => {
    e.preventDefault();
    upload(e.dataTransfer.files[0]);
  };
  $("[type=file]").onchange = (e) => upload(e.target.files[0]);
  $("#paste").onsubmit = (e) => {
    e.preventDefault();
    save("Pasted notes.md", $("textarea").value);
  };
  await refreshDocs(v);
}
async function refreshDocs(v) {
  const list = await api("/subjects/" + subject + "/documents");
  if (v !== version) return;
  docs = list;
  $("#docs").innerHTML = docs
    .map(
      (d, i) =>
        `<div class="line"><button data-doc="${i}">${esc(d.title)}</button><small>${esc(d.state)}</small>${d.state === "failed" ? `<button data-again="${i}">Retry</button>` : ""}</div>`,
    )
    .join("");
  if (docs.some((d) => d.state === "pending"))
    setTimeout(() => {
      if (version === v) refreshDocs(v).catch(showError);
    }, 1600);
}
async function upload(f) {
  if (!f) return;
  try {
    if (!/\.(md|txt)$/i.test(f.name) || f.size > 6000) throw Error();
    await save(
      f.name,
      new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer()),
    );
  } catch {
    $("#message").textContent = "Choose a short UTF-8 .txt or .md file.";
  }
}
async function save(title, text) {
  const v = version;
  try {
    await api("/subjects/" + subject + "/documents", { title, text });
    if (version !== v) return;
    $("textarea").value = "";
    $("#message").textContent = "Saved to library.";
    await refreshDocs(v);
  } catch (e) {
    if (version === v) $("#message").textContent = e.message;
  }
}
function lesson(l, key) {
  app.innerHTML = `<a href="#library/cloud">← Cloud Computing</a><div class="reader"><section><h2>Lessons</h2>${links(l.outline)}</section><section><p class="tag">Docker essentials</p><h1>${esc(l.name)}</h1><p>${esc(l.body)}</p><div class="example"><b>In practice</b><p>${esc(l.example)}</p></div><button data-action="source">Source · ${esc(l.section)}</button></section><section class="focus"><span class="tag">✦ Shadow Tutor</span><details><summary>Hint</summary><p>${esc(l.hint)}</p></details><a class="cta space" href="#practice/${key}">Quiz me →</a></section></div>`;
}
async function render() {
  if (!password) return login();
  const v = ++version;
  dialog.close();
  window.scrollTo(0, 0);
  const [page, id] = location.hash.slice(1).split("/");
  document
    .querySelectorAll(".links a")
    .forEach((a, i) =>
      a.classList.toggle(
        "active",
        i === ({ subjects: 1, library: 1, lesson: 2, brain: 3 }[page] || 0),
      ),
    );
  app.innerHTML =
    '<section class="focus"><span class="tag">Shadow Tutor</span><h2>' +
    (["", "home", "practice", "brain"].includes(page)
      ? "Recalling your study history…"
      : "Opening your library…") +
    "</h2></section>";
  try {
    if (page === "subjects" || page === "library") {
      const list = await api("/subjects");
      if (v !== version) return;
      if (page === "subjects") subjects(list);
      else await libraryPage(v, id, list);
    } else if (page === "lesson") {
      const l = await api(cloud + "/lessons/" + encodeURIComponent(id));
      if (v === version) lesson(l, id);
    } else if (page === "brain") {
      const g = await api(cloud + "/graph");
      if (v === version)
        app.innerHTML =
          '<h1>My Brain</h1><p>Cloud Computing · Images → Containers → Volumes</p><div class="grid">' +
          map(g) +
          metrics(g) +
          "</div>";
    } else await dashboard(v, page === "practice" ? id : null);
  } catch (e) {
    if (v === version) showError(e);
  }
}
app.onkeydown = (e) => {
  if (e.target.matches("[data-node]") && ["Enter", " "].includes(e.key)) {
    e.preventDefault();
    node(+e.target.dataset.node);
  }
};
app.onclick = async (e) => {
  const el = e.target.closest("button,[data-node]");
  if (!el) return;
  const d = el.dataset;
  try {
    if (d.action === "decision") {
      const item = await api("/decision");
      modal(
        `<div class="tag">Entire · Recalled from Cognee</div><h2>Why one memory worker?</h2><pre>${esc(item.text)}</pre><small>${esc(item.id)}</small>`,
      );
    }
    if (d.node != null) node(+d.node);
    if (d.action === "refresh") render();
    if (d.action === "next") {
      if (location.hash === "#home") render();
      else location.hash = "home";
    }
    if (d.action === "prior") modal(eventText(current.prior));
    if (d.action === "source") {
      const notes = (await api(cloud + "/documents")).find(
        (x) => x.id === "notes",
      );
      modal("<pre>" + esc(notes.text) + "</pre>");
    }
    if (d.doc != null)
      modal(
        "<h2>" +
          esc(docs[d.doc].title) +
          "</h2><pre>" +
          esc(docs[d.doc].text) +
          "</pre>",
      );
    if (d.again != null) await save(docs[d.again].title, docs[d.again].text);
    if (d.retry) {
      await api("/attempts/" + d.retry + "/retry", {});
      await poll(d.retry, version);
    }
  } catch (err) {
    modal(esc(err.message));
  }
};
window.onhashchange = render;
login();
