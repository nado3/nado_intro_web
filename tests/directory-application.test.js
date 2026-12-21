const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const applicationSource = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const helperStart = applicationSource.indexOf('const DIRECTORY_PLAN_LABELS');
const helperEnd = applicationSource.indexOf('const DIRECTORY_SELECTION');
const helperSource = applicationSource.slice(helperStart, helperEnd)
  + '\nthis.parseDirectorySelectionForTest = parseDirectorySelection;'
  + '\nthis.nextDirectoryWeekdayForTest = nextDirectoryWeekday;'
  + '\nthis.isValidDirectoryStartDateForTest = isValidDirectoryStartDate;'
  + '\nthis.isSongdoDiscountAreaListForTest = isSongdoDiscountAreaList;'
  + '\nthis.directoryReturnHrefForTest = directoryReturnHrefFor;';
const context = vm.createContext({ Object, String, Number, Date, Array, Set, URLSearchParams });
vm.runInContext(helperSource, context);

function directoryParams(overrides) {
  return new URLSearchParams({
    source: 'teacher-directory',
    teacher_id: 'preview-amy',
    teacher_name: 'Amy',
    plan: 'economy',
    region: 'Songdo',
    day: '월요일',
    start: '13:00',
    end: '15:00',
    available_minutes: '120',
    area: '트리플스트리트',
    mode: 'regular',
    source_kind: 'snapshot',
    ...overrides
  });
}

function selection(overrides = {}, options = {}) {
  return context.parseDirectorySelectionForTest('?' + directoryParams(overrides), {
    pageMode: 'regular',
    localTestMode: true,
    ...options
  });
}

test('a local snapshot selection is normalized into safe application data', () => {
  const result = selection();
  assert.equal(result.teacherId, 'preview-amy');
  assert.equal(result.plan, '이코노미');
  assert.equal(result.region, 'Songdo');
  assert.equal(result.day, '월');
  assert.equal(result.timeLabel, '월요일 13:00–15:00');
  assert.equal(result.availableMinutes, 120);
});

test('regular and paid trial links can defer plan selection to the available teacher plans', () => {
  for (const mode of ['regular', 'trial']) {
    const deferred = plan_options => selection({ mode, plan: '', plan_options }, { pageMode: mode });
    const result = deferred('economy,standard');
    assert.equal(result.plan, undefined);
    assert.deepEqual(Array.from(result.planOptions), ['이코노미', '스탠다드']);
    assert.deepEqual(Array.from(deferred('economy,premium').planOptions), ['이코노미', '프리미엄']);
    for (const invalid of ['', 'economy,unknown', 'economy,', 'constructor']) {
      assert.equal(deferred(invalid), null);
    }
  }
});

test('prototype property names cannot become directory plans or weekdays', () => {
  assert.equal(selection({ plan: 'constructor' }), null);
  assert.equal(selection({ plan: 'toString' }), null);
  assert.equal(selection({ day: 'constructor' }), null);
  assert.equal(selection({ day: 'toString' }), null);
});

test('snapshot teacher selections are rejected outside local test mode', () => {
  assert.equal(selection({}, { localTestMode: false }), null);
});

test('live teacher selections require a UUID and matching application mode', () => {
  const uuid = '123e4567-e89b-42d3-a456-426614174000';
  assert.equal(selection({ source_kind: 'live', teacher_id: uuid }, { localTestMode: false }).teacherId, uuid);
  assert.equal(selection({ source_kind: 'live', teacher_id: 'preview-amy' }, { localTestMode: false }), null);
  assert.equal(selection({ mode: 'trial' }, { pageMode: 'regular' }), null);
});

test('trial links in Seoul and Songdo are paid, including legacy free links, and require valid times', () => {
  const trial = fields => selection({ mode: 'trial', ...fields }, { pageMode: 'trial' });
  for (const [region, area] of [['Seoul', '강남'], ['Songdo', '송도 내 협의'], ['Songdo', '트리플스트리트']]) {
    for (const flags of [{}, { trial_type: 'free' }, { trial_type: 'paid' }]) {
      const result = trial({ region, area, plan: 'standard', ...flags });
      assert.equal(result.trialType, 'paid');
      assert.equal(result.plan, '스탠다드');
      assert.equal(result.region, region);
      assert.equal(result.area, area);
    }
  }
  assert.equal(trial({ region: 'unknown' }), null);
  assert.equal(trial({ area: '' }), null);
  for (const parse of [selection, trial]) {
    assert.equal(parse({ end: '12:30', available_minutes: '120' }), null);
    assert.equal(parse({ end: '13:45', available_minutes: '45' }), null);
  }
});

test('available minutes must match the selected time window', () => {
  assert.equal(selection({ available_minutes: '60' }), null);
  assert.equal(selection({ end: '14:00', available_minutes: '60' }).availableMinutes, 60);
});

test('direct applications use the next local matching weekday and reject other weekdays', () => {
  const localTuesday = new Date(2026, 8, 15, 23, 30);
  assert.equal(context.nextDirectoryWeekdayForTest('목', localTuesday), '2026-09-17');
  assert.equal(context.nextDirectoryWeekdayForTest('화', localTuesday), '2026-09-22');
  assert.equal(context.isValidDirectoryStartDateForTest('2026-09-17', '목', localTuesday), true);
  assert.equal(context.isValidDirectoryStartDateForTest('2026-09-18', '목', localTuesday), false);
  assert.equal(context.isValidDirectoryStartDateForTest('2026-09-10', '목', localTuesday), false);
});

test('Songdo discount applies only when every possible area is designated', () => {
  assert.equal(context.isSongdoDiscountAreaListForTest(['IGC 인천글로벌캠퍼스']), true);
  assert.equal(context.isSongdoDiscountAreaListForTest(['IGC 인천글로벌캠퍼스', '송도 트리플스트리트']), true);
  assert.equal(context.isSongdoDiscountAreaListForTest(['송도 내 협의']), false);
  assert.equal(context.isSongdoDiscountAreaListForTest(['IGC 인천글로벌캠퍼스', '송도 내 협의']), false);
});

test('return links preserve the selected region and reopen the teacher list', () => {
  const regular = selection({ plan: '', plan_options: 'economy,standard' });
  assert.equal(
    context.directoryReturnHrefForTest(regular, false, ''),
    'teachers.html?region=Songdo#teacherDirectory'
  );

  const paidTrial = selection({
    mode: 'trial',
    trial_type: 'paid',
    plan: 'standard',
    region: 'Seoul',
    area: '강남'
  }, { pageMode: 'trial' });
  assert.equal(
    context.directoryReturnHrefForTest(paidTrial, true, '플랜 선택 체험'),
    'teachers.html?finder=trial&trial_type=paid&plan=standard&region=Seoul#teacherDirectory'
  );
});

// Exercise the form's actual initialization, summary rendering, and final click.
// Keep network calls and unrelated screens out of this test.
function openForm(mode, fields) {
  const location = new URL(mode === 'trial' ? 'https://hellonado.com/trial.html' : 'https://hellonado.com/apply.html');
  if (fields) location.search = directoryParams({
    source_kind: 'live', teacher_id: '123e4567-e89b-42d3-a456-426614174000',
    mode, preferred_time: '13:00', preferred_date: '2026-12-28', ...fields
  });
  const elements = {
    directorySelectionSummary: { hidden: true, querySelector() { return null; } },
    nextBtn: { dataset: {}, addEventListener(event, handler) { this[event] = handler; } }
  };
  const calls = [];
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [Clock.now()])); }
    static now() { return Date.parse('2026-12-20T09:00:00+09:00'); }
  }
  const form = vm.createContext({
    URL, URLSearchParams, location, window: { location }, Date: Clock,
    document: {
      body: { dataset: { mode }, classList: { add() {} } }, addEventListener() {},
      getElementById(id) { return elements[id] ||= { parentElement: {} }; }
    },
    showSuccess() { calls.push('direct'); },
    startTeacherMatching() { calls.push('search'); },
    trackFormEvent() {}
  });
  const run = code => vm.runInContext(code, form, { timeout: 1000 });
  run(fs.readFileSync(path.join(root, 'lesson-time-policy.js'), 'utf8'));
  run(applicationSource.slice(0, applicationSource.indexOf('function renderHistory()')));
  run(applicationSource.slice(applicationSource.indexOf('function checkValid('), applicationSource.indexOf('function setNextState(')));
  run(applicationSource.slice(applicationSource.indexOf("nextBtn.addEventListener('click'"), applicationSource.indexOf("skipBtn.addEventListener('click'")));
  return { run, elements, calls };
}

test('direct links show the selected teacher, place, date and Standard plan, then skip matching', () => {
  for (const mode of ['regular', 'trial']) {
    const trial = mode === 'trial';
    for (const [region, area, label] of [['Songdo', '트리플스트리트', '송도 트리플스트리트'], ['Seoul', '강남', '서울 · 강남']]) {
      const { run, elements, calls } = openForm(mode, {
        region, area, plan: 'standard', plan_options: 'economy,standard,premium', age_group: '중고등학생'
      });
      assert.equal(elements.directorySelectionSummary.hidden, false);
      assert.equal(elements.directorySelectionTitle.textContent, 'Amy 선생님');
      assert.equal(elements.directorySelectionTime.textContent, '2026-12-28 (월) 13:00–14:00');
      assert.equal(elements.directorySelectionArea.textContent, label);
      assert.equal(elements.directorySelectionPlan.textContent, trial ? '스탠다드 · 1회 체험 · 1시간' : '스탠다드 · 주 1회 · 1시간');
      const steps = Array.from(run('activeSteps.map(s => s.key)'));
      assert.deepEqual(steps.slice(0, 2), ['ageGroup', 'tier']);
      assert.equal(steps.includes('duration'), !trial);
      for (const key of ['trialType', 'matchingMethod', 'place', 'startDate', 'schedule']) assert.ok(!steps.includes(key));
      assert.equal(run("Object.keys(PLAN_GROUP).filter(canChoosePlan).join()"), '스탠다드');
      assert.equal(run('canChooseTwoHours()'), !trial);
      assert.equal(run('calcPrice(answers.tier, 0, answers.frequency)'), trial ? 45000 : region === 'Songdo' ? 170000 : 180000);
      const back = new URL(run('directoryReturnHref()'), 'https://hellonado.com/');
      assert.equal(back.searchParams.get('plan'), 'standard');
      assert.equal(back.searchParams.get('region'), region);
      assert.equal(back.searchParams.get('age_group'), '중고등학생');
      assert.equal(back.searchParams.get('trial_type'), trial ? 'paid' : null);
      run('current = activeSteps.length - 1; answers.payment = true');
      elements.nextBtn.click();
      elements.nextBtn.click();
      assert.deepEqual(calls, ['direct']);
    }
    const recommended = openForm(mode);
    assert.equal(recommended.elements.directorySelectionSummary.hidden, true);
    recommended.run("current = activeSteps.length - 1; answers.tier = '스탠다드'; answers.payment = true");
    recommended.elements.nextBtn.click();
    assert.deepEqual(recommended.calls, ['search']);
  }
});

test('an adult can choose only offered plans and a late start disables two hours', () => {
  const { run } = openForm('regular', {
    plan: '', plan_options: 'economy,premium', age_group: '20대', preferred_time: '13:30'
  });
  assert.equal(run('canChooseTwoHours()'), false);
  assert.equal(run("Object.keys(PLAN_GROUP).filter(canChoosePlan).join()"), '이코노미,프리미엄');
  assert.equal(run("answers.ageGroup = '초등학생 이하'; applyStudentAgePolicy(); checkValid(activeSteps[0])"), false);
});

test('direct application pages share versioned, locally available assets and accessible controls', () => {
  const applyHtml = fs.readFileSync(path.join(root, 'apply.html'), 'utf8');
  const trialHtml = fs.readFileSync(path.join(root, 'trial.html'), 'utf8');
  assert.match(applyHtml, /id="directorySelectionSummary"/);
  assert.match(trialHtml, /id="directorySelectionSummary"/);
  assert.match(applyHtml, /teachers\.html\?finder=region#teacherRegionPicker" data-directory-return/);
  assert.match(trialHtml, /teachers\.html\?finder=trial#teacher-finder" data-directory-return/);
  for (const file of ['style.css', 'directory-application.css', 'responsive-overrides.css', 'script.js']) {
    assert.ok(fs.statSync(path.join(root, file)).size > 0, file);
    const attr = file.endsWith('.js') ? 'src' : 'href';
    const version = new RegExp(attr + '="' + file.replace('.', '\\.') + '\\?v=([\\w.-]+)"', 'g');
    const versions = html => Array.from(html.matchAll(version), match => match[1]);
    assert.equal(versions(applyHtml).length, 1, file);
    assert.deepEqual(versions(trialHtml), versions(applyHtml), file);
  }
  assert.match(applyHtml, /@supabase\/supabase-js@2\.57\.4/);
  assert.match(trialHtml, /@supabase\/supabase-js@2\.57\.4/);
  assert.match(applicationSource, /step\.options\.filter\(option => canChoosePlan\(option\.name\)\)/);
  assert.match(applicationSource, /duration: \{ index: 0 \}/);
  assert.match(applyHtml, /id="directoryDurationPicker"/);
  assert.doesNotMatch(applicationSource, /DIRECTORY_SELECTION\.plan \+ ' · 수업 시간 선택'/);
  assert.doesNotMatch(applicationSource, /1시간으로 선택되어 있어요/);
  assert.doesNotMatch(applicationSource, /기본은 1시간이에요/);
  assert.match(applicationSource, /selectionTitle\.textContent = DIRECTORY_SELECTION\.teacherName \+ ' 선생님'/);
  assert.doesNotMatch(applyHtml, /id="directorySelectionTeacher"/);
  assert.match(applicationSource, /const tierChanged = answers\.tier !== el\.dataset\.value;\s*if \(tierChanged\) answers\.payment = false;/);
  assert.match(applicationSource, /s\.key !== 'trialType'/);
  assert.doesNotMatch(applicationSource, /class="inline-duration-picker"/);
  assert.match(applicationSource, /disabled aria-disabled="true"/);
  assert.match(applicationSource, /selectedAreaDisplay = normalizedAreas\.join\(' 또는 '\)/);
  assert.match(applicationSource, /\(최종 장소 조율\)/);
  assert.match(applicationSource, /bubble\.textContent = text/);
  assert.match(applicationSource, /text \+ ' 답변 수정'/);
  assert.doesNotMatch(applicationSource, /history-edit-label/);
  assert.doesNotMatch(applicationSource, /editLabel\.textContent = '수정'/);
  assert.match(applicationSource, /const href = directoryReturnHref\(\);[\s\S]*?link\.href = href/);
  assert.match(applicationSource, /centerCurrentQuestion\(\)/);
  assert.match(applicationSource, /첫 번째 수업 시간대만 신청해 주세요/);
  assert.match(applicationSource, /두 번째 수업 시간은 선생님 확정 시 조율합니다/);
  assert.doesNotMatch(applicationSource, /item\.innerHTML = '<div class="history-bubble">'/);
  assert.match(applicationSource, /isValidDirectoryStartDate\(v, DIRECTORY_SELECTION\.day\)/);
  assert.match(applicationSource, /요일 날짜만 선택할 수 있어요/);
  assert.match(applicationSource, /showSubmitError\(err && err\.message\)/);
  assert.match(applicationSource, /선생님 목록에서 다시 선택하기/);
  assert.doesNotMatch(applyHtml, /<script async src="https:\/\/www\.googletagmanager\.com/);
  assert.doesNotMatch(trialHtml, /<script async src="https:\/\/www\.googletagmanager\.com/);
  assert.match(applyHtml, /\['hellonado\.com', 'www\.hellonado\.com'\]\.includes/);
  assert.match(trialHtml, /\['hellonado\.com', 'www\.hellonado\.com'\]\.includes/);
});
