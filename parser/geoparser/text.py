import re

_SPACES = re.compile(r"\s+")
# «1.», «12)», «№3.», «Питання 4:»
_QUESTION_NUMBER = re.compile(r"^\s*(?:(?:питання|запитання|завдання|question)\s*)?(?:№\s*)?\d{1,3}\s*[.):]\s*", re.I)
# «а)», «Б.», «A)», «1)», «-»
_OPTION_MARK = re.compile(r"^\s*(?:[a-zа-яіїєґ]|\d{1,2})\s*[).]\s+|^\s*[-–•]\s+", re.I)


def clean(text: str) -> str:
    return _SPACES.sub(" ", text or "").strip()


def strip_question_number(text: str) -> str:
    return _QUESTION_NUMBER.sub("", text, count=1).strip()


def strip_option_mark(text: str) -> str:
    return _OPTION_MARK.sub("", text, count=1).strip()
