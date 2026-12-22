// Готова HTML-гра в ізольованій рамці (сервер додає ще й CSP sandbox).
export function start({ root, actions, run, el }) {
  const frame = el('iframe.game-frame', { src: `page/${run.game.key}`, title: run.game.title, sandbox: 'allow-scripts allow-pointer-lock', allow: 'fullscreen' });
  root.className = 'page-full';
  root.replaceChildren(frame);
  if (document.fullscreenEnabled) actions.replaceChildren(el('button.btn.btn-light', { type: 'button', onclick: () => frame.requestFullscreen() }, '⛶', el('span', {}, ' На весь екран')));
}
