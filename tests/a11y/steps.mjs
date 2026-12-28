// One step of a state in states.json, run in the page. Shared by run-axe.mjs and the snippet extraction
// (tests/snippets/extract.mjs), so both bring a page into a state the same way. Each step throws when its target is
// missing or cannot take the value (a select without that option, a range outside its limits), so a renamed id fails
// the run instead of silently checking the default state.
export const STEP = `(step) => {
  const need = sel => document.querySelector(sel) ?? (() => { throw new Error("no element for " + sel); })();
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
  if (step.click) need(step.click).click();
  else if (step.note) need('button.ex-info[aria-controls="' + step.note + '"]').click();
  else if (step.range) { const e = need(step.range[0]); e.value = step.range[1];
    if (e.value !== String(step.range[1])) throw new Error(step.range[0] + " cannot take " + step.range[1]); fire(e, "input"); }
  else if (step.number) { const e = need(step.number[0]); e.value = step.number[1]; fire(e, "input"); }
  else if (step.select) { const e = need(step.select[0]);
    if (![...e.options].some(o => o.value === String(step.select[1]))) throw new Error(step.select[0] + " has no option " + step.select[1]);
    e.value = step.select[1]; fire(e, "change"); }
  else throw new Error("unknown step " + JSON.stringify(step));
}`;

export const playStep = (page, step) => page.eval(`(${STEP})(${JSON.stringify(step)})`);
