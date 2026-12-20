// Run from any directory with Node and ImageMagick 7 (WebP enabled).
// Only regenerate derivatives. Keep the public originals and their URLs intact.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const run = (...args) => execFileSync('magick', args, {
  cwd: root, env: { ...process.env, MAGICK_THREAD_LIMIT: '2' }
});
const source = fs.readFileSync(path.join(root, 'teacher-directory-data.js'), 'utf8');
const photos = new Set([...source.matchAll(/"profilePhotoPath"\s*:\s*"(img\/[\w-]+\.(?:jpg|png))"/g)].map(match => match[1]));
if (!photos.size) throw new Error('No local teacher photos found');
fs.mkdirSync(path.join(root, 'img/previews'), { recursive: true });
for (const input of photos) {
  // Apply EXIF orientation before cropping to match the existing object-fit: cover.
  for (const [size, quality] of [[320, 82], [400, 83], [800, 85]]) {
    const output = 'img/previews/' + path.parse(input).name + '-' + size + '.webp';
    run(input, '-auto-orient', '-colorspace', 'sRGB', '-gravity', 'center',
      '-crop', '%[fx:min(w,h)]x%[fx:min(w,h)]+0+0', '+repage',
      '-resize', size + 'x' + size + '>', '-strip', '-quality', String(quality),
      '-define', 'webp:method=5', output);
  }
}
run('img/mlogo.png', '-colorspace', 'sRGB', '-resize', '600x400', '-strip',
  '-define', 'webp:method=6', '-quality', '92', 'img/mlogo-600.webp');
run('img/clogo.png', '-colorspace', 'sRGB', '-resize', '96x96', '-strip',
  '-define', 'png:compression-level=9', 'img/clogo-96.png');
console.log('Built previews for %d teacher photos plus the logo and favicon.', photos.size);
