// Захист тексту запитань: учень не може виділити, скопіювати чи перетягнути текст,
// щоб вставити його в пошуковик. Поля вводу й редактор коду працюють як звичайно.
// Використання: <div v-no-copy="увімкнено?">…</div> (без значення — увімкнено).
// Це лише перешкода для простого «Ctrl+C → Google»: знімок екрана чи фото телефоном не заборониш.

const EDITABLE = "input, textarea, select, [contenteditable='true'], [contenteditable=''], .cm-content[contenteditable='true']";
const PROTECTED = ".no-copy";

function editable(node) {
  const el = node?.nodeType === 1 ? node : node?.parentElement;
  return !!el?.closest?.(EDITABLE);
}

function inProtected(node) {
  const el = node?.nodeType === 1 ? node : node?.parentElement;
  return !!el?.closest?.(PROTECTED) && !editable(el);
}

// Виділення зачіпає захищений блок (навіть якщо почалося поза ним, напр. Ctrl+A).
function selectionTouchesProtected() {
  const sel = window.getSelection?.();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  for (let i = 0; i < sel.rangeCount; i += 1) {
    const range = sel.getRangeAt(i);
    if (inProtected(range.startContainer) || inProtected(range.endContainer)) return true;
    for (const el of document.querySelectorAll(PROTECTED)) {
      if (range.intersectsNode(el)) return true;
    }
  }
  return false;
}

function onClipboard(e) {
  if (editable(e.target) && !selectionTouchesProtected()) return;
  if (!inProtected(e.target) && !selectionTouchesProtected()) return;
  e.preventDefault();
  // Деякі браузери все одно кладуть щось у буфер — підміняємо порожнім рядком.
  e.clipboardData?.setData("text/plain", "");
}

function onBlocked(e) {
  if (inProtected(e.target)) e.preventDefault();
}

let users = 0;
const DOC_EVENTS = ["copy", "cut"];
const BLOCK_EVENTS = ["contextmenu", "dragstart", "selectstart"];

function install() {
  if (users++ > 0) return;
  for (const t of DOC_EVENTS) document.addEventListener(t, onClipboard, true);
  for (const t of BLOCK_EVENTS) document.addEventListener(t, onBlocked, true);
}

function uninstall() {
  if (--users > 0) return;
  for (const t of DOC_EVENTS) document.removeEventListener(t, onClipboard, true);
  for (const t of BLOCK_EVENTS) document.removeEventListener(t, onBlocked, true);
}

function apply(el, on) {
  if (on === !!el._noCopy) return;
  el._noCopy = on;
  el.classList.toggle("no-copy", on);
  if (on) install();
  else uninstall();
}

export const vNoCopy = {
  mounted(el, { value }) { apply(el, value !== false); },
  updated(el, { value }) { apply(el, value !== false); },
  beforeUnmount(el) { apply(el, false); }
};
