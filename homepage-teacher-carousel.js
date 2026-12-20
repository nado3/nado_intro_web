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
  const results = await Promise.all(['Songdo', 'Seoul'].map(async region => {
    let result = await client.rpc('get_public_teacher_directory_v3', { p_region: region });
    if (result.error && ['PGRST202', '42883'].includes(result.error.code)) {
      result = await client.rpc('get_public_teacher_directory_v2', { p_region: region });
    }
    if (result.error) throw result.error;
    return result.data || [];
  }));
  const liveRows = results.flat();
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
  // A teacher can appear in both regions. Don't guess which photo to use for namesakes.
  const liveByName = new Map();
  liveRows.forEach(row => {
    const name = String(row.display_name || '').trim().toLocaleLowerCase();
    const existing = liveByName.get(name);
    if (liveByName.has(name) && (!row.teacher_id || existing?.teacher_id !== row.teacher_id)) {
      liveByName.set(name, null);
    } else if (!existing?.profile_photo_path) {
      liveByName.set(name, row);
    }
  });
  const snapshot = Array.isArray(window.NADO_TEACHER_DIRECTORY_FALLBACK)
    ? window.NADO_TEACHER_DIRECTORY_FALLBACK : [];
  const source = snapshot.filter(teacher => (
    liveByName.has(String(teacher.displayName || '').trim().toLocaleLowerCase())
    && !['jina', 'doyeon', 'doyeon kim'].includes(String(teacher.displayName || '').trim().toLocaleLowerCase())
  ));
  // New teachers should not require editing the old 2026-09 snapshot. Build
  // their cards from the same live, bookable records as the teacher directory.
  const featuredIds = new Set([
    '8269aeda-cccd-4347-8f0e-dc36f7fe0b7e', // Catherine Min
    'd578f9ff-948d-43e7-8fb0-5fa25ed96e09', // Dario
    '84e54e5e-f7c6-472c-be7b-3a214c835262', // Taylor
    '10260edb-7eeb-480b-9de4-c0b165b1fb19', // Shamika
    '8f59b70e-27c6-4d3b-a75c-7dd906096cea', // Wonik
    '90c6674c-4c12-47e1-a09c-8015575a87fd', // Seohyun Kim
    '8f22333c-98a7-4870-8263-a9cc7d750a94', // Mariem
    'e8f0dc31-e1d9-4009-8874-f5e4f50801a7'  // Shinbee
  ]);
  const liveFeatured = new Map();
  liveRows.forEach(row => {
    const id = String(row.teacher_id || '').trim();
    if (!featuredIds.has(id)) return;
    if (!liveFeatured.has(id)) {
      liveFeatured.set(id, {
        id,
        displayName: row.display_name,
        school: row.school || '',
        major: row.major || '',
        profilePhotoPath: '',
        regions: {},
        tags: []
      });
    }
    const teacher = liveFeatured.get(id);
    const region = results[0].includes(row) ? 'Songdo' : 'Seoul';
    teacher.regions[region] = { availability: (row.availability || []).map(slot => ({
      startTime: slot.start_time,
      endTime: slot.end_time
    })) };
    if (!teacher.profilePhotoPath) teacher.profilePhotoPath = publicPhotoUrl(row.profile_photo_path);
  });
  const existingNames = new Set(source.map(teacher => String(teacher.displayName || '').trim().toLocaleLowerCase()));
  liveFeatured.forEach(teacher => {
    if (!existingNames.has(String(teacher.displayName || '').trim().toLocaleLowerCase())) source.push(teacher);
  });
  function timeToMinutes(value) {
    const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 24 || minutes < 0 || minutes > 59) return null;
    return hours * 60 + minutes;
  }

  function hasBookableAvailability(teacher) {
    if (!teacher || !teacher.regions) return false;
    return Object.values(teacher.regions).some(region => (
      region && Array.isArray(region.availability) && region.availability.some(slot => {
        const start = timeToMinutes(slot && slot.startTime);
        const end = timeToMinutes(slot && slot.endTime);
        return start !== null && end !== null && end - start >= 60;
      })
    ));
  }

  const teachers = source.filter(teacher => (
    teacher
    && teacher.displayName
    && teacher.profilePhotoPath
    && hasBookableAvailability(teacher)
  ));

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

  function planLabel(value) {
    return ({ economy: 'Economy', standard: 'Standard', premium: 'Premium' })[value] || '';
  }

  // Keep both newly added teachers visibly near the start of the rotating deck.
  const orderedTeachers = [
    ...teachers.filter(teacher => featuredIds.has(String(teacher.id || ''))),
    ...shuffled(teachers.filter(teacher => !featuredIds.has(String(teacher.id || ''))))
  ];
  deck.innerHTML = orderedTeachers.map((teacher, index) => {
    const live = liveByName.get(String(teacher.displayName).trim().toLocaleLowerCase());
    const original = publicPhotoUrl(teacher.profilePhotoPath);
    const photoSrc = publicPhotoUrl(live?.profile_photo_path) || original;
    const fallback = photoSrc !== original && /^(?:\.\/)?img\//i.test(original) ? original : '';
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
      window.NADO_PHOTOS.load(photo, photoSrc, 320, photoFallback);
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
    const region = ['Songdo', 'Seoul'].find(key => teacher.regions[key]?.availability?.length);
    const url = new URL('teachers.html', location.href);
    url.searchParams.set('region', region || 'Songdo');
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
  // Never reveal snapshot cards before the live active directory is verified.
  const start = () => initialize().catch(error => {
    deck.closest('.hero-right')?.setAttribute('hidden', '');
    console.warn('NADO home teachers could not be loaded.', error);
  });
  if (window.supabase) start();
  else document.getElementById('homeTeacherSupabaseSdk')?.addEventListener('load', start, { once: true });
}());
