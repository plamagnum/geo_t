/**
 * Спільний рушій ігор.
 *
 * Гра — тека src/games/<ключ>/ з файлами manifest.json, game.js і (необов'язково) game.css.
 * game.js експортує об'єкт із методом start:
 *
 *   export default {
 *       start(root, engine) { ... }
 *   };
 *
 * Доступно грі:
 *   engine.config.questions        — запитання (без правильних відповідей): {id, text, image, multiple, answers:[{id,text,image}]}
 *   engine.config.topic            — назва завдання, engine.config.hints — дозволені підказки з manifest.json
 *   engine.answer(qid, ids)        — Promise {is_correct, correct_ids, selected, correct, answered, total}
 *   engine.hint(type, qid)         — Promise {hide:[ids]} або {votes:{id:%}}
 *   engine.finish()                — Promise {grade, correct, total, score_percent, average_grade, attempts}
 *   engine.renderQuestion(q, opts) — готовий блок запитання з кнопками відповідей
 *   engine.showSummary(root, res, flavor) — фінальний екран з оцінкою і розбором
 *   engine.el(tag, attrs, ...children), engine.toast(text)
 *   engine.plural(n, 'порт', 'порти', 'портів')
 *
 * Відповіді перевіряє сервер (/api/student/games/…), оцінка зберігається як звичайна спроба тесту.
 */
import { api } from "../api.js";

export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v === null || v === undefined || v === false) return;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  });
  children.flat().forEach((c) => {
    if (c === null || c === undefined || c === false) return;
    node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  });
  return node;
}

export function toast(text, kind) {
  const t = el("div", { class: `ge-toast ${kind || "error"}`, role: "alert", text });
  document.body.appendChild(t);
  setTimeout(() => t.classList.add("hide"), 3500);
  setTimeout(() => t.remove(), 4000);
}

export function plural(n, one, few, many) {
  const m = Math.abs(n) % 100;
  if (m >= 11 && m <= 14) return many;
  if (m % 10 === 1) return one;
  if (m % 10 >= 2 && m % 10 <= 4) return few;
  return many;
}

/**
 * config: { game, name, icon, hints, topic, questions, backUrl, resultsUrl }
 * runId — ідентифікатор спроби; navigate(url) — перехід усередині застосунку.
 */
export function createEngine({ config, runId, navigate = (url) => { location.href = url; } }) {
  const log = {}; // qid -> відповідь сервера (для розбору)
  let started = false;
  let finished = false;

  // Запитання, на які вже відповіли до перезавантаження сторінки.
  config.questions.forEach((q) => {
    if (q.result) log[q.id] = { is_correct: q.result.correct, correct_ids: q.result.correctIds, selected: q.result.selected };
  });

  async function post(action, body) {
    try {
      return await api.post(`/api/student/games/${runId}/${action}`, body);
    } catch (e) {
      toast(e.message || "Помилка");
      throw e;
    }
  }

  const onUnload = (e) => {
    if (started && !finished) {
      e.preventDefault();
      e.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", onUnload);

  const link = (url, cls, text) => el("a", { href: url, class: cls, text, onclick: (e) => { e.preventDefault(); navigate(url); } });

  return {
    config,
    el,
    toast,
    plural,

    async answer(qid, ids) {
      started = true;
      const r = await post("answer", { question: qid, selected: ids });
      const res = { is_correct: r.correct, correct_ids: r.correctIds, selected: r.selected, correct: r.rightAnswers, answered: r.answered, total: r.total };
      log[qid] = res;
      return res;
    },

    hint(type, qid) {
      return post("hint", { question: qid, type });
    },

    async finish() {
      const r = await post("finish");
      finished = true;
      return { grade: r.mark, correct: r.rightAnswers, total: r.total, score_percent: r.percent, attempts: r.attempts, average_grade: r.averageMark };
    },

    /**
     * Блок запитання.
     * opts.onAnswer(ids)  — викликається, коли учень відповів
     * opts.letters        — показувати A/B/C/D
     * Повертає {node, reveal(res), hide(ids), showVotes(votes), lock(), unlock()}
     */
    renderQuestion(q, opts) {
      opts = opts || {};
      const letters = "ABCDEFGHIJ";
      const chosen = new Set();
      const buttons = {};
      let locked = false;

      const confirmBtn = q.multiple
        ? el("button", { type: "button", class: "btn btn-primary ge-confirm", disabled: true, text: opts.confirmText || "Відповісти" })
        : null;

      const list = el("div", { class: `ge-answers${q.multiple ? " multi" : ""}` });
      q.answers.forEach((a, i) => {
        const btn = el("button", { type: "button", class: "ge-answer", "data-id": a.id },
          opts.letters ? el("span", { class: "ge-letter", text: letters[i] || "" }) : null,
          el("span", { class: "ge-answer-text" },
            a.text,
            a.image ? el("img", { src: a.image, alt: "", class: "ge-a-image", loading: "lazy" }) : null),
          el("span", { class: "ge-vote" }));
        btn.addEventListener("click", () => {
          if (locked) return;
          if (q.multiple) {
            if (chosen.has(a.id)) chosen.delete(a.id);
            else chosen.add(a.id);
            btn.classList.toggle("chosen", chosen.has(a.id));
            confirmBtn.disabled = chosen.size === 0;
          } else {
            chosen.add(a.id);
            btn.classList.add("chosen");
            submit();
          }
        });
        buttons[a.id] = btn;
        list.appendChild(btn);
      });

      const node = el("div", { class: "ge-question" },
        el("h2", { class: "ge-question-text", text: q.text }),
        q.image ? el("img", { src: q.image, alt: "", class: "ge-q-image" }) : null,
        q.multiple ? el("p", { class: "multi-hint", text: "☑ Оберіть усі правильні відповіді (їх кілька)" }) : null,
        list,
        confirmBtn);

      function submit() {
        locked = true;
        node.classList.add("locked");
        if (confirmBtn) confirmBtn.disabled = true;
        if (opts.onAnswer) opts.onAnswer([...chosen]);
      }
      if (confirmBtn) confirmBtn.addEventListener("click", () => { if (!locked && chosen.size) submit(); });

      return {
        node,
        lock() { locked = true; node.classList.add("locked"); },
        // Відповідь не дійшла до сервера — дозволяємо спробувати ще раз.
        unlock() {
          locked = false;
          node.classList.remove("locked");
          if (!q.multiple) {
            chosen.clear();
            Object.values(buttons).forEach((b) => b.classList.remove("chosen"));
          } else if (confirmBtn) {
            confirmBtn.disabled = chosen.size === 0;
          }
        },
        reveal(res) {
          locked = true;
          node.classList.add("locked", "revealed");
          res.correct_ids.forEach((id) => buttons[id] && buttons[id].classList.add("correct"));
          res.selected.forEach((id) => {
            if (!res.correct_ids.includes(id) && buttons[id]) buttons[id].classList.add("wrong");
          });
        },
        hide(ids) {
          ids.forEach((id) => { if (buttons[id]) { buttons[id].classList.add("hidden"); buttons[id].disabled = true; } });
        },
        showVotes(votes) {
          Object.entries(votes).forEach(([id, pct]) => {
            const b = buttons[id];
            if (!b) return;
            b.querySelector(".ge-vote").textContent = `${pct}%`;
            b.style.setProperty("--vote", `${pct}%`);
            b.classList.add("voted");
          });
        }
      };
    },

    /** Фінальний екран: оцінка, середня, розбір відповідей. */
    showSummary(root, res, flavor) {
      flavor = flavor || {};
      const review = el("div", { class: "ge-review", hidden: true },
        el("h3", { text: "Розбір відповідей" }),
        config.questions.map((q, i) => {
          const r = log[q.id];
          const ok = r && r.is_correct;
          const byId = Object.fromEntries(q.answers.map((a) => [a.id, a.text]));
          return el("div", { class: `ge-review-item ${ok ? "ok" : "bad"}` },
            el("div", { class: "ge-review-q", text: `${i + 1}. ${q.text}` }),
            el("div", { class: "ge-review-a" },
              ok ? "✅ " : "❌ ",
              "Ваша відповідь: ",
              el("strong", { text: r && r.selected.length ? r.selected.map((id) => byId[id]).join("; ") : "немає" })),
            !ok && r ? el("div", { class: "ge-review-a" }, "Правильно: ", el("strong", { text: r.correct_ids.map((id) => byId[id]).join("; ") })) : null);
        }));

      const word = (g) => (g % 1 !== 0 ? "бала" : plural(g, "бал", "бали", "балів"));
      const fmt = (g) => String(g).replace(".", ",");

      root.replaceChildren(el("div", { class: "ge-summary" },
        el("div", { class: "ge-summary-icon", text: flavor.icon || (res.grade >= 7 ? "🏆" : "💪") }),
        el("h2", { text: flavor.title || "Гру завершено!" }),
        flavor.text ? el("p", { class: "ge-summary-text", text: flavor.text }) : null,
        el("div", { class: `score-circle ge-score ${res.grade >= 7 ? "good" : "bad"}` },
          el("span", { class: "score-number", text: res.grade }),
          el("small", { text: word(res.grade) })),
        el("p", { class: "score-details", text: `Правильних відповідей: ${res.correct} з ${res.total} (${res.score_percent}%)` }),
        res.attempts > 1
          ? el("p", { class: "score-average", text: `Спроб: ${res.attempts} · середня оцінка: ${fmt(res.average_grade)} ${word(res.average_grade)}` })
          : null,
        el("div", { class: "results-actions" },
          link(config.backUrl, "btn", "← До завдань"),
          config.canReplay ? el("button", { type: "button", class: "btn", text: "↻ Грати ще раз", onclick: () => location.reload() }) : null,
          el("button", { type: "button", class: "btn btn-primary", text: "Розбір відповідей", onclick: () => { review.hidden = !review.hidden; } }),
          link(config.resultsUrl, "btn", "Мої оцінки")),
        review));
      root.scrollIntoView({ behavior: "smooth", block: "start" });
    },

    destroy() {
      window.removeEventListener("beforeunload", onUnload);
    },
    get unfinished() {
      return started && !finished;
    }
  };
}
