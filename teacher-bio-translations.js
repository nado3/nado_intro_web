(function (global) {
  'use strict';

  // The directory pairs a reviewed translation with its exact source version.
  // Never guess a translation by name or reuse it after an introduction changes.
  global.nadoTeacherBio = function (teacher) {
    const source = String(teacher?.bio || '').trim();
    const en = String(teacher?.bioEn || '').trim();
    const ko = String(teacher?.bioKo || '').trim();
    if (!en || !ko || (source !== en && source !== ko)) return null;
    if (!/[가-힣]/.test(ko) || !/[A-Za-z]/.test(en) || /[가-힣]/.test(en)) return null;
    return { en, ko };
  };
})(window);
