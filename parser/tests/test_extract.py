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
        items, log, _title = run_job(job, fetcher, upload_dir=tmp_path / "uploads")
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


NAUROK_PAGE = """
<html><head><title>6 клас. Літосфера | Тест з географії – «На Урок»</title>
<meta property="og:url" content="https://naurok.com.ua/test/litosfera-1.html"></head><body>
<article class="tb-single-q" id="q1">
  <div class="tb-single-q-head"><span class="tb-qnum">1</span><span class="tb-single-q-label">Запитання 1</span>
  <span class="tb-chip">Одна правильна відповідь</span></div>
  <div class="tb-single-q-body"><div class="tb-single-q-text tb-rich"><p>В якому стані речовина астеносфери?</p>
  <p><img src="/uploads/q1.png"></p></div></div>
  <div class="tb-single-q-label">варіанти відповідей</div>
  <ul class="tb-single-opts">
    <li class="tb-single-opt"><span class="tb-single-marker is-radio"></span><span class="tb-single-opt-text tb-rich"><p>Твердий, 3000<sup>0</sup>-4000<sup>0</sup></p></span></li>
    <li class="tb-single-opt"><span class="tb-single-marker is-radio"></span><span class="tb-single-opt-text tb-rich"><p>В’язкий, пластичний</p></span></li>
  </ul>
</article>
<article class="tb-single-q" id="q2">
  <div class="tb-single-q-head"><span class="tb-qnum">2</span><span class="tb-single-q-label">Запитання 2</span>
  <span class="tb-chip">Декілька правильних відповідей</span></div>
  <div class="tb-single-q-body"><div class="tb-single-q-text tb-rich"><p>Оберіть вулкани:</p></div></div>
  <ul class="tb-single-opts">
    <li class="tb-single-opt"><span class="tb-single-marker is-checkbox"></span><span class="tb-single-opt-text tb-rich"><p>Етна</p></span></li>
    <li class="tb-single-opt"><span class="tb-single-marker is-checkbox"></span><span class="tb-single-opt-text tb-rich"><p>Монблан</p></span></li>
    <li class="tb-single-opt"><span class="tb-single-marker is-checkbox"></span><span class="tb-single-opt-text tb-rich"><p>H<sub>2</sub>O</p></span></li>
  </ul>
</article></body></html>
"""


def test_naurok_preset():
    from geoparser.extract import page_meta
    from geoparser.presets import selectors_for

    url, title = page_meta(NAUROK_PAGE)
    assert url == "https://naurok.com.ua/test/litosfera-1.html"
    assert title == "6 клас. Літосфера"
    qs = extract_with_selectors(NAUROK_PAGE, url, selectors_for("naurok", {}))
    assert [q.text for q in qs] == ["В якому стані речовина астеносфери?", "Оберіть вулкани:"]
    assert qs[0].image == "https://naurok.com.ua/uploads/q1.png"
    assert [o.text for o in qs[0].options] == ["Твердий, 3000°-4000°", "В’язкий, пластичний"]
    assert qs[0].type == "single" and qs[1].type == "multiple"
    assert qs[1].options[2].text == "H₂O"
    assert not any(o.correct for q in qs for o in q.options)


def test_fetcher_handles_gzip():
    import gzip

    html = "<html><body><p>Привіт, світ</p></body></html>".encode()
    bodies = {"/gzip.html": gzip.compress(html), "/fake.html": html, "/deflate.html": __import__("zlib").compress(html)}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            if self.path == "/robots.txt":
                self.send_response(404)
                self.end_headers()
                return
            body = bodies[self.path]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            # /fake.html — сервер «бреше», що стиснув сторінку.
            self.send_header("Content-Encoding", "deflate" if self.path == "/deflate.html" else "gzip")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    fetcher = Fetcher(allow_private=True)
    try:
        for path in bodies:
            assert "Привіт, світ" in fetcher.page(f"http://127.0.0.1:{server.server_port}{path}")
    finally:
        fetcher.close()
        server.shutdown()


VSEOSVITA_PAGE = """
<html><head><title>Тест: Атмосфера | Всеосвіта</title></head><body>
<div class="lib-inside-title"><h1>Атмосфера, 6 клас</h1></div>
<div class="vr-quest" data-id="101" data-quest_type="1">
  <div class="vr-q-num">1</div>
  <div class="v-test-questions-title"><p>Яка температура на висоті 5 км, якщо біля поверхні +20<sup>0</sup>?</p><img data-src="/storage/q1.jpg"></div>
  <div class="v-test-questions-radio-block"><input type="radio" name="q101"><label>-10<sup>0</sup></label></div>
  <div class="v-test-questions-radio-block"><input type="radio" name="q101" checked><label>-10° С</label></div>
</div>
<div class="vr-quest" data-id="102" data-quest_type="2">
  <div class="vr-q-num">2</div>
  <div class="v-test-questions-title">Оберіть гази атмосфери</div>
  <div class="v-test-questions-checkbox-block"><input type="checkbox"><label>N<sub>2</sub></label></div>
  <div class="v-test-questions-checkbox-block"><input type="checkbox"><label>O<sub>2</sub></label></div>
  <div class="v-test-questions-checkbox-block"><input type="checkbox"><label><img src="https://cdn.example.org/ar.png"></label></div>
</div>
<div class="vr-quest" data-id="103" data-quest_type="5">
  <div class="v-test-questions-title">Встановіть відповідність</div>
  <div class="v-test-questions-radio-block"><label>А</label></div>
  <div class="v-test-questions-radio-block"><label>Б</label></div>
</div>
</body></html>
"""


def test_vseosvita_preset():
    from geoparser.presets import selectors_for

    qs = extract_with_selectors(VSEOSVITA_PAGE, "https://vseosvita.ua/test/atmosfera-101.html", selectors_for("vseosvita", {}))
    # Тип 5 (відповідність) пропускається.
    assert [q.text for q in qs] == ["Яка температура на висоті 5 км, якщо біля поверхні +20°?", "Оберіть гази атмосфери"]
    assert qs[0].image == "https://vseosvita.ua/storage/q1.jpg"
    assert [o.text for o in qs[0].options] == ["-10°", "-10° С"]
    # Збережена сторінка результатів: позначений варіант вважається правильним.
    assert [o.correct for o in qs[0].options] == [False, True]
    assert qs[0].type == "single" and qs[1].type == "multiple"
    assert [o.text for o in qs[1].options[:2]] == ["N₂", "O₂"]
    assert qs[1].options[2].image == "https://cdn.example.org/ar.png"


SIMPLE_PAGE = """
<div class="question"><p class="question-text">2. Найдовша річка України?</p>
  <ul class="answers"><li>Дунай</li><li class="correct">Дніпро</li><li data-correct="false">Дністер</li></ul></div>
<div class="question"><p class="question-text">Столиця Австралії:</p>
  <ul class="answers"><li>Сідней</li><li data-correct="true">Канберра</li></ul></div>
"""


def test_simple_preset():
    from geoparser.presets import selectors_for

    qs = extract_with_selectors(SIMPLE_PAGE, "https://example.org/t", selectors_for("simple", {}))
    assert [q.text for q in qs] == ["Найдовша річка України?", "Столиця Австралії:"]
    assert [o.correct for o in qs[0].options] == [False, True, False]
    assert [o.correct for o in qs[1].options] == [False, True]
