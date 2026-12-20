(function (global) {
  'use strict';

  const sizes = new Set([320, 400, 800]);
  const loads = new WeakMap();
  function photoUrl(raw) {
    if (!raw) return null;
    try {
      const url = new URL(raw, document.baseURI);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null;
    } catch (_) {
      return null;
    }
  }

  function choices(original, size, backup, currentCrop = false) {
    const config = global.NADO_MEMBER_CONFIG || {};
    const storage = photoUrl(config.SUPABASE_URL);
    const bucket = String(config.PROFILE_PHOTO_BUCKET || 'profile-photos').replace(/^\/+|\/+$/g, '');
    const prefix = '/storage/v1/object/public/' + encodeURIComponent(bucket) + '/';
    const localBase = new URL('img/', document.baseURI);
    const urls = new Set();
    const source = photoUrl(original);
    const fallback = photoUrl(backup);

    function isPublicPhoto(url) {
      return url && url.protocol === 'https:' && url.origin === storage?.origin
        && url.pathname.startsWith(prefix) && url.pathname.length > prefix.length;
    }

    function add(url) {
      if (!url) return;
      const preview = new URL(url);
      const local = url.href.startsWith(localBase.href)
        && /^([\w-]+)\.(?:jpe?g|png)$/i.exec(url.pathname.slice(localBase.pathname.length));
      if (local) {
        preview.pathname = localBase.pathname + 'previews/' + local[1] + '-' + size + '.webp';
        urls.add(preview.href);
      } else if (isPublicPhoto(url)) {
        preview.pathname = url.pathname.replace('/object/public/', '/render/image/public/');
        preview.searchParams.set('width', size);
        preview.searchParams.set('height', size);
        preview.searchParams.set('resize', 'cover');
        preview.searchParams.set('quality', size === 800 ? 85 : 82);
        urls.add(preview.href);
      }
      urls.add(url.href);
    }

    // Only the card RPC can confirm that this crop belongs to the current upload.
    if (size === 320 && currentCrop && isPublicPhoto(source) && !source.search) add(fallback);
    add(source);
    add(fallback);
    return Array.from(urls);
  }

  function load(image, original, size, backup, currentCrop = false) {
    const urls = choices(original, sizes.has(size) ? size : 400, backup, currentCrop);
    const key = JSON.stringify(urls);
    const previous = loads.get(image);
    if (previous?.key === key) return;
    if (previous) image.removeEventListener('error', previous.retry, { capture: true });
    if (!urls.length) {
      loads.delete(image);
      image.removeAttribute('src');
      image.dispatchEvent(new Event('error'));
      return;
    }
    // Intercept errors before each card's final initials/placeholder handler.
    function retry(event) {
      if (!urls.length) return;
      event.stopImmediatePropagation();
      image.src = urls.shift();
    }
    loads.set(image, { key, retry });
    image.addEventListener('error', retry, { capture: true });
    image.src = urls.shift();
  }

  global.NADO_PHOTOS = { load };
})(window);
