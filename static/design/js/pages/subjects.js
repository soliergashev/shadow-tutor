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
    ui.dialog({ title: "Create a subject", sub: "Name it now. You can add materials next.", body: `<form id="subject-form" class="form" novalidate>
      <label for="subject-title">Subject name</label><input id="subject-title" name="title" maxlength="48" autocomplete="off" placeholder="For example, Databases">
      <p class="field-error" id="subject-error" role="alert" hidden></p>
      <label for="subject-desc">What do you want to learn? <small>Optional</small></label><textarea id="subject-desc" name="description" rows="3" maxlength="140"></textarea></form>`,
      foot: ui.button("Cancel", { act: "close-dialog" }) + `<button class="btn primary" type="submit" form="subject-form"><span>Create subject</span></button>` });
  }
};
