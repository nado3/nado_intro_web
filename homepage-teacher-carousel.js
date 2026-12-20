(function () {
  'use strict';

  const deck = document.getElementById('randomTeachers');
  if (!deck) return;

  async function initialize() {
  const config = window.NADO_MEMBER_CONFIG || {};
  const key = config.SUPABASE_ANON_KEY || config.SUPABASE_PUBLISHABLE_KEY;
  if (!window.supabase || !config.SUPABASE_URL || !key) {
    deck.closest('.hero-right')?.setAttribute('hidden', '');
    return;
  }
  const client = window.supabase.createClient(config.SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  const { data, error } = await client.rpc('get_public_teacher_cards');
  if (error) throw error;
  function publicPhotoUrl(path) {
    const raw = String(path || '').trim();
    if (!raw) return '';
    if (/^(?:\.\/)?img\/[\w.-]+$/i.test(raw)) return raw;
    const bucket = String(config.PROFILE_PHOTO_BUCKET || 'profile-photos').replace(/^\/+|\/+$/g, '');
    const prefix = '/storage/v1/object/public/' + encodeURIComponent(bucket) + '/';
    try {
      const base = new URL(config.SUPABASE_URL);
      const clean = raw.replace(/^\/+/, '');
      const objectPath = clean.startsWith(bucket + '/') ? clean.slice(bucket.length + 1) : clean;
      const url = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw) ? new URL(raw)
        : clean.startsWith('storage/v1/') ? new URL('/' + clean, base)
        : new URL(prefix + objectPath.split('/').map(encodeURIComponent).join('/'), base);
      return url.protocol === 'https:' && url.origin === base.origin && !url.username && !url.password
        && url.pathname.startsWith(prefix) && url.pathname.length > prefix.length ? url.href : '';
    } catch (_) {
      return '';
    }
  }
  // Regions, current photo versions and matching-only exclusions come from
  // the same live directory used by the profile dialog.
  const teachers = (Array.isArray(data) ? data : []).map(row => ({
    displayName: String(row.display_name || '').trim(),
    school: row.school || '',
    major: row.major || '',
    profilePhotoPath: publicPhotoUrl(row.profile_photo_path),
    localPhoto: /^img\/[a-z0-9_-]+\.(?:jpg|png)$/.test(row.local_photo) ? row.local_photo : '',
    region: row.region,
    featured: row.featured === true
  })).filter(teacher => teacher.displayName && teacher.profilePhotoPath
    && ['Songdo', 'Seoul'].includes(teacher.region));

  if (!teachers.length) {
    deck.closest('.hero-right')?.setAttribute('hidden', '');
    return;
  }

  function escapeHtml(value) {
    return String(value || '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function shuffled(items) {
    const copy = items.slice();
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
    }
    return copy;
  }

  function schoolClass(value) {
    const school = String(value || '').toLocaleLowerCase();
    if (school.includes('mason')) return ' teach-school--mason';
    if (school.includes('utah')) return ' teach-school--utah';
    return '';
  }

  const orderedTeachers = [
    ...teachers.filter(teacher => teacher.featured),
    ...shuffled(teachers.filter(teacher => !teacher.featured))
  ];
  deck.innerHTML = orderedTeachers.map((teacher, index) => {
    const photoSrc = teacher.profilePhotoPath;
    const fallback = teacher.localPhoto;
    const isFlag=label=>/^[\u{1F1E6}-\u{1F1FF}]{2}$/u.test(label);
    const keywords=(window.nadoTeacherProfile?.(teacher).keywords || teacher.tags || []).filter(label=>label&&!isFlag(label));
    const isLevel=label=>/초보|초급|중급|고급/.test(label);
    const badge=label=>`<span class="tag">${escapeHtml(label)}</span>`;
    const badges='<div class="teacher-keyword-meta">'+keywords.filter(isLevel).map(badge).join('')+'</div>'
      +'<div class="teacher-keyword-strengths">'+keywords.filter(label=>!isLevel(label)).slice(0,2).map(badge).join('')+'</div>';
    const roomy = String(teacher.major || "").length <= 24 && keywords.filter(label=>!isLevel(label)).slice(0,2).join("").length <= 16;
    const compactKeywords = String(teacher.displayName || '').trim().toLocaleLowerCase() === 'hayden';
    return `<article class="teach-card flip-teacher-card${roomy ? " teacher-keywords-roomy" : ""}${compactKeywords ? " teacher-keywords-compact" : ""}" data-position="${index}" data-home-teacher="${index}" role="button" tabindex="${index === 0 ? '0' : '-1'}" aria-label="${escapeHtml(teacher.displayName)} 선생님. 상세 프로필 보기" aria-hidden="${index === 0 ? 'false' : 'true'}">
      <div class="flip-teacher-hint">선생님 자세히 알아보기 <span aria-hidden="true">↗</span></div>
      <div class="teach-avatar"><img data-photo-src="${escapeHtml(photoSrc)}" data-photo-fallback="${escapeHtml(fallback)}" alt="${escapeHtml(teacher.displayName)} 선생님"${index === 0 ? ' fetchpriority="high"' : ''} decoding="async" data-homepage-teacher-photo></div>
      <div class="teach-name">${escapeHtml(teacher.displayName)}</div>
      <div class="teach-school${schoolClass(teacher.school)}">${escapeHtml(teacher.school)}</div>
      <div class="teach-major${String(teacher.major || "").length > 24 ? " teach-major--long" : ""}">${escapeHtml(teacher.major)}</div>

      <div class="teach-tags" aria-label="선생님 키워드">${badges}</div>
    </article>`;
  }).join('');

  // The two copies of each card share one thumbnail/fallback attempt.
  const photoLoads = new Map();
  const requested = new WeakSet();
  window.NADOLoadHomeTeacherPhoto = photo => {
    if (!photo || requested.has(photo) || photo.hasAttribute('src')) return;
    requested.add(photo);
    const { photoSrc, photoFallback } = photo.dataset;
    const hide = () => { photo.hidden = true; photo.style.display = 'none'; };
    if (!photoSrc) return hide();
    const key = JSON.stringify([photoSrc, photoFallback]);
    const first = photoLoads.get(key);
    if (first) {
      first.then(url => {
        if (!url) return hide();
        photo.addEventListener('error', hide, { once: true });
        photo.src = url;
      });
      return;
    }
    photoLoads.set(key, new Promise(resolve => {
      photo.addEventListener('load', () => resolve(photo.src), { once: true });
      let backup = window.NADO_PHOTOS?.load ? '' : photoFallback;
      photo.addEventListener('error', () => {
        if (backup) {
          photo.src = backup;
          backup = '';
          return;
        }
        hide();
        resolve('');
      });
    }));
    if (window.NADO_PHOTOS?.load) {
      window.NADO_PHOTOS.load(photo, photoSrc, 320, photoFallback, true);
    } else {
      photo.src = photoSrc;
    }
  };

  const cards = Array.from(deck.children);
  let activeIndex = 0;

  function render() {
    cards.forEach((card, index) => {
      const position = (index - activeIndex + cards.length) % cards.length;
      card.dataset.position = String(position);
      card.tabIndex = position === 0 ? 0 : -1;
      card.setAttribute('aria-hidden', position === 0 ? 'false' : 'true');
    });
  }

  function showNext(options) {
    activeIndex = (activeIndex + 1) % cards.length;
    render();
    if (options && options.focus) cards[activeIndex].focus({ preventScroll: true });
  }

  window.NADOOpenHomeTeacher = (index) => {
    const teacher = orderedTeachers[index];
    if (!teacher) return;
    const url = new URL('teachers.html', location.href);
    url.searchParams.set('region', teacher.region);
    url.searchParams.set('teacher', teacher.displayName);
    location.assign(url.href);
  };
  deck.addEventListener('click', event => {
    const card = event.target.closest('[data-home-teacher]');
    if (card) window.NADOOpenHomeTeacher(Number(card.dataset.homeTeacher), card);
  });
  deck.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.target.click();
    }
  });

  render();
  // If the navigation script is unavailable, keep the original first card usable.
  requestAnimationFrame(() => {
    if (deck.isConnected) window.NADOLoadHomeTeacherPhoto(deck.querySelector('[data-homepage-teacher-photo]'));
  });
  }
  const start = () => initialize().catch(error => {
    deck.closest('.hero-right')?.setAttribute('hidden', '');
    console.warn('NADO home teachers could not be loaded.', error);
  });
  if (window.supabase) start();
  else document.getElementById('homeTeacherSupabaseSdk')?.addEventListener('load', start, { once: true });
}());
