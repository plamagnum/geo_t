import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../src/app.js";
import { ensureAdmin, migrate } from "../src/seed.js";
import { School } from "../src/models/index.js";
import { ensureUploadDirs } from "../src/services/uploads.js";

export async function setup() {
  const uri = process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27017/geo_quiz_test";
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await ensureUploadDirs();
  await ensureAdmin();
  await migrate();
  return createApp();
}

export async function teardown() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

export async function agentFor(app, login, password) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ login, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.text}`);
  return agent;
}

export async function defaultSchool() {
  return School.findOne().sort({ createdAt: 1 });
}

export async function registerStudent(app, login, grade, { code, classLetter = "" } = {}) {
  const agent = request.agent(app);
  const schoolCode = code || (await defaultSchool()).code;
  const res = await agent.post("/api/auth/register").send({ name: `Учень ${login}`, login, password: "secret12", grade, classLetter, code: schoolCode });
  if (res.status !== 201) throw new Error(`register failed: ${res.text}`);
  return { agent, user: res.body.user };
}

// Найменший коректний PNG (1×1).
export const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
