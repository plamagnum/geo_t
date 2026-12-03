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
  nextPage     — посилання на наступну сторінку.

Шаблони для конкретних сайтів додаються сюди (і в backend/src/routes/admin/parser.js → PRESETS),
коли буде відомий HTML-код їхніх сторінок.
"""

PRESETS: dict[str, dict[str, str]] = {
    "generic": {},
}


def selectors_for(preset: str, custom: dict | None) -> dict[str, str]:
    merged = dict(PRESETS.get(preset, {}))
    for key, value in (custom or {}).items():
        if isinstance(value, str) and value.strip():
            merged[key] = value.strip()
    return merged
