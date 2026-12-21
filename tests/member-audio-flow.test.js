const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { setImmediate: flush } = require("node:timers/promises");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "member.html"), "utf8");
const script = fs.readFileSync(path.join(root, "js", "audio-practice.js"), "utf8");

// Only create controls that actually exist in the student page. A missing
// element must break initialization here just as it would in the browser.
function controls() {
  const nodes = {};
  for (const match of html.matchAll(/<[^>]*\sid="([^"]+)"[^>]*>/g)) {
    const [tag, id] = match;
    const classes = new Set((tag.match(/class="([^"]+)"/)?.[1] || "").split(/\s+/));
    const firstOption = tag.startsWith("<select") && html.slice(match.index + tag.length).match(/^\s*<option value="([^"]*)"/);
    const events = {};
    nodes[id] = {
      style: {}, checked: false, value: firstOption?.[1] || "",
      classList: {
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
      },
      hidden: () => classes.has("hidden"),
      addEventListener: (name, handler) => { events[name] = handler; },
      emit: (name, event) => events[name](event),
      scrollIntoView() {}, removeAttribute() {},
    };
  }
  return nodes;
}

const standard = { plan: "standard", weekly_limit: 5, used: 1, remaining: 4, max_recording_seconds: 90 };

async function openPractice({ assigned = true, consent = { voice_ai_consent: true }, access = standard, search = "" } = {}) {
  const ui = controls();
  const calls = [];
  const rows = {
    student_records: { id: "student", status: "active" },
    student_assignments: assigned ? { id: "assignment", plan: "standard" } : null,
    audio_consents: consent,
    practice_modules: ["standard", "premium"].map(plan => ({
      id: plan, min_plan: plan, category: "Travel", level: "basic", title_ko: plan, prompt_en: "Where to?",
    })),
    practice_progress: [], audio_submissions: [],
    portal_notifications: [{ id: "notice", title: "Feedback ready" }],
  };
  const client = {
    from(table) {
      assert.ok(Object.hasOwn(rows, table), table);
      const query = { data: rows[table] };
      for (const method of ["select", "eq", "order", "limit", "maybeSingle"]) query[method] = () => query;
      return query;
    },
    async rpc(name, params) {
      calls.push({ name, ...params });
      if (name === "get_practice_access_summary") return { data: await access };
      if (name === "save_audio_consent") return { data: { voice_ai_consent: true } };
      throw new Error("Unexpected RPC " + name);
    },
  };
  const NadoMember = {
    client, requireRole: async () => ({ session: { user: { id: "account" } } }),
    planLabel: String, escapeHtml: String, formatDateTime: String, toast() {},
  };
  vm.runInNewContext(script, {
    window: { NadoMember, addEventListener() {}, clearInterval, setTimeout: fn => fn() },
    document: { getElementById: id => ui[id] || null },
    location: { search }, URLSearchParams,
  }, { filename: "audio-practice.js" });
  await flush();
  return { ui, calls };
}

test("Standard stays selectable when plan access arrives after curriculum and notifications", async () => {
  let release;
  const access = new Promise(resolve => { release = resolve; });
  const { ui } = await openPractice({ access });
  release(standard);
  await flush();
  assert.equal(ui.practiceAppPanel.hidden(), false);
  assert.equal(ui.audioConsentPanel.hidden(), true);
  assert.equal(ui.practicePlanLabel.textContent, "standard");
  assert.match(ui.studentNotificationList.innerHTML, /Feedback ready/);
  const grid = ui.practiceModuleGrid;
  const cards = [...grid.innerHTML.matchAll(/<button\b[^>]*data-select-practice="([^"]+)"[^>]*>/g)];
  assert.equal(cards.length, 2);
  assert.doesNotMatch(cards.find(([, plan]) => plan === "standard")[0], /aria-disabled="true"|\slocked\b/);
  assert.match(cards.find(([, plan]) => plan === "premium")[0], /aria-disabled="true"/);
  const choose = plan => grid.emit("click", { target: { closest: () => ({ dataset: { selectPractice: plan } }) } });
  choose("premium");
  assert.equal(ui.selectedPracticePanel.hidden(), true);
  choose("standard");
  assert.equal(ui.selectedPracticePanel.hidden(), false);
  assert.equal(ui.selectedPracticePromptEn.textContent, "Where to?");
});

test("a student without a regular assignment cannot open practice or grant consent", async () => {
  const { ui, calls } = await openPractice({ assigned: false });
  assert.equal(ui.practiceAppPanel.hidden(), true);
  assert.equal(ui.audioConsentPanel.hidden(), true);
  assert.match(ui.studentAudioList.innerHTML, /정규.*배정/);
  assert.match(ui.studentNotificationList.innerHTML, /Feedback ready/);
  assert.equal(calls.some(call => call.name === "get_practice_access_summary"), false);
});

test("withdrawn consent and unconfirmed guardian consent keep the recorder hidden", async () => {
  for (const consent of [
    { voice_ai_consent: true, withdrawn_at: "2026-12-20T00:00:00Z" },
    { voice_ai_consent: true, is_under_14: true, guardian_consent_confirmed: false },
  ]) {
    const { ui, calls } = await openPractice({ consent, search: "?module=standard" });
    await ui.refreshAudioList.emit("click");
    assert.equal(calls.some(call => call.name === "get_practice_access_summary"), false);
    assert.equal(ui.selectedPracticePanel.hidden(), true);
    assert.equal(ui.audioConsentPanel.hidden(), false);
    assert.equal(ui.practiceAppPanel.hidden(), true);
  }
});

test("under-14 practice requires both student consent and guardian confirmation", async () => {
  const { ui, calls } = await openPractice({ consent: null, search: "?module=standard" });
  const saves = () => calls.filter(call => call.name === "save_audio_consent");
  assert.equal(ui.audioConsentPanel.hidden(), false);
  assert.equal(ui.practiceAppPanel.hidden(), true);
  ui.audioAgeGroup.value = "under14";
  ui.audioAgeGroup.emit("change");
  assert.equal(ui.guardianConsentLabel.hidden(), false);
  ui.guardianConsentCheck.checked = true;
  await ui.saveAudioConsent.emit("click");
  ui.guardianConsentCheck.checked = false;
  ui.audioConsentCheck.checked = true;
  await ui.saveAudioConsent.emit("click");
  assert.equal(saves().length, 0);
  assert.equal(ui.practiceAppPanel.hidden(), true);
  ui.guardianConsentCheck.checked = true;
  await ui.saveAudioConsent.emit("click");
  assert.deepEqual(saves(), [{ name: "save_audio_consent", student_under_14: true, guardian_confirmed: true }]);
  assert.equal(ui.audioConsentPanel.hidden(), true);
  assert.equal(ui.practiceAppPanel.hidden(), false);
  assert.equal(ui.selectedPracticePanel.hidden(), false);
  assert.equal(ui.selectedPracticePromptEn.textContent, "Where to?");
});
