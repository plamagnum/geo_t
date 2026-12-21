# Запуск програми рівня в Pyodide: окремий простір імен, перехоплений вивід,
# покроковий запис змінних (для сцени) і перевірки рівня.
import builtins
import io
import json
import sys
import traceback

_OUT_LIMIT = 50_000
_STEP_LIMIT = 300


class _Out(io.StringIO):
    def write(self, s):
        if self.tell() + len(s) > _OUT_LIMIT:
            raise RuntimeError("Програма вивела забагато тексту (можливо, нескінченний цикл)")
        return super().write(s)


def _plain(v, depth=0):
    # Значення змінної для сцени: копія з простих типів (щоб наступні зміни не зачепили запис).
    if v is None or isinstance(v, (bool, int, float, str)):
        return v
    if depth > 4:
        return repr(v)[:80]
    if isinstance(v, (list, tuple)):
        return [_plain(x, depth + 1) for x in list(v)[:60]]
    if isinstance(v, dict):
        return {str(k): _plain(x, depth + 1) for k, x in list(v.items())[:40]}
    return repr(v)[:80]


def _py(v):
    # Як значення виглядає в Python (для панелі «Змінні»).
    try:
        text = repr(v)
    except Exception:  # noqa: BLE001
        text = "?"
    return text if len(text) <= 300 else text[:297] + "..."


def _format_error(e):
    tb = e.__traceback__
    while tb is not None and tb.tb_frame.f_code.co_filename != "main.py":
        tb = tb.tb_next
    if isinstance(e, SyntaxError):
        lines = traceback.format_exception_only(type(e), e)
    else:
        lines = traceback.format_exception(type(e), e, tb)
    return "".join(lines).rstrip()


def _snapshot(frame, ns, watch):
    vars_, text = {}, {}
    for name in watch:
        if name in frame.f_locals:
            v = frame.f_locals[name]
        elif name in ns:
            v = ns[name]
        else:
            continue
        vars_[name] = _plain(v)
        text[name] = _py(v)
    return vars_, text


def run_level(code, watch_json, checks_json):
    watch = json.loads(watch_json)
    checks = json.loads(checks_json)
    out = _Out()
    ns = {"__name__": "__main__", "__builtins__": builtins}
    steps = []

    # Крок — стан змінних після виконання рядка line (записуємо лише зміни).
    last = {"line": None}

    def record(frame, line):
        if len(steps) >= _STEP_LIMIT:
            return
        vars_, text = _snapshot(frame, ns, watch)
        if not steps or steps[-1]["vars"] != vars_:
            steps.append({"line": line, "vars": vars_, "text": text})

    def tracer(frame, event, arg):
        if frame.f_code.co_filename != "main.py":
            return None
        if event in ("line", "return"):
            record(frame, last["line"])
            if event == "line":
                last["line"] = frame.f_lineno
        return tracer

    def _no_input(prompt=""):
        raise EOFError("У цій грі input() не потрібен")

    saved = sys.stdout, sys.stderr, builtins.input
    sys.stdout, sys.stderr, builtins.input = out, out, _no_input
    error = name = None
    try:
        compiled = compile(code, "main.py", "exec")
        sys.settrace(tracer)
        try:
            exec(compiled, ns)
        finally:
            sys.settrace(None)
    except SystemExit:
        pass
    except BaseException as e:  # noqa: BLE001 — показуємо будь-яку помилку учню
        error = _format_error(e)
        name = type(e).__name__
    finally:
        sys.stdout, sys.stderr, builtins.input = saved

    final_vars, final_text = {}, {}
    for w in watch:
        if w in ns:
            final_vars[w] = _plain(ns[w])
            final_text[w] = _py(ns[w])
    if not steps or steps[-1]["vars"] != final_vars:
        steps.append({"line": last["line"], "vars": final_vars, "text": final_text})

    results = []
    if error is None:
        for check in checks:
            try:
                ok = bool(eval(check, ns))  # noqa: S307 — вирази перевірок задає вчитель
                results.append({"ok": ok, "error": None})
            except Exception as e:  # noqa: BLE001
                results.append({"ok": False, "error": f"{type(e).__name__}: {e}"})

    return json.dumps({
        "stdout": out.getvalue(),
        "error": error,
        "errorName": name,
        "steps": steps,
        "checks": results,
    }, ensure_ascii=False)
