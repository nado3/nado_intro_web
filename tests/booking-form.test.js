const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('script.js');
const api = import('data:text/javascript;base64,' + Buffer.from(read('api/submit.js')).toString('base64'));
const now = Date.parse('2026-12-20T09:00:00+09:00');
function section(from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

const formSource = [
  read('lesson-time-policy.js'),
  section('const DURATIONS', 'const ANALYTICS_FORM_ID'),
  section('function labelFor', 'function renderHistory'),
  section('function checkValid', 'function setNextState'),
  section('async function submitToJotform', 'let alreadySubmitted'),
  section('function compactFirstLessonSummary', 'async function showSuccess')
].join('\n');

function createForm({ trial = false, region = 'Seoul', area = '서초', plan = 'standard', time = '15:30',
  start = '14:30', end = '17:30', available = 180, nestedOnly = false } = {}) {
  const location = new URL(trial ? 'https://hellonado.com/trial.html' : 'https://hellonado.com/apply.html');
  const slot = {
    source: 'teacher-directory', source_kind: 'live', mode: trial ? 'trial' : 'regular',
    teacher_id: '123e4567-e89b-42d3-a456-426614174000', teacher_name: 'Test',
    plan, region, area, day: '목', start, end, available_minutes: available, preferred_time: time
  };
  const query = new URLSearchParams(slot);
  query.set('time_choices', JSON.stringify(['?' + query]));
  query.set('preferred_date', '2026-12-31');
  if (nestedOnly) query.delete('preferred_time');
  location.search = query;
  const elements = {};
  let submitted;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [Clock.now()])); }
    static now() { return now; }
  }
  const context = vm.createContext({
    window: { location }, location, Date: Clock, URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
    document: {
      body: { dataset: { mode: slot.mode } }, addEventListener() {},
      getElementById(id) { return elements[id] ||= { parentElement: {} }; }
    },
    navigator: { onLine: true },
    async fetch(url, { body }) {
      submitted = body;
      return { ok: true, async json() { return { success: true }; } };
    }
  });
  const run = code => vm.runInContext(code, context, { timeout: 1000 });
  run(formSource);
  return {
    run, elements,
    async submit() {
      await run("answers.contact = { name: 'Test', phone: '01000000000' }; submitToJotform(answers)");
      assert.equal((await api).parseDirectSelection(submitted, { now }).ok, true);
      return submitted;
    }
  };
}

test('direct regular and trial forms keep exactly one Seoul label without loading the catalog', async () => {
  const labels = ['3호선 인근', '강남', '대치', '서초', '선유도', '신촌', '양천구', '영등포구', '용산', '잠실', '한티', '합정', '홍대', '성수'];
  for (const trial of [false, true]) {
    for (const area of labels) {
      const form = createForm({ area, trial });
      const back = new URL(form.run('directoryReturnHref()'), 'https://hellonado.com/');
      assert.equal(back.searchParams.get('seoul_area'), area);
      assert.equal(back.searchParams.get('region'), 'Seoul');
      const body = await form.submit();
      assert.equal(body.get('submission[33]'), '서울 / ' + area);
      assert.equal(body.get('submission[44]'), area);
      assert.equal(body.get('submission[32]'), '목요일 14:30–17:30');
      assert.equal(body.get('submission[34]'), '2026-12-31');
      const notes = body.get('submission[28]');
      assert.ok(notes.includes('[첫 수업 희망 시간]\n2026-12-31 (목) 15:30\n\n'));
      assert.ok(notes.endsWith('selected_area=' + area + '\npreferred_time=15:30'));
      assert.equal(form.run('applicationSummaryMarkup()').split(area).length, 2);
    }
  }
});

test('two hours must fit from the selected start and the confirmation follows duration changes', () => {
  const form = createForm({ plan: 'premium' });
  assert.equal(form.run('canChooseTwoHours()'), true);
  assert.equal(form.run("activeSteps.some(s => s.key === 'schedule')"), false);
  for (const [index, end] of [[0, '16:30'], [1, '17:30'], [0, '16:30']]) {
    const expected = '2026-12-31 (목) 15:30–' + end;
    form.run('answers.duration.index = ' + index + '; updateDirectorySelectionDetails()');
    assert.equal(form.elements.directorySelectionTime.textContent, expected);
    assert.equal(form.elements.directorySelectionPlan.textContent, '프리미엄 · 주 1회 · ' + (index + 1) + '시간');
    assert.equal(form.elements.directorySelectionArea.textContent, '서울 · 서초');
    const markup = form.run('applicationSummaryMarkup()');
    assert.ok(markup.includes(expected));
    assert.ok(!markup.includes('14:30'));
  }
  for (const options of [{ time: '16:00' }, { time: '16:30' }, { trial: true }]) {
    const blocked = createForm(options);
    assert.equal(blocked.run('canChooseTwoHours()'), false);
    assert.equal(blocked.run("answers.duration.index = 1; checkValid({type:'duration', key:'duration', required:true})"), false);
  }
});

test('both designated Songdo areas keep the regular discount and all trials keep their original rate', async () => {
  for (const [plan, fee] of [['economy', 140000], ['standard', 180000], ['premium', 220000]]) {
    for (const trial of [false, true]) {
      for (const area of ['IGC 인천글로벌캠퍼스', '트리플스트리트', '송도 내 협의']) {
        const form = createForm({ trial, region: 'Songdo', area, plan });
        const discount = area.includes('협의') ? 0 : 10000;
        assert.equal(form.run('calcPrice(answers.tier, 0, answers.frequency)'), trial ? fee / 4 : fee - discount);
        const body = await form.submit();
        const display = area === '트리플스트리트' ? '송도 트리플스트리트'
          : (area === '송도 내 협의' && !trial ? area + ' (최종 장소 조율)' : area);
        assert.equal(body.get('submission[44]'), display);
        assert.equal(body.get('submission[33]').split(area).length, 2);
        assert.equal(body.get('submission[62]'), plan === 'premium' ? 'premium_inquiry' : 'directory_selected');
      }
    }
  }
});

test('legacy links keep a valid nested start, midnight ending, and legacy multi-area metadata', async () => {
  const midnight = createForm({ start: '21:00', time: '22:00', end: '24:00', nestedOnly: true });
  assert.equal(midnight.run('canChooseTwoHours()'), true);
  assert.equal(midnight.run('answers.duration.index = 1; firstLessonRangeLabel()'), '2026-12-31 (목) 22:00–24:00');
  const early = createForm({ start: '08:00', time: '08:30', end: '11:00' });
  assert.equal(early.run("activeSteps.some(s => s.key === 'schedule')"), true);
  const legacy = createForm({ area: '강남 · 신촌', nestedOnly: true });
  assert.doesNotMatch((await legacy.submit()).get('submission[28]'), /preferred_time=/);
});
