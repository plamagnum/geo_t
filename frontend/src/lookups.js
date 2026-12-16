// Довідники (предмети, теми, учні, школи) з простим кешем.
import { ref, reactive, watch } from "vue";
import { api } from "./api.js";

export const GRADES = [5, 6, 7, 8, 9, 10, 11];

// Предмети зберігаються на сервері (адмінка → «Предмети»). До завантаження — стандартні.
// SUBJECTS: ключ → назва, SUBJECT_SHORT: ключ → коротка назва для значків.
export const subjectList = ref([
  { key: "geography", title: "Географія", short: "геогр.", color: "#22593a", features: ["maps"] },
  { key: "informatics", title: "Інформатика", short: "інформ.", color: "#2c3f8f", features: ["code"] },
  { key: "health", title: "Основи здоров'я", short: "здоров.", color: "#9a3412", features: [] }
]);
export const SUBJECTS = reactive({});
export const SUBJECT_SHORT = reactive({});
function applySubjects(list) {
  subjectList.value = list;
  for (const map of [SUBJECTS, SUBJECT_SHORT]) for (const key of Object.keys(map)) delete map[key];
  for (const s of list) {
    SUBJECTS[s.key] = s.title;
    SUBJECT_SHORT[s.key] = s.short || s.title;
  }
}
applySubjects(subjectList.value);

export async function loadSubjects() {
  applySubjects((await api.get("/api/subjects")).subjects);
  if (subject.value && !SUBJECTS[subject.value]) subject.value = "";
  return subjectList.value;
}

const subjectInfo = (key) => subjectList.value.find((s) => s.key === key);
// Можливості предмета: "maps" — контурні карти, "code" — програмування (Python, Scratch).
export const hasFeature = (key, feature) => Boolean(subjectInfo(key)?.features?.includes(feature));
export const subjectWith = (feature) => subjectList.value.find((s) => s.features?.includes(feature))?.key || "";
// Колір значка предмета: текст — колір предмета, тло — той самий колір, світліший.
export function subjectStyle(key) {
  const color = subjectInfo(key)?.color || "#475569";
  return { color, background: `${color}1f` };
}

// Поточний предмет в адмінці («» — усі). Списки фільтруються за ним, нові матеріали створюються для нього.
export const subject = ref(localStorage.getItem("adminSubject") || "");
watch(subject, (v) => localStorage.setItem("adminSubject", v));
export const defaultSubject = () => subject.value || subjectList.value[0]?.key || "geography";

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

// Підсумкова оцінка за кілька спроб (як у backend/src/services/finalMarks.js).
export const FINAL_MARKS = { average: "середня з усіх спроб", best: "найкраща спроба", last: "остання спроба" };
export const FINAL_MARK_SHORT = { average: "середня", best: "найкраща", last: "остання" };
