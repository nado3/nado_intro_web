const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../api/submit.js'));
const api = import('data:text/javascript;base64,' + source.toString('base64'));
const teacherId = '123e4567-e89b-42d3-a456-426614174000';
const now = Date.parse('2026-12-23T10:00:00+09:00');
const seoulAreas = ['강남', '대치', '잠실', '서초', '선유도', '양천구', '합정', '홍대', '3호선 인근', '영등포구'];

function request({
  time = '10:00', area = '강남', region = 'Seoul', place = '서울 원하는 장소',
  label = '2026-12-26 (토) ' + time, legacy = false, premium = false, fields = {}
} = {}) {
  const matching = premium ? 'premium_inquiry' : 'directory_selected';
  const notes = [
    '학생 전달사항',
    ...(label ? ['', '[첫 수업 희망 시간]', label] : []),
    '', '[매칭 정보]',
    'matching_type=' + matching,
    'teacher_id=' + teacherId,
    'teacher_name=Amy',
    'selection_source=teacher-directory',
    'selection_source_kind=live',
    'selected_region=' + region,
    'selected_area=' + area,
    ...(legacy ? [] : ['preferred_time=' + time])
  ];
  return new URLSearchParams({
    'submission[5]': '20대',
    'submission[28]': notes.join('\n'),
    'submission[29][]': place,
    'submission[30]': premium ? '프리미엄' : '이코노미',
    'submission[32]': '토요일 08:00–12:00',
    'submission[33]': region === 'Songdo' ? area : '서울 희망 장소 / ' + area,
    'submission[34]': '2026-12-26',
    'submission[41]': '2시간',
    'submission[43]': premium ? 'Premium 상담 요청' : '정규 신청',
    'submission[44]': area,
    'submission[62]': matching,
    'submission[63]': 'Amy',
    'submission[64]': teacherId,
    ...fields
  });
}

function rows(areas = seoulAreas) {
  return [{
    teacher_id: teacherId, display_name: 'Amy', plan_groups: ['economy', 'standard', 'premium'],
    availability: areas.map(area => ({
      day_of_week: 6, start_time: '08:00', end_time: '12:00', area_label: area
    }))
  }];
}

test('one selected Seoul area works even with ten locations sharing the same availability', async () => {
  const { classifyMatchingSubmission, validateSelectionAgainstDirectory, canonicalizeSubmission } = await api;
  for (const area of seoulAreas) {
    const params = request({ area });
    const result = classifyMatchingSubmission(params, { now });
    assert.ok(result.ok, area);
    assert.equal(result.selection.preferredTime, '10:00');
    assert.equal(validateSelectionAgainstDirectory(result.selection, rows()).ok, true);
    const output = canonicalizeSubmission(params, result);
    assert.equal(output.get('submission[28]'), '학생 전달사항\n\n[첫 수업 희망 시간]\n2026-12-26 (토) 10:00');
    assert.equal(output.get('submission[32]'), '토요일 08:00–12:00');
  }
});

test('exact start must follow the KST 72-hour, 09:00 and half-hour rules and fit the entire lesson', async () => {
  const { classifyMatchingSubmission } = await api;
  const parsed = (options, clock = now) => classifyMatchingSubmission(request(options), { now: clock });
  assert.ok(parsed({}).ok);
  assert.equal(parsed({}, now + 1).status, 409);
  assert.ok(parsed({ time: '09:00' }, now - 3600000).ok);
  for (const time of ['08:30', '9:00', '10:15', '10:30', '24:00', '', '10:00:00']) {
    assert.equal(parsed({ time }, now - 86400000).status, 409, time);
  }
  assert.equal(parsed({ fields: { 'submission[32]': '토요일 10:30–13:00' } }).status, 409);
  assert.equal(parsed({ fields: { 'submission[34]': '2026-12-27' } }).status, 409);
  assert.ok(parsed({ time: '22:00', fields: { 'submission[32]': '토요일 18:00–24:00' } }).ok);
  assert.ok(parsed({ premium: true }).ok);
  assert.equal(parsed({ premium: true, time: '10:30' }).status, 409);
});

test('metadata and human-readable first lesson agree and neither may be duplicated', async () => {
  const { parseDirectSelection } = await api;
  for (const label of ['2026-12-26 (토) 09:30', '2026-12-26 (일) 10:00', '2027-01-02 (토) 10:00',
    '2026-12-26 (토) 10:00\n[첫 수업 희망 시간]\n2026-12-26 (토) 10:00']) {
    assert.equal(parseDirectSelection(request({ label }), { now }).status, 409, label);
  }
  const duplicate = request();
  duplicate.set('submission[28]', duplicate.get('submission[28]') + '\npreferred_time=10:00');
  assert.equal(parseDirectSelection(duplicate, { now }).status, 409);
  assert.ok(parseDirectSelection(request({ label: '' }), { now }).ok);
});

test('the live teacher must still offer the plan and full original window in the chosen area', async () => {
  const { parseDirectSelection, validateSelectionAgainstDirectory } = await api;
  const { selection } = parseDirectSelection(request(), { now });
  for (const change of [
    teacher => { teacher.display_name = 'Sam'; },
    teacher => { teacher.plan_groups = ['standard']; },
    teacher => { teacher.availability[0].day_of_week = 0; },
    teacher => { teacher.availability[0].start_time = '09:00'; },
    teacher => { teacher.availability[0].end_time = '11:30'; },
    teacher => { teacher.availability.shift(); }
  ]) {
    const directory = rows();
    change(directory[0]);
    assert.equal(validateSelectionAgainstDirectory(selection, directory).status, 409);
  }
});

test('Songdo place labels and paid trials keep their existing location and duration checks', async () => {
  const { parseDirectSelection, validateSelectionAgainstDirectory } = await api;
  for (const [area, place, liveLabel] of [
    ['송도 트리플스트리트', '송도 할인 장소', '트리플스트리트'],
    ['IGC 인천글로벌캠퍼스', '송도 할인 장소', 'IGC'],
    ['송도 내 협의 (최종 장소 조율)', '송도', '송도 내 협의'],
    ['송도 (최종 장소 조율)', '송도', '송도']
  ]) {
    const { selection } = parseDirectSelection(request({ area, region: 'Songdo', place }), { now });
    assert.ok(validateSelectionAgainstDirectory(selection, rows([liveLabel])).ok);
  }
  const trial = {
    time: '11:00', area: '송도 트리플스트리트', place: '송도 트리플스트리트', region: 'Songdo',
    fields: { 'submission[30]': '스탠다드(플랜 선택 체험)', 'submission[43]': '플랜 선택 체험 신청', 'submission[41]': '1시간' }
  };
  assert.ok(parseDirectSelection(request(trial), { now }).ok);
  assert.equal(parseDirectSelection(request({ ...trial, time: '11:30' }), { now }).status, 409);
  assert.equal(parseDirectSelection(request({ ...trial, place: '송도 할인 장소' }), { now }).status, 409);
});

test('cached forms keep their eight-area guard and validate the exact time when supplied', async () => {
  const { parseDirectSelection, validateSelectionAgainstDirectory, classifyMatchingSubmission } = await api;
  const area = seoulAreas.slice(0, 8).join(' 또는 ') + ' (신청 후 한 곳 확정)';
  const legacy = { legacy: true, area, label: '' };
  const result = parseDirectSelection(request(legacy), { now });
  assert.ok(result.ok);
  assert.ok(validateSelectionAgainstDirectory(result.selection, rows()).ok);
  assert.equal(parseDirectSelection(request({ ...legacy, area: seoulAreas.join(' 또는 ') }), { now }).status, 409);
  assert.equal(parseDirectSelection(request({ area }), { now }).status, 409);
  assert.equal(parseDirectSelection(request({ legacy: true, time: '10:30' }), { now }).status, 409);
  assert.ok(parseDirectSelection(request({ legacy: true, area }), { now }).ok);
  const manual = new URLSearchParams({ 'submission[62]': 'manual', 'submission[28]': '[첫 수업 희망 시간]\n자유 기재' });
  assert.equal(classifyMatchingSubmission(manual, { now }).kind, 'manual');
});
