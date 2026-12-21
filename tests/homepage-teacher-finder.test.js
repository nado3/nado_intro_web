const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const homepage = read('index.html');
const teachersPage = read('teachers.html');
const controller = read('homepage-teacher-finder.js');
const carousel = read('homepage-teacher-carousel.js');
const chooser = read('application-path-chooser.js');
const layoutCss = read('homepage-layout.css');
const homepageCss = read('homepage-teacher-finder.css');
const directoryCss = read('teacher-directory.css');
const siteNav = read('site-nav.js');

test('homepage hero links directly to regular and paid trial forms alongside the current-teacher deck', () => {
  assert.match(homepage, /<section class="hero" id="about">/);
  assert.match(homepage, /진짜 영어는/);
  assert.match(homepage, /class="hero-buttons">\s*<a [^>]*href="apply\.html">정규수업 신청하기<\/a>/);
  assert.match(homepage, /href="trial\.html\?lesson_kind=trial">1회 체험수업 신청하기/);
  assert.match(homepage, /id="randomTeachers"/);
  assert.doesNotMatch(homepage, /id="teacher-finder"/);
  assert.doesNotMatch(homepage, /id="teacherDirectoryGrid"/);
  assert.doesNotMatch(homepage, /data-homepage-teacher-carousel/);
});

test('homepage deck gets one compact live result without the old roster or schedules', () => {
  assert.doesNotMatch(homepage, /teacher-directory-data\.js/);
  assert.match(homepage, /homepage-teacher-carousel\.js\?v=[\w-]+/);
  assert.match(carousel, /rpc\('get_public_teacher_cards'\)/);
  assert.doesNotMatch(carousel, /NADO_TEACHER_DIRECTORY_FALLBACK|teacher_directory_v|\.availability/);
  assert.match(carousel, /document\.getElementById\('randomTeachers'\)/);
  assert.match(carousel, /teacher\.displayName/);
  assert.match(carousel, /teacher\.profilePhotoPath/);
  assert.match(carousel, /teacher\.region/);
  assert.doesNotMatch(carousel, /const teachers\s*=\s*\[/);
  assert.match(carousel, /event\.key === 'Enter' \|\| event\.key === ' '/);
});

test('homepage cards open profiles without carousel controls', () => {
  assert.doesNotMatch(siteNav, /<div class="home-hero-teacher-marquee-controls"/);
  assert.match(siteNav, /let userPaused = reducedMotion\.matches/);
  assert.match(siteNav, /dragDistance >= 8/);
  assert.match(siteNav, /NADOOpenHomeTeacher/);
  assert.match(carousel, /url\.searchParams\.set\('teacher', teacher\.displayName\)/);
  assert.match(carousel, /location\.assign\(url\.href\)/);
});

test('direct application links never announce a popup and the explicit chooser keeps its dialog semantics', () => {
  assert.match(homepage, /<dialog class="application-path-dialog" id="applicationPathDialog" aria-labelledby="applicationPathTitle" aria-describedby="applicationPathIntro">/);
  for (const file of ['index.html', 'teachers.html', 'how.html', 'faq.html', 'story.html', 'terms.html', 'privacy.html']) {
    const links = read(file).match(/<a\b[^>]*href="(?:apply|trial)\.html[^"]*"[^>]*>/g) || [];
    assert.ok(links.length > 0, file);
    for (const link of links) assert.doesNotMatch(link, /aria-haspopup|aria-controls|data-application-chooser/, file);
  }
  assert.match(homepage, /<strong>1\. 바로 신청하기<\/strong>/);
  assert.match(homepage, /<strong>2\. 선생님 둘러보고 신청하기<\/strong>/);
  assert.match(homepage, /href="apply\.html">\s*<strong>1\./);
  assert.match(homepage, /href="teachers\.html">\s*<strong>2\./);
  assert.match(homepage, /href="trial\.html\?lesson_kind=trial">1회 체험수업 신청하기/);
  assert.doesNotMatch(homepage, /href="trial\.html" data-application-chooser/);
  assert.doesNotMatch(chooser, /\[data-application-chooser\]|setAttribute\(['"]aria-haspopup/);
  assert.match(chooser, /window\.NADOApplicationChooser\s*=\s*Object\.freeze\(\{open:showChoices\}\)/);
  assert.match(chooser, /event\.preventDefault\(\)/);
  assert.match(chooser, /dialog\.showModal\(\)/);
  assert.match(chooser, /returnFocus\?\.isConnected && returnFocus\.getClientRects\(\)\.length/);
  assert.match(chooser, /document\.getElementById\('navToggle'\)/);
  assert.match(chooser, /returnTarget\?\.focus/);
});

test('teacher page owns the finder controls, region picker, directory, and profile dialog', () => {
  assert.match(teachersPage, /id="teacher-finder"/);
  assert.doesNotMatch(teachersPage, /data-finder-mode="regular"/);
  assert.doesNotMatch(teachersPage, /data-finder-mode="trial"/);
  assert.match(teachersPage, /data-directory-region="Songdo"/);
  assert.match(teachersPage, /data-directory-region="Seoul"/);
  assert.match(teachersPage, /id="teacherDirectoryGrid"/);
  assert.match(teachersPage, /id="teacherProfileDialog"/);
  assert.match(teachersPage, /homepage-teacher-finder\.css\?v=11/);
  assert.match(teachersPage, /homepage-teacher-finder\.js\?v=[\w-]+/);

  assert.ok(teachersPage.indexOf('teacherRegionPicker') < teachersPage.indexOf('teacherDirectoryGrid'));
});

function openApplication(path) {
  const location = new URL(path, 'https://hellonado.com/');
  const page = read(location.pathname.slice(1));
  assert.match(page, /<script src="script\.js(?:\?[^"]*)?"/);
  const body = page.match(/<body\b[^>]*>/)[0];
  const mode = body.match(/data-mode="([^"]+)"/)?.[1];
  const script = read('script.js');
  const context = vm.createContext({
    URL, URLSearchParams, location, window: { location }, document: { body: { dataset: { mode } } }
  });
  const run = code => vm.runInContext(code, context);
  run(script.slice(0, script.indexOf('const ANALYTICS_FORM_ID')));
  return run;
}

test('the entry page selects the lesson kind and both forms start with the learner age', () => {
  assert.doesNotMatch(teachersPage, /id="finderModePicker"|id="trialLessonPanel"/);
  for (const [path, trial] of [['apply.html', false], ['trial.html?lesson_kind=trial', true]]) {
    const run = openApplication(path);
    assert.equal(run('answers.lessonKind'), trial ? '체험 수업' : '정규 수업');
    const steps = Array.from(run('activeSteps.map(step => step.key)'));
    assert.deepEqual(steps.slice(0, 2), ['ageGroup', 'tier']);
    assert.ok(!steps.includes('lessonKind') && !steps.includes('trialType'));
    assert.equal(steps.includes('duration'), !trial);
    assert.equal(run('answers.frequency'), trial ? '체험 1회' : '주 1회');
  }
});
test('even legacy free trial links lead to a paid one-hour trial on both matching paths', () => {
  for (const query of ['', '?trial_type=free', '?trial_type=paid']) {
    const run = openApplication('trial.html' + query);
    assert.equal(run('answers.trialType'), '플랜 선택 체험');
    assert.equal(run('durationLabel(answers.duration.index)'), '1시간');
    assert.equal(run('canChooseTwoHours()'), false);
    run("answers.ageGroup = '중고등학생'; answers.tier = '스탠다드'");
    for (const [method, path] of [['teacherSelectionUrl', '/teachers.html'], ['recommendedApplicationUrl', '/trial.html']]) {
      const target = new URL(run(method + '()'));
      assert.equal(target.pathname, path);
      assert.equal(target.searchParams.get('lesson_kind'), 'trial');
      assert.equal(target.searchParams.get('trial_type'), 'paid');
      assert.equal(target.searchParams.get('age_group'), '중고등학생');
      assert.equal(target.searchParams.get('plan'), 'standard');
    }
  }
});
test('the teacher page offers a single region change button', () => {
  assert.match(teachersPage, /id="finderChange"/);
  assert.doesNotMatch(teachersPage, /id="finderChangeLesson"/);
  assert.match(controller, /selectedRegion='';apply\(\)/);
});
test('finder shows region results immediately', () => {
  assert.match(controller, /api\(\)\?\.selectRegion\(selectedRegion\)/);
  assert.match(controller, /directory.hidden = !selectedRegion/);
  assert.match(teachersPage, /data-manual-apply/);
});
test('finder keeps only region browsing preferences in its URL', () => {
  assert.match(controller, /\['finder','trial_type','plan','region'\].forEach/);
  assert.match(controller, /url.searchParams.set\('region',selectedRegion\)/);
});

test('narrow phones keep the trial call-to-action and promotion inside the hero', () => {
  assert.match(layoutCss, /@media \(max-width: 350px\)[\s\S]*?\.trial-cta-wrap\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\) auto/);
  assert.match(layoutCss, /@media \(max-width: 350px\)[\s\S]*?\.hero-buttons \.btn-text\s*\{[\s\S]*?width:\s*100%[\s\S]*?white-space:\s*nowrap/);
  assert.match(layoutCss, /@media \(max-width: 350px\)[\s\S]*?\.trial-event-bubble\s*\{[\s\S]*?font-size:\s*\.64rem/);
});

test('regular Songdo choice includes the designated-location discount without putting it on trial cards', () => {
  assert.match(teachersPage, /class="finder-discount-note" hidden>IGC·트리플스트리트에서 정규 수업 시 월 1만원 할인/);
  assert.match(controller, /\.finder-discount-note'\)\.hidden = paidTrial \|\| selectedRegion !== 'Songdo'/);
  assert.match(directoryCss, /#teacher-finder\[data-finder-mode="trial"\] \.teacher-region-option__benefit\s*\{\s*display:\s*none/);
});

test('local previews keep analytics and manual submissions out of production', () => {
  assert.doesNotMatch(homepage, /<script async src="https:\/\/www\.googletagmanager\.com/);
  assert.match(homepage, /\['hellonado\.com', 'www\.hellonado\.com'\]\.includes/);
  assert.match(controller, /\['localhost', '127\.0\.0\.1', '::1', 'terminal\.local'\]/);
  assert.match(controller, /url\.searchParams\.set\('test', '1'\)/);
});

test('mobile menu reports its visible action and returns focus on Escape', () => {
  const attributes = {};
  const handlers = {};
  const classes = new Set();
  let focused = false;
  const toggle = {
    dataset: {},
    setAttribute(name, value) { attributes[name] = value; },
    addEventListener(name, fn) { handlers[name] = fn; },
    focus() { focused = true; }
  };
  const links = {
    querySelector() { return {}; },
    querySelectorAll() { return []; },
    closest() { return this; },
    addEventListener(name, fn) { handlers[name] = fn; },
    classList: {
      toggle(name, open) { if (open) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); }
    }
  };
  const document = { getElementById: id => ({ navToggle: toggle, navLinks: links })[id] };
  vm.runInNewContext(siteNav.split('\n\n(() => {')[0], { document });
  const check = open => {
    assert.equal(attributes['aria-expanded'], String(open));
    assert.equal(attributes['aria-label'], open ? '메뉴 닫기' : '메뉴 열기');
    assert.equal(toggle.textContent, open ? '✕' : '☰');
    assert.equal(classes.has('menu-open'), open);
    assert.equal(classes.has('mobile-open'), open);
  };
  check(false);
  handlers.click();
  check(true);
  handlers.keydown({ key: 'Escape', preventDefault() {} });
  check(false);
  assert.equal(focused, true);
  handlers.click();
  handlers['nado:close-menu']();
  check(false);
  assert.match(chooser, /dispatchEvent\(new Event\('nado:close-menu'\)\)/);
  for (const page of ['index', 'teachers', 'story', 'terms', 'how', 'privacy', 'faq']) {
    assert.match(read(page + '.html'), /id="navToggle"[^>]*aria-controls="navLinks"/);
  }
});
