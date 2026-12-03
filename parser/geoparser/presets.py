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

Новий шаблон додається сюди і в backend/src/routes/admin/parser.js → PRESETS.
"""

PRESETS: dict[str, dict[str, str]] = {
    "generic": {},
    # «На Урок» (naurok.com.ua/test/…): сторінка перегляду тесту. Правильних відповідей
    # у розмітці немає — їх позначають вручну на сторінці результатів парсингу.
    "naurok": {
        "question": ".tb-single-q",
        "text": ".tb-single-q-text",
        "image": ".tb-single-q-body img",
        "option": ".tb-single-opt",
        "optionText": ".tb-single-opt-text",
        "optionImage": "img",
        "multiple": ".tb-single-marker:not(.is-radio)",
    },
}


def selectors_for(preset: str, custom: dict | None) -> dict[str, str]:
    merged = dict(PRESETS.get(preset, {}))
    for key, value in (custom or {}).items():
        if isinstance(value, str) and value.strip():
            merged[key] = value.strip()
    return merged
