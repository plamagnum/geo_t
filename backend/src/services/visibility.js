// Умова MongoDB: завдання, доступні учневі.
export function assignmentFilterFor(student, now = new Date()) {
  return {
    active: true,
    availableFrom: { $lte: now },
    $or: [{ "targets.grades": student.grade }, { "targets.students": student._id }]
  };
}

export function isAssignmentVisible(assignment, student, now = new Date()) {
  if (!assignment || !assignment.active || assignment.availableFrom > now) return false;
  return assignment.targets.grades.includes(student.grade) || assignment.targets.students.some((id) => String(id) === String(student._id));
}
