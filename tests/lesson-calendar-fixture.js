const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const policySource = fs.readFileSync(path.join(root, 'lesson-time-policy.js'), 'utf8');

function section(start, end, after = 0) {
  const from = source.indexOf(start, after);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, 'Application section exists: ' + start);
  return source.slice(from, to);
}

const initialization = section('const DURATIONS', 'const ANALYTICS_FORM_ID');
const scheduleFunctions = section('let firstLessonDateWindow', 'function renderHistory');
const validation = section('function checkValid', 'function focusRenderedChoice');
const availabilityContext = section('function matchingLocation()', 'function loadFirstLessonDirectory');
const eventMarker = "} else if (step.type === 'firstlesson') {\n    const dateInput";
const eventStart = source.indexOf(eventMarker, source.indexOf('function renderStep'));
assert.ok(eventStart >= 0, 'The rendered schedule event-binding block exists');
const scheduleEvents = section(
  "    const dateInput = document.getElementById('firstLessonDate');",
  "} else if (step.type === 'gridtime'){",
  eventStart
);

function element(id) {
  const attributes = new Map();
  const classes = new Set();
  const listeners = new Map();
  return {
    id, value: '', textContent: '', innerHTML: '', dataset: {}, style: {},
    hidden: false, disabled: false,
    classList: {
      toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); },
      contains(name) { return classes.has(name); }
    },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    removeAttribute(name) { attributes.delete(name); },
    addEventListener(name, handler) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(handler);
    },
    emit(name, event = {}) {
      for (const handler of listeners.get(name) || []) handler(event);
    },
    querySelector() { return { focus() {} }; }
  };
}

function directTeacherParams(day = '토요일') {
  return {
    source: 'teacher-directory', source_kind: 'live',
    teacher_id: '123e4567-e89b-42d3-a456-426614174000', teacher_name: 'Amy',
    plan: 'standard', region: 'Songdo', area: '트리플스트리트',
    day, start: '09:00', end: '20:00', available_minutes: '660', mode: 'regular'
  };
}

function createApplication({ direct = false, day, date = '2026-10-30', now = '2026-10-27T08:00:00+09:00' } = {}) {
  const clock = { now: Date.parse(now) };
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.now])); }
    static now() { return clock.now; }
  }
  const location = new URL('https://hellonado.com/apply.html');
  if (direct) location.search = new URLSearchParams(directTeacherParams(day)).toString();
  const elements = new Map();
  const requests = [];
  const counted = [];
  let currentView;
  let timerId = 0;
  const nextBtn = element('nextBtn');
  const skipBtn = element('skipBtn');
  const context = vm.createContext({
    URL, URLSearchParams, Date: ClockDate, location, nextBtn, skipBtn,
    window: {
      location,
      setInterval() { return ++timerId; },
      clearInterval() {},
      NADO_LESSON_AVAILABILITY: {
        countTeachersAt(rows, filters, time) {
          counted.push({ rows, filters, time });
          return rows.count;
        },
        // The UI consumes the three levels; counting and thresholds have their own tests.
        density(count) { return count === 0 ? 'low' : count === 1 ? 'medium' : 'high'; }
      }
    },
    document: {
      hidden: false,
      body: { dataset: {} },
      addEventListener() {},
      getElementById(id) { return elements.get(id) || null; }
    },
    qcardWrap: {
      querySelectorAll(selector) { return selector === '[data-first-time]' ? currentView.buttons : []; }
    },
    loadFirstLessonDirectory(region) {
      return new Promise((resolve, reject) => requests.push({ region, resolve, reject }));
    }
  });
  vm.runInContext(policySource, context, { timeout: 1000 });
  vm.runInContext([
    initialization, scheduleFunctions, validation, availabilityContext,
    'function bindScheduleForTest() { const step = activeSteps[current];', scheduleEvents, '}'
  ].join('\n'), context, { timeout: 1000 });
  const run = code => vm.runInContext(code, context, { timeout: 1000 });
  run("current = activeSteps.findIndex(step => step.key === 'schedule');");
  if (!direct) run("answers.tier = '스탠다드'; answers.placeType = '송도 원하는 장소';");

  function mount(nextDate = date) {
    elements.clear();
    const view = {};
    for (const id of ['firstLessonDate', 'firstLessonCalendar', 'firstLessonError']) {
      view[id] = element(id);
      elements.set(id, view[id]);
    }
    if (!direct) {
      for (const id of ['lessonAvailabilityLegend', 'lessonAvailabilityHelp', 'lessonAvailabilityStatus']) {
        view[id] = element(id);
        view[id].hidden = id !== 'lessonAvailabilityStatus';
        elements.set(id, view[id]);
      }
    }
    view.buttons = ['09:00', '09:30', '18:00', '18:30'].map(time => {
      const button = element(time);
      button.dataset.firstTime = time;
      return button;
    });
    currentView = view;
    run('firstLessonCalendarDate = ' + JSON.stringify(nextDate));
    run('bindScheduleForTest();');
    return view;
  }

  mount();
  return {
    requests, counted, nextBtn, run, mount,
    get view() { return currentView; },
    answers() { return JSON.parse(run('JSON.stringify(answers)')); },
    button(time) { return currentView.buttons.find(button => button.dataset.firstTime === time); },
    clickTime(time) { this.button(time).emit('click'); },
    clickDate(value) {
      currentView.firstLessonCalendar.emit('click', {
        target: {
          closest(selector) {
            return selector === '[data-calendar-date]'
              ? { disabled: false, dataset: { calendarDate: value } }
              : null;
          }
        }
      });
    },
    refresh() { run('refreshFirstLessonCalendar();'); }
  };
}

module.exports = { createApplication };
