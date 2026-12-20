const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const file of ['teacher-bio-translations.js', 'teacher-directory.js']) vm.runInContext(read(file), ctx);
const { normalizeTeacher } = ctx.NADO_TEACHER_DIRECTORY_TESTING;
const en = "Let's study together.";
const ko = '함께 공부해요.';
const row = { display_name: 'Example', bio_en: en, bio_ko: ko, available_languages: ['en'] };
const intro = input => ctx.nadoTeacherBio(normalizeTeacher(input, 'Songdo'));

test('both originals display English first, independent of teaching languages', () => {
  for (const bio of [en, ko, '  ' + en + '\n']) {
    const pair = intro({ ...row, bio });
    assert.equal(pair?.en, en);
    assert.equal(pair?.ko, ko);
  }
});

test('an edited introduction, unreviewed namesake or missing language never reuses old copy', () => {
  for (const change of [{ bio: 'New intro.' }, { bio: '' }, { bio_ko: '' }, { bio_ko: en }, { bio_en: ko }]) {
    assert.equal(intro({ ...row, bio: en, ...change }), null);
  }
  assert.equal(intro({ display_name: row.display_name, bio: en }), null);
});

test('public scripts contain no archived introduction table or time/version identifiers', () => {
  for (const file of ['teacher-bio-translations.js','homepage-teacher-carousel.js','teacher-directory.js','js/teacher-photos.js']) {
    assert.doesNotMatch(read(file), /const entries = \[\s*\{|profile-\d{10,}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i);
  }
});
