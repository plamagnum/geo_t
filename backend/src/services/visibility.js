// Умова MongoDB: завдання, доступні учневі.
export function assignmentFilterFor(student, now = new Date()) {
  return {
    active: true,
    availableFrom: { $lte: now },
    $or: [
      { "targets.classes": { $elemMatch: { school: student.school, grade: student.grade, letter: { $in: ["", student.classLetter || ""] } } } },
      { "targets.students": student._id }
    ]
  };
}

export const classMatches = (target, student) => String(target.school) === String(student.school)
  && target.grade === student.grade
  && (!target.letter || target.letter === (student.classLetter || ""));

export function isAssignmentVisible(assignment, student, now = new Date()) {
  if (!assignment || !assignment.active || assignment.availableFrom > now) return false;
  return assignment.targets.classes.some((c) => classMatches(c, student)) || assignment.targets.students.some((id) => String(id) === String(student._id));
}

// Дані учня, що зберігаються в роботі на момент її створення.
export const snapshot = (student, assignment) => ({
  student: student._id,
  school: student.school || null,
  grade: student.grade,
  classLetter: student.classLetter || "",
  subject: assignment.subject || "geography"
});

// Умова MongoDB для учнів, яким адресовано завдання (для підрахунку «здали N з M»).
export function audienceFilter(targets) {
  const or = targets.classes.map((c) => ({ school: c.school, grade: c.grade, ...(c.letter ? { classLetter: c.letter } : {}) }));
  if (targets.students.length) or.push({ _id: { $in: targets.students } });
  return or.length ? { role: "student", active: true, $or: or } : null;
}
