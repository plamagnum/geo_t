"""Набори CSS-селекторів для відомих сайтів.

Кожен шаблон — словник із тими ж ключами, що й «свої селектори» у формі адмінки:
  question     — блок одного запитання (обов'язково);
  text         — текст запитання всередині блоку;
  image        — зображення до запитання;
  option       — один варіант відповіді;
  optionText   — текст усередині варіанта (якщо порожньо — увесь варіант);
  optionImage  — зображення варіанта;
  correct      — ознака правильного варіанта (варіант сам відповідає селектору або містить такий елемент);
  explanation  — пояснення/коментар до відповіді;
  nextPage     — посилання на наступну сторінку;
  multiple     — елемент усередині блоку, що вказує на кілька правильних відповідей.

Новий шаблон додається сюди і в backend/src/routes/admin/parser.js → PRESETS
(там же — назва, підказка для вчителя й ознаки для автовибору шаблону).
"""

PRESETS: dict[str, dict[str, str]] = {
    "generic": {},
    # «На Урок» (naurok.com.ua/test/…): сторінка перегляду тесту. Правильних відповідей
    # у розмітці немає — їх позначають вручну на сторінці результатів парсингу.
    "naurok": {
        "question": ".tb-single-q",
        "text": ".tb-single-q-text",
        "image": ".tb-single-q-body img, img.tb-single-q-img",
        "option": ".tb-single-opt",
        "optionText": ".tb-single-opt-text",
        "optionImage": "img",
        "multiple": ".tb-single-marker:not(.is-radio)",
    },
    # «Всеосвіта» (vseosvita.ua/test/…): блоки div.vr-quest, data-quest_type 1 — одна відповідь,
    # 2 — кілька. Інші типи (без варіантів) пропускаються. Правильних відповідей у розмітці немає,
    # окрім збережених сторінок результатів (позначені checked).
    "vseosvita": {
        "question": 'div.vr-quest[data-quest_type="1"], div.vr-quest[data-quest_type="2"], div.vr-quest[data-id]:not([data-quest_type])',
        "text": ".v-test-questions-title",
        "image": ".v-test-questions-title img",
        "option": ".v-test-questions-radio-block, .v-test-questions-checkbox-block",
        "optionText": "label",
        "optionImage": "img",
        "multiple": ".v-test-questions-checkbox-block",
    },
    # «Простий HTML»: розмітка, яку використовував парсер «Школи Онлайн» (parsers/config.py):
    # div.question → p.question-text, ul.answers > li, правильний варіант — клас correct
    # або атрибут data-correct. Зручно для власних сторінок з тестами.
    "simple": {
        "question": "div.question",
        "text": ".question-text",
        "option": "ul.answers > li",
        # Правильний варіант визначається загальним правилом: клас correct/right/правильн…,
        # data-correct="true|1" або позначка checked.
    },
}


def selectors_for(preset: str, custom: dict | None) -> dict[str, str]:
    merged = dict(PRESETS.get(preset, {}))
    for key, value in (custom or {}).items():
        if isinstance(value, str) and value.strip():
            merged[key] = value.strip()
    return merged
