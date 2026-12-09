import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreQuestion, textMatches, cleanAnswer, initialItem, questionView } from "../src/services/questionTypes.js";
import { normalizeQuestion } from "../src/services/questionImport.js";

const opts = (...list) => list.map((text) => ({ text, image: "", correct: false, match: "" }));

test("text: регістр, пробіли, апострофи, числа з комою", () => {
  assert.ok(textMatches("  Київ ", ["київ"]));
  assert.ok(textMatches("п’ять", ["п'ять"]));
  assert.ok(textMatches("2,5", ["2.5"]));
  assert.ok(textMatches("8.0", ["8"]));
  assert.ok(!textMatches("8", ["9"]));
  assert.ok(!textMatches("", ["0"]));
  assert.ok(!textMatches("hello", ["Hello"], true));
  const q = { type: "text", accepted: ["8", "вісім"], points: 2, options: [] };
  assert.deepEqual(scoreQuestion(q, { text: "Вісім" }), { score: 2, points: 2, correct: true });
  assert.equal(scoreQuestion(q, { text: "7" }).score, 0);
});

test("order: повний бал за правильний порядок, частковий — за найдовшу правильну послідовність", () => {
  const q = { type: "order", points: 1, options: opts("a", "b", "c", "d") };
  assert.equal(scoreQuestion(q, { selected: [0, 1, 2, 3] }).correct, true);
  assert.equal(scoreQuestion(q, { selected: [1, 0, 2, 3] }).score, 0.75);
  assert.equal(scoreQuestion(q, { selected: [3, 2, 1, 0] }).score, 0.25);
  assert.equal(scoreQuestion(q, { selected: [] }).score, 0);
  // Перший рядок у кінці — решта в правильному порядку.
  assert.equal(scoreQuestion(q, { selected: [1, 2, 3, 0] }).score, 0.75);
  const item = initialItem({ ...q, _id: "x" }, false);
  assert.notDeepEqual(item.optionOrder, [0, 1, 2, 3]);
  assert.deepEqual([...item.optionOrder].sort(), [0, 1, 2, 3]);
});

test("match: частка правильних пар, зайві відповіді, однакові праві частини", () => {
  const q = {
    type: "match", points: 3,
    options: [
      { text: "Київ", match: "Україна" }, { text: "Варшава", match: "Польща" }, { text: "Харків", match: "Україна" },
      { text: "", image: "", match: "Франція" }
    ]
  };
  // Харкову обрано «Україна» з першого варіанта — теж правильно.
  assert.equal(scoreQuestion(q, { selected: [0, 1, 0, -1] }).score, 3);
  assert.equal(scoreQuestion(q, { selected: [0, 3, 2, -1] }).score, 2);
  assert.deepEqual(cleanAnswer(q, [1, 9, 3, 0]).selected, [1, -1, 3, -1]);
  const item = initialItem({ ...q, _id: "x" }, false);
  assert.deepEqual(item.optionOrder, [0, 1, 2]);
  assert.deepEqual([...item.matchOrder].sort(), [0, 1, 2, 3]);
  const view = questionView(q, { ...item, selected: [0, 3, 2, -1] }, { reveal: true });
  assert.deepEqual(view.options.map((o) => o.matchCorrect), [true, false, true]);
  assert.ok(!("match" in view.options[0]));
  const hidden = questionView(q, item);
  assert.equal(hidden.options[0].correctMatch, undefined);
});

test("single/multiple як раніше", () => {
  const q = { type: "multiple", points: 2, options: [{ correct: true }, { correct: true }, { correct: false }] };
  assert.equal(scoreQuestion(q, { selected: [0, 1] }).score, 2);
  assert.equal(scoreQuestion(q, { selected: [0, 2] }).score, 0);
  assert.equal(scoreQuestion(q, { selected: [0] }).score, 1);
});

test("імпорт: визначення типу та помилки", () => {
  assert.equal(normalizeQuestion({ text: "2+2?", answer: "4" }).type, "text");
  assert.deepEqual(normalizeQuestion({ text: "2+2?", accepted: ["4", " чотири "] }).accepted, ["4", "чотири"]);
  const m = normalizeQuestion({ text: "Столиці", pairs: [["Україна", "Київ"], ["Польща", "Варшава"]], extra: ["Прага"] });
  assert.equal(m.type, "match");
  assert.equal(m.options.length, 3);
  assert.equal(m.options[2].text, "");
  const o = normalizeQuestion({ text: "Порядок", type: "order", options: ["x = 1", "print(x)"], mono: true, code: "# код" });
  assert.equal(o.type, "order");
  assert.equal(o.mono, true);
  assert.throws(() => normalizeQuestion({ text: "?", type: "text" }), /правильну відповідь/);
  assert.throws(() => normalizeQuestion({ text: "?", type: "match", options: [{ text: "a", match: "b" }] }), /2 пари/);
  assert.equal(normalizeQuestion({ text: "?", options: ["a", "b"], answer: 1 }).type, "single");
});

test("program: результати тестів, частковий бал, незмінений код", () => {
  const q = { type: "program", points: 2, options: [], starter: "n = int(input())\n", tests: [{ input: "1", output: "2" }, { input: "2", output: "4" }, { input: "3", output: "6", hidden: true }] };
  const item = initialItem(q, true);
  assert.deepEqual(item.optionOrder, []);
  const answer = cleanAnswer(q, { code: "n = int(input())\nprint(n * 2)", passed: [true, true, false] });
  assert.deepEqual(answer.passed, [true, true, false]);
  assert.deepEqual(scoreQuestion(q, answer), { score: 1.33, points: 2, correct: false });
  // Код змінено після перевірки (passed: null) або кількість результатів не та — 0 балів.
  assert.deepEqual(cleanAnswer(q, { code: "print(1)", passed: null }).passed, []);
  assert.deepEqual(cleanAnswer(q, { code: "print(1)", passed: [true] }).passed, []);
  assert.equal(scoreQuestion(q, { text: "", passed: [true, true, true] }).score, 0);
  assert.ok(scoreQuestion(q, { text: "x", passed: [true, true, true] }).correct);
  const view = questionView({ ...q, _id: "q1", text: "Подвоїти", solution: "секрет" }, { ...answer, optionOrder: [] });
  assert.equal(view.tests.length, 3);
  assert.equal(view.solution, undefined);
  assert.equal(view.answerText, "n = int(input())\nprint(n * 2)");
  assert.equal(questionView({ ...q, _id: "q1", text: "t", solution: "секрет" }, answer, { reveal: true, teacher: true }).solution, "секрет");
});

test("program: імпорт з JSON", () => {
  const q = normalizeQuestion({ text: "Сума", starter: "a = int(input())", tests: [{ input: "1\n2", output: "3" }, { input: "5\n5", output: "10", hidden: true }] });
  assert.equal(q.type, "program");
  assert.equal(q.tests[1].hidden, true);
  assert.throws(() => normalizeQuestion({ text: "Без тестів", type: "program" }), /тест/);
});

test("scratch: аналіз проєкту й перевірка вимог", async () => {
  const { readProject, analyzeProject, checkRequirements } = await import("../src/services/scratch.js");
  const { sb3, sampleProject } = await import("./sb3.js");
  const summary = analyzeProject(readProject(sb3(sampleProject({ sprites: 2 }))));
  assert.equal(summary.totals.sprites, 2);
  assert.equal(summary.totals.scripts, 1);
  assert.equal(summary.totals.blocks, 7);
  assert.equal(summary.totals.looseBlocks, 1);
  assert.equal(summary.totals.maxCostumes, 2);
  const checks = checkRequirements(summary, [
    { check: "loop" }, { check: "forever" }, { check: "variable", min: 2 }, { check: "condition" },
    { check: "sprites", min: 3 }, { check: "motion" }, { check: "arithmetic" }, { check: "opcode", value: "motion_movesteps" }, { check: "greenflag" }
  ]);
  // «якщо» лежить окремо від скриптів — не зараховується.
  assert.deepEqual(checks.map((c) => c.passed), [true, true, true, false, false, true, true, true, true]);
  assert.equal(checks[4].count, 2);
  assert.match(checks[4].label, /Спрайтів: щонайменше 3/);

  const q = { type: "scratch", points: 3, options: [], requirements: [{ check: "loop" }, { check: "condition" }, { check: "variable" }] };
  assert.equal(scoreQuestion(q, { text: "/uploads/scratch/a.sb3", meta: summary }).score, 2);
  assert.equal(scoreQuestion(q, { text: "", meta: summary }).score, 0);
  assert.equal(scoreQuestion({ ...q, requirements: [] }, { text: "/uploads/scratch/a.sb3", meta: summary }).score, 3);
  assert.equal(cleanAnswer(q, "/uploads/other.sb3"), null);

  assert.throws(() => readProject(Buffer.from("hello")), /не файл проєкту Scratch/);
  const { zipSync, strToU8 } = await import("fflate");
  assert.throws(() => readProject(Buffer.from(zipSync({ "project.json": strToU8(JSON.stringify({ objName: "Stage", children: [] })) }))), /Scratch 2/);
  assert.throws(() => readProject(Buffer.from(zipSync({ "a.txt": strToU8("x") }))), /project\.json/);
});

test("scratch: імпорт з JSON", () => {
  const q = normalizeQuestion({ text: "Гра «Лабіринт»", requirements: ["keys", { check: "sprites", min: 2 }, { check: "opcode", value: "sensing_touchingcolor" }] });
  assert.equal(q.type, "scratch");
  assert.deepEqual(q.requirements[1], { check: "sprites", min: 2, value: "" });
  assert.throws(() => normalizeQuestion({ text: "x", requirements: ["fly"] }), /невідома вимога/);
  assert.throws(() => normalizeQuestion({ text: "x", requirements: ["loop"], starterFile: "https://evil.example/x.sb3" }), /starterFile/);
});
