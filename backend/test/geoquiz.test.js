import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, agentFor, registerStudent, defaultSchool } from "./helpers.js";
import { GeoQuizRun, Submission } from "../src/models/index.js";
import { loadMapRegions } from "../src/services/geoquiz/loader.js";
import { MAPS_CONFIG } from "../src/services/geoquiz/config.js";

let app;
let admin;
let school;
before(async () => {
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
  school = String((await defaultSchool())._id);
});
after(teardown);

const { regions } = loadMapRegions("ukraine");
const idOf = (name) => regions.find((r) => r.name === name).id;
const wrongFor = (name, solved = []) => regions.find((r) => r.name !== name && !solved.includes(r.id)).id;

async function playAll(agent, run, { mistakeFirst = false } = {}) {
  let current = run;
  let first = mistakeFirst;
  while (current.status === "playing") {
    if (first) {
      const wrong = await agent.post(`/api/geoquiz/runs/${current.id}/answer`).send({ region: wrongFor(current.target, current.solved) });
      assert.equal(wrong.body.result, "wrong");
      first = false;
      current = wrong.body.run;
      continue;
    }
    const res = await agent.post(`/api/geoquiz/runs/${current.id}/answer`).send({ region: idOf(current.target) });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.result, "correct");
    current = res.body.run;
  }
  return current;
}

test("вгадай на карті: усі карти завантажуються, назви українською й без повторів", () => {
  for (const id of Object.keys(MAPS_CONFIG)) {
    const { regions } = loadMapRegions(id);
    assert.ok(regions.length >= 5, `${id}: замало об'єктів`);
    const latin = regions.filter((r) => /[A-Za-z]/.test(r.name)).map((r) => r.name);
    assert.deepEqual(latin, [], `${id}: неперекладені назви`);
    const names = regions.map((r) => r.name);
    assert.equal(new Set(names).size, names.length, `${id}: однакові назви`);
  }
  const europe = loadMapRegions("europe").regions.find((r) => r.name === "Україна");
  assert.ok(europe, "Україна є на карті Європи");
  assert.ok(!loadMapRegions("russia").regions.some((r) => /Крим|Севастопол/.test(r.name)), "Криму немає на карті Росії");
});

test("вгадай на карті: каталог, гра, життя, рекорди, налаштування", async () => {
  assert.equal((await request(app).get("/api/geoquiz/catalog")).status, 401);
  const { agent: kid } = await registerStudent(app, "mapper7", 7, { classLetter: "А" });
  const cat = (await kid.get("/api/geoquiz/catalog")).body;
  assert.ok(cat.maps.some((m) => m.id === "ukraine"));
  assert.equal(cat.rules.normal.lives, 5);

  // Геометрія без назв.
  const geo = (await kid.get("/api/geoquiz/maps/ukraine")).body;
  assert.equal(geo.regions.length, regions.length);
  assert.equal(geo.regions[0].name, undefined);
  assert.ok(!JSON.stringify(geo).includes("Київська"));

  // Звичайний рівень: одна помилка, решта правильно.
  const start = await kid.post("/api/geoquiz/runs").send({ mapId: "ukraine", difficulty: "normal" });
  assert.equal(start.status, 201, start.text);
  assert.equal(start.body.run.lives, 5);
  assert.ok(start.body.run.target);
  const done = await playAll(kid, start.body.run, { mistakeFirst: true });
  assert.equal(done.status, "finished");
  assert.equal(done.mistakes, 1);
  assert.equal(done.lives, 4);
  assert.equal(done.firstTry, regions.length - 1);
  assert.equal(done.percent, Math.round((regions.length - 1) / regions.length * 100));
  assert.equal(Object.keys(done.labels).length, regions.length);
  assert.equal(done.missed.length, 1);
  assert.equal((await kid.post(`/api/geoquiz/runs/${done.id}/answer`).send({ region: "r0" })).status, 409);

  // Чужу гру не відкрити.
  const { agent: other } = await registerStudent(app, "mapper8", 8);
  assert.equal((await other.get(`/api/geoquiz/runs/${done.id}`)).status, 404);

  // Рекорди.
  const lb = (await kid.get("/api/geoquiz/leaderboard?mapId=ukraine&difficulty=normal")).body.rows;
  assert.equal(lb.length, 1);
  assert.equal(lb[0].name, "Учень mapper7");
  assert.equal(lb[0].completed, true);
  assert.equal((await kid.get("/api/geoquiz/mine")).body.best[0].best, done.percent);

  // Складний рівень: 3 життя, час на хід перевіряє сервер.
  const hard = (await kid.post("/api/geoquiz/runs").send({ mapId: "ukraine", difficulty: "hard" })).body.run;
  assert.equal(hard.lives, 3);
  assert.equal(hard.showLabels, false);
  assert.equal((await kid.post(`/api/geoquiz/runs/${hard.id}/timeout`)).body.result, "early");
  await GeoQuizRun.updateOne({ _id: hard.id }, { turnStartedAt: new Date(Date.now() - 20_000) });
  const t = (await kid.post(`/api/geoquiz/runs/${hard.id}/timeout`)).body;
  assert.equal(t.result, "timeout");
  assert.equal(t.run.lives, 2);
  // Відповідь після кінця часу — теж час вийшов.
  await GeoQuizRun.updateOne({ _id: hard.id }, { turnStartedAt: new Date(Date.now() - 30_000) });
  const late = (await kid.post(`/api/geoquiz/runs/${hard.id}/answer`).send({ region: idOf(t.run.target) })).body;
  assert.equal(late.result, "timeout");
  assert.equal(late.run.lives, 1);
  const lost = (await kid.post(`/api/geoquiz/runs/${hard.id}/answer`).send({ region: wrongFor(late.run.target) })).body;
  assert.equal(lost.run.status, "failed");
  assert.equal(lost.run.lives, 0);

  // Легкий рівень: пропуск без життів.
  const easy = (await kid.post("/api/geoquiz/runs").send({ mapId: "ukraine", difficulty: "easy" })).body.run;
  assert.equal(easy.lives, null);
  const skipped = (await kid.post(`/api/geoquiz/runs/${easy.id}/skip`)).body.run;
  assert.notEqual(skipped.target, easy.target);
  assert.equal((await kid.post(`/api/geoquiz/runs/${hard.id}/skip`)).status, 409);

  // Учитель вимикає карту й змінює кількість життів.
  const settings = (await admin.get("/api/admin/geoquiz/settings")).body;
  const ukr = settings.maps.find((m) => m.id === "ukraine");
  assert.equal(ukr.games, 2);
  const put = await admin.put("/api/admin/geoquiz/settings").send({
    normalLives: 7, hardLives: 2, hardTurnLimit: 20,
    maps: settings.maps.map((m) => ({ id: m.id, enabled: m.id !== "usa", title: m.id === "ukraine" ? "Області України" : m.title, subtitle: m.subtitle }))
  });
  assert.equal(put.status, 200, put.text);
  const cat2 = (await kid.get("/api/geoquiz/catalog")).body;
  assert.ok(!cat2.maps.some((m) => m.id === "usa"));
  assert.equal(cat2.maps.find((m) => m.id === "ukraine").title, "Області України");
  assert.equal(cat2.rules.normal.lives, 7);
  assert.equal((await kid.post("/api/geoquiz/runs").send({ mapId: "usa" })).status, 403);

  // Список ігор у вчителя.
  const runs = (await admin.get("/api/admin/geoquiz/runs?mapId=ukraine")).body;
  assert.equal(runs.total, 2);
  assert.equal(runs.runs[0].user.login, "mapper7");
  assert.equal((await admin.delete(`/api/admin/geoquiz/runs/${done.id}`)).status, 200);
  assert.equal((await kid.get("/api/geoquiz/leaderboard?mapId=ukraine&difficulty=normal")).body.rows.length, 0);
});

test("вгадай на карті як завдання: оцінка в журналі, спроби", async () => {
  const { agent: kid } = await registerStudent(app, "geohw7", 7, { classLetter: "Б" });
  assert.equal((await admin.post("/api/admin/assignments").send({ kind: "geoquiz", targets: { classes: [{ school, grade: 7 }] } })).status, 400);
  const created = await admin.post("/api/admin/assignments").send({ kind: "geoquiz", geoquiz: { map: "ukraine", difficulty: "easy", attempts: 1 }, targets: { classes: [{ school, grade: 7 }] } });
  assert.equal(created.status, 201, created.text);
  const a = created.body.assignment;
  assert.equal(a.subject, "geography");

  const list = (await kid.get("/api/student/assignments")).body.assignments;
  const item = list.find((x) => x.id === a._id);
  assert.equal(item.kind, "geoquiz");
  assert.equal(item.geoquiz.map, "ukraine");

  const start = await kid.post(`/api/student/assignments/${a._id}/geoquiz`);
  assert.equal(start.status, 200, start.text);
  assert.equal(start.body.assignment.used, 1);
  // Повторний старт — та сама гра.
  assert.equal((await kid.post(`/api/student/assignments/${a._id}/geoquiz`)).body.run.id, start.body.run.id);
  const done = await playAll(kid, start.body.run);
  assert.equal(done.mark, 12);

  const sub = await Submission.findOne({ assignment: a._id });
  assert.deepEqual({ status: sub.status, mark: sub.mark, percent: sub.percent, score: sub.score, maxScore: sub.maxScore }, { status: "checked", mark: 12, percent: 100, score: regions.length, maxScore: regions.length });
  assert.equal((await kid.post(`/api/student/assignments/${a._id}/geoquiz`)).status, 409);

  const detail = (await admin.get(`/api/admin/submissions/${sub._id}`)).body.submission;
  assert.equal(detail.geoquiz.firstTry, regions.length);
  assert.equal(detail.assignment.title, "Україна");
  assert.ok((await kid.get("/api/student/results")).body.results.some((r) => r.kind === "geoquiz" && r.mark === 12));

  // Учень іншого класу не може почати.
  const { agent: other } = await registerStudent(app, "geohw8", 8);
  assert.equal((await other.post(`/api/student/assignments/${a._id}/geoquiz`)).status, 404);

  // Видалення завдання прибирає й ігри.
  await admin.delete(`/api/admin/assignments/${a._id}`);
  assert.equal(await GeoQuizRun.countDocuments({ assignment: a._id }), 0);
});
