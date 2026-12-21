const assert = require('node:assert/strict');
const test = require('node:test');
const { createApplication } = require('./lesson-calendar-fixture.js');

// The earliest permitted start is Tuesday, September 22 at 09:30 KST.
const now = '2026-09-19T09:30:00+09:00';

function buttonMarkup(calendar, kind, value) {
  const button = calendar.innerHTML.match(new RegExp('<button [^>]*data-calendar-' + kind + '="' + value + '"[^>]*>'));
  assert.ok(button, 'Missing calendar button ' + value);
  return button[0];
}

function changeMonth(calendar, delta) {
  const markup = buttonMarkup(calendar, 'month', delta);
  calendar.emit('click', {
    target: {
      closest: selector => selector === '[data-calendar-month]'
        ? { disabled: markup.includes('disabled'), dataset: { calendarMonth: String(delta) } }
        : null
    }
  });
}

test('inline calendar opens immediately and retains time choices across dates', () => {
  const app = createApplication({ date: '', now });
  assert.equal(app.view.firstLessonDate.value, '2026-09-22');
  assert.equal(app.button('09:00').disabled, true);
  assert.equal(app.button('09:30').disabled, false);
  app.clickTime('09:30');

  // Re-entering the step restores the selection before any further interaction.
  const { firstLessonCalendar: calendar, firstLessonDate } = app.mount('');
  assert.match(calendar.innerHTML, /2026년 9월/);
  assert.equal(firstLessonDate.value, '2026-09-22');
  assert.match(buttonMarkup(calendar, 'date', '2026-09-20'), /disabled/);
  assert.match(buttonMarkup(calendar, 'date', '2026-09-21'), /disabled/);
  assert.match(buttonMarkup(calendar, 'date', '2026-09-22'), /aria-pressed="true"/);
  assert.equal(app.button('09:30').getAttribute('aria-pressed'), 'true');

  assert.doesNotMatch(buttonMarkup(calendar, 'date', '2026-09-23'), /disabled/);
  app.clickDate('2026-09-23');
  assert.equal(firstLessonDate.value, '2026-09-23');
  assert.equal(app.button('09:30').getAttribute('aria-pressed'), 'false');
  assert.match(buttonMarkup(calendar, 'date', '2026-09-22'), /has-selected-times/);
  app.clickDate('2026-09-22');
  assert.equal(app.button('09:30').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(app.answers().firstLessonOptions, [{ date: '2026-09-22', time: '09:30' }]);
  assert.equal(app.nextBtn.disabled, false);

  changeMonth(calendar, -1);
  assert.match(calendar.innerHTML, /2026년 9월/);
  changeMonth(calendar, 1);
  assert.match(calendar.innerHTML, /2026년 10월/);
  for (let i = 0; i < 3; i++) changeMonth(calendar, 1);
  assert.match(calendar.innerHTML, /2027년 1월/);
  changeMonth(calendar, -1);
  assert.match(calendar.innerHTML, /2026년 12월/);
});

test('teacher-selected calendar disables dates outside teacher availability', () => {
  const app = createApplication({ direct: true, day: '화요일', date: '', now });
  const calendar = app.view.firstLessonCalendar;
  assert.equal(app.run('DIRECTORY_SELECTION.day'), '화');
  assert.equal(app.view.firstLessonDate.value, '2026-09-22');
  assert.match(buttonMarkup(calendar, 'date', '2026-09-15'), /disabled/);
  assert.doesNotMatch(buttonMarkup(calendar, 'date', '2026-09-22'), /disabled/);
  assert.match(buttonMarkup(calendar, 'date', '2026-09-23'), /disabled/);
  assert.doesNotMatch(buttonMarkup(calendar, 'date', '2026-09-29'), /disabled/);

  changeMonth(calendar, 1);
  assert.doesNotMatch(buttonMarkup(calendar, 'date', '2026-10-06'), /disabled/);
  app.clickDate('2026-10-06');
  app.clickTime('09:30');
  assert.deepEqual(app.answers().firstLessonOptions, [{ date: '2026-10-06', time: '09:30' }]);
  assert.equal(app.nextBtn.disabled, false);
  assert.equal(app.requests.length, 0);
});
