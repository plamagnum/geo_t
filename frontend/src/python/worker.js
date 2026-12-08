// Web Worker з Pyodide: виконує Python-код учня, не блокуючи сторінку.
// Нескінченний цикл зупиняє головний потік — він просто знищує воркер (див. runner.js).
import harness from "./harness.py?raw";

let pyodide = null;
let run = null;

async function init() {
  const url = __PYODIDE_URL__;
  const { loadPyodide } = await import(/* @vite-ignore */ `${url}pyodide.mjs`);
  pyodide = await loadPyodide({ indexURL: url });
  pyodide.runPython(harness);
  run = pyodide.globals.get("run");
}

const ready = init().then(
  () => postMessage({ type: "ready" }),
  (e) => postMessage({ type: "failed", error: String(e?.message || e) })
);

onmessage = async ({ data }) => {
  await ready;
  if (!run) return;
  const started = performance.now();
  let result;
  try {
    const proxy = run(data.code, data.stdin || "", Boolean(data.echo));
    const [stdout, stderr, error, errorName] = proxy.toJs();
    proxy.destroy();
    result = { stdout, stderr, error, errorName };
  } catch (e) {
    result = { stdout: "", stderr: "", error: String(e?.message || e), errorName: "InternalError" };
  }
  postMessage({ type: "result", id: data.id, ms: Math.round(performance.now() - started), ...result });
};
