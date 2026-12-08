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
