// Спільне для браузера й тестів: підстановка фрагментів у програму рівня та правила require/forbid.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CodeCore = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const BLANK = '___';
  const MAX_FRAGMENT = 200;

  // Правила для всіх рівнів мови (крім правил самого рівня).
  const LANG_RULES = {
    html: [{ pattern: '<\\s*script', flags: 'i', fail: 'У HTML-рівнях скрипти не потрібні — лише теги й стилі.' }],
    js: [{ pattern: '\\b(?:while|for)\\s*\\(|\\bdo\\s*\\{', fail: 'Цикл у пропуску тут не потрібен.' }],
  };

  const blanksIn = (code) => code.split(BLANK).length - 1;

  // Помилка у фрагментах (до запуску) або null.
  function fragmentError(level, fragments) {
    const count = blanksIn(level.code);
    if (!Array.isArray(fragments) || fragments.length !== count) return 'Заповніть усі пропуски.';
    for (let i = 0; i < count; i += 1) {
      const f = String(fragments[i] ?? '');
      if (!f.trim()) return count > 1 ? `Пропуск ${i + 1} порожній.` : 'Впишіть фрагмент коду в пропуск.';
      if (/[\r\n]/.test(f)) return 'Фрагмент має бути в один рядок.';
      if (f.length > MAX_FRAGMENT) return 'Задовгий фрагмент.';
    }
    const joined = fragments.join('\n');
    for (const rule of level.require || []) {
      if (!new RegExp(rule.pattern, rule.flags).test(joined)) return rule.fail;
    }
    for (const rule of [...(LANG_RULES[level.lang] || []), ...(level.forbid || [])]) {
      if (new RegExp(rule.pattern, rule.flags).test(joined)) return rule.fail;
    }
    return null;
  }

  // Програма з вписаними фрагментами.
  function fillBlanks(code, fragments) {
    let i = 0;
    return code.replace(/___/g, () => String(fragments[i++] ?? '').trim());
  }

  // Програма частинами: текст і пропуски (для показу з полями вводу).
  function codeParts(code) {
    const parts = [];
    code.split(BLANK).forEach((text, i, all) => {
      parts.push({ text });
      if (i < all.length - 1) parts.push({ blank: i });
    });
    return parts;
  }

  // Програма для сцени «до запуску»: з level.preview або рядки до першого пропуску.
  function previewCode(level) {
    if (Array.isArray(level.preview)) return fillBlanks(level.code, level.preview);
    const lines = level.code.split('\n');
    const first = lines.findIndex((l) => l.includes(BLANK));
    return lines.slice(0, first < 0 ? lines.length : first).join('\n');
  }

  // Зірки за рівень: з першої спроби — 3, до трьох — 2, далі — 1.
  function starsFor(attempts) {
    if (attempts <= 1) return 3;
    if (attempts <= 3) return 2;
    return 1;
  }

  return { BLANK, MAX_FRAGMENT, blanksIn, fragmentError, fillBlanks, codeParts, previewCode, starsFor };
});
