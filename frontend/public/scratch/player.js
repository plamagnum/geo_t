// Програвач проєктів Scratch 3 (.sb3): ?project=/uploads/<файл>.sb3
// Працює лише з файлами цього ж сайту. Повідомляє батьківській сторінці про стан через postMessage.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $("canvas");
  var overlay = $("overlay");
  var statusEl = $("status");
  var flagBtn = $("flag");
  var stopBtn = $("stop");
  var vm = null;
  var started = false;

  function setStatus(text) { statusEl.textContent = text; }
  function show(html, isError) {
    overlay.hidden = false;
    overlay.className = "overlay" + (isError ? " error" : "");
    overlay.innerHTML = "";
    if (typeof html === "string") overlay.textContent = html; else overlay.appendChild(html);
  }
  function tell(type, data) {
    try { if (window.parent !== window) window.parent.postMessage(Object.assign({ source: "scratch-player", type: type }, data || {}), location.origin); } catch (e) { /* немає батька */ }
  }
  function fail(message) {
    show(message, true);
    setStatus("Помилка");
    tell("error", { message: message });
  }

  var params = new URLSearchParams(location.search);
  var project = params.get("project") || "";
  // Лише файли з цього сайту, лише з теки завантажень.
  if (!/^\/uploads\/(?:[\w-]+\/)?[\w.-]+\.sb3$/.test(project)) {
    fail("Не вказано проєкт Scratch.");
    return;
  }

  function stageSize() {
    var r = canvas.getBoundingClientRect();
    return { w: r.width || 480, h: r.height || 360 };
  }

  try {
    vm = new window.VirtualMachine();
    var renderer = new window.ScratchRender(canvas);
    vm.attachRenderer(renderer);
    vm.attachStorage(new window.ScratchStorage());
    try { vm.attachAudioEngine(new window.AudioEngine()); } catch (e) { console.warn("Звук недоступний", e); }
    vm.attachV2BitmapAdapter && window.ScratchSVGRenderer && vm.attachV2BitmapAdapter(new window.ScratchSVGRenderer.BitmapAdapter());
    vm.setCompatibilityMode(true); // 30 кадрів/с, як у Scratch
  } catch (e) {
    fail("Цей браузер не може запустити Scratch (потрібна підтримка WebGL).");
    console.error(e);
    return;
  }

  // Клавіатура
  var KEYS = { " ": "space", ArrowLeft: "left arrow", ArrowRight: "right arrow", ArrowUp: "up arrow", ArrowDown: "down arrow", Enter: "enter" };
  function keyData(e, isDown) {
    if (e.target && e.target.tagName === "INPUT") return;
    vm.postIOData("keyboard", { key: KEYS[e.key] || e.key, keyCode: e.keyCode, isDown: isDown });
    if (KEYS[e.key] && isDown) e.preventDefault();
  }
  document.addEventListener("keydown", function (e) { keyData(e, true); });
  document.addEventListener("keyup", function (e) { keyData(e, false); });

  // Миша / дотик
  function mouse(e, isDown) {
    var r = canvas.getBoundingClientRect();
    var data = { x: e.clientX - r.left, y: e.clientY - r.top, canvasWidth: r.width, canvasHeight: r.height };
    if (isDown !== undefined) data.isDown = isDown;
    vm.postIOData("mouse", data);
  }
  canvas.addEventListener("pointermove", function (e) { mouse(e); });
  canvas.addEventListener("pointerdown", function (e) { canvas.focus(); canvas.setPointerCapture(e.pointerId); mouse(e, true); e.preventDefault(); });
  canvas.addEventListener("pointerup", function (e) { mouse(e, false); });

  // Блок «запитати й чекати»
  var askForm = $("ask");
  var askInput = $("ask-input");
  var askQuestion = $("ask-question");
  vm.runtime.addListener("QUESTION", function (question) {
    if (question === null) { askForm.hidden = true; askQuestion.hidden = true; return; }
    askQuestion.textContent = question;
    askQuestion.hidden = !question;
    askForm.hidden = false;
    askInput.value = "";
    askInput.focus();
  });
  askForm.addEventListener("submit", function (e) {
    e.preventDefault();
    askForm.hidden = true;
    askQuestion.hidden = true;
    vm.runtime.emit("ANSWER", askInput.value);
    canvas.focus();
  });

  function resize() {
    var s = stageSize();
    vm.renderer.resize(s.w, s.h);
  }
  window.addEventListener("resize", resize);

  vm.runtime.addListener("PROJECT_RUN_START", function () { setStatus("Виконується"); });
  vm.runtime.addListener("PROJECT_RUN_STOP", function () { setStatus("Зупинено"); });

  function greenFlag() {
    overlay.hidden = true;
    if (!started) { vm.start(); started = true; }
    vm.greenFlag();
    canvas.focus();
    tell("run");
  }
  flagBtn.addEventListener("click", greenFlag);
  stopBtn.addEventListener("click", function () { vm.stopAll(); setStatus("Зупинено"); });
  $("full").addEventListener("click", function () {
    var el = $("stage");
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().then(resize, function () {});
  });
  document.addEventListener("fullscreenchange", function () { setTimeout(resize, 50); });

  setStatus("Завантаження проєкту…");
  fetch(project, { credentials: "same-origin" })
    .then(function (r) {
      if (!r.ok) throw new Error("Файл не знайдено (" + r.status + ")");
      return r.arrayBuffer();
    })
    .then(function (buffer) { return vm.loadProject(buffer); })
    .then(function () {
      resize();
      vm.renderer.draw();
      flagBtn.disabled = false;
      stopBtn.disabled = false;
      setStatus("Готово — натисніть ⚑");
      var big = document.createElement("button");
      big.type = "button";
      big.className = "play-big";
      big.setAttribute("aria-label", "Запустити проєкт");
      big.textContent = "▶";
      big.addEventListener("click", greenFlag);
      show(big);
      overlay.style.background = "rgba(255,255,255,.35)";
      tell("loaded");
    })
    .catch(function (e) {
      console.error(e);
      fail("Не вдалося відкрити проєкт: " + (e && e.message ? e.message : e));
    });
})();
