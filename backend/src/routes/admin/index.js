import { Router } from "express";
import { ah } from "../../middleware/errors.js";
import { imageUpload } from "../../services/uploads.js";
import { User, Question, Test, MapWork, Assignment, Submission, Topic, School } from "../../models/index.js";
import topics from "./topics.js";
import questions from "./questions.js";
import tests from "./tests.js";
import mapworks from "./mapworks.js";
import assignments from "./assignments.js";
import students from "./students.js";
import vault from "./vault.js";
import submissions from "./submissions.js";
import parser from "./parser.js";
import schools from "./schools.js";
import scratch from "./scratch.js";
import subjects from "./subjects.js";
import arenaQuestions from "./arenaQuestions.js";
import activity from "./activity.js";
import snippets from "./snippets.js";
import geoquiz from "./geoquiz.js";

const router = Router();

router.use("/topics", topics);
router.use("/questions", questions);
router.use("/tests", tests);
router.use("/mapworks", mapworks);
router.use("/assignments", assignments);
router.use("/students", students);
router.use("/vault", vault);
router.use("/submissions", submissions);
router.use("/parser", parser);
router.use("/schools", schools);
router.use("/scratch", scratch);
router.use("/subjects", subjects);
router.use("/arena-questions", arenaQuestions);
router.use("/activity", activity);
router.use("/snippets", snippets);
router.use("/geoquiz", geoquiz);

router.post("/uploads", imageUpload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Файл не отримано" });
  res.status(201).json({ url: `/uploads/images/${req.file.filename}` });
});

router.get("/stats", ah(async (req, res) => {
  const [schools, students, byGrade, questions, tests, mapWorks, assignments, toCheck, topics, recent] = await Promise.all([
    School.countDocuments(),
    User.countDocuments({ role: "student" }),
    User.aggregate([{ $match: { role: "student" } }, { $group: { _id: "$grade", n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    Question.countDocuments(),
    Test.countDocuments(),
    MapWork.countDocuments(),
    Assignment.countDocuments({ active: true }),
    Submission.countDocuments({ status: "submitted" }),
    Topic.countDocuments(),
    Submission.find({ status: { $ne: "in_progress" } }).sort({ submittedAt: -1 }).limit(8)
      .populate("student", "name grade")
      .populate({ path: "assignment", select: "title test mapWork", populate: [{ path: "test", select: "title" }, { path: "mapWork", select: "title" }] })
      .lean()
  ]);
  res.json({
    schools,
    students,
    byGrade: Object.fromEntries(byGrade.map((g) => [g._id, g.n])),
    questions,
    tests,
    mapWorks,
    assignments,
    toCheck,
    topics,
    recent: recent.map((s) => ({
      id: s._id,
      kind: s.kind,
      status: s.status,
      mark: s.mark,
      submittedAt: s.submittedAt,
      subject: s.subject,
      student: s.student?.name,
      grade: s.grade,
      title: s.assignment?.title || s.assignment?.test?.title || s.assignment?.mapWork?.title
    }))
  });
}));

export default router;
