// Налаштування CodeMirror (Python, HTML, CSS, JavaScript). Окремий модуль — щоб завантажувався лише за потреби.
import { EditorView, basicSetup } from "codemirror";
import { keymap, Decoration } from "@codemirror/view";
import { EditorState, StateField, StateEffect } from "@codemirror/state";
import { indentWithTab } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";

const LANGS = { python, html, css, javascript };

const setErrorLine = StateEffect.define();
const errorLineField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setErrorLine)) continue;
      const line = e.value;
      deco = line > 0 && line <= tr.state.doc.lines
        ? Decoration.set([Decoration.line({ class: "cm-error-line" }).range(tr.state.doc.line(line).from)])
        : Decoration.none;
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f)
});

// Підсвічування рядків (нові рядки в «Коді для уроку»).
const setAdded = StateEffect.define();
const addedField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setAdded)) continue;
      const mark = Decoration.line({ class: "cm-added-line" });
      deco = Decoration.set(e.value.filter((n) => n > 0 && n <= tr.state.doc.lines).sort((a, b) => a - b).map((n) => mark.range(tr.state.doc.line(n).from)));
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f)
});

export function createEditor(parent, { doc, readonly, label, minLines, onChange, lang = "python", maxHeight = "" }) {
  const indent = lang === "python" ? 4 : 2;
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        basicSetup,
        ...(LANGS[lang] ? [LANGS[lang]()] : []),
        indentUnit.of(" ".repeat(indent)),
        EditorState.tabSize.of(indent),
        keymap.of([indentWithTab]),
        errorLineField,
        addedField,
        EditorState.readOnly.of(readonly),
        EditorView.editable.of(!readonly),
        EditorView.contentAttributes.of({ "aria-label": label, autocapitalize: "off", autocorrect: "off", spellcheck: "false" }),
        EditorView.theme({
          "&": { fontSize: "15px" },
          ".cm-content, .cm-gutter": { minHeight: `${minLines * 1.45}em` },
          ...(maxHeight ? { "&": { fontSize: "15px", maxHeight } } : {}),
          ".cm-scroller": { overflow: "auto", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: "1.45" }
        }),
        EditorView.updateListener.of((u) => { if (u.docChanged) onChange?.(u.state.doc.toString()); })
      ]
    })
  });
}

export function markErrorLine(view, line) {
  view.dispatch({ effects: setErrorLine.of(line || 0) });
}

export function markAddedLines(view, lines) {
  view.dispatch({ effects: setAdded.of(lines || []) });
}
