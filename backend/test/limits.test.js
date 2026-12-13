import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, registerStudent } from "./helpers.js";

let app;
before(async () => { app = await setup(); });
after(teardown);

test("обмеження входу: лише невдалі спроби, окремо для кожного логіна", async () => {
  await registerStudent(app, "kid1", 7);
  await registerStudent(app, "kid2", 7);
  const login = (who, password) => request(app).post("/api/auth/login").send({ login: who, password });

  // Успішні входи (як цілий клас з однієї IP) не рахуються.
  for (let i = 0; i < 40; i++) assert.equal((await login("kid2", "secret12")).status, 200);

  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await login("kid1", "wrong-pass")).status);
  assert.deepEqual(statuses, [...Array(10).fill(401), 429]);
  // Навіть правильний пароль для цього логіна тимчасово заблоковано…
  assert.equal((await login("kid1", "secret12")).status, 429);
  // …а інші учні з тієї самої адреси входять.
  assert.equal((await login("kid2", "secret12")).status, 200);
});
