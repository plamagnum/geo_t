"""Завантаження сторінок і зображень з обмеженнями розміру та повагою до robots.txt."""
from __future__ import annotations

import base64
import hashlib
import ipaddress
import socket
import zlib
from pathlib import Path
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

import httpx

USER_AGENT = "GeoQuizParser/1.0 (+educational use)"
MAX_PAGE = 5 * 1024 * 1024
MAX_IMAGE = 5 * 1024 * 1024
IMAGE_TYPES = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/svg+xml": ".svg"}


class FetchError(Exception):
    pass


def _decompress(raw: bytes, encoding: str, limit: int) -> bytes:
    """Розпаковує тіло відповіді самостійно, бо деякі сайти помилково позначають стиснення.

    Пробуємо gzip, zlib і «сирий» deflate. Якщо дані не стиснуті, повертаємо їх як є.
    """
    encoding = encoding.lower().strip()
    if not encoding or encoding == "identity":
        return raw
    if encoding == "br":
        try:
            import brotli  # type: ignore[import-not-found]
            return brotli.decompress(raw)[: limit + 1]
        except Exception:  # noqa: BLE001
            return raw
    for wbits in (16 + zlib.MAX_WBITS, zlib.MAX_WBITS, -zlib.MAX_WBITS):
        try:
            d = zlib.decompressobj(wbits)
            data = d.decompress(raw, limit + 1)
            if len(data) > limit:
                raise FetchError("файл завеликий")
            return data
        except zlib.error:
            continue
    return raw


def _check_public(url: str) -> None:
    """Не даємо парсеру ходити у внутрішню мережу (localhost, 10.x, docker-сервіси)."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise FetchError(f"Непідтримуване посилання: {url}")
    try:
        infos = socket.getaddrinfo(parsed.hostname, None)
    except socket.gaierror as exc:
        raise FetchError(f"Не вдалося знайти сервер {parsed.hostname}") from exc
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise FetchError(f"Адреса {parsed.hostname} веде у внутрішню мережу — заборонено")


class Fetcher:
    def __init__(self, allow_private: bool = False, timeout: float = 20.0):
        self.allow_private = allow_private
        self.client = httpx.Client(headers={"User-Agent": USER_AGENT, "Accept-Language": "uk,en;q=0.7", "Accept-Encoding": "identity"}, timeout=timeout, follow_redirects=True)
        self._robots: dict[str, RobotFileParser | None] = {}

    def close(self) -> None:
        self.client.close()

    def _allowed_by_robots(self, url: str) -> bool:
        parsed = urlparse(url)
        root = f"{parsed.scheme}://{parsed.netloc}"
        if root not in self._robots:
            rp: RobotFileParser | None = RobotFileParser()
            try:
                res = self.client.get(f"{root}/robots.txt")
                if res.status_code >= 400:
                    rp = None
                else:
                    rp.parse(res.text.splitlines())
            except httpx.HTTPError:
                rp = None
            self._robots[root] = rp
        rp = self._robots[root]
        return rp is None or rp.can_fetch(USER_AGENT, url)

    def _get(self, url: str, limit: int) -> httpx.Response:
        if not self.allow_private:
            _check_public(url)
        with self.client.stream("GET", url) as res:
            if res.status_code >= 400:
                raise FetchError(f"{url}: HTTP {res.status_code}")
            # Читаємо «сирі» байти й розпаковуємо самі: httpx падає з «Error -3 … incorrect header
            # check», якщо сервер пише Content-Encoding: gzip, а надсилає нестиснуті дані.
            raw = bytearray()
            for chunk in res.iter_raw():
                raw.extend(chunk)
                if len(raw) > limit:
                    raise FetchError(f"{url}: файл завеликий")
            if not self.allow_private:
                _check_public(str(res.url))
            try:
                body = _decompress(bytes(raw), res.headers.get("content-encoding", ""), limit)
            except FetchError as exc:
                raise FetchError(f"{url}: {exc}") from exc
            headers = {k: v for k, v in res.headers.items() if k.lower() not in ("content-encoding", "content-length", "transfer-encoding")}
            return httpx.Response(res.status_code, headers=headers, content=body, request=res.request)

    def page(self, url: str) -> str:
        if not self._allowed_by_robots(url):
            raise FetchError(f"{url}: сайт забороняє автоматичне завантаження (robots.txt)")
        res = self._get(url, MAX_PAGE)
        ctype = res.headers.get("content-type", "")
        if "html" not in ctype and "xml" not in ctype and ctype:
            raise FetchError(f"{url}: це не HTML ({ctype})")
        return res.text

    def image(self, url: str) -> tuple[bytes, str]:
        if url.startswith("data:"):
            header, _, payload = url.partition(",")
            ctype = header[5:].split(";")[0]
            if ctype not in IMAGE_TYPES or ";base64" not in header:
                raise FetchError("Непідтримуваний формат вбудованого зображення")
            data = base64.b64decode(payload)
            if len(data) > MAX_IMAGE:
                raise FetchError("Зображення завелике")
            return data, IMAGE_TYPES[ctype]
        res = self._get(url, MAX_IMAGE)
        ctype = res.headers.get("content-type", "").split(";")[0].strip().lower()
        if ctype not in IMAGE_TYPES:
            raise FetchError(f"{url}: це не зображення ({ctype or 'невідомий тип'})")
        return res.content, IMAGE_TYPES[ctype]


class ImageStore:
    """Зберігає зображення у спільну теку uploads/parsed/<job>/ і повертає шлях /uploads/…"""

    def __init__(self, fetcher: Fetcher, upload_dir: Path, job_id: str, log):
        self.fetcher = fetcher
        self.folder = upload_dir / "parsed" / job_id
        self.job_id = job_id
        self.log = log
        self.cache: dict[str, str] = {}

    def save(self, url: str) -> str:
        if not url:
            return ""
        if url in self.cache:
            return self.cache[url]
        try:
            data, ext = self.fetcher.image(url)
        except (FetchError, httpx.HTTPError, ValueError) as exc:
            self.log(f"Зображення пропущено: {str(exc)[:200]}")
            self.cache[url] = ""
            return ""
        name = hashlib.sha1(data).hexdigest()[:20] + ext
        self.folder.mkdir(parents=True, exist_ok=True)
        (self.folder / name).write_bytes(data)
        path = f"/uploads/parsed/{self.job_id}/{name}"
        self.cache[url] = path
        return path
