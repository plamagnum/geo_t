const express = require('express');
const StudyReward = require('../models/StudyReward');
const QuizReward = require('../models/QuizReward');
const { requireAuth } = require('../middleware/auth');
const { ssoEnabled, fetchProgress, fetchQuiz, answerQuiz, rewardFor, MIN_MARK } = require('../services/geo');
const { logEvent } = require('../services/events');

// «Навчання»: нагороди в арені за оцінки на сайті уроків.
const router = express.Router();
router.use(requireAuth);

async function loadStudy(user) {
  const progress = await fetchProgress(user.geoUserId);
  const claimed = new Map((await StudyReward.find({ geoUser: user.geoUserId }).lean()).map((r) => [r.assignment, r]));
  const items = progress.results.map((r) => {
    const reward = rewardFor(r.mark, r.scale);
    const got = claimed.get(String(r.assignment));
    const pending = {
      gold: Math.max(0, reward.gold - (got?.gold || 0)),
      xp: Math.max(0, reward.xp - (got?.xp || 0)),
    };
    return { ...r, reward, claimed: got ? { mark: got.mark, gold: got.gold, xp: got.xp } : null, pending };
  });
  const total = items.reduce((t, i) => ({ gold: t.gold + i.pending.gold, xp: t.xp + i.pending.xp }), { gold: 0, xp: 0 });
  return { active: progress.user.active, items, total };
}

function checkLinked(req, res) {
  if (!ssoEnabled() || !req.user.geoUserId) {
    res.status(400).json({ error: 'Персонаж не пов\'язаний із сайтом уроків' });
    return false;
  }
  return true;
}

router.get('/', async (req, res) => {
  if (!checkLinked(req, res)) return;
  try {
    const { items, total } = await loadStudy(req.user);
    res.json({ minMark: MIN_MARK, items, total });
  } catch (err) {
    res.status(502).json({ error: 'Не вдалося отримати оцінки з сайту уроків', details: err.message });
  }
});

// Забрати все, що ще не нараховано. Кожне завдання оновлюється атомарно з умовою
// «нова оцінка вища за ту, за яку вже платили», тож повторний чи паралельний запит нічого не подвоїть.
router.post('/claim', async (req, res) => {
  if (!checkLinked(req, res)) return;
  let study;
  try {
    study = await loadStudy(req.user);
  } catch (err) {
    return res.status(502).json({ error: 'Не вдалося отримати оцінки з сайту уроків', details: err.message });
  }
  if (!study.active) return res.status(403).json({ error: 'Обліковий запис на сайті уроків вимкнено' });
  try {
    let gold = 0;
    let xp = 0;
    let count = 0;
    for (const item of study.items) {
      if (!item.pending.gold && !item.pending.xp) continue;
      let before;
      try {
        before = await StudyReward.findOneAndUpdate(
          { geoUser: req.user.geoUserId, assignment: String(item.assignment), mark: { $lt: item.mark } },
          { $set: { title: item.title, mark: item.mark, gold: item.reward.gold, xp: item.reward.xp } },
          { upsert: true, new: false }
        );
      } catch (err) {
        if (err.code === 11000) continue; // уже нараховано за таку саму чи вищу оцінку
        throw err;
      }
      const addGold = Math.max(0, item.reward.gold - (before?.gold || 0));
      const addXp = Math.max(0, item.reward.xp - (before?.xp || 0));
      gold += addGold;
      xp += addXp;
      count += 1;
      logEvent(req, req.user, 'study', { gold: addGold, xp: addXp, details: `${item.title} — оцінка ${item.mark}` });
    }
    let leveledUp = false;
    if (gold || xp) {
      req.user.gold += gold;
      leveledUp = req.user.addXp(xp);
      await req.user.save();
    }
    return res.json({ gold, xp, count, leveledUp, user: req.user.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося нарахувати нагороду', details: err.message });
  }
});

// ==================== Запитання за золото ====================
// Запитання й перевірка — на сайті уроків; тут лише нараховується золото, один раз за запитання.
const OBJECT_ID = /^[a-f\d]{24}$/i;

function geoError(res, err, fallback) {
  if (err.status === 403 || err.status === 404) return res.status(err.status).json({ error: err.message });
  return res.status(502).json({ error: fallback, details: err.message });
}

router.get('/quiz', async (req, res) => {
  if (!checkLinked(req, res)) return;
  const skip = OBJECT_ID.test(String(req.query.skip || '')) ? String(req.query.skip) : '';
  try {
    res.json(await fetchQuiz(req.user.geoUserId, skip));
  } catch (err) {
    geoError(res, err, 'Не вдалося отримати запитання з сайту уроків');
  }
});

router.post('/quiz/:id', async (req, res) => {
  if (!checkLinked(req, res)) return;
  if (!OBJECT_ID.test(req.params.id)) return res.status(404).json({ error: 'Запитання не знайдено' });
  const answer = req.body?.answer;
  if (!(typeof answer === 'string' || Array.isArray(answer))) return res.status(400).json({ error: 'Немає відповіді' });
  let result;
  try {
    result = await answerQuiz(req.user.geoUserId, req.params.id, typeof answer === 'string' ? answer.slice(0, 500) : answer.slice(0, 20));
  } catch (err) {
    return geoError(res, err, 'Не вдалося перевірити відповідь на сайті уроків');
  }
  let gold = 0;
  if ((result.status === 'correct' || result.status === 'solved') && result.gold > 0) {
    try {
      await QuizReward.create({ geoUser: req.user.geoUserId, question: req.params.id, gold: result.gold });
      gold = result.gold;
      logEvent(req, req.user, 'quiz', { gold, details: result.text || '' });
    } catch (err) {
      if (err.code !== 11000) return res.status(500).json({ error: 'Не вдалося нарахувати золото', details: err.message });
    }
  }
  let user = req.user;
  if (gold) user = await req.user.constructor.findByIdAndUpdate(req.user._id, { $inc: { gold } }, { new: true });
  return res.json({ status: result.status, gold, retryAt: result.retryAt, explanation: result.explanation || '', user: user.toSafeJSON() });
});

module.exports = router;
