const express = require('express');
const Progress = require('./models/Progress');
const { LEVELS, COURSES, byId, publicLevel } = require('./levels');
const { requireUser, requireTeacher } = require('./auth');
const core = require('../public/core');

const router = express.Router();
router.use(express.json({ limit: '16kb' }));
router.use(requireUser);

const progressView = (p) => ({
  attempts: p.attempts,
  solved: p.solved,
  stars: p.stars,
  solvedAt: p.solvedAt,
  lastFragments: p.lastFragments,
});

// Хто я, рівні (учителю — з розв'язками) і мій прогрес
router.get('/state', async (req, res) => {
  try {
    const teacher = req.user.role === 'admin';
    const mine = await Progress.find({ userId: req.user.id });
    return res.json({
      user: req.user,
      siteUrl: process.env.GEO_SITE_URL || '/',
      courses: COURSES,
      levels: LEVELS.map((l) => publicLevel(l, { withSolution: teacher })),
      progress: Object.fromEntries(mine.map((p) => [p.levelId, progressView(p)])),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося завантажити майстерню' });
  }
});

// Спроба: фрагменти й результат перевірки (Python виконується в браузері учня).
router.post('/levels/:id/attempt', async (req, res) => {
  try {
    const level = byId.get(req.params.id);
    if (!level) return res.status(404).json({ error: 'Рівень не знайдено' });
    const fragments = Array.isArray(req.body?.fragments) ? req.body.fragments.map((f) => String(f ?? '').slice(0, core.MAX_FRAGMENT)) : [];
    if (core.fragmentError(level, fragments) === 'Заповніть усі пропуски.') {
      return res.status(400).json({ error: 'Заповніть усі пропуски.' });
    }
    const ok = req.body?.ok === true;
    const now = new Date();
    const p = (await Progress.findOne({ userId: req.user.id, levelId: level.id }))
      || new Progress({ userId: req.user.id, levelId: level.id });
    Object.assign(p, { name: req.user.name, grade: req.user.grade, classLetter: req.user.classLetter, lastFragments: fragments, lastAt: now });
    p.attempts += 1;
    let first = false;
    if (ok && !p.solved) {
      first = true;
      p.solved = true;
      p.solvedAttempts = p.attempts;
      p.stars = core.starsFor(p.attempts);
      p.solvedAt = now;
    }
    await p.save();
    return res.json({ progress: progressView(p), firstSolve: first });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося зберегти спробу' });
  }
});

// Учителю: прогрес учнів по рівнях (з фільтром за класом)
router.get('/teacher/progress', requireTeacher, async (req, res) => {
  try {
    const filter = {};
    if (req.query.grade) filter.grade = Number(req.query.grade);
    if (req.query.classLetter) filter.classLetter = String(req.query.classLetter);
    const rows = await Progress.find(filter).sort({ grade: 1, classLetter: 1, name: 1 }).collation({ locale: 'uk' }).lean();
    const students = new Map();
    rows.forEach((p) => {
      if (!students.has(p.userId)) {
        students.set(p.userId, { userId: p.userId, name: p.name, grade: p.grade, classLetter: p.classLetter, levels: {}, solved: 0, stars: 0, lastAt: null });
      }
      const s = students.get(p.userId);
      s.levels[p.levelId] = { attempts: p.attempts, solved: p.solved, stars: p.stars, lastFragments: p.lastFragments };
      if (p.solved) s.solved += 1;
      s.stars += p.stars;
      if (!s.lastAt || p.lastAt > s.lastAt) s.lastAt = p.lastAt;
    });
    const classes = await Progress.aggregate([{ $group: { _id: { grade: '$grade', classLetter: '$classLetter' } } }, { $sort: { '_id.grade': 1, '_id.classLetter': 1 } }]);
    return res.json({
      courses: COURSES,
      levels: LEVELS.map((l) => ({ id: l.id, title: l.title, lang: l.lang })),
      students: [...students.values()],
      classes: classes.map((c) => c._id).filter((c) => c.grade != null),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося завантажити прогрес' });
  }
});

module.exports = router;
