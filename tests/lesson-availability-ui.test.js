const assert = require('node:assert/strict');
const test = require('node:test');
const { createApplication } = require('./lesson-calendar-fixture.js');

const settle = () => new Promise(resolve => setImmediate(resolve));

test('late success or failure from an earlier date cannot replace the current date hints', async () => {
  for (const outcome of ['success', 'failure']) {
    const app = createApplication();
    app.clickDate('2026-10-31');
    assert.equal(app.requests.length, 2);
    app.requests[1].resolve({ count: 8 });
    await settle();
    assert.equal(app.view.firstLessonDate.value, '2026-10-31');
    assert.ok(app.view.buttons.every(button => button.dataset.availability === 'high'));
    const countCalls = app.counted.length;

    if (outcome === 'success') app.requests[0].resolve({ count: 0 });
    else app.requests[0].reject(new Error('Old request failed'));
    await settle();
    assert.ok(app.view.buttons.every(button => button.dataset.availability === 'high'));
    assert.equal(app.counted.length, countCalls);
    assert.equal(app.view.lessonAvailabilityLegend.hidden, false);
    assert.equal(app.view.lessonAvailabilityStatus.textContent, '');
  }
});

test('a response for a previous schedule render cannot affect a newly mounted schedule with the same date', async () => {
  for (const outcome of ['success', 'failure']) {
    const app = createApplication();
    const previous = app.view;
    const previousStatus = previous.lessonAvailabilityStatus.textContent;
    app.mount();
    app.requests[1].resolve({ count: 8 });
    await settle();
    if (outcome === 'success') app.requests[0].resolve({ count: 0 });
    else app.requests[0].reject(new Error('Detached view request failed'));
    await settle();

    assert.ok(app.view.buttons.every(button => button.dataset.availability === 'high'));
    assert.equal(app.view.lessonAvailabilityStatus.textContent, '');
    assert.equal(previous.lessonAvailabilityLegend.hidden, true);
    assert.equal(previous.lessonAvailabilityStatus.textContent, previousStatus);
    assert.ok(previous.buttons.every(button => button.dataset.availability === undefined));
  }
});

test('a pending result is discarded if lesson duration changes before it resolves', async () => {
  const app = createApplication();
  app.run('answers.duration.index = 1;');
  app.requests[0].resolve({ count: 8 });
  await settle();
  assert.equal(app.counted.length, 0);
  assert.ok(app.view.buttons.every(button => button.dataset.availability === undefined));

  app.refresh();
  app.requests[1].resolve({ count: 0 });
  await settle();
  assert.ok(app.view.buttons.every(button => button.dataset.availability === 'low'));
  assert.ok(app.counted.every(call => call.filters.duration === 120));
});

test('directory errors preserve valid selections and never enable times rejected by the 72-hour policy', async () => {
  const app = createApplication({ now: '2026-10-27T10:15:00+09:00' });
  assert.equal(app.button('09:00').disabled, true);
  assert.equal(app.button('18:00').disabled, false);
  app.clickTime('18:00');
  assert.equal(app.nextBtn.disabled, false);
  app.requests[0].reject(new Error('Network unavailable'));
  await settle();

  assert.equal(app.button('09:00').disabled, true);
  assert.equal(app.button('18:00').disabled, false);
  assert.equal(app.button('18:00').getAttribute('aria-pressed'), 'true');
  assert.equal(app.nextBtn.disabled, false);
  assert.equal(app.view.lessonAvailabilityLegend.hidden, true);
  assert.equal(app.view.lessonAvailabilityHelp.hidden, true);
  assert.match(app.view.lessonAvailabilityStatus.textContent, /시간 선택은 가능/);
  app.clickTime('18:30');
  assert.deepEqual(app.answers().firstLessonOptions, [{ date: '2026-10-30', time: '18:30' }]);
  assert.equal(app.nextBtn.disabled, false);
});

test('zero teacher supply remains selectable and supplies an accessible low-density hint', async () => {
  const app = createApplication();
  app.requests[0].resolve({ count: 0 });
  await settle();
  assert.ok(app.view.buttons.every(button => !button.disabled && button.dataset.availability === 'low'));
  assert.match(app.button('09:00').getAttribute('aria-label'), /09:00.*적음.*신청 가능/);
  assert.equal(app.view.lessonAvailabilityHelp.hidden, false);
  assert.equal(app.nextBtn.disabled, true);

  app.clickTime('09:00');
  assert.deepEqual(app.answers().firstLessonOptions, [{ date: '2026-10-30', time: '09:00' }]);
  assert.equal(app.button('09:00').getAttribute('aria-pressed'), 'true');
  assert.equal(app.nextBtn.disabled, false);
});

test('a directly selected teacher never triggers a broad directory request or receives supply hints', async () => {
  const app = createApplication({ direct: true, date: '2026-10-31' });
  assert.equal(app.run('Boolean(DIRECTORY_SELECTION)'), true);
  assert.equal(app.requests.length, 0);
  app.clickTime('09:00');
  assert.equal(app.nextBtn.disabled, false);
  app.clickDate('2026-11-07');
  app.refresh();
  await settle();

  assert.equal(app.requests.length, 0);
  assert.equal(app.counted.length, 0);
  assert.ok(app.view.buttons.every(button => button.dataset.availability === undefined));
  app.clickTime('18:00');
  assert.deepEqual(app.answers().firstLessonOptions, [{ date: '2026-11-07', time: '18:00' }]);
  assert.equal(app.nextBtn.disabled, false);
});

test('selected time and Next remain enabled through loading, high, low, and unavailable hints', async () => {
  const app = createApplication();
  app.clickTime('18:00');
  const assertSelection = () => {
    assert.deepEqual(app.answers().firstLessonOptions, [{ date: '2026-10-30', time: '18:00' }]);
    assert.equal(app.button('18:00').getAttribute('aria-pressed'), 'true');
    assert.equal(app.button('18:00').disabled, false);
    assert.equal(app.nextBtn.disabled, false);
    assert.equal(app.nextBtn.classList.contains('active'), true);
  };
  assertSelection();
  app.requests[0].resolve({ count: 8 });
  await settle();
  assert.equal(app.button('18:00').dataset.availability, 'high');
  assertSelection();

  app.refresh();
  assertSelection();
  app.requests[1].resolve({ count: 0 });
  await settle();
  assert.equal(app.button('18:00').dataset.availability, 'low');
  assertSelection();

  app.refresh();
  app.requests[2].reject(new Error('Refresh failed'));
  await settle();
  assert.equal(app.button('18:00').dataset.availability, undefined);
  assert.equal(app.button('18:00').getAttribute('aria-label'), null);
  assertSelection();
});
