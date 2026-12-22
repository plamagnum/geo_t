(() => {
  "use strict";
  const { boot, byId, listen, context, clamp, fmt, pointOnCanvas } = window.Topo;

  boot("математична основа", () => {
    const longitude = byId("longitude-zone");
    const result = byId("zone-result");
    const drawZones = () => {
      if (!longitude || !result || !zoneView) return;
      const lon = Number(longitude.value);
      if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
        result.textContent = "Уведи довготу від −180° до 180°.";
        return;
      }
      // Зони рахують від Гринвіча на схід (1–60); колони аркушів 1:1 000 000 — від 180°, тож вони зсунуті на 30.
      const zone = Math.floor((lon + 360) % 360 / 6) + 1;
      const column = (zone + 29) % 60 + 1;
      const meridian = zone <= 30 ? 6 * zone - 3 : 6 * zone - 363;
      // Гаусс — Крюгер: на осьовому меридіані k = 1; k ≈ 1 + y² / (2R²).
      const latitude = 50;
      const offsetKm = 6371 * Math.min(Math.abs(lon - meridian), 360 - Math.abs(lon - meridian)) * Math.PI / 180 * Math.cos(latitude * Math.PI / 180);
      const distortion = 1 + (offsetKm * offsetKm) / (2 * 6371 * 6371);
      result.textContent = `Зона ${zone}; осьовий меридіан ${fmt(meridian, 0)}°; колона аркушів 1:1 000 000 — ${column}. На широті ${latitude}° точка віддалена від осьового меридіана на ≈ ${fmt(offsetKm, 0)} км; масштаб довжин k ≈ ${fmt(distortion, 6)}.`;
      const { canvas, ctx } = zoneView;
      const margin = 14;
      const gap = canvas.width > 500 ? 2 : 1;
      const cellWidth = (canvas.width - 2 * margin - 59 * gap) / 60;
      const labelEvery = canvas.width > 500 ? 5 : 10;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#f7faf7";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = "10px system-ui";
      ctx.textAlign = "center";
      for (let i = 1; i <= 60; i += 1) {
        const x = margin + (i - 1) * (cellWidth + gap);
        ctx.fillStyle = i === zone ? "#7cc293" : (i % 2 ? "#e3eee6" : "#f0f5f1");
        ctx.fillRect(x, 38, cellWidth, 92);
        if (i % labelEvery === 1 || i === 60) {
          ctx.fillStyle = "#53645a";
          ctx.fillText(String(i), x + cellWidth / 2, 146);
        }
      }
      const axisX = margin + (zone - 0.5) * (cellWidth + gap) - gap / 2;
      ctx.beginPath();
      ctx.moveTo(axisX, 30);
      ctx.lineTo(axisX, 136);
      ctx.strokeStyle = "#d4483e";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#b43c34";
      ctx.font = "600 12px system-ui";
      const label = `Зона ${zone} · ${fmt(meridian, 0)}°`;
      const labelWidth = ctx.measureText(label).width;
      ctx.fillText(label, clamp(axisX, margin + labelWidth / 2, canvas.width - margin - labelWidth / 2), 22);
      ctx.textAlign = "left";
      ctx.fillStyle = "#5d6e62";
      ctx.font = "12px system-ui";
      ctx.fillText("60 шестиградусних зон від Гринвіча (0°) на схід", margin, 164);
    };
    const zoneView = context("zones-canvas", { fluid: true, onResize: drawZones });
    if (longitude) longitude.addEventListener("input", drawZones);
    drawZones();

    const sheetLat = byId("sheet-lat");
    const sheetLon = byId("sheet-lon");
    const sheetScale = byId("sheet-scale");
    const steps = byId("sheet-steps");
    if (sheetLat && sheetLon && sheetScale && steps) {
      const roman = (number) => {
        const values = [[30, "XXX"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
        let remainder = number;
        let output = "";
        values.forEach(([value, symbol]) => {
          while (remainder >= value) {
            output += symbol;
            remainder -= value;
          }
        });
        return output;
      };
      const renderNomenclature = () => {
        const lat = Number(sheetLat.value);
        const lon = Number(sheetLon.value);
        const scale = Number(sheetScale.value);
        steps.replaceChildren();
        const addStep = (label, value) => {
          const li = document.createElement("li");
          const strong = document.createElement("strong");
          strong.textContent = label;
          li.append(strong, document.createTextNode(` ${value}`));
          steps.append(li);
        };
        if (!Number.isFinite(lat) || Math.abs(lat) >= 88 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
          const item = document.createElement("li");
          item.textContent = "Введи широту від −88° до 88° і довготу від −180° до 180°.";
          steps.append(item);
          return;
        }
        // Ряди по 4° позначають літерами від екватора (A: 0–4°), колони по 6° — числами від 180°.
        const bandNumber = Math.floor(Math.abs(lat) / 4);
        const band = String.fromCharCode(65 + bandNumber);
        const column = clamp(Math.floor((lon + 180) / 6) + 1, 1, 60);
        const name = `${band}-${column}${lat < 0 ? " (пд. півкуля)" : ""}`;
        const base = `${band}-${column}`;
        addStep("1:1 000 000:", `${name} — ряд ${band} (${bandNumber * 4}°–${bandNumber * 4 + 4}° ${lat < 0 ? "пд." : "пн."} ш.), колона ${column} (${-180 + (column - 1) * 6}°…${-180 + column * 6}°).`);
        if (scale === 1000000) return;
        // Частки аркуша рахують від його північно-західного кута.
        const northEdge = lat >= 0 ? (bandNumber + 1) * 4 : -bandNumber * 4;
        const fromNorth = Math.min(0.999999, (northEdge - lat) / 4);
        const fromWest = Math.min(0.999999, (lon - (-180 + (column - 1) * 6)) / 6);
        const cell = (rows, cols) => ({ r: Math.floor(fromNorth * rows), c: Math.floor(fromWest * cols) });
        if (scale === 500000) {
          const { r, c } = cell(2, 2);
          const suffix = ["А", "Б", "В", "Г"][r * 2 + c];
          addStep("1:500 000:", `${base}-${suffix} — чверть ${suffix} (2° × 3°).`);
          return;
        }
        if (scale === 200000) {
          const { r, c } = cell(6, 6);
          const index = r * 6 + c + 1;
          addStep("1:200 000:", `${base}-${roman(index)} — аркуш ${roman(index)} із 36 (40′ × 1°).`);
          return;
        }
        const hundred = cell(12, 12);
        let current = `${base}-${hundred.r * 12 + hundred.c + 1}`;
        addStep("1:100 000:", `${current} — один із 144 аркушів (20′ × 30′).`);
        if (scale === 100000) return;
        const fifty = cell(24, 24);
        const upper = ["А", "Б", "В", "Г"][(fifty.r % 2) * 2 + (fifty.c % 2)];
        current += `-${upper}`;
        addStep("1:50 000:", `${current} — чверть ${upper} (10′ × 15′).`);
        if (scale === 50000) return;
        const quarter = cell(48, 48);
        const lower = ["а", "б", "в", "г"][(quarter.r % 2) * 2 + (quarter.c % 2)];
        current += `-${lower}`;
        addStep("1:25 000:", `${current} — чверть ${lower} (5′ × 7′30″).`);
        if (scale === 25000) return;
        const ten = cell(96, 96);
        const number = (ten.r % 2) * 2 + (ten.c % 2) + 1;
        current += `-${number}`;
        addStep("1:10 000:", `${current} — частина ${number} (2′30″ × 3′45″).`);
      };
      [sheetLat, sheetLon, sheetScale].forEach((element) => element.addEventListener("input", renderNomenclature));
      renderNomenclature();
    }

    const heightA = byId("height-a");
    const heightB = byId("height-b");
    const heightDifference = byId("height-difference");
    const drawHeights = () => {
      if (!heightA || !heightB || !heightDifference || !heightView) return;
      const a = Number(heightA.value) || 0;
      const b = Number(heightB.value) || 0;
      const { canvas, ctx } = heightView;
      const range = Math.max(20, Math.abs(a), Math.abs(b));
      const zeroY = a < 0 || b < 0 ? canvas.height / 2 : canvas.height - 40;
      const factor = (zeroY - 34) / range;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const sky = ctx.createLinearGradient(0, 0, 0, zeroY);
      sky.addColorStop(0, "#f4f9fc");
      sky.addColorStop(1, "#e4f0f6");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, canvas.width, zeroY);
      ctx.fillStyle = "#cfe6f3";
      ctx.fillRect(0, zeroY, canvas.width, canvas.height - zeroY);
      ctx.strokeStyle = "#d64c44";
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(10, zeroY);
      ctx.lineTo(canvas.width - 10, zeroY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#ad3931";
      ctx.font = "12px system-ui";
      ctx.textAlign = "left";
      ctx.fillText("0 м — рівень Балтійського моря", 14, zeroY + 16);
      [a, b].forEach((value, index) => {
        const x = canvas.width * (index === 0 ? 0.34 : 0.72);
        const y = zeroY - value * factor;
        ctx.fillStyle = index === 0 ? "#4c9163" : "#5b8fb0";
        ctx.fillRect(x - 24, Math.min(y, zeroY), 48, Math.max(1, Math.abs(zeroY - y)));
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#24332a";
        ctx.fill();
        ctx.textAlign = "center";
        ctx.font = "600 13px system-ui";
        ctx.fillText(`${index === 0 ? "A" : "B"}: ${fmt(value, 1)} м`, x, value >= 0 ? y - 12 : y + 20);
      });
      const top = Math.max(a, b);
      const xa = canvas.width * 0.34;
      const xb = canvas.width * 0.72;
      ctx.strokeStyle = "#8a6d3b";
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(a >= b ? xa : xb, zeroY - top * factor);
      ctx.lineTo((xa + xb) / 2, zeroY - top * factor);
      ctx.moveTo(a >= b ? xb : xa, zeroY - Math.min(a, b) * factor);
      ctx.lineTo((xa + xb) / 2, zeroY - Math.min(a, b) * factor);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo((xa + xb) / 2, zeroY - top * factor);
      ctx.lineTo((xa + xb) / 2, zeroY - Math.min(a, b) * factor);
      ctx.strokeStyle = "#8a6d3b";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#6d5427";
      ctx.font = "12px system-ui";
      ctx.fillText(`Δh = ${fmt(Math.abs(a - b), 1)} м`, (xa + xb) / 2, zeroY - (a + b) / 2 * factor + 4);
      heightDifference.textContent = a === b
        ? "Точки мають однакову абсолютну висоту."
        : `Перевищення: ${fmt(Math.abs(a - b), 1)} м; точка ${a > b ? "A" : "B"} вище за точку ${a > b ? "B" : "A"}.`;
    };
    const heightView = context("height-canvas", { fluid: true, onResize: drawHeights });
    if (heightA && heightB) [heightA, heightB].forEach((input) => input.addEventListener("input", drawHeights));
    drawHeights();
  });

  boot("крутизна схилу", () => {
    const slopeHeight = byId("slope-height");
    const slopeDistance = byId("slope-distance");
    const slopeScale = byId("slope-scale");
    const slopeResult = byId("slope-result");
    const slopeView = context("slope-canvas");
    if (slopeHeight && slopeDistance && slopeScale && slopeView) {
      const updateSlope = () => {
        const height = Math.max(0, Number(slopeHeight.value) || 0);
        const mapMm = Math.max(0.1, Number(slopeDistance.value) || 0.1);
        const ground = mapMm * Number(slopeScale.value) / 1000;
        const angle = Math.atan(height / ground) * 180 / Math.PI;
        const percent = height / ground * 100;
        slopeResult.textContent = `Закладення на місцевості: ${fmt(ground)} м; кут схилу: ${fmt(angle)}°; ухил: ${fmt(percent)}%.`;
        const { canvas: c, ctx: sctx } = slopeView;
        sctx.clearRect(0, 0, c.width, c.height);
        sctx.fillStyle = "#fbfdfb";
        sctx.fillRect(0, 0, c.width, c.height);
        const baseY = c.height - 35;
        sctx.beginPath();
        sctx.moveTo(45, baseY);
        sctx.lineTo(c.width - 36, baseY);
        sctx.lineTo(c.width - 36, 35);
        sctx.closePath();
        sctx.fillStyle = "#e8f3ec";
        sctx.fill();
        sctx.strokeStyle = "#2e7d4f";
        sctx.lineWidth = 3;
        sctx.stroke();
        sctx.fillStyle = "#405248";
        sctx.font = "13px system-ui";
        sctx.fillText(`${fmt(height)} м`, c.width - 105, c.height / 2);
        sctx.fillText(`${fmt(ground)} м`, c.width / 2 - 22, c.height - 12);
        sctx.fillText(`${fmt(angle)}°`, c.width - 92, baseY - 8);
      };
      [slopeHeight, slopeDistance, slopeScale].forEach((element) => element.addEventListener("input", updateSlope));
      updateSlope();
    }

  });

  boot("координати", () => {
    const gridView = context("grid-canvas");
    const polarView = context("polar-canvas");
    const directionView = context("direction-canvas");
    if (!gridView || !polarView || !directionView) return;
    const { canvas: grid, ctx: gctx } = gridView;
    const margin = 42;
    const side = grid.width - margin * 2;
    let taskPoint = null;
    let taskActive = false;
    let picked = null;
    const drawGrid = () => {
      gctx.clearRect(0, 0, grid.width, grid.height);
      gctx.fillStyle = "#fbfdfb";
      gctx.fillRect(0, 0, grid.width, grid.height);
      gctx.fillStyle = "#f4f8ef";
      gctx.fillRect(margin, margin, side, side);
      gctx.strokeStyle = "#8ca69a";
      gctx.lineWidth = 1;
      gctx.font = "11px system-ui";
      gctx.fillStyle = "#43574a";
      for (let i = 0; i <= 10; i += 1) {
        const p = margin + side * i / 10;
        gctx.beginPath();
        gctx.moveTo(p, margin);
        gctx.lineTo(p, grid.height - margin);
        gctx.moveTo(margin, p);
        gctx.lineTo(grid.width - margin, p);
        gctx.stroke();
        if (i % 2 === 0) {
          // Скорочені підписи кілометрових ліній, як на топокарті.
          gctx.textAlign = "center";
          gctx.fillText(String(23 + i), p, grid.height - margin + 14);
          gctx.textAlign = "right";
          gctx.fillText(String(94 - i), margin - 5, p + 4);
        }
      }
      gctx.strokeStyle = "#405d4a";
      gctx.lineWidth = 2;
      gctx.strokeRect(margin, margin, side, side);
      gctx.fillStyle = "#43574a";
      gctx.font = "10px system-ui";
      gctx.textAlign = "left";
      gctx.fillText("50°27′ пн. ш.", 2, 12);
      gctx.fillText("30°31′ сх. д.", 2, 24);
      gctx.textAlign = "right";
      gctx.fillText("30°39′ сх. д.", grid.width - 2, 12);
      gctx.fillText("50°22′ пн. ш.", grid.width - 2, grid.height - 4);
      gctx.textAlign = "center";
      gctx.fillStyle = "#2e7d4f";
      gctx.font = "600 12px system-ui";
      gctx.fillText("Пн ↑", grid.width / 2, 16);
      gctx.fillStyle = "#52645a";
      gctx.font = "11px system-ui";
      gctx.fillText("1 км між лініями", grid.width / 2, 30);
      if (taskPoint && !taskActive) {
        // Після правильної відповіді показуємо загадану точку.
        gctx.beginPath();
        gctx.arc(margin + taskPoint.x * side, margin + taskPoint.y * side, 8, 0, Math.PI * 2);
        gctx.strokeStyle = "#2e7d4f";
        gctx.lineWidth = 3;
        gctx.stroke();
      }
      if (picked) {
        const px = margin + picked.x * side;
        const py = margin + picked.y * side;
        gctx.strokeStyle = "#1f5ea8";
        gctx.lineWidth = 1.5;
        gctx.setLineDash([4, 3]);
        gctx.beginPath();
        gctx.moveTo(margin, py);
        gctx.lineTo(px, py);
        gctx.lineTo(px, grid.height - margin);
        gctx.stroke();
        gctx.setLineDash([]);
        gctx.beginPath();
        gctx.arc(px, py, 5, 0, Math.PI * 2);
        gctx.fillStyle = "#1f5ea8";
        gctx.fill();
      }
    };
    // Аркуш покриває 10 × 10 км: X = 5584…5594 км, Y = 6 323…333 км (зона 6, околиці Києва).
    const coordinateText = (x, y) => {
      const northing = 5584 + (1 - y) * 10;
      const easting = 323 + x * 10;
      return `X = ${fmt(northing, 2)} км; Y = 6 ${fmt(easting, 2)} км.`;
    };
    const result = byId("grid-result");
    grid.addEventListener("click", (event) => {
      const point = pointOnCanvas(grid, event);
      const x = clamp((point.x - margin) / side, 0, 1);
      const y = clamp((point.y - margin) / side, 0, 1);
      picked = { x, y };
      const coordinates = coordinateText(x, y);
      if (taskActive && taskPoint) {
        const distance = Math.hypot(x - taskPoint.x, y - taskPoint.y) * 10;
        result.textContent = `${coordinates} ${distance <= 0.5 ? "Правильно — точка в межах 500 м!" : `До загаданої точки приблизно ${fmt(distance)} км. Спробуй ще.`}`;
        if (distance <= 0.5) taskActive = false;
      } else result.textContent = coordinates;
      drawGrid();
    });
    listen("coordinate-task", "click", () => {
      taskPoint = { x: Math.round((0.1 + Math.random() * 0.8) * 20) / 20, y: Math.round((0.1 + Math.random() * 0.8) * 20) / 20 };
      taskActive = true;
      picked = null;
      result.textContent = `Знайди точку з координатами ${coordinateText(taskPoint.x, taskPoint.y).replace(/\.$/, "")} (допуск — 500 м).`;
      drawGrid();
    });
    drawGrid();

    const polar = polarView.canvas;
    const pctx = polarView.ctx;
    const mode = byId("polar-mode");
    let object = { x: 285, y: 105 };
    const a = { x: 92, y: 200 };
    const b = { x: 310, y: 200 };
    const polarResult = byId("polar-result");
    const bearing = (from, to) => (Math.atan2(to.x - from.x, from.y - to.y) * 180 / Math.PI + 360) % 360;
    const drawPolar = () => {
      pctx.clearRect(0, 0, polar.width, polar.height);
      pctx.fillStyle = "#fbfdfb";
      pctx.fillRect(0, 0, polar.width, polar.height);
      const isBipolar = mode.value === "two";
      const points = isBipolar ? [a, b] : [a];
      points.forEach((point, index) => {
        // Напрямок на північ від опорного пункту.
        pctx.strokeStyle = "#2e7d4f";
        pctx.lineWidth = 1.5;
        pctx.setLineDash([5, 4]);
        pctx.beginPath();
        pctx.moveTo(point.x, point.y);
        pctx.lineTo(point.x, point.y - 70);
        pctx.stroke();
        pctx.setLineDash([]);
        pctx.fillStyle = "#2e7d4f";
        pctx.font = "600 11px system-ui";
        pctx.textAlign = "center";
        pctx.fillText("Пн", point.x, point.y - 76);
        const azimuth = bearing(point, object);
        pctx.beginPath();
        pctx.arc(point.x, point.y, 26 + index * 6, -Math.PI / 2, (azimuth - 90) * Math.PI / 180);
        pctx.strokeStyle = index ? "#7d5ba6" : "#d4483e";
        pctx.stroke();
        if (isBipolar) {
          pctx.beginPath();
          pctx.arc(point.x, point.y, Math.hypot(object.x - point.x, object.y - point.y), 0, Math.PI * 2);
          pctx.setLineDash([4, 4]);
          pctx.strokeStyle = "#a3b9a8";
          pctx.stroke();
          pctx.setLineDash([]);
        }
        pctx.beginPath();
        pctx.moveTo(point.x, point.y);
        pctx.lineTo(object.x, object.y);
        pctx.strokeStyle = "#789781";
        pctx.lineWidth = 2;
        pctx.stroke();
        pctx.beginPath();
        pctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
        pctx.fillStyle = "#2e7d4f";
        pctx.fill();
        pctx.fillStyle = "#36493b";
        pctx.font = "12px system-ui";
        pctx.fillText(isBipolar ? `Пункт ${index + 1}` : "Опорний пункт", point.x, point.y + 20);
      });
      pctx.beginPath();
      pctx.arc(object.x, object.y, 7, 0, Math.PI * 2);
      pctx.fillStyle = "#d64c44";
      pctx.fill();
      pctx.fillStyle = "#8e342b";
      pctx.font = "600 12px system-ui";
      pctx.fillText("Об’єкт", object.x, object.y - 12);
      pctx.textAlign = "left";
      byId("polar-help").textContent = isBipolar
        ? "Біполярний спосіб: положення визначають засічкою — азимутами або відстанями від двох опорних пунктів."
        : "Полярний спосіб: азимут (кут від напрямку на північ) і відстань від опорного пункту.";
      const metres = (p) => fmt(Math.hypot(object.x - p.x, object.y - p.y) * 5, 0);
      polarResult.textContent = isBipolar
        ? `Від пункту 1: A = ${fmt(bearing(a, object), 0)}°, ${metres(a)} м; від пункту 2: A = ${fmt(bearing(b, object), 0)}°, ${metres(b)} м.`
        : `Полярні координати: азимут ${fmt(bearing(a, object), 0)}°, відстань ${metres(a)} м.`;
    };
    polar.addEventListener("click", (event) => {
      const point = pointOnCanvas(polar, event);
      object = { x: clamp(point.x, 12, polar.width - 12), y: clamp(point.y, 12, polar.height - 12) };
      drawPolar();
    });
    mode.addEventListener("change", drawPolar);
    drawPolar();

    const azimuth = byId("true-azimuth");
    const declination = byId("declination");
    const convergence = byId("convergence");
    const directionText = byId("direction-results");
    const { canvas: dc, ctx: dctx } = directionView;
    const updateDirections = () => {
      const aTrue = ((Number(azimuth.value) || 0) % 360 + 360) % 360;
      const delta = Number(declination.value) || 0;
      const gamma = Number(convergence.value) || 0;
      const formatRumbAngle = (value) => Number(value).toLocaleString("uk-UA", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      const magnetic = ((aTrue - delta) % 360 + 360) % 360;
      const gridAngle = ((aTrue - gamma) % 360 + 360) % 360;
      const back = (aTrue + 180) % 360;
      const quadrant = Math.floor(aTrue / 90);
      const within = aTrue % 90;
      const rumba = quadrant === 0 ? `Пн ${formatRumbAngle(within)}° Сх`
        : quadrant === 1 ? `Пд ${formatRumbAngle(90 - within)}° Сх`
          : quadrant === 2 ? `Пд ${formatRumbAngle(within)}° Зх`
            : `Пн ${formatRumbAngle(90 - within)}° Зх`;
      directionText.textContent = `Aм = A − δ = ${fmt(magnetic)}°; α = A − γ = ${fmt(gridAngle)}°; зворотний азимут = ${fmt(back)}°; румб: ${rumba}.`;
      dctx.clearRect(0, 0, dc.width, dc.height);
      dctx.fillStyle = "#fbfdfb";
      dctx.fillRect(0, 0, dc.width, dc.height);
      const cx = dc.width / 2;
      const cy = dc.height / 2 + 24;
      const radius = Math.min(dc.width, dc.height) * 0.34;
      dctx.beginPath();
      dctx.arc(cx, cy, radius, 0, Math.PI * 2);
      dctx.strokeStyle = "#cbd8ce";
      dctx.stroke();
      const drawRay = (bearing, color, label = "", length = radius) => {
        const angle = bearing * Math.PI / 180;
        dctx.beginPath();
        dctx.moveTo(cx, cy);
        dctx.lineTo(cx + Math.sin(angle) * length, cy - Math.cos(angle) * length);
        dctx.strokeStyle = color;
        dctx.lineWidth = 2;
        dctx.stroke();
        if (!label) return;
        dctx.fillStyle = color;
        dctx.font = "600 13px system-ui";
        dctx.fillText(label, cx + Math.sin(angle) * (length + 14) - 4, cy - Math.cos(angle) * (length + 14) + 4);
      };
      drawRay(0, "#2e7d4f");
      drawRay(delta, "#4286b4");
      drawRay(gamma, "#a26caa");
      drawRay(aTrue, "#d64c44", "A");
      const drawArc = (start, end, radiusArc, color) => {
        const startRad = (start - 90) * Math.PI / 180;
        const endRad = (end - 90) * Math.PI / 180;
        dctx.beginPath();
        dctx.arc(cx, cy, radiusArc, startRad, endRad);
        dctx.strokeStyle = color;
        dctx.lineWidth = 2;
        dctx.stroke();
      };
      const drawDeviation = (value, radiusArc, color) => {
        const deviation = ((value + 180) % 360 + 360) % 360 - 180;
        const startRad = -Math.PI / 2;
        const endRad = startRad + deviation * Math.PI / 180;
        dctx.beginPath();
        dctx.arc(cx, cy, radiusArc, startRad, endRad, deviation < 0);
        dctx.strokeStyle = color;
        dctx.lineWidth = 2;
        dctx.stroke();
      };
      drawArc(0, aTrue, radius * 0.48, "#d64c44");
      drawDeviation(delta, radius * 0.8, "#4286b4");
      drawDeviation(gamma, radius * 0.65, "#a26caa");
      dctx.fillStyle = "#43574a";
      dctx.font = "12px system-ui";
      // Три напрямки на північ майже збігаються, тож підписи — у легенді, а не біля променів.
      [
        ["#2e7d4f", "північ істинна"],
        ["#4286b4", `північ магнітна, δ = ${fmt(delta)}°`],
        ["#a26caa", `північ сітки, γ = ${fmt(gamma)}°`],
        ["#d64c44", `напрямок, A = ${fmt(aTrue)}°`]
      ].forEach(([color, text], index) => {
        const y = 14 + index % 2 * 18;
        const x = index < 2 ? 8 : dc.width / 2 + 22;
        dctx.fillStyle = color;
        dctx.fillRect(x, y - 2, 14, 4);
        dctx.fillStyle = "#43574a";
        dctx.fillText(text, x + 19, y + 4);
      });
    };
    [azimuth, declination, convergence].forEach((element) => element.addEventListener("input", updateDirections));
    updateDirections();
  });
})();
