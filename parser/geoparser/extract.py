"""Видобування запитань з HTML. Без мережі: лише розбір розмітки."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import urljoin

from bs4 import BeautifulSoup, Comment, NavigableString, Tag

from .text import clean, strip_option_mark, strip_question_number

INLINE = {"a", "abbr", "b", "cite", "code", "em", "font", "i", "mark", "q", "s", "small", "span", "strong", "u", "var"}
IGNORED = {"script", "style", "button", "input", "noscript", "select", "textarea"}
CORRECT_HINT = re.compile(r"(^|[\s_-])(correct|right|true|answer-ok|is-correct|правильн\w*|вірн\w*)($|[\s_-])", re.I)
# Підписи на кшталт «Декілька правильних відповідей» у шапці запитання.
MULTIPLE_HINT = re.compile(r"(де)?кілька\s+(правильних\s+)?відповід|(де)?кілька\s+правильних|multiple\s+(choice|answers)", re.I)
_SUPERSCRIPT = str.maketrans("0123456789+-", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻")
_SUBSCRIPT = str.maketrans("0123456789", "₀₁₂₃₄₅₆₇₈₉")


@dataclass
class RawOption:
    text: str
    image: str = ""
    correct: bool = False


@dataclass
class RawQuestion:
    text: str
    image: str = ""
    options: list[RawOption] = field(default_factory=list)
    explanation: str = ""
    multiple_hint: bool = False
    source_url: str = ""

    @property
    def type(self) -> str:
        correct = sum(o.correct for o in self.options)
        return "multiple" if correct > 1 or (self.multiple_hint and correct != 1) else "single"

    def is_valid(self) -> bool:
        return bool(self.text) and len(self.options) >= 2


def _img_src(img: Tag | None, base: str) -> str:
    if not img:
        return ""
    src = img.get("data-src") or img.get("data-original") or img.get("src") or ""
    if not src and img.get("srcset"):
        src = img["srcset"].split(",")[0].strip().split(" ")[0]
    src = src.strip()
    if not src or src.startswith("data:") and len(src) > 7_000_000:
        return ""
    return src if src.startswith("data:") else urljoin(base, src)


def _text_without(node: Tag, exclude: list[Tag]) -> str:
    """Текст вузла без вкладених елементів зі списку exclude (наприклад, варіантів)."""
    skip = {id(e) for e in exclude if e is not None}
    parts: list[str] = []

    def walk(current: Tag) -> None:
        for child in current.children:
            if isinstance(child, Comment):
                continue
            if isinstance(child, NavigableString):
                parts.append(str(child))
            elif isinstance(child, Tag) and id(child) not in skip and child.name not in IGNORED:
                if child.name in ("sup", "sub"):
                    parts.append(_script_text(child))
                elif child.name in INLINE:
                    walk(child)
                else:  # блоковий елемент або <br> — відокремлюємо пробілом
                    parts.append(" ")
                    walk(child)
                    parts.append(" ")

    if id(node) not in skip:
        walk(node)
    return _join_scripts(clean("".join(parts)))


def _script_text(node: Tag) -> str:
    """<sup>0</sup> → «°» (так у тестах часто пишуть градуси), інші цифри — надрядкові/підрядкові символи."""
    raw = clean(node.get_text(""))
    if node.name == "sup" and raw.lower() in ("0", "o", "о"):
        return "°"
    if node.name == "sup" and re.fullmatch(r"[0-9+\-]+", raw):
        return raw.translate(_SUPERSCRIPT)
    if node.name == "sub" and raw.isdigit():
        return raw.translate(_SUBSCRIPT)
    return raw


def _join_scripts(text: str) -> str:
    # Прибирає пробіл перед «°», ¹, ₂…, який з'являється через склеювання частин тексту.
    return re.sub(r"\s+([°⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻₀₁₂₃₄₅₆₇₈₉])", r"\1", text)


def page_meta(html: str) -> tuple[str, str]:
    """(канонічна адреса, заголовок) сторінки — для вставленого HTML без адреси та назви тесту."""
    soup = BeautifulSoup(html, "lxml")
    url = ""
    for tag, attr in ((soup.find("link", rel="canonical"), "href"), (soup.find("meta", property="og:url"), "content")):
        if tag and str(tag.get(attr, "")).startswith(("http://", "https://")):
            url = tag[attr].strip()
            break
    title_tag = soup.find("meta", property="og:title")
    title = title_tag.get("content", "") if title_tag else (soup.title.get_text() if soup.title else "")
    title = re.split(r"\s+[|–—]\s+", clean(title))[0] if title else ""
    return url, title[:200]


def _matches(el: Tag, selector: str) -> bool:
    try:
        return bool(el.css.match(selector)) or el.select_one(selector) is not None
    except Exception:  # некоректний селектор
        return False


def _is_marked_correct(el: Tag) -> bool:
    for node in [el, *el.find_all(True)]:
        classes = " ".join(node.get("class", []))
        if CORRECT_HINT.search(classes):
            return True
        if str(node.get("data-correct", "")).lower() in ("1", "true", "yes"):
            return True
        if node.name == "input" and node.has_attr("checked"):
            return True
    return False


def _select(root: Tag, selector: str) -> list[Tag]:
    try:
        return root.select(selector)
    except Exception as exc:
        raise ValueError(f"Некоректний CSS-селектор «{selector}»: {exc}") from exc


def extract_with_selectors(html: str, page_url: str, sel: dict[str, str]) -> list[RawQuestion]:
    if not sel.get("question"):
        raise ValueError("Не задано селектор блоку запитання")
    soup = BeautifulSoup(html, "lxml")
    result: list[RawQuestion] = []
    for block in _select(soup, sel["question"]):
        option_nodes = _select(block, sel.get("option") or "li")
        options: list[RawOption] = []
        for node in option_nodes:
            text_node = node.select_one(sel["optionText"]) if sel.get("optionText") else node
            img = node.select_one(sel.get("optionImage") or "img")
            correct = _matches(node, sel["correct"]) if sel.get("correct") else _is_marked_correct(node)
            options.append(RawOption(
                text=strip_option_mark(_text_without(text_node, [])) if text_node else "",
                image=_img_src(img, page_url),
                correct=correct,
            ))
        if sel.get("text"):
            text_node = block.select_one(sel["text"])
            text = _text_without(text_node, option_nodes) if text_node else ""
        else:
            text = _text_without(block, option_nodes + ([block.select_one(sel["explanation"])] if sel.get("explanation") and block.select_one(sel["explanation"]) else []))
        q_img = None
        if sel.get("image"):
            q_img = block.select_one(sel["image"])
        else:
            option_imgs = {id(i) for n in option_nodes for i in n.find_all("img")}
            q_img = next((i for i in block.find_all("img") if id(i) not in option_imgs), None)
        explanation = ""
        if sel.get("explanation"):
            exp = block.select_one(sel["explanation"])
            explanation = clean(exp.get_text(" ")) if exp else ""
        multiple = any(inp.get("type") == "checkbox" for n in option_nodes for inp in n.find_all("input"))
        if sel.get("multiple") and not multiple:
            multiple = bool(_select(block, sel["multiple"]))
        if not multiple:
            # Підказка в шапці блоку (усе, крім тексту запитання й варіантів).
            head = _text_without(block, option_nodes + [block.select_one(sel["text"]) if sel.get("text") else None])
            multiple = bool(MULTIPLE_HINT.search(head))
        q = RawQuestion(
            text=strip_question_number(text),
            image=_img_src(q_img, page_url),
            options=[o for o in options if o.text or o.image],
            explanation=explanation,
            multiple_hint=multiple,
            source_url=page_url,
        )
        if q.is_valid():
            result.append(q)
    return result


def extract_auto(html: str, page_url: str) -> list[RawQuestion]:
    """Евристика: групи radio/checkbox з однаковим name або список одразу після тексту з «?»."""
    soup = BeautifulSoup(html, "lxml")
    for junk in soup(["script", "style", "noscript", "header", "footer", "nav"]):
        junk.decompose()
    result: list[RawQuestion] = []
    used: set[int] = set()

    groups: dict[str, list[Tag]] = {}
    for inp in soup.find_all("input", attrs={"type": ["radio", "checkbox"]}):
        if inp.get("name"):
            groups.setdefault(inp["name"], []).append(inp)
    for inputs in groups.values():
        if len(inputs) < 2:
            continue
        options: list[RawOption] = []
        option_nodes: list[Tag] = []
        for inp in inputs:
            label = inp.find_parent("label")
            if not label and inp.get("id"):
                label = soup.find("label", attrs={"for": inp["id"]})
            node = label or inp.parent
            option_nodes.append(node)
            options.append(RawOption(
                text=strip_option_mark(_text_without(node, [])),
                image=_img_src(node.find("img"), page_url),
                correct=_is_marked_correct(node) or _is_marked_correct(inp),
            ))
        # Найменший спільний предок усіх варіантів — блок запитання.
        container = option_nodes[0]
        while container is not None and not all(container in n.parents or container is n for n in option_nodes):
            container = container.parent
        if container is None:
            continue
        block = container.parent if container.name in ("ul", "ol") and container.parent else container
        text = _text_without(block, option_nodes)
        if not text:
            prev = block.find_previous(string=lambda s: s and s.strip())
            text = clean(prev) if prev else ""
        option_imgs = {id(i) for n in option_nodes for i in n.find_all("img")}
        q_img = next((i for i in block.find_all("img") if id(i) not in option_imgs), None)
        q = RawQuestion(
            text=strip_question_number(text),
            image=_img_src(q_img, page_url),
            options=options,
            multiple_hint=inputs[0].get("type") == "checkbox",
            source_url=page_url,
        )
        if q.is_valid():
            used.update(id(n) for n in option_nodes)
            result.append(q)

    # Списки варіантів після запитання, що закінчується «?» або «:».
    for lst in soup.find_all(["ol", "ul"]):
        items = lst.find_all("li", recursive=False)
        if len(items) < 2 or len(items) > 8 or any(id(i) in used for i in items):
            continue
        prev = lst.find_previous_sibling()
        if prev is None:
            continue
        text = clean(prev.get_text(" "))
        if not text or not re.search(r"[?:]\s*$", text):
            continue
        q = RawQuestion(
            text=strip_question_number(text),
            image=_img_src(prev.find("img"), page_url),
            options=[RawOption(text=strip_option_mark(clean(li.get_text(" "))), image=_img_src(li.find("img"), page_url), correct=_is_marked_correct(li)) for li in items],
            source_url=page_url,
        )
        if q.is_valid():
            result.append(q)
    return result


def find_next_page(html: str, page_url: str, selector: str) -> str:
    if not selector:
        return ""
    soup = BeautifulSoup(html, "lxml")
    link = soup.select_one(selector)
    href = link.get("href") if link else ""
    return urljoin(page_url, href) if href else ""
