# Ігри

Гра — це інший вигляд звичайного тесту. Учитель видає тест і в полі «Формат» обирає гру.
Учень відповідає на ті самі запитання (лише з вибором відповіді). Відповіді перевіряє сервер,
а оцінка зберігається як звичайна спроба тесту.

## Як додати гру

Створіть теку `src/games/<ключ>/`. Ключ складається з латинських літер у нижньому регістрі,
цифр, `-` і `_`, наприклад `quiz-race`. У теці мають бути три файли.

**`manifest.json`**

```json
{
  "name": "Перегони",
  "icon": "🏎",
  "description": "Кожна правильна відповідь — ривок уперед.",
  "hints": ["fifty"]
}
```

`hints` — підказки, які гра показує учню: `fifty` («50 на 50») і `audience` («Допомога залу»).
Кожну підказку можна використати раз за гру. Сервер дає підказки лише до відповіді й лише
до запитань з однією правильною відповіддю.

**`game.js`**

```js
export default {
  start(root, engine) {
    const { el } = engine;
    const questions = engine.config.questions;
    let i = 0;

    function ask() {
      const q = questions[i];
      const view = engine.renderQuestion(q, {
        async onAnswer(ids) {
          const res = await engine.answer(q.id, ids).catch(() => null);
          if (!res) return view.unlock();
          view.reveal(res);
          i += 1;
          root.append(el("button", { class: "btn btn-primary", text: i < questions.length ? "Далі" : "Завершити",
            onclick: async () => (i < questions.length ? ask() : engine.showSummary(root, await engine.finish())) }));
        }
      });
      root.replaceChildren(view.node);
    }
    ask();
  }
};
```

**`game.css`** (необов'язково): стилі гри. Контейнер гри має класи `game-root game-<ключ>`.

Більше нічого не потрібно: реєстр (`index.js`) сам знаходить теку під час збирання,
і гра з'являється у списку «Формат» в адмінці. Сервер ігор не розрізняє, тож його змінювати не треба.
Після додавання теки перезберіть фронтенд: `docker compose up -d --build frontend`.

## Що дає рушій (`engine`)

| | |
| --- | --- |
| `engine.config.questions` | запитання: `{ id, text, image, multiple, answers: [{ id, text, image }] }`, без правильних відповідей |
| `engine.config.topic` | назва завдання |
| `engine.config.hints` | доступні підказки (з `manifest.json`, крім уже використаних) |
| `engine.answer(qid, ids)` | `Promise<{ is_correct, correct_ids, selected, correct, answered, total }>`; повторна відповідь на те саме запитання повертає першу |
| `engine.hint(type, qid)` | `Promise<{ hide: [ids] }>` для «50 на 50» або `{ votes: { id: % } }` для «Допомоги залу» |
| `engine.finish()` | `Promise<{ grade, correct, total, score_percent, attempts, average_grade }>` — завершує спробу й ставить оцінку |
| `engine.renderQuestion(q, opts)` | готовий блок запитання: `{ node, reveal(res), hide(ids), showVotes(votes), lock(), unlock() }`; `opts.onAnswer(ids)`, `opts.letters`, `opts.confirmText` |
| `engine.showSummary(root, res, flavor)` | фінальний екран з оцінкою й розбором; `flavor`: `{ icon, title, text }` |
| `engine.el(tag, attrs, ...children)` | створення елементів (`class`, `text`, `onclick`…) |
| `engine.toast(text)`, `engine.plural(n, "порт", "порти", "портів")` | повідомлення й відмінювання |

Спільні стилі (`.ge-*`, `.btn`, `.score-circle`) лежать в `engine.css`.
Готові приклади — `millionaire/` і `expedition/`; їх перенесено з «Школи Онлайн» майже без змін.
