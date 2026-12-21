// Web Worker з Pyodide: виконує програму рівня, не блокуючи сторінку.
// Нескінченний цикл зупиняє головний потік — він просто знищує воркер (app.js → runPython).
let runLevel = null;
let ready = null;

async function init(base) {
  const { loadPyodide } = await import(`${base}pyodide.mjs`);
  const py = await loadPyodide({ indexURL: base });
  const harness = await (await fetch(new URL('harness.py', self.location), { cache: 'no-cache' })).text();
  py.runPython(harness);
  runLevel = py.globals.get('run_level');
}

onmessage = async ({ data }) => {
  if (data.type === 'init') {
    ready = init(data.base);
    ready.then(() => postMessage({ type: 'ready' }), (e) => postMessage({ type: 'failed', error: String(e?.message || e) }));
    return;
  }
  try {
    await ready;
    const json = runLevel(data.code, JSON.stringify(data.watch || []), JSON.stringify(data.checks || []));
    postMessage({ type: 'result', id: data.id, ...JSON.parse(json) });
  } catch (e) {
    postMessage({ type: 'result', id: data.id, stdout: '', error: String(e?.message || e), errorName: 'InternalError', steps: [], checks: [] });
  }
};
