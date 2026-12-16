/* Page 2: My Subjects. */
window.ST = window.ST || {}; ST.pages = ST.pages || {};
ST.pages.subjects = {
  title: "My Subjects", crumbs: () => [["My Subjects"]],
  render() {
    const { ui } = ST, list = ST.state.boot.subjects;
    return `<div class="page"><header class="page-head"><div><h1>My Subjects</h1><p>Everything you're learning, built from the materials you added.</p></div>${ui.button("Create new subject", { act: "new-subject", kind: "primary", ico: "plus" })}</header>
      <div class="subject-grid">${list.map((s) => ui.subjectCard(s)).join("")}</div></div>`;
  },
  newSubject() {
    const { ui } = ST;
    ui.dialog({ title: "Create a subject", sub: "Describe a goal and Shadow Tutor writes the lessons, or add your own files later.", body: `<form id="subject-form" class="form" novalidate>
      <label for="subject-title">Subject name</label><input id="subject-title" name="title" maxlength="48" autocomplete="off" placeholder="For example, Spanish for travel">
      <p class="field-error" id="subject-error" role="alert" hidden></p>
      <label for="subject-desc">What do you want to learn?</label><textarea id="subject-desc" name="description" rows="2" maxlength="140" placeholder="For example, hold simple conversations in Spanish when travelling"></textarea>
      <label for="subject-level">Your level</label><select id="subject-level" name="level"><option value="">No goal, I'll upload files</option><option selected>Beginner</option><option>Intermediate</option><option>Advanced</option></select>
      <label for="subject-prefs">How do you like to learn? <small>Optional</small></label><textarea id="subject-prefs" name="preferences" rows="2" maxlength="300" placeholder="For example, short lessons, lots of examples, focus on food and directions"></textarea>
      <p class="muted small">With a goal and a level, lessons are written by Claude from what Shadow Tutor remembers about you in Cognee: your goal, preferences and quiz results.</p></form>`,
      foot: ui.button("Cancel", { act: "close-dialog" }) + `<button class="btn primary" type="submit" form="subject-form"><span>Create subject</span></button>` });
  }
};
