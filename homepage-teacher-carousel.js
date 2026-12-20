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
  const liveNames = new Set(liveRows.map(row => String(row.display_name || '').trim().toLocaleLowerCase()));
  const snapshot = Array.isArray(window.NADO_TEACHER_DIRECTORY_FALLBACK)
    ? window.NADO_TEACHER_DIRECTORY_FALLBACK : [];
  const source = snapshot.filter(teacher => (
    liveNames.has(String(teacher.displayName || '').trim().toLocaleLowerCase())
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
    const path = String(row.profile_photo_path || '').trim();
    if (path && !teacher.profilePhotoPath) {
      const bucket = String(config.PROFILE_PHOTO_BUCKET || 'profile-photos').replace(/^[/]+|[/]+$/g, '');
      const cleanPath = path.replace(/^[/]+/, '');
      const storagePath = cleanPath.startsWith(bucket + '/') ? cleanPath.slice(bucket.length + 1) : cleanPath;
      const encodedPath = storagePath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
      teacher.profilePhotoPath = config.SUPABASE_URL.replace(/[/]$/, '') +
        '/storage/v1/object/public/' + encodeURIComponent(bucket) + '/' + encodedPath;
    }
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
      <div class="teach-avatar"><img src="${escapeHtml(teacher.profilePhotoPath)}" alt="${escapeHtml(teacher.displayName)} 선생님" loading="${index === 0 ? 'eager' : 'lazy'}"${index === 0 ? ' fetchpriority="high"' : ''} decoding="async" data-homepage-teacher-photo></div>
      <div class="teach-name">${escapeHtml(teacher.displayName)}</div>
      <div class="teach-school${schoolClass(teacher.school)}">${escapeHtml(teacher.school)}</div>
      <div class="teach-major${String(teacher.major || "").length > 24 ? " teach-major--long" : ""}">${escapeHtml(teacher.major)}</div>

      <div class="teach-tags" aria-label="선생님 키워드">${badges}</div>
    </article>`;
  }).join('');

  deck.querySelectorAll('[data-homepage-teacher-photo]').forEach(photo => {
    photo.addEventListener('error', () => { photo.hidden = true; }, { once: true });
  });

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
  }
  // Never reveal snapshot cards before the live active directory is verified.
  const start = () => initialize().catch(error => {
    deck.closest('.hero-right')?.setAttribute('hidden', '');
    console.warn('NADO home teachers could not be loaded.', error);
  });
  if (window.supabase) start();
  else document.getElementById('homeTeacherSupabaseSdk')?.addEventListener('load', start, { once: true });
}());
