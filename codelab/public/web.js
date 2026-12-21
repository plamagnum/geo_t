// HTML- і JS-рівні: з програми учня збирається сторінка, яка відкривається в iframe-пісочниці
// (sandbox="allow-scripts": окреме «непрозоре» походження, без доступу до сайту, кук і мережі).
// У сторінку вбудовано обв'язку: вона перехоплює console.log і помилки, після завантаження
// виконує перевірки рівня й надсилає результат батьківській сторінці (postMessage).
// Той самий код збирає сторінки для тестів (test/web.test.js, справжній Chromium).
(function (root, factory) {
  const api = factory(root.CodeCore || (typeof require === 'function' ? require('./core') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CodeWeb = api;
})(typeof self !== 'undefined' ? self : this, (core) => {
  const BASE_CSS = [
    'body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;margin:16px;color:#1f2937;line-height:1.45;background:#fff}',
    'img{max-width:100%}',
    'table{border-collapse:collapse}th,td{padding:4px 10px}',
    'label{display:block;margin-top:8px}input,button{font:inherit;padding:4px 8px;margin-top:4px}',
  ].join('');

  const MAX_TICKS = 100000;

  // Обв'язка всередині сторінки. Виконується першою (у <head>), тому бачить усі помилки.
  /* eslint-disable no-new-func */
  function prelude(cfg) {
    const logs = [];
    const errors = [];
    let ticks = 0;
    const isEl = (v) => typeof Element !== 'undefined' && v instanceof Element;
    const show = (v) => {
      if (isEl(v)) return `<${v.tagName.toLowerCase()}${v.id ? `#${v.id}` : ''}>`;
      if (typeof v === 'function') return `function ${v.name || ''}`.trim();
      if (v === undefined) return 'undefined';
      if (typeof v === 'number' || typeof v === 'boolean' || v === null) return String(v);
      try {
        return JSON.stringify(v);
      } catch (e) {
        return String(v);
      }
    };
    const log = (prefix) => (...args) => {
      if (logs.length < 200) logs.push(prefix + args.map((a) => (typeof a === 'string' ? a : show(a))).join(' '));
    };
    console.log = log('');
    console.info = log('');
    console.warn = log('⚠ ');
    console.error = log('✖ ');
    window.alert = (m) => log('[alert] ')(m);
    window.__tick = () => {
      ticks += 1;
      if (ticks > cfg.maxTicks) throw new RangeError('Цикл виконується забагато разів — можливо, він нескінченний');
    };
    window.addEventListener('error', (e) => {
      const raw = String(e.message || e.error || 'Помилка').replace(/^Uncaught /, '');
      const name = (e.error && e.error.name) || (raw.match(/^(\w*Error)/) || [])[1] || 'Error';
      const message = raw.replace(/^\w*Error: /, '');
      const line = e.lineno && cfg.codeLine ? e.lineno - cfg.codeLine + 1 : null;
      errors.push({ name, message, line: line > 0 ? line : null });
    });
    // Посилання не відкриваємо (сторінка в пісочниці): якорі прокручуємо, про інші — повідомляємо.
    document.addEventListener('click', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href');
      if (href.startsWith('#')) {
        const target = document.getElementById(decodeURIComponent(href.slice(1)));
        if (target) target.scrollIntoView({ behavior: 'smooth' });
      } else {
        parent.postMessage({ __codelabLink: cfg.runId, href }, '*');
      }
    }, true);
    document.addEventListener('submit', (e) => {
      e.preventDefault();
      log('')('Форму надіслано (у грі дані нікуди не відправляються).');
    }, true);

    // Помічники для перевірок рівня.
    const $ = (s) => (typeof s === 'string' ? document.querySelector(s) : s);
    const $$ = (s) => Array.from(document.querySelectorAll(s));
    const text = (s) => {
      const el = $(s);
      return el ? el.textContent.replace(/\s+/g, ' ').trim() : null;
    };
    const css = (s, prop) => {
      const el = $(s);
      return el ? getComputedStyle(el).getPropertyValue(prop).trim() : null;
    };
    const colorOf = (value) => {
      const probe = document.createElement('span');
      probe.style.color = value;
      document.documentElement.appendChild(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    };
    const sameColor = (s, prop, value) => {
      const c = css(s, prop);
      return c != null && c === colorOf(value);
    };

    function finish() {
      const failedRun = errors.length > 0;
      const checks = failedRun ? [] : cfg.checks.map((expr) => {
        const before = errors.length;
        try {
          const ok = Boolean(new Function('$', '$$', 'text', 'css', 'sameColor', 'logs', `return (${expr});`)($, $$, text, css, sameColor, logs));
          const err = errors[before];
          return { ok: ok && !err, error: err ? `${err.name}: ${err.message}` : null };
        } catch (e) {
          return { ok: false, error: `${e.name}: ${e.message}` };
        }
      });
      const vars = {};
      cfg.watch.forEach((name) => {
        try {
          const v = new Function(`return typeof ${name} === 'undefined' ? undefined : ${name};`)();
          if (v !== undefined) vars[name] = typeof v === 'string' ? JSON.stringify(v) : show(v);
        } catch (e) {
          // змінна ще не оголошена (помилка раніше) — не показуємо
        }
      });
      const result = { runId: cfg.runId, logs, errors, checks, vars, title: document.title };
      window.__codelabResult = result;
      parent.postMessage({ __codelab: cfg.runId, result }, '*');
    }
    // Після завантаження й обробників учня (load, DOMContentLoaded).
    window.addEventListener('load', () => setTimeout(finish, 20));
  }

  // Захист від нескінченних циклів у шаблонах: лічильник у кожному for/while з дужками.
  function protectLoops(code) {
    return code.replace(/\b(for|while)\s*\(((?:[^()]|\([^()]*\))*)\)\s*\{/g, (m) => `${m} __tick();`);
  }

  const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  // JSON у <script>: без «</script>» і «<!--».
  const scriptJson = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

  function previewFragments(level) {
    if (Array.isArray(level.preview)) return level.preview;
    return Array(core.blanksIn(level.code)).fill('');
  }

  // Повний HTML-документ для iframe.
  //   preview — показ до запуску: HTML з level.preview (або порожніми пропусками), JS — без програми.
  //   origin — звідки дозволено картинки (адреса майстерні; у тестах порожньо).
  function buildPage(level, fragments, { runId = 'run', preview = false, origin = '' } = {}) {
    const isJs = level.lang === 'js';
    const body = isJs ? level.page || '' : core.fillBlanks(level.code, preview ? previewFragments(level) : fragments);
    const script = isJs && !preview ? protectLoops(core.fillBlanks(level.code, fragments)) : null;
    const csp = `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'unsafe-eval'; img-src data: ${origin}; font-src data:`.trim();
    const cfg = { runId, checks: preview ? [] : (level.checks || []).map((c) => c.expr), watch: level.watch || [], maxTicks: MAX_TICKS, codeLine: '@@LINE@@' };
    const head = [
      '<!DOCTYPE html>',
      '<html lang="uk">',
      '<head>',
      '<meta charset="utf-8">',
      `<meta http-equiv="Content-Security-Policy" content="${escAttr(csp)}">`,
      `<title>${escText(level.pageTitle || 'Моя сторінка')}</title>`,
      `<style>${BASE_CSS}</style>`,
      `<script>(${prelude.toString()})(${scriptJson(cfg)});</script>`,
      '</head>',
      '<body>',
      body,
      '',
    ].join('\n');
    if (script == null) return `${head.replace('"@@LINE@@"', 'null')}</body>\n</html>\n`;
    const before = `${head}<script>\n`;
    const codeLine = before.split('\n').length;
    return `${before.replace('"@@LINE@@"', String(codeLine))}${script}\n</script>\n</body>\n</html>\n`;
  }

  return { buildPage, protectLoops, BASE_CSS, MAX_TICKS };
});
