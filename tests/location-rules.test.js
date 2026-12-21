const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('general lesson pages use the unified service-area wording', () => {
  for (const file of ['index.html', 'how.html', 'apply.html', 'teachers.html']) {
    const content = read(file);
    assert.match(content, /서울 및 송도 지역/, `${file} is missing the unified service area`);
    assert.doesNotMatch(content, /서울 및 인천 일부 지역|인천 일부 지역/, `${file} still contains partial-area wording`);
  }
});

// Run the real form renderer with inert DOM nodes. No network or submissions.
function application(mode) {
  const location = new URL(mode === 'trial' ? 'https://hellonado.com/trial.html' : 'https://hellonado.com/apply.html');
  const node = () => ({
    style: {}, dataset: {}, children: [], classList: { toggle() {} },
    addEventListener() {}, setAttribute() {}, append() {}, appendChild() {},
    querySelector: () => null, querySelectorAll: () => []
  });
  const elements = new Map();
  const tierButtons = new Map();
  const cards = node();
  cards.querySelectorAll = selector => {
    if (selector !== '.tier-opt') return [];
    const values = [...cards.innerHTML.matchAll(/class="tier-opt [^"]*" data-value="([^"]+)"/g)];
    return values.map(([, value]) => {
      if (!tierButtons.has(value)) tierButtons.set(value, {
        dataset: { value }, focus() {}, addEventListener(name, handler) { this[name] = handler; }
      });
      return tierButtons.get(value);
    });
  };
  elements.set('qcardWrap', cards);
  const document = {
    ...node(), body: { dataset: { mode } }, createElement: node,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, node());
      return elements.get(id);
    }
  };
  const context = vm.createContext({ document, location, window: { location }, URL, URLSearchParams });
  const run = code => vm.runInContext(code, context);
  run(read('script.js'));
  run(read('js/application-integrity-fix.js'));
  return {
    run,
    chooseTier(value) { tierButtons.get(value).click(); },
    show(key) {
      context.stepKey = key;
      run('current = activeSteps.findIndex(step => step.key === stepKey); renderStep()');
      return document.getElementById('qcardWrap').innerHTML;
    }
  };
}

test('paid trials offer Seoul and Songdo without the regular-only discount', () => {
  const trial = application('trial');
  const place = trial.show('place');
  assert.match(place, /data-value="서울 원하는 장소"/);
  assert.match(place, /data-value="송도 원하는 장소"/);
  assert.doesNotMatch(place, /송도 할인 장소|1만원 할인|무료 체험/);
  assert.match(application('regular').show('place'), /data-value="송도 할인 장소"/);
  const faq = read('faq.html');
  assert.match(faq, /체험수업은 서울 또는 송도에서[^<]*1회 유료/);
  assert.match(faq, /고등학생 이하는 Standard 1회 체험\(1시간 45,000원\)만/);
  assert.doesNotMatch(faq, /무료 체험/);
});

test('Songdo discount is fixed at 10,000 won for every regular plan', () => {
  const script = read('script.js');
  assert.match(script, /const SONGDO_LOCATION_DISCOUNT = 10000/);
  assert.match(script, /const songdoDiscount = answers\.placeType === '송도 할인 장소'/);
  assert.doesNotMatch(script, /const songdoDiscount =[^\n]*tier !== '이코노미'/);
  assert.match(script, /\['서울 원하는 장소', '송도 원하는 장소', '송도 할인 장소'\]/);
  assert.match(script, /송도 지정 장소 할인/);
  assert.match(script, /!TRIAL_MODE && answers\.placeType === '송도 할인 장소'/);

  const pricingSource = script.split('const steps =')[0]
    + '\nglobalThis.pricing = { calcPrice };';
  const sandbox = {
    TRIAL_MODE: false,
    answers: { placeType: '송도 할인 장소' }
  };
  vm.runInNewContext(pricingSource, sandbox);
  assert.equal(sandbox.pricing.calcPrice('이코노미', 0, '주 1회'), 130000);
  assert.equal(sandbox.pricing.calcPrice('이코노미', 1, '주 1회'), 270000);
  assert.equal(sandbox.pricing.calcPrice('이코노미', 0, '주 2회'), 270000);
  assert.equal(sandbox.pricing.calcPrice('스탠다드', 0, '주 1회'), 170000);
  assert.equal(sandbox.pricing.calcPrice('프리미엄', 0, '주 1회'), 210000);
  sandbox.answers.placeType = '서울 원하는 장소';
  assert.equal(sandbox.pricing.calcPrice('이코노미', 0, '주 1회'), 140000);
  sandbox.TRIAL_MODE = true;
  sandbox.answers.trialType = '플랜 선택 체험';
  sandbox.answers.placeType = '송도 할인 장소';
  assert.equal(sandbox.pricing.calcPrice('이코노미', 0, '체험 1회'), 35000);
  assert.equal(sandbox.pricing.calcPrice('스탠다드', 0, '체험 1회'), 45000);
  assert.equal(sandbox.pricing.calcPrice('프리미엄', 0, '체험 1회'), 55000);
});

test('pricing cards show regular prices and describe Songdo discount separately', () => {
  const html = read('index.html');
  const pricing = html.match(/<section id="price"[\s\S]*?<\/section>/)[0];
  const cards = pricing.split('<div class="tier-card');
  assert.equal(cards.length, 4);
  for (const [index, price] of ['₩140,000', '₩180,000', '₩220,000'].entries()) {
    assert.match(cards[index + 1], new RegExp(price));
  }
  assert.doesNotMatch(html, /송도 지정 장소 할인 적용 시/);
  assert.match(cards[0], /송도 지정 장소 선택 시 월 1만원 할인/);
  assert.match(cards[0], /IGC·트리플스트리트에서 진행하는 모든 정규 수업/);
  assert.match(cards[0], /1회 체험 수업은 제외됩니다/);
  assert.match(read('teachers.html'), /IGC·트리플스트리트에서 정규 수업 시 월 1만원 할인/);
  assert.match(read('how.html'), /송도 IGC·트리플스트리트 정규 수업은 월 1만원 할인/);
  assert.match(read('faq.html'), /체험료는 선택한 플랜의 1회분이며, 송도 지정 장소 할인은 적용되지 않습니다/);
  assert.match(html, /월 14만원부터 저렴하게 1:1 오프라인/);
  const discountCopy = ['index.html', 'teachers.html', 'how.html'].map(read).join('\n');
  assert.doesNotMatch(discountCopy, /Standard·Premium(?:은)?[^\n<]*지정 장소[^\n<]*할인/);
  assert.match(html, /Most Popular/);
  assert.doesNotMatch(html, /초등학생 이하 수업은 월 2만원 추가/);
});

test('hero keeps the original introduction', () => {
  const html = read('index.html');
  assert.match(html, />미국 대학생과 1:1 영어회화</);
  assert.match(html, />진짜 영어는</);
  assert.match(html, />만나서 합니다\.</);
  assert.match(html, />나도에서 미국 대학생과 만나 영어로 대화해보세요\.</);
});

test('the homepage and application agree on custom Standard lessons and adult Premium consultations', () => {
  const index = read('index.html');
  const app = application('regular');
  app.run("answers.ageGroup = '30대'");
  const options = app.show('tier');
  for (const page of [index, options]) {
    assert.match(page, /나도 제공 커리큘럼 내에서 진행/);
    assert.match(page, /선생님이 자료와 수업 흐름을 개별적으로 추가 준비/);
    assert.match(page, /선생님의 진행 의사와 일정을 확인한 후 확정/);
  }
  assert.match(options, /aria-controls="premiumPlanHelp"/);
  assert.match(options, /id="premiumPlanHelp"[^>]*hidden>최우수 선생님/);
  for (const tier of ['이코노미', '스탠다드', '프리미엄']) {
    app.run(`answers.tier = '${tier}'; answers.goals = ['비즈니스']`);
    assert.equal(app.show('goals').includes('data-value="비즈니스"'), tier === '프리미엄');
    assert.equal(app.run('checkValid(activeSteps[current])'), tier === '프리미엄');
  }
  const inquiry = app.show('payment');
  assert.match(inquiry, /Premium 상담 절차를 확인했습니다/);
  assert.doesNotMatch(inquiry, /application-payment-amount/);
  assert.equal(app.run('nextBtn.textContent'), '상담 요청하기');
  app.show('tier');
  app.chooseTier('스탠다드');
  assert.equal(app.run('answers.tier'), '스탠다드');
  assert.equal(app.run('answers.goals.length'), 0);
  app.run("answers.ageGroup = '중고등학생'; applyStudentAgePolicy()");
  const youthOptions = app.show('tier');
  assert.match(youthOptions, /data-value="스탠다드"/);
  assert.doesNotMatch(youthOptions, /data-value="(?:이코노미|프리미엄)"/);
});

test('root structured data lists Seoul and Songdo coverage', () => {
  const html = read('index.html');
  const json = html.match(/<script id="seo-structured-data" type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(json, 'structured data block is missing');
  const data = JSON.parse(json[1]);
  const organization = data['@graph'].find((item) => item['@type'] === 'EducationalOrganization');
  assert.deepEqual(organization.areaServed.map((item) => item.name), ['서울', '송도']);
});

test('legacy broad location claims are absent from served content', () => {
  const servedFiles = ['index.html', 'how.html', 'apply.html', 'trial.html', 'teachers.html', 'script.js'];
  const content = servedFiles.map(read).join('\n');
  for (const legacy of ['인천 송도에서', '인천·서울', '송도 원하는 곳 어디서든', '원하는 곳 어디서나']) {
    assert.doesNotMatch(content, new RegExp(legacy), `legacy copy remains: ${legacy}`);
  }
});

test('each teacher detail binds its own select button', () => {
  const script = read('script.js');
  assert.match(script, /detail\.querySelector\('\.teacher-select-btn'\)/);
  assert.doesNotMatch(script, /id="teacherSelectBtn"/);
});

test('Songdo matching excludes other Incheon locations and preserves canonical IGC', () => {
  const source=read('script.js');
  const helper=source.slice(source.indexOf('function isSongdoMatchingLocation('),source.indexOf('function matchingLocation('));
  const sandbox={};
  vm.runInNewContext(helper,sandbox);
  for (const value of ['IGC 인천글로벌캠퍼스','IGC','송도 트리플스트리트','Triple Street','송도 내 협의','Songdo']) {
    assert.equal(sandbox.isSongdoMatchingLocation(value),true,value);
  }
  for (const value of ['인천','Incheon','구월동','부평역','서울','',null]) {
    assert.equal(sandbox.isSongdoMatchingLocation(value),false,String(value));
  }
  for (const file of ['apply.html','trial.html']) {
    assert.doesNotMatch(read(file), /src="js\/incheon-(?:area-extension|validation-fix)/);
  }
  const served=['index.html','how.html','apply.html','trial.html','teachers.html','script.js','site-nav.js'].map(read).join('\n');
  assert.doesNotMatch(served.replaceAll('인천글로벌캠퍼스',''),/인천/);
  assert.match(source,/IGC 인천글로벌캠퍼스/);
});
