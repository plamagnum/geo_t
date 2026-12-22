(() => {
  "use strict";

  const boot = (name, fn) => {
    try {
      fn();
    } catch (error) {
      console.warn(`Не вдалося запустити модуль «${name}»:`, error);
    }
  };
  const byId = (id) => document.getElementById(id);
  const listen = (id, event, handler) => {
    const element = byId(id);
    if (element) element.addEventListener(event, handler);
    return element;
  };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const fmt = (value, digits = 1) => Number(value).toLocaleString("uk-UA", { maximumFractionDigits: digits });
  const pointOnCanvas = (canvas, event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * canvas.width / rect.width,
      y: (event.clientY - rect.top) * canvas.height / rect.height
    };
  };

  // Чіткі полотна на екранах з високою щільністю пікселів.
  // Модулі малюють у логічних одиницях (canvas.width/height повертають їх),
  // а реальний буфер збільшено в devicePixelRatio разів.
  // fluid: логічна ширина підлаштовується під ширину батьківського блока (до значення атрибута width);
  // aspect: висота = ширина × aspect (інакше висота лишається сталою).
  const nativeWidth = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "width");
  const nativeHeight = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "height");
  const crisp = (canvas, { fluid = false, aspect = 0, onResize = null } = {}) => {
    if (canvas.crispView) return canvas.crispView;
    const ctx = canvas.getContext("2d");
    const baseWidth = nativeWidth.get.call(canvas);
    const baseHeight = nativeHeight.get.call(canvas);
    const view = { canvas, ctx, width: baseWidth, height: baseHeight, dpr: 1 };
    Object.defineProperty(canvas, "width", { configurable: true, get: () => view.width });
    Object.defineProperty(canvas, "height", { configurable: true, get: () => view.height });
    const measure = () => {
      let width = baseWidth;
      if (fluid) {
        const available = canvas.parentElement ? canvas.parentElement.clientWidth : 0;
        if (!available) return null;
        width = Math.round(Math.min(baseWidth, available));
      }
      const height = aspect ? Math.round(width * aspect) : baseHeight;
      return { width, height, dpr: Math.min(window.devicePixelRatio || 1, 3) };
    };
    const apply = (size) => {
      Object.assign(view, size);
      nativeWidth.set.call(canvas, Math.round(size.width * size.dpr));
      nativeHeight.set.call(canvas, Math.round(size.height * size.dpr));
      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      canvas.style.width = `${size.width}px`;
    };
    apply(measure() || { width: baseWidth, height: aspect ? Math.round(baseWidth * aspect) : baseHeight, dpr: Math.min(window.devicePixelRatio || 1, 3) });
    if (fluid && canvas.parentElement && "ResizeObserver" in window) {
      new ResizeObserver(() => {
        const size = measure();
        if (!size || (size.width === view.width && size.height === view.height && size.dpr === view.dpr)) return;
        apply(size);
        if (onResize) onResize(view);
      }).observe(canvas.parentElement);
    }
    canvas.crispView = view;
    return view;
  };
  const context = (id, options) => {
    const canvas = byId(id);
    return canvas ? crisp(canvas, options) : null;
  };

  window.Topo = { boot, byId, listen, context, crisp, clamp, fmt, pointOnCanvas };

  boot("вкладки", () => {
    const tabs = [...document.querySelectorAll("#tabs .tab[data-tab]")];
    const panels = [...document.querySelectorAll("main .panel")];
    if (!tabs.length || !panels.length) return;
    const activate = (tab, { focus = false, updateHash = true } = {}) => {
      const panelId = `panel-${tab.dataset.tab}`;
      tabs.forEach((button) => {
        const active = button === tab;
        button.classList.toggle("active", active);
        button.setAttribute("aria-selected", String(active));
        button.tabIndex = active ? 0 : -1;
      });
      panels.forEach((panel) => {
        const active = panel.id === panelId;
        panel.classList.toggle("active", active);
        panel.hidden = !active;
      });
      tab.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
      if (focus) tab.focus();
      if (updateHash && history.replaceState) history.replaceState(null, "", `#${tab.dataset.tab}`);
      document.dispatchEvent(new CustomEvent("topo:panel", { detail: tab.dataset.tab }));
    };
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => activate(tab));
      tab.addEventListener("keydown", (event) => {
        const keys = { ArrowRight: 1, ArrowLeft: -1, Home: -index, End: tabs.length - 1 - index };
        if (!(event.key in keys)) return;
        event.preventDefault();
        activate(tabs[(index + keys[event.key] + tabs.length) % tabs.length], { focus: true });
      });
    });
    const fromHash = () => tabs.find((tab) => `#${tab.dataset.tab}` === location.hash);
    activate(fromHash() || tabs[0], { updateHash: false });
    window.addEventListener("hashchange", () => {
      const tab = fromHash();
      if (tab) activate(tab, { updateHash: false });
    });
  });

  boot("масштаб", () => {
    const scale = byId("scale-select");
    const mapDistance = byId("map-distance");
    const groundDistance = byId("ground-distance");
    if (!scale || !mapDistance || !groundDistance) return;
    const update = () => {
      const denominator = Number(scale.value);
      const mapCm = Math.max(0, Number(mapDistance.value) || 0);
      const groundM = Math.max(0, Number(groundDistance.value) || 0);
      const perCmM = denominator / 100;
      byId("named-scale").textContent = perCmM >= 1000
        ? `В 1 см — ${fmt(perCmM / 1000)} км`
        : `В 1 см — ${fmt(perCmM)} м`;
      const ground = mapCm * perCmM;
      byId("ground-result").textContent = ground >= 1000
        ? `${fmt(ground / 1000)} км (${fmt(ground)} м)`
        : `${fmt(ground)} м`;
      const mapCmResult = groundM / perCmM;
      byId("map-result").textContent = mapCmResult < 1 ? `${fmt(mapCmResult * 10, 2)} мм` : `${fmt(mapCmResult, 2)} см`;
    };
    [scale, mapDistance, groundDistance].forEach((element) => element.addEventListener("input", update));
    update();
  });

  boot("азимут", () => {
    const view = context("compass-canvas");
    if (!view) return;
    const { canvas, ctx } = view;
    const center = canvas.width / 2;
    const radius = 132;
    let selected = null;
    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#f8fbf8";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.strokeStyle = "#63836c";
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let degree = 0; degree < 360; degree += 5) {
        const angle = degree * Math.PI / 180;
        const inner = radius - (degree % 45 === 0 ? 14 : degree % 15 === 0 ? 8 : 4);
        ctx.beginPath();
        ctx.moveTo(center + Math.sin(angle) * inner, center - Math.cos(angle) * inner);
        ctx.lineTo(center + Math.sin(angle) * radius, center - Math.cos(angle) * radius);
        ctx.strokeStyle = "#91a598";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "10px system-ui";
      ctx.fillStyle = "#7b8a80";
      for (let degree = 30; degree < 360; degree += 30) {
        if (degree % 90 === 0) continue;
        const angle = degree * Math.PI / 180;
        ctx.fillText(String(degree), center + Math.sin(angle) * radius * 0.66, center - Math.cos(angle) * radius * 0.66);
      }
      const labels = [["Пн", 0], ["ПнСх", 45], ["Сх", 90], ["ПдСх", 135], ["Пд", 180], ["ПдЗх", 225], ["Зх", 270], ["ПнЗх", 315]];
      ctx.font = "600 13px system-ui";
      labels.forEach(([label, degree]) => {
        const angle = degree * Math.PI / 180;
        ctx.fillStyle = degree === 0 ? "#2e7d4f" : "#35483b";
        ctx.fillText(label, center + Math.sin(angle) * (radius - 27), center - Math.cos(angle) * (radius - 27));
      });
      if (selected !== null) {
        const angle = selected * Math.PI / 180;
        ctx.beginPath();
        ctx.arc(center, center, 34, -Math.PI / 2, angle - Math.PI / 2);
        ctx.strokeStyle = "#e9a19b";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(center, center);
        ctx.lineTo(center + Math.sin(angle) * (radius - 34), center - Math.cos(angle) * (radius - 34));
        ctx.strokeStyle = "#d64c44";
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(center, center, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#d64c44";
        ctx.fill();
      }
    };
    const value = byId("compass-value");
    const pick = (event) => {
      const point = pointOnCanvas(canvas, event);
      selected = (Math.atan2(point.x - center, center - point.y) * 180 / Math.PI + 360) % 360;
      value.textContent = `Азимут: ${fmt(selected, 0)}°`;
      draw();
    };
    let dragging = false;
    canvas.addEventListener("pointerdown", (event) => {
      dragging = true;
      canvas.setPointerCapture(event.pointerId);
      pick(event);
    });
    canvas.addEventListener("pointermove", (event) => { if (dragging) pick(event); });
    canvas.addEventListener("pointerup", () => { dragging = false; });
    canvas.addEventListener("pointercancel", () => { dragging = false; });
    draw();

    const task = byId("azimuth-task");
    const answer = byId("azimuth-answer");
    const feedback = byId("azimuth-feedback");
    let target = null;
    let score = 0;
    const startTask = () => {
      const directions = ["Пн", "Пн-ПнСх", "ПнСх", "Сх-ПнСх", "Сх", "Сх-ПдСх", "ПдСх", "Пд-ПдСх", "Пд", "Пд-ПдЗх", "ПдЗх", "Зх-ПдЗх", "Зх", "Зх-ПнЗх", "ПнЗх", "Пн-ПнЗх"];
      const index = Math.floor(Math.random() * directions.length);
      target = index * 22.5;
      task.textContent = `Визнач азимут напрямку «${directions[index]}» (допуск ±10°).`;
      answer.value = "";
      feedback.textContent = "";
      feedback.className = "";
    };
    const check = () => {
      if (target === null || answer.value === "") {
        feedback.textContent = "Спочатку отримай завдання та введи відповідь.";
        return;
      }
      const difference = Math.abs(((Number(answer.value) - target + 540) % 360) - 180);
      if (difference <= 10) {
        score += 1;
        byId("azimuth-score").textContent = String(score);
        feedback.textContent = `Правильно! Точне значення — ${fmt(target)}°.`;
        feedback.className = "feedback-ok";
        target = null;
      } else {
        feedback.textContent = "Поки що ні. Перевір напрямок від півночі за годинниковою стрілкою.";
        feedback.className = "feedback-bad";
      }
    };
    listen("new-azimuth", "click", startTask);
    listen("check-azimuth", "click", check);
    answer.addEventListener("keydown", (event) => { if (event.key === "Enter") check(); });
    startTask();
  });

  boot("умовні знаки", () => {
    const svg = (body) => `<svg viewBox="0 0 64 40" role="img" aria-hidden="true">${body}</svg>`;
    const conifer = (x, y) => `<path d="M${x} ${y + 7}V${y - 5}M${x - 4} ${y - 1}l4-4 4 4" fill="none" stroke="#1f5e2e" stroke-width="1.6" stroke-linecap="round"/>`;
    const broadleaf = (x, y) => `<path d="M${x} ${y + 7}V${y + 1}" stroke="#1f5e2e" stroke-width="1.6"/><circle cx="${x}" cy="${y - 2}" r="3.4" fill="none" stroke="#1f5e2e" stroke-width="1.5"/>`;
    const forest = (body) => `<rect x="3" y="3" width="58" height="34" rx="4" fill="#cfe7bf" stroke="#9cc58a"/>${body}`;
    const symbols = [
      { name: "Хвойний ліс", svg: svg(forest(conifer(20, 21) + conifer(43, 21))) },
      { name: "Листяний ліс", svg: svg(forest(broadleaf(20, 21) + broadleaf(43, 21))) },
      { name: "Мішаний ліс", svg: svg(forest(conifer(20, 21) + broadleaf(43, 21))) },
      { name: "Луки", svg: svg(`<rect x="3" y="3" width="58" height="34" rx="4" fill="#fbfcf5" stroke="#d7dccb"/>${[[16, 13], [34, 13], [25, 25], [43, 25], [52, 13]].map(([x, y]) => `<path d="M${x} ${y}v6M${x + 3} ${y}v6" stroke="#3d7a3b" stroke-width="1.4"/>`).join("")}`) },
      { name: "Болото", svg: svg(`<rect x="3" y="3" width="58" height="34" rx="4" fill="#eef7fb"/>${[10, 17, 24, 31].map((y, i) => `<path d="M${8 + (i % 2) * 5} ${y}h48" stroke="#2f7fc1" stroke-width="1.6" stroke-dasharray="9 4"/>`).join("")}`) },
      { name: "Сад", svg: svg(`<rect x="3" y="3" width="58" height="34" rx="4" fill="#e2f1d6" stroke="#b5d49d"/>${[[14, 13], [30, 13], [46, 13], [22, 27], [38, 27]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.6" fill="none" stroke="#2f6b2f" stroke-width="1.3"/><circle cx="${x}" cy="${y}" r="0.9" fill="#2f6b2f"/>`).join("")}`) },
      { name: "Річка (стрілка — напрямок течії)", svg: svg(`<path d="M4 26c10-12 18 6 28-4s16-10 28-6" fill="none" stroke="#2f7fc1" stroke-width="3" stroke-linecap="round"/><path d="M24 11h14m-4-4 4 4-4 4" fill="none" stroke="#2f7fc1" stroke-width="1.6"/>`) },
      { name: "Джерело", svg: svg(`<circle cx="22" cy="20" r="5" fill="#2f7fc1"/><path d="M27 20c8 0 9 8 18 8" fill="none" stroke="#2f7fc1" stroke-width="2"/>`) },
      { name: "Колодязь", svg: svg(`<circle cx="32" cy="20" r="7" fill="#fff" stroke="#2f7fc1" stroke-width="2"/><circle cx="32" cy="20" r="2" fill="#2f7fc1"/>`) },
      { name: "Міст", svg: svg(`<path d="M0 8c14 10 22 20 64 26" fill="none" stroke="#9cd0ee" stroke-width="11"/><path d="M28 4v32" stroke="#333" stroke-width="4"/><path d="M22 10l4 3m-4 17 4-3m16-17-4 3m4 17-4-3" stroke="#333" stroke-width="1.5"/><path d="M28 4v32" stroke="#f0a64a" stroke-width="2"/>`) },
      { name: "Залізниця", svg: svg(`<path d="M4 20h56" stroke="#222" stroke-width="5"/><path d="M4 20h56" stroke="#fff" stroke-width="2.6" stroke-dasharray="8 8"/>`) },
      { name: "Шосе", svg: svg(`<path d="M4 20h56" stroke="#333" stroke-width="8"/><path d="M4 20h56" stroke="#f3a43c" stroke-width="5"/>`) },
      { name: "Польова дорога", svg: svg(`<path d="M4 26c14-10 26-10 56-6" fill="none" stroke="#444" stroke-width="1.5" stroke-dasharray="7 4"/>`) },
      { name: "Церква", svg: svg(`<circle cx="32" cy="26" r="5" fill="#fff" stroke="#222" stroke-width="1.8"/><path d="M32 21V7m-4 4h8" stroke="#222" stroke-width="1.8"/>`) },
      { name: "Житлові будинки", svg: svg(`<path d="M4 31h56" stroke="#999" stroke-width="1"/>${[8, 22, 36, 50].map((x) => `<rect x="${x}" y="15" width="9" height="11" fill="#f2b66b" stroke="#222" stroke-width="1.3"/>`).join("")}`) },
      { name: "Пункт геодезичної мережі", svg: svg(`<path d="M20 30l8-16 8 16z" fill="#fff" stroke="#222" stroke-width="1.6"/><circle cx="28" cy="25" r="1.6" fill="#222"/><text x="40" y="29" font-size="9" fill="#222">175,4</text>`) },
      { name: "Відмітка висоти", svg: svg(`<circle cx="22" cy="22" r="2.4" fill="#222"/><text x="27" y="26" font-size="10" fill="#6b3f1d">132,8</text>`) },
      { name: "Горизонталі", svg: svg(`<path d="M4 31c14-16 42-16 56 0" fill="none" stroke="#a0612b" stroke-width="2"/><path d="M14 31c10-9 26-9 36 0" fill="none" stroke="#a0612b" stroke-width="1"/><path d="M23 31c5-4 13-4 18 0" fill="none" stroke="#a0612b" stroke-width="1"/>`) },
      { name: "Обрив", svg: svg(`<path d="M6 16c16-6 36-6 52 0" fill="none" stroke="#a0612b" stroke-width="2"/>${[10, 18, 26, 34, 42, 50].map((x) => `<path d="M${x + 1} ${15 - (x > 18 && x < 46 ? 2 : 0)}v8" stroke="#a0612b" stroke-width="1.4"/>`).join("")}`) }
    ];
    const guide = byId("symbol-guide");
    if (!guide) return;
    symbols.forEach((item) => {
      const card = document.createElement("div");
      card.className = "symbol-item";
      const icon = document.createElement("span");
      icon.className = "symbol-icon";
      icon.innerHTML = item.svg;
      const name = document.createElement("span");
      name.textContent = item.name;
      card.append(icon, name);
      guide.append(card);
    });
    const question = byId("symbol-question");
    const options = byId("symbol-options");
    const feedback = byId("symbol-feedback");
    let correct = null;
    let score = 0;
    const nextQuestion = () => {
      const previous = correct;
      do correct = symbols[Math.floor(Math.random() * symbols.length)];
      while (correct === previous);
      question.innerHTML = correct.svg;
      feedback.textContent = "";
      feedback.className = "";
      options.replaceChildren();
      const choices = [correct];
      while (choices.length < 4) {
        const candidate = symbols[Math.floor(Math.random() * symbols.length)];
        if (!choices.includes(candidate)) choices.push(candidate);
      }
      let solved = false;
      choices.sort(() => Math.random() - 0.5).forEach((choice) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "option-button";
        button.textContent = choice.name;
        button.addEventListener("click", () => {
          if (solved) return;
          if (choice === correct) {
            button.classList.add("correct");
            feedback.textContent = "Так, правильно!";
            feedback.className = "feedback-ok";
            score += 1;
            byId("symbol-score").textContent = String(score);
            solved = true;
          } else {
            button.classList.add("incorrect");
            feedback.textContent = "Спробуй ще раз.";
            feedback.className = "feedback-bad";
          }
        });
        options.append(button);
      });
    };
    listen("new-symbol", "click", nextQuestion);
    nextQuestion();
  });

  boot("підсумковий тест", () => {
    const form = byId("final-quiz");
    const questionsNode = byId("quiz-questions");
    if (!form || !questionsNode) return;
    const questions = [
      { text: "Що означає масштаб 1:50 000?", answers: ["1 см на карті — 500 м на місцевості", "1 см — 50 м", "1 см — 5 км"] },
      { text: "Від якого напрямку відлічують азимут?", answers: ["Від півночі за годинниковою стрілкою", "Від півдня проти годинникової стрілки", "Від сходу до заходу"] },
      { text: "Що показують горизонталі?", answers: ["Лінії однакової абсолютної висоти", "Межі природних зон", "Напрямок течії річки"] },
      { text: "Куди спрямовані бергштрихи на горі?", answers: ["Назовні, вниз по схилу", "До вершини", "Паралельно горизонталям"] },
      { text: "Чому дорівнює висота перерізу рельєфу?", answers: ["Різниці висот сусідніх горизонталей", "Висоті найвищої вершини", "Відстані між горизонталями на папері"] },
      { text: "Як на карті виглядає крутий схил?", answers: ["Горизонталі розташовані густо", "Горизонталі розташовані рідко", "Горизонталі перетинаються"] },
      { text: "Як підписують висоти горизонталей?", answers: ["Верх цифр — у бік підвищення схилу", "Завжди горизонтально", "Верх цифр — у бік зниження"] },
      { text: "Яку номенклатуру має аркуш 1:1 000 000 з Києвом?", answers: ["M-36", "J-36", "N-35"] },
      { text: "Яка координата X у прямокутній системі?", answers: ["Відстань на північ від екватора", "Відстань на схід від Гринвіча", "Номер аркуша карти"] },
      { text: "Як обчислити магнітний азимут за східного схилення δ?", answers: ["Aм = A − δ", "Aм = A + δ", "Aм = 180° − A"] }
    ];
    const total = questions.length;
    questions.forEach((question, index) => {
      const shuffled = question.answers.map((answer, answerIndex) => ({ answer, answerIndex })).sort(() => Math.random() - 0.5);
      const fieldset = document.createElement("fieldset");
      fieldset.className = "quiz-question";
      const legend = document.createElement("legend");
      legend.textContent = `${index + 1}. ${question.text}`;
      fieldset.append(legend);
      shuffled.forEach(({ answer, answerIndex }) => {
        const label = document.createElement("label");
        label.className = "quiz-option";
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = `question-${index}`;
        radio.value = String(answerIndex);
        label.append(radio, document.createTextNode(answer));
        fieldset.append(label);
      });
      questionsNode.append(fieldset);
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      let correct = 0;
      let answered = 0;
      questions.forEach((question, index) => {
        const fieldset = questionsNode.children[index];
        const selected = form.querySelector(`input[name="question-${index}"]:checked`);
        fieldset.querySelectorAll(".quiz-option").forEach((label) => {
          const input = label.querySelector("input");
          label.classList.toggle("is-correct", input.value === "0");
          label.classList.toggle("is-wrong", input.checked && input.value !== "0");
        });
        if (selected) {
          answered += 1;
          if (selected.value === "0") correct += 1;
        }
      });
      const comments = correct === total ? "Чудово! Ти впевнено читаєш топографічні карти."
        : correct >= total * 0.7 ? "Гарна робота! Повтори складніші поняття."
          : "Повтори матеріал і спробуй ще раз.";
      byId("quiz-result").textContent = `Результат: ${correct} із ${total}. Відповіді надано: ${answered} із ${total}. ${comments}`;
    });
    form.addEventListener("reset", () => {
      questionsNode.querySelectorAll(".quiz-option").forEach((label) => label.classList.remove("is-correct", "is-wrong"));
      byId("quiz-result").textContent = "";
    });
  });
})();
