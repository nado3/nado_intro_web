const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

require('../teacher-directory.js');
const { teachersForView, directApplicationParams } = global.NADO_TEACHER_DIRECTORY_TESTING;
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const form = read('script.js');
const client = [
  read('lesson-time-policy.js'),
  form.slice(0, form.indexOf('const ANALYTICS_FORM_ID')),
  form.slice(form.indexOf('function firstLessonOptionLabel'), form.indexOf('function renderHistory')),
  form.slice(form.indexOf('function checkValid'), form.indexOf('function setNextState')),
  form.slice(form.indexOf('async function submitToJotform'), form.indexOf('let alreadySubmitted'))
].join('\n');
const api = import('data:text/javascript;base64,' + Buffer.from(read('api/submit.js')).toString('base64'));
const ages = ['초등학생 이하', '중고등학생'];
const plans = ['economy', 'standard', 'premium'];
const teacher = {
  id: '123e4567-e89b-42d3-a456-426614174000', name: 'Sample', region: 'Seoul', planGroups: plans,
  availability: [{ dayOfWeek: 4, dayLabel: '목요일', startTime: '13:00', endTime: '17:30', areas: ['서초'] }]
};
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [Clock.now()])); }
  static now() { return Date.parse('2026-12-20T09:00:00+09:00'); }
}

function initialize(mode, params) {
  const location = new URL('https://hellonado.com/' + (mode === 'trial' ? 'trial.html' : 'apply.html'));
  location.search = new URLSearchParams(params);
  let request;
  const context = vm.createContext({
    URL, URLSearchParams, AbortController, setTimeout, clearTimeout, Date: Clock, location, window: { location },
    document: { body: { dataset: { mode } } }, navigator: { onLine: true },
    async fetch(url, { body }) {
      request = body;
      return { ok: true, async json() { return { success: true }; } };
    }
  });
  const run = code => vm.runInContext(code, context, { timeout: 1000 });
  run(client);
  return {
    run,
    choices: () => run("Object.keys(PLAN_GROUP).filter(canChoosePlan).join(',')"),
    async submit() {
      await run("answers.contact = { name: 'Test', phone: '01000000000' }; submitToJotform(answers)");
      assert.ok((await api).validateStudentPolicy(request).ok);
      assert.ok((await api).parseDirectSelection(request, { now: Clock.now() }).ok);
      return request;
    }
  };
}

function direct(mode, additions = {}) {
  const params = directApplicationParams(teacher, teacher.availability[0], {
    mode, sourceKind: 'live', planOptions: plans, ...additions
  });
  params.set('preferred_time', '15:30');
  params.set('preferred_date', '2026-12-31');
  return params;
}

test('the form asks for learner age before plan and preserves all adult choices', () => {
  for (const mode of ['regular', 'trial']) {
    const app = initialize(mode, {});
    assert.equal(app.run('activeSteps[current].key'), 'ageGroup');
    assert.match(app.run('activeSteps[current].title'), /학습자/);
    for (const age of ['20대', '30대', '40대', '50대 이상']) {
      app.run('answers.ageGroup = ' + JSON.stringify(age) + '; applyStudentAgePolicy()');
      assert.equal(app.choices(), '이코노미,스탠다드,프리미엄');
    }
  }
});

for (const mode of ['regular', 'trial']) {
  test(mode + ' fixed-plan links only offer the confirmed plan when no list is provided', () => {
    for (const [plan, label] of [['economy', '이코노미'], ['standard', '스탠다드'], ['premium', '프리미엄']]) {
      const params = direct(mode, { plan });
      params.delete('plan_options');
      for (const age of ['20대', ...ages]) {
        params.set('age_group', age);
        const app = initialize(mode, params);
        const allowed = age === '20대' || plan === 'standard';
        assert.equal(app.choices(), allowed ? label : '');
        assert.equal(app.run('studentPlanViolation()'), !allowed);
      }
      params.set('age_group', '20대');
      params.set('plan_options', 'economy,standard,premium');
      assert.equal(initialize(mode, params).choices(), '이코노미,스탠다드,프리미엄');
    }
  });

  test(mode + ' requires a valid age and plan for resuming recommendation details', () => {
    for (const age_group of [...ages, '초등학생', '', 'unknown']) {
      for (const plan of plans) {
        const app = initialize(mode, { age_group, plan, resume: 'details' });
        const student = ages.includes(age_group) || age_group === '초등학생';
        const valid = student && plan === 'standard';
        assert.equal(app.run('activeSteps[current].key'), valid ? (mode === 'trial' ? 'place' : 'duration') : 'ageGroup');
        if (student) {
          assert.equal(app.choices(), '스탠다드');
          if (!valid) assert.ok(!app.run('answers.tier'));
        }
      }
    }
  });

  test(mode + ' filters teachers by Standard and retains the learner age in direct links', () => {
    const other = { ...teacher, id: 'other', planGroups: ['economy', 'premium'] };
    for (const ageGroup of ages) {
      assert.deepEqual(teachersForView([teacher, other], { mode, ageGroup, planFilter: 'premium' }), [teacher]);
      const params = direct(mode, { ageGroup, plan: 'economy' });
      assert.equal(params.get('age_group'), ageGroup);
      assert.equal(params.get('plan'), 'standard');
      const app = initialize(mode, params);
      assert.equal(app.choices(), '스탠다드');
    }
  });

  test(mode + ' changing age retains time and teacher when Standard is supported and submits the new plan', async () => {
    for (const ageGroup of ages) {
      for (const plan of ['', 'economy', 'premium']) {
        const params = direct(mode, { plan });
        const app = initialize(mode, params);
        app.run("answers.payment = true; answers.goals = ['비즈니스', '일상회화']");
        app.run('answers.ageGroup = ' + JSON.stringify(ageGroup) + '; applyStudentAgePolicy()');
        assert.equal(app.run('checkValid(activeSteps[0])'), true);
        assert.equal(app.choices(), '스탠다드');
        assert.equal(app.run('answers.payment'), false);
        assert.equal(app.run('answers.goals.join()'), '일상회화');
        assert.ok(!app.run('answers.tier'));
        app.run("answers.tier = '스탠다드'");
        const body = await app.submit();
        assert.equal(body.get('submission[5]'), ageGroup);
        assert.equal(body.get('submission[30]'), mode === 'trial' ? '스탠다드(플랜 선택 체험)' : '스탠다드');
        assert.equal(body.get('submission[43]'), mode === 'trial' ? '플랜 선택 체험 신청' : '정규 신청');
        assert.equal(body.get('submission[44]'), '서초');
        assert.equal(body.get('submission[62]'), 'directory_selected');
        assert.equal(body.get('submission[64]'), teacher.id);
        assert.match(body.get('submission[28]'), /preferred_time=15:30$/);
      }
    }
  });

  test(mode + ' incompatible direct links stop before plan and point to matching Standard teachers', () => {
    for (const ageGroup of ages) {
      for (const planOptions of [[], ['economy', 'premium']]) {
        const params = direct(mode, { plan: 'premium', planOptions });
        params.set('application_flow', '1');
        params.set('age_group', ageGroup);
        const app = initialize(mode, params);
        assert.equal(app.run('activeSteps[current].key'), 'ageGroup');
        assert.equal(app.run('checkValid(activeSteps[current])'), false);
        const link = new URL(app.run('directoryReturnHref()'), 'https://hellonado.com');
        assert.equal(link.pathname, '/teachers.html');
        assert.equal(link.searchParams.get('plan'), 'standard');
        assert.equal(link.searchParams.get('age_group'), ageGroup);
        assert.equal(link.searchParams.get('seoul_area'), '서초');
        assert.equal(link.searchParams.get('trial_type'), mode === 'trial' ? 'paid' : null);
      }
    }
  });
}

test('public guidance covers both student groups and both kinds of lesson', () => {
  const guidance = /(?:고등학생 이하|초등학생 이하.{0,10}중·?고등학생).{0,60}(?:Standard|스탠다드)/;
  for (const page of ['index.html', 'how.html', 'faq.html', 'terms.html', 'js/member-config.js']) {
    assert.match(read(page).replace(/<[^>]+>/g, '').replace(/\s+/g, ' '), guidance, page);
  }
  assert.match(read('terms.html'), /Standard 정규 수업 또는 Standard 1회 유료 체험/);
});
