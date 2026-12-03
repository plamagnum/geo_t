// Довідники для адмінки (теми, учні) з простим кешем.
import { ref } from "vue";
import { api } from "./api.js";

export const GRADES = [6, 7, 8, 9];
export const topics = ref([]);
export const students = ref([]);
let topicsAt = 0;
let studentsAt = 0;

export async function loadTopics(force = false) {
  if (!force && Date.now() - topicsAt < 30000 && topics.value.length) return topics.value;
  topics.value = (await api.get("/api/admin/topics")).topics;
  topicsAt = Date.now();
  return topics.value;
}

export async function loadStudents(force = false) {
  if (!force && Date.now() - studentsAt < 30000 && students.value.length) return students.value;
  students.value = (await api.get("/api/admin/submissions/meta/students")).students;
  studentsAt = Date.now();
  return students.value;
}

export const topicTitle = (t) => (t ? `${t.title}${t.grade ? ` (${t.grade} кл.)` : ""}` : "—");
