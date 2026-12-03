"""Фоновий обробник: бере завдання парсера з MongoDB і записує результати назад."""
from __future__ import annotations

import os
import signal
import time
import traceback
from datetime import datetime, timedelta, timezone
from pathlib import Path

from bson import ObjectId
from pymongo import MongoClient, ReturnDocument

from .extract import RawQuestion, extract_auto, extract_with_selectors, find_next_page, page_meta
from .fetch import Fetcher, FetchError, ImageStore
from .presets import selectors_for

POLL_SECONDS = float(os.environ.get("PARSER_POLL_SECONDS", "3"))
UPLOAD_DIR = Path(os.environ.get("UPLOAD_DIR", "./uploads")).resolve()
MONGO_URI = os.environ.get("MONGO_URI", "mongodb://127.0.0.1:27017/geo_quiz")
ALLOW_PRIVATE = os.environ.get("PARSER_ALLOW_PRIVATE", "") == "true"
MAX_ITEMS = 2000

_running = True


def now() -> datetime:
    return datetime.now(timezone.utc)


def parse_html(html: str, url: str, job_input: dict) -> list[RawQuestion]:
    preset = job_input.get("preset") or "generic"
    if preset == "auto":
        return extract_auto(html, url)
    return extract_with_selectors(html, url, selectors_for(preset, job_input.get("selectors")))


def run_job(job: dict, fetcher: Fetcher, upload_dir: Path = UPLOAD_DIR) -> tuple[list[dict], list[str], str]:
    """Виконує одне завдання. Повертає (items, log, назва першої сторінки)."""
    log: list[str] = []
    title = ""

    def say(message: str) -> None:
        log.append(f"{now():%H:%M:%S} {message}")

    job_input = job.get("input") or {}
    images = ImageStore(fetcher, upload_dir, str(job["_id"]), say)
    questions: list[RawQuestion] = []

    html = (job_input.get("html") or "").strip()
    if html:
        canonical, title = page_meta(html)
        base = job_input.get("baseUrl") or canonical
        if base and not job_input.get("baseUrl"):
            say(f"Адресу сторінки взято з HTML: {base}")
        found = parse_html(html, base, job_input)
        say(f"Вставлений HTML: знайдено запитань — {len(found)}")
        questions.extend(found)

    seen: set[str] = set()
    max_pages = int(job_input.get("maxPages") or 1)
    next_selector = (job_input.get("selectors") or {}).get("nextPage", "") if job_input.get("followPagination") else ""
    for start in job_input.get("urls") or []:
        url = start
        for _ in range(max_pages if next_selector else 1):
            if not url or url in seen or len(questions) >= MAX_ITEMS:
                break
            seen.add(url)
            try:
                page = fetcher.page(url)
            except (FetchError, Exception) as exc:  # noqa: BLE001 — помилка однієї сторінки не зупиняє інші
                say(f"Помилка: {str(exc)[:300]}")
                break
            found = parse_html(page, url, job_input)
            if not title:
                title = page_meta(page)[1]
            say(f"{url}: знайдено запитань — {len(found)}")
            questions.extend(found)
            url = find_next_page(page, url, next_selector) if next_selector else ""
            time.sleep(0.5)  # не перевантажуємо сайт

    items: list[dict] = []
    for q in questions[:MAX_ITEMS]:
        items.append({
            "_id": ObjectId(),
            "text": q.text,
            "image": images.save(q.image),
            "type": q.type,
            "options": [{"text": o.text, "image": images.save(o.image), "correct": o.correct} for o in q.options],
            "explanation": q.explanation,
            "sourceUrl": q.source_url,
            "imported": False,
        })
    without_answer = sum(1 for i in items if not any(o["correct"] for o in i["options"]))
    if without_answer:
        say(f"Без позначеної правильної відповіді: {without_answer} — позначте їх вручну перед імпортом")
    say(f"Готово. Усього запитань: {len(items)}")
    return items, log, title


def claim(jobs):
    return jobs.find_one_and_update(
        {"status": "queued"},
        {"$set": {"status": "running", "startedAt": now(), "error": ""}},
        sort=[("createdAt", 1)],
        return_document=ReturnDocument.AFTER,
    )


def main() -> None:
    client = MongoClient(MONGO_URI)
    db = client.get_default_database()
    jobs = db["parsejobs"]
    # Завдання, «застряглі» після перезапуску контейнера, повертаємо в чергу.
    jobs.update_many({"status": "running", "startedAt": {"$lt": now() - timedelta(minutes=15)}}, {"$set": {"status": "queued"}})
    print(f"Парсер запущено. База: {db.name}, теки зображень: {UPLOAD_DIR}", flush=True)

    def stop(*_):
        global _running
        _running = False

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    while _running:
        job = claim(jobs)
        if not job:
            time.sleep(POLL_SECONDS)
            continue
        print(f"Завдання {job['_id']}", flush=True)
        fetcher = Fetcher(allow_private=ALLOW_PRIVATE)
        try:
            items, log, title = run_job(job, fetcher)
            jobs.update_one({"_id": job["_id"]}, {"$set": {"status": "done", "items": items, "log": log, "pageTitle": title, "finishedAt": now()}})
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            jobs.update_one({"_id": job["_id"]}, {"$set": {"status": "error", "error": str(exc)[:1000], "finishedAt": now()}})
        finally:
            fetcher.close()


if __name__ == "__main__":
    main()
