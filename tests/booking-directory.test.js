const test = require('node:test');
const assert = require('node:assert/strict');
require('../teacher-directory.js');
const { areaStartOptions, bookableAreas, teachersForArea, groupAvailability, directApplicationParams } = global.NADO_TEACHER_DIRECTORY_TESTING;

function slot(day, start, end, areas) {
  return { day, start, end, areas };
}

test('no times before a choice and exactly one place sent even for fourteen shared areas', () => {
  const areas = ['강남', '서초', '대치', '잠실', '한티', '홍대', '합정', '신촌', '용산', '영등포구', '선유도', '양천구', '성수', '3호선 인근'];
  const teacher = { region: 'Seoul', availability: groupAvailability(areas.map(area => slot(1, '13:00', '16:00', [area]))) };
  assert.deepEqual(areaStartOptions(teacher, ''), []);
  assert.deepEqual(areaStartOptions(teacher, '강'), []);
  assert.equal(bookableAreas(teacher).length, 14);
  assert.equal(directApplicationParams(teacher, teacher.availability[0]).get('area'), '');
  for (const area of areas) {
    const choices = areaStartOptions(teacher, area);
    assert.deepEqual(choices.map(option => option.time), ['13:00', '13:30', '14:00', '14:30', '15:00']);
    for (const mode of ['regular', 'trial']) {
      const params = directApplicationParams(teacher, choices[2].slot, { mode, trialType: 'paid', plan: 'economy' });
      assert.equal(params.get('area'), area);
      assert.equal(params.get('start'), '13:00');
      assert.equal(params.get('end'), '16:00');
    }
  }
  assert.deepEqual(teacher.availability[0].areas, areas);
});

test('a profile service area alone does not make an unrelated time bookable', () => {
  const teacher = { areas: ['강남','서초','홍대'], availability: groupAvailability([
    slot(2,'16:00','17:00',['서초']), slot(2,'17:00','19:00',['강남']), slot(2,'08:00','09:30',['홍대'])
  ]) };
  assert.deepEqual(teachersForArea([teacher], '홍대'), []);
  assert.deepEqual(areaStartOptions(teacher, '서초').map(o => o.time), ['16:00']);
  assert.deepEqual(areaStartOptions(teacher, '강남').map(o => o.time), ['17:00','17:30','18:00']);
});

test('overlapping windows retain the longest valid option without inventing a merged slot', () => {
  const teacher = { availability: groupAvailability([
    slot(0,'08:00','10:30',['강남']), slot(0,'09:30','12:00',['강남']),
    slot(0,'10:00','14:00',['대치']), slot(1,'09:10','10:30',['강남'])
  ]) };
  const choices = areaStartOptions(teacher, '강남');
  assert.deepEqual(choices.map(o => [o.dayOfWeek,o.time]), [
    [0,'09:00'], [0,'09:30'], [0,'10:00'], [0,'10:30'], [0,'11:00'], [1,'09:30']
  ]);
  assert.equal(choices[0].slot.startTime, '08:00');
  assert.equal(choices[0].slot.endTime, '10:30');
  assert.equal(choices[1].slot.startTime, '09:30');
  assert.equal(choices[1].slot.endTime, '12:00');
});
