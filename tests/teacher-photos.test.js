const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const site = 'https://example.test/';
const storage = 'https://photos.example.test';
const source = storage + '/storage/v1/object/public/profile-photos/';
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const window = { NADO_MEMBER_CONFIG: { SUPABASE_URL: storage, PROFILE_PHOTO_BUCKET: 'profile-photos' } };
vm.runInNewContext(read('js/teacher-photos.js'), {window, URL, document: {baseURI: site}, Event});
const { load } = window.NADO_PHOTOS;

class Photo extends EventTarget {
  requests = [];
  set src(url) { this.requests.push(url); }
  get src() { return this.requests.at(-1); }
  removeAttribute() {}
  fail() { this.dispatchEvent(new Event('error')); }
}

test('local previews exist for all three sizes and all snapshot originals', () => {
  const data = {};
  vm.runInNewContext(read('teacher-directory-data.js'), {window: data});
  const local = data.NADO_TEACHER_DIRECTORY_FALLBACK.filter(t => t.profilePhotoPath.startsWith('img/'));
  assert.ok(local.length);
  for (const teacher of local) {
    for (const size of [320, 400, 800]) {
      const photo = new Photo();
      load(photo, teacher.profilePhotoPath, size);
      const file = new URL(photo.src).pathname;
      assert.ok(file.endsWith('-' + size + '.webp'));
      const preview = fs.readFileSync(path.join(__dirname, '..', file));
      assert.equal(preview.toString('ascii', 8, 12), 'WEBP');
      assert.ok(preview.length < fs.statSync(path.join(__dirname, '..', teacher.profilePhotoPath)).size);
      photo.fail();
      assert.equal(photo.src, site + teacher.profilePhotoPath);
    }
  }
});

test('public thumbnails are stable and preserve photo updates', () => {
  const photo = new Photo();
  const first = source + 'dir/a%20b.jpg?v=1';
  load(photo, first, 400);
  load(photo, first, 400);
  assert.equal(photo.requests.length, 1);
  assert.equal(photo.src, storage + '/storage/v1/render/image/public/profile-photos/dir/a%20b.jpg?v=1&width=400&height=400&resize=cover&quality=82');
  load(photo, source + 'dir/new.jpg', 800);
  assert.match(photo.src, /new\.jpg\?width=800&height=800/);
  photo.fail();
  assert.equal(photo.src, source + 'dir/new.jpg');
});

test('existing home crops stay local until a new photo is uploaded', () => {
  const photo = new Photo();
  load(photo, source + 'dir/profile-1789024108233.jpg', 320, 'img/hayden.jpg');
  assert.equal(photo.src, site + 'img/previews/hayden-320.webp');
  load(photo, source + 'dir/profile-new.jpg', 320, 'img/hayden.jpg');
  assert.match(photo.src, /profile-new\.jpg\?width=320/);
});

test('failed renders try original, local preview, original backup, then give up', () => {
  const photo = new Photo();
  const original = source + 'dir/file.jpg';
  let finalErrors = 0;
  load(photo, original, 400, 'img/amy.jpg');
  photo.addEventListener('error', () => { finalErrors++; });
  for (let i = 0; i < 5; i++) photo.fail();
  assert.equal(finalErrors, 2);
  assert.equal(photo.requests.length, 4);
  assert.deepEqual(photo.requests.slice(1), [original, site + 'img/previews/amy-400.webp', site + 'img/amy.jpg']);
});

test('other hosts, signed objects and unrelated buckets retain their URLs', () => {
  for (const url of [source.replace('photos.example.test','cdn.example.test') + 'a.jpg',
    storage + '/storage/v1/object/sign/profile-photos/a.jpg?token=opaque',
    storage + '/storage/v1/object/public/assets/a.jpg']) {
    const photo = new Photo();
    load(photo, url, 320);
    photo.fail();
    assert.deepEqual(photo.requests, [url]);
  }
});

test('each photo entry point loads the helper before its rendering code', () => {
  for (const [page, script] of Object.entries({index:'site-nav.js', teachers:'teacher-directory.js', apply:'script.js', trial:'script.js'})) {
    const html = read(page + '.html');
    const index = html.indexOf('src="js/teacher-photos.js');
    assert.ok(index >= 0 && index < html.indexOf('src="' + script + '?'));
  }
});
