// Готова HTML-сторінка (library/<гра>/page.html). Працює в ізольованій рамці: без доступу до сайту,
// кук і мережі. Її результату вірити не можна (він рахується в браузері), тож оцінки немає.
const validate = (html) => (/<html[\s>]/i.test(html) ? [] : ['page.html: це не HTML-сторінка']);
module.exports = { key: 'page', graded: false, file: 'page.html', validate };
