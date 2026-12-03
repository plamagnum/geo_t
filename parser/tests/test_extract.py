import base64
import http.server
import threading
from pathlib import Path

from bson import ObjectId

from geoparser.extract import extract_auto, extract_with_selectors
from geoparser.fetch import Fetcher
from geoparser.worker import run_job

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")

SELECTOR_PAGE = """
<div class="test">
  <div class="q">
    <p class="text">1. Яка найвища вершина Українських Карпат?</p>
    <img src="/img/karpaty.png">
    <ul>
      <li>а) Піп Іван</li>
      <li class="right">б) Говерла</li>
      <li>в) Петрос</li>
    </ul>
    <div class="exp">Висота 2061 м.</div>
  </div>
  <div class="q">
    <p class="text">2. Позначте океани:</p>
    <ul>
      <li class="right">Тихий</li>
      <li>Каспійське</li>
      <li class="right"><img src="atl.png"> Атлантичний</li>
    </ul>
  </div>
  <div class="q"><p class="text">Без варіантів</p></div>
</div>
"""


def test_selectors():
    qs = extract_with_selectors(SELECTOR_PAGE, "https://example.org/tests/1", {
        "question": ".q", "text": ".text", "option": "li", "correct": ".right", "explanation": ".exp",
    })
    assert len(qs) == 2
    q1, q2 = qs
    assert q1.text == "Яка найвища вершина Українських Карпат?"
    assert q1.image == "https://example.org/img/karpaty.png"
    assert [o.text for o in q1.options] == ["Піп Іван", "Говерла", "Петрос"]
    assert [o.correct for o in q1.options] == [False, True, False]
    assert q1.type == "single"
    assert q1.explanation == "Висота 2061 м."
    assert q2.type == "multiple"
    assert q2.options[2].image == "https://example.org/tests/atl.png"
    assert q2.options[2].text == "Атлантичний"


AUTO_PAGE = """
<form>
  <fieldset><legend>Який материк найбільший?</legend>
    <label><input type="radio" name="q1"> Африка</label>
    <label><input type="radio" name="q1" checked> Євразія</label>
  </fieldset>
  <div><p>Оберіть пустелі</p>
    <label><input type="checkbox" name="q2"> Сахара</label>
    <label><input type="checkbox" name="q2"> Гобі</label>
    <label><input type="checkbox" name="q2"> Альпи</label>
  </div>
</form>
<p>Яка річка найдовша в Україні?</p>
<ol><li>Дністер</li><li class="correct">Дніпро</li></ol>
"""


def test_auto():
    qs = extract_auto(AUTO_PAGE, "https://example.org/")
    texts = [q.text for q in qs]
    assert "Який материк найбільший?" in texts
    assert "Оберіть пустелі" in texts
    assert "Яка річка найдовша в Україні?" in texts
    first = next(q for q in qs if q.text.startswith("Який материк"))
    assert [o.correct for o in first.options] == [False, True]
    deserts = next(q for q in qs if q.text == "Оберіть пустелі")
    assert deserts.type == "multiple" and len(deserts.options) == 3
    river = next(q for q in qs if q.text.startswith("Яка річка"))
    assert [o.correct for o in river.options] == [False, True]


def test_run_job_downloads_images(tmp_path: Path):
    site = tmp_path / "site"
    (site / "img").mkdir(parents=True)
    (site / "img" / "karpaty.png").write_bytes(PNG)
    (site / "tests").mkdir()
    (site / "tests" / "atl.png").write_bytes(PNG)
    (site / "tests" / "1.html").write_text(SELECTOR_PAGE.replace("</div>\n</div>", '</div>\n<a class="next" href="2.html">далі</a></div>'), encoding="utf-8")
    (site / "tests" / "2.html").write_text('<div class="q"><p class="text">3. Столиця?</p><ul><li class="right">Київ</li><li>Львів</li></ul></div>', encoding="utf-8")

    handler = lambda *a, **kw: http.server.SimpleHTTPRequestHandler(*a, directory=str(site), **kw)  # noqa: E731
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    job = {
        "_id": ObjectId(),
        "input": {
            "urls": [f"{base}/tests/1.html"],
            "preset": "generic",
            "selectors": {"question": ".q", "text": ".text", "option": "li", "correct": ".right", "nextPage": "a.next"},
            "followPagination": True,
            "maxPages": 5,
            "html": '<div class="q"><p class="text">Вставлене?</p><ul><li class="right"><img src="data:image/png;base64,'
                    + base64.b64encode(PNG).decode() + '"> Так</li><li>Ні</li></ul></div>',
        },
    }
    fetcher = Fetcher(allow_private=True)
    try:
        items, log = run_job(job, fetcher, upload_dir=tmp_path / "uploads")
    finally:
        fetcher.close()
        server.shutdown()
    assert [i["text"] for i in items] == ["Вставлене?", "Яка найвища вершина Українських Карпат?", "Позначте океани:", "Столиця?"], log
    karpaty = items[1]["image"]
    assert karpaty.startswith(f"/uploads/parsed/{job['_id']}/") and karpaty.endswith(".png")
    assert (tmp_path / "uploads" / karpaty.removeprefix("/uploads/")).read_bytes() == PNG
    assert items[0]["options"][0]["image"] == karpaty  # той самий вміст — той самий файл


def test_private_addresses_blocked():
    fetcher = Fetcher()
    try:
        try:
            fetcher.page("http://127.0.0.1:1/")
        except Exception as exc:  # noqa: BLE001
            assert "внутрішню мережу" in str(exc)
        else:
            raise AssertionError("очікувалась помилка")
    finally:
        fetcher.close()
