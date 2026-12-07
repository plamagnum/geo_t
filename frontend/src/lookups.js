// Довідники для адмінки (теми, учні, школи) з простим кешем.
import { ref, watch } from "vue";
import { api } from "./api.js";

export const GRADES = [5, 6, 7, 8, 9, 10, 11];
export const SUBJECTS = { geography: "Географія", informatics: "Інформатика" };
export const SUBJECT_SHORT = { geography: "геогр.", informatics: "інформ." };

// Поточний предмет в адмінці («» — усі). Списки фільтруються за ним, нові матеріали створюються для нього.
export const subject = ref(localStorage.getItem("adminSubject") || "");
watch(subject, (v) => localStorage.setItem("adminSubject", v));
export const defaultSubject = () => subject.value || "geography";

export const topics = ref([]);
export const students = ref([]);
export const schools = ref([]);
let topicsAt = 0;
let studentsAt = 0;
let schoolsAt = 0;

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

export async function loadSchools(force = false) {
  if (!force && Date.now() - schoolsAt < 30000 && schools.value.length) return schools.value;
  schools.value = (await api.get("/api/admin/schools")).schools;
  schoolsAt = Date.now();
  return schools.value;
}

export const topicsFor = (subj) => topics.value.filter((t) => !subj || (t.subject || "geography") === subj);
export const topicTitle = (t) => (t ? `${t.title}${t.grade ? ` (${t.grade} кл.)` : ""}` : "—");
export const classLabel = (grade, letter) => (grade ? `${grade}${letter ? `-${letter}` : ""}` : "—");
export const schoolName = (id) => schools.value.find((s) => s._id === String(id))?.name || "";
