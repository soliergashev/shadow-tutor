/* Reusable pieces. Each returns an HTML string; behaviour is attached through
   data-act attributes, handled in js/app.js. */
window.ST = window.ST || {};
ST.esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
ST.$ = (s, root = document) => root.querySelector(s);
ST.$$ = (s, root = document) => [...root.querySelectorAll(s)];
ST.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
ST.calm = () => document.documentElement.classList.contains("calm") || matchMedia("(prefers-reduced-motion: reduce)").matches;

ST.STATUS = {
  mastered: { label: "Mastered", icon: "check" },
  improving: { label: "Improving", icon: "trend" },
  learning: { label: "Learning", icon: "clock" },
  struggling: { label: "Struggling", icon: "alert" },
  unassessed: { label: "Unassessed", icon: "circle" }
};

ST.ui = (() => {
  const { esc, icon } = ST;
  const ui = {
    status: (s, text) => `<span class="status" data-status="${s}">${icon(ST.STATUS[s].icon, 14)}${esc(text || ST.STATUS[s].label)}</span>`,
    progress: (pct, label) => `<div class="progress" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>`,
    button: (text, { act, kind = "secondary", ico, data = "", disabled, type = "button" } = {}) =>
      `<button type="${type}" class="btn ${kind}"${act ? ` data-act="${act}"` : ""} ${data}${disabled ? " disabled" : ""}>${ico ? icon(ico, 17) : ""}<span>${esc(text)}</span></button>`,
    iconButton: (label, ico, act, data = "") => `<button type="button" class="icon-btn" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}" ${data}>${icon(ico, 18)}</button>`,
    empty: (ico, title, text, action = "") => `<div class="empty"><span class="empty-mark">${icon(ico, 24)}</span><h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`,
    error: (title, text, act, data = "") => `<div class="notice bad" role="alert">${icon("alert", 20)}<div><b>${esc(title)}</b><p>${esc(text)}</p></div>${ui.button("Try again", { act, ico: "refresh", data })}</div>`,
    skeleton: (lines = 3) => `<div class="skeleton" aria-label="Loading" role="status">${Array.from({ length: lines }, (_, i) => `<i style="width:${[92, 74, 84, 58, 66][i % 5]}%"></i>`).join("")}</div>`,
    logo: (size = 34) => `<img class="logo-mark" src="/static/design/assets/logo-mark.svg" width="${size}" height="${size}" alt="">`,
    sample: (text = "Illustrative sample data") => `<span class="sample">${esc(text)}</span>`,

    /* Signature: the solid bar is accuracy, the bar behind it is confidence. */
    shadowBar: (accuracy, confidence) => `
      <div class="shadow-bar" role="img" aria-label="Accuracy ${accuracy}%, confidence ${confidence}%">
        <i class="conf" style="width:${confidence}%"></i><i class="acc" style="width:${accuracy}%"></i>
      </div>
      <div class="shadow-key"><span><i class="k-acc"></i>Accuracy ${accuracy}%</span><span><i class="k-conf"></i>Confidence ${confidence}%</span></div>`,

    options: (options, { name, chosen, result, disabled }) => `<div class="options" role="radiogroup" aria-label="Answers">${options.map((o) => {
      let state = "";
      if (result) state = o.id === result.answer ? "right" : o.id === result.chosen ? "wrong" : "muted";
      const tag = state === "right" ? (result.correct ? "Your answer, correct" : "Correct answer") : state === "wrong" ? "Your answer" : "";
      return `<label class="option ${state}"><input type="radio" name="${name}" value="${o.id}"${chosen === o.id ? " checked" : ""}${result || disabled ? " disabled" : ""}>
        <span class="dot">${state === "right" ? icon("check", 14) : state === "wrong" ? icon("x", 14) : ""}</span>
        <span class="option-text">${esc(o.text)}${tag ? `<small>${tag}</small>` : ""}</span></label>`;
    }).join("")}</div>`,

    confidence: (value, id = "confidence", disabled) => `<div class="confidence">
      <div class="confidence-top"><label for="${id}">How confident are you?</label><output for="${id}" id="${id}-out">${value}%</output></div>
      <input type="range" id="${id}" min="0" max="100" step="5" value="${value}" style="--v:${value}%"${disabled ? " disabled" : ""}>
      <div class="confidence-ends" aria-hidden="true"><span>Just guessing</span><span>Certain</span></div></div>`,

    agentStep: (s, state) => `<li class="${state}"><span class="step-mark">${state === "done" ? icon("check", 13) : ""}</span>
      <div><b>${esc(s.title)}</b><small>${esc(state === "running" ? "Working" : s.detail)}</small></div>
      <time>${state === "done" ? (s.ms / 1000).toFixed(1) + " s" : ""}</time></li>`,

    subjectCard: (s, compact) => `<article class="subject-card">
      <img src="/static/design/assets/subject-${s.art}.svg" alt="" width="320" height="132">
      <div class="subject-body"><h3>${esc(s.title)}</h3>${compact ? "" : `<p>${esc(s.description)}</p>`}
        ${s.total ? `<div class="row"><span>${s.mastered} of ${s.total} concepts mastered</span><b>${s.progress}%</b></div>${ui.progress(s.progress, s.title + " progress")}`
          : `<div class="row"><span>No concepts yet</span></div>${ui.progress(0, s.title + " progress")}`}
        ${compact ? "" : `<dl class="facts"><div><dt>Documents</dt><dd>${s.documents}</dd></div><div><dt>Last studied</dt><dd>${esc(s.last)}</dd></div></dl>`}
        <button type="button" class="btn secondary wide" data-act="open-subject" data-id="${s.id}"><span>${s.total ? "Continue learning" : "Add materials"}</span><span class="sr"> ${esc(s.title)}</span></button>
      </div></article>`,

    attempt: (a) => `<button type="button" class="attempt" data-act="open-attempt" data-id="${a.id}">
      <span class="mark ${a.correct ? "ok" : "no"}">${icon(a.correct ? "check" : "x", 14)}</span>
      <span class="attempt-text"><b>${esc(a.question)}</b><small>${esc(a.when)}. ${a.correct ? "Correct" : "Incorrect"}, ${a.confidence}% confident</small></span>${icon("right", 16)}</button>`
  };

  /* ---- Dialogs and toasts ---- */
  ui.dialog = ({ title, body, foot = "", kind = "modal", sub = "" }) => {
    ui.close();
    const d = document.createElement("dialog");
    d.className = "dlg " + kind;
    d.id = "dialog";
    d.setAttribute("aria-labelledby", "dlg-title");
    d.innerHTML = `<header><div><h2 id="dlg-title">${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ""}</div>${ui.iconButton("Close", "x", "close-dialog")}</header>
      <div class="dlg-body">${body}</div>${foot ? `<footer>${foot}</footer>` : ""}`;
    d.addEventListener("click", (e) => { if (e.target === d) ui.close(); });
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
    return d;
  };
  ui.close = () => { const d = ST.$("#dialog"); if (d) { d.close(); d.remove(); } };
  ui.toast = (text, kind = "good") => {
    const t = document.createElement("div");
    t.className = "toast " + kind;
    t.innerHTML = `${icon(kind === "good" ? "check" : "alert", 17)}<span>${esc(text)}</span>`;
    ST.$("#toasts").append(t);
    setTimeout(() => t.remove(), 4200);
  };
  return ui;
})();
