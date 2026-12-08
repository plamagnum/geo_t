# Запуск програми учня: окремий простір імен, свій stdin/stdout, обмеження виводу.
import builtins
import io
import sys
import traceback

_LIMIT = 200_000


class _Out(io.StringIO):
    def write(self, s):
        if self.tell() + len(s) > _LIMIT:
            raise RuntimeError("Програма вивела забагато тексту (можливо, нескінченний цикл)")
        return super().write(s)


def _format_error(e):
    tb = e.__traceback__
    # Пропускаємо рамки самого запускача — лишаємо тільки код учня.
    while tb is not None and tb.tb_frame.f_code.co_filename != "main.py":
        tb = tb.tb_next
    if isinstance(e, SyntaxError):
        lines = traceback.format_exception_only(type(e), e)
    else:
        lines = traceback.format_exception(type(e), e, tb)
    return "".join(lines).rstrip()


def run(code, stdin_text, echo):
    out = _Out()
    err = io.StringIO()
    source = io.StringIO(stdin_text)

    def _input(prompt=""):
        line = source.readline()
        if echo:
            out.write(str(prompt))
        if line == "":
            if echo:
                out.write("\n")
            raise EOFError("вхідні дані закінчились")
        line = line.rstrip("\r\n")
        if echo:
            out.write(line + "\n")
        return line

    saved = sys.stdout, sys.stderr, sys.stdin, builtins.input
    sys.stdout, sys.stderr, sys.stdin, builtins.input = out, err, source, _input
    error = None
    name = None
    try:
        exec(compile(code, "main.py", "exec"), {"__name__": "__main__", "__builtins__": builtins})
    except SystemExit:
        pass
    except BaseException as e:  # noqa: BLE001 — показуємо будь-яку помилку учню
        error = _format_error(e)
        name = type(e).__name__
    finally:
        sys.stdout, sys.stderr, sys.stdin, builtins.input = saved
    return out.getvalue(), err.getvalue(), error, name
