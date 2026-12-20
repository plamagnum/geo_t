const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const GroupBattle = require('../models/GroupBattle');
const { requireAuth } = require('../middleware/auth');
const { logEvent } = require('../services/events');
const { busyReason } = require('../services/busy');
const { ZONES, BLOCK_PAIRS } = require('../services/combatEngine');
const { loadoutOf, normTactics, techniqueError, effectsView } = require('../services/techniques');
const V = require('../services/vitals');
const G = require('../services/group');

const router = express.Router();
router.use(requireAuth);

const LOG_LIMIT = 80;

function format(battle, userId) {
  if (!battle) return null;
  const me = G.findParticipant(battle, userId);
  const deadline = battle.turnDeadline ? new Date(battle.turnDeadline).getTime() : null;
  const info = G.MODES[battle.mode];
  return {
    id: battle._id,
    mode: battle.mode,
    modeLabel: info.label,
    size: battle.size,
    perTeam: info.perTeam || null,
    teamNames: G.isFfa(battle) ? null : G.TEAM_NAMES,
    fists: battle.fists,
    status: battle.status,
    round: battle.round,
    secondsLeft: battle.status === 'active' && deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : null,
    isCreator: String(battle.creatorId) === String(userId),
    canStart: battle.status === 'waiting' && G.canStart(battle),
    winnerTeam: battle.winnerTeam,
    isDraw: battle.isDraw,
    participants: battle.participants.map((p) => ({
      userId: p.userId,
      username: p.username,
      level: p.level,
      team: p.team,
      hp: p.hp,
      maxHp: p.maxHp,
      alive: p.alive,
      fled: p.fled,
      result: p.result,
      reward: p.reward,
      moved: Boolean(p.pending && p.pending.attackZone),
      tactics: normTactics(p.tactics),
      effects: effectsView(p.effects),
      isMe: String(p.userId) === String(userId),
    })),
    me: me
      ? {
          team: me.team,
          alive: me.alive,
          result: me.result,
          reward: me.reward,
          techniques: me.techniques || [],
          tactics: normTactics(me.tactics),
          effects: effectsView(me.effects),
          moved: Boolean(me.pending && me.pending.attackZone),
          pendingTechnique: me.pending?.technique || null,
        }
      : null,
    log: battle.log.slice(-LOG_LIMIT),
  };
}

// Зберегти бій із перевіркою версії; при одночасній зміні — перечитати й повторити.
async function mutate(id, fn, attempts = 4) {
  for (let i = 0; i < attempts; i += 1) {
    const battle = await GroupBattle.findById(id);
    if (!battle) return { battle: null };
    const out = await fn(battle);
    if (out && out.error) return out;
    if (out && out.skip) return { battle };
    try {
      await battle.save();
      return { battle, ...out };
    } catch (err) {
      if (!(err instanceof mongoose.Error.VersionError)) throw err;
    }
  }
  return { error: 'Бій щойно змінився, спробуйте ще раз', status: 409 };
}

async function loadUser(id) {
  const user = await User.findById(id);
  if (user) await user.populateGear();
  return user;
}

// Записати гравцеві підсумок бою (перемога, поразка з травмою, нічия) — один раз.
async function settle(req, battle, participants) {
  const label = `${G.MODES[battle.mode].label}${battle.fists ? ', кулачний' : ''}`;
  const severity = G.injuryFor(battle);
  await Promise.all(participants.map(async (p) => {
    const user = await loadUser(p.userId);
    if (!user) return;
    if (p.result === 'won') {
      user.setHp(p.hp);
      user.wins += 1;
      user.gold += p.reward.gold;
      user.addXp(p.reward.xp);
    } else if (p.result === 'draw') {
      user.setHp(p.hp);
    } else {
      user.applyDefeat({ hp: p.hp, severity });
    }
    await user.save();
    const actor = String(p.userId) === String(req.user._id);
    logEvent(actor ? req : null, user, 'group', {
      result: p.result,
      gold: p.result === 'won' ? p.reward.gold : 0,
      xp: p.result === 'won' ? p.reward.xp : 0,
      details: label,
    });
  }));
}

// Позначити підсумок учасникам (у пам'яті). Повертає тих, кому треба записати результат.
function markResults(battle, fallen, outcome) {
  const toSettle = [];
  const ffa = G.isFfa(battle);
  // У «всі проти всіх» той, хто впав, програв одразу; у командних — чекає кінця бою з командою.
  fallen.forEach((p) => {
    if (p.settled) return;
    if (p.fled) p.result = 'fled';
    else if (ffa && !(outcome.finished && outcome.isDraw)) p.result = 'lost';
    else return;
    p.settled = true;
    toSettle.push(p);
  });
  if (outcome.finished) {
    battle.status = 'finished';
    battle.turnDeadline = null;
    battle.winnerTeam = outcome.winnerTeam;
    battle.isDraw = outcome.isDraw;
    battle.participants.forEach((p) => {
      if (p.settled) return;
      if (outcome.isDraw) p.result = 'draw';
      else if (p.team === outcome.winnerTeam) {
        p.result = 'won';
        p.reward = G.rewardFor(battle, p);
      } else p.result = 'lost';
      p.settled = true;
      toSettle.push(p);
    });
    const winners = battle.participants.filter((p) => p.result === 'won').map((p) => p.username);
    const severity = G.injuryFor(battle) === 'heavy' ? 'важку' : 'легку';
    battle.log.push({
      round: battle.round,
      type: 'system',
      text: outcome.isDraw
        ? 'Нічия! Усі бійці впали.'
        : `Перемога: ${winners.join(', ')}${G.teamLabel(battle, outcome.winnerTeam) ? ` (${G.teamLabel(battle, outcome.winnerTeam)})` : ''}! Переможені отримали ${severity} травму на ${V.INJURY_MINUTES} хв.`,
    });
  }
  return toSettle;
}

// Розрахувати всі раунди, що вже настали (усі походили або минув час, навіть кілька разів поспіль).
async function tick(req, id) {
  let toSettle = [];
  const out = await mutate(id, (battle) => {
    toSettle = [];
    let guard = 0;
    while (G.readyToResolve(battle) && guard < 10) {
      guard += 1;
      const timedOut = battle.participants.some((p) => p.alive && !(p.pending && p.pending.attackZone));
      const { fallen, outcome } = G.resolveGroupRound(battle);
      toSettle.push(...markResults(battle, fallen, outcome));
      if (outcome.finished) break;
      // Після тайм-ауту наступний відлік — від попереднього дедлайну: покинутий бій швидко
      // «доходить» сам (бездіяльні вибувають через MAX_IDLE раундів).
      const base = timedOut && battle.turnDeadline ? new Date(battle.turnDeadline).getTime() : Date.now();
      battle.round += 1;
      battle.turnDeadline = new Date(base + G.TURN_SECONDS * 1000);
    }
    return guard ? {} : { skip: true };
  });
  if (out.battle && toSettle.length) await settle(req, out.battle, toSettle);
  return out;
}

// Почати бій: знімки характеристик і HP усіх учасників.
async function begin(battle) {
  const users = await Promise.all(battle.participants.map((p) => loadUser(p.userId)));
  battle.participants.forEach((p, i) => {
    const user = users[i];
    if (!user) {
      p.alive = false;
      p.fled = true;
      return;
    }
    user.applyRegen();
    G.snapshotParticipant(p, user, { fists: battle.fists }, loadoutOf(user));
  });
  battle.status = 'active';
  battle.round = 1;
  battle.turnDeadline = new Date(Date.now() + G.TURN_SECONDS * 1000);
  const lineup = G.isFfa(battle)
    ? battle.participants.map((p) => `${p.username} [${p.level}]`).join(', ')
    : G.TEAM_NAMES.map((name, t) => `${name}: ${battle.participants.filter((p) => p.team === t).map((p) => `${p.username} [${p.level}]`).join(', ')}`).join(' — ');
  battle.log.push({
    round: 0,
    type: 'system',
    text: `${battle.fists ? 'Кулачний бій' : 'Бій'} ${G.MODES[battle.mode].label} розпочато! ${lineup}. На хід — ${G.TURN_SECONDS} с.`,
  });
}

// Стан: свій бій (з розрахунком раундів, що настали), відкриті заявки, історія
router.get('/state', async (req, res) => {
  try {
    const uid = req.user._id;
    await GroupBattle.updateMany(
      { status: 'waiting', updatedAt: { $lt: new Date(Date.now() - G.WAITING_MINUTES * 60000) } },
      { $set: { status: 'cancelled' } }
    );
    let my = await GroupBattle.findOne({
      status: { $in: ['waiting', 'active'] },
      participants: { $elemMatch: { userId: uid, settled: false } },
    });
    if (my && my.status === 'active' && G.readyToResolve(my)) {
      const out = await tick(req, my._id);
      if (out.battle) my = out.battle;
    }
    // Бій, з яким гравець уже розрахувався (скінчився або вибув у «всі проти всіх»): показати підсумок / доглянути.
    let recent = null;
    if (!my || my.status !== 'active') {
      recent = await GroupBattle.findOne({
        status: { $in: ['active', 'finished'] },
        participants: { $elemMatch: { userId: uid, settled: true } },
        updatedAt: { $gt: new Date(Date.now() - 10 * 60000) },
      }).sort({ updatedAt: -1 });
      if (recent && recent.status === 'active' && G.readyToResolve(recent)) {
        const out = await tick(req, recent._id);
        if (out.battle) recent = out.battle;
      }
    }
    const [open, history] = await Promise.all([
      GroupBattle.find({ status: 'waiting' }).sort({ createdAt: -1 }).limit(20),
      GroupBattle.find({ status: 'finished', 'participants.userId': uid }).sort({ updatedAt: -1 }).limit(6),
    ]);
    const fresh = await loadUser(uid);
    return res.json({
      user: (fresh || req.user).toSafeJSON(),
      modes: G.MODES,
      turnSeconds: G.TURN_SECONDS,
      myBattle: format(my, uid),
      recent: format(recent, uid),
      open: open.map((b) => ({
        ...format(b, uid),
        log: [],
        blockedReason: V.levelGapError([...b.participants, req.user]),
      })),
      history: history.map((b) => {
        const f = format(b, uid);
        return { id: f.id, modeLabel: f.modeLabel, fists: f.fists, round: f.round, me: f.me, participants: f.participants, updatedAt: b.updatedAt };
      }),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося завантажити групові бої', details: err.message });
  }
});

// Створити заявку на груповий бій
router.post('/create', async (req, res) => {
  try {
    const { mode } = req.body || {};
    if (!G.MODES[mode]) return res.status(400).json({ error: 'Оберіть режим: 2×2, 3×3 або всі проти всіх' });
    const busy = await busyReason(req.user._id);
    if (busy) return res.status(400).json({ error: busy });
    if (req.user.hp <= 0) return res.status(400).json({ error: 'Здоров\'я на нулі. Зачекайте, поки HP відновиться.' });
    const fists = Boolean(req.body.fists);
    const battle = await GroupBattle.create({
      mode,
      size: G.sizeFor(mode, req.body.size),
      fists,
      creatorId: req.user._id,
      participants: [{ userId: req.user._id, username: req.user.username, level: req.user.level, role: req.user.role, team: 0 }],
      log: [{ round: 0, type: 'system', text: `${req.user.username} [Рів. ${req.user.level}] збирає ${fists ? 'кулачний ' : ''}бій ${G.MODES[mode].label}.` }],
    });
    return res.status(201).json({ battle: format(battle, req.user._id) });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося створити груповий бій', details: err.message });
  }
});

// Приєднатися до заявки (у командних режимах — до обраної команди)
router.post('/:id/join', async (req, res) => {
  try {
    const user = req.user;
    const busy = await busyReason(user._id);
    if (busy) return res.status(400).json({ error: busy });
    if (user.hp <= 0) return res.status(400).json({ error: 'Здоров\'я на нулі. Зачекайте, поки HP відновиться.' });
    const out = await mutate(req.params.id, async (battle) => {
      if (battle.status !== 'waiting') return { error: 'Набір у цей бій уже закрито', status: 404 };
      if (G.findParticipant(battle, user._id)) return { error: 'Ви вже в цьому бою' };
      if (battle.participants.length >= battle.size) return { error: 'Усі місця зайняті' };
      const gap = V.levelGapError([...battle.participants, user]);
      if (gap) return { error: gap };
      const team = G.teamForJoin(battle, req.body?.team);
      if (team == null) return { error: 'У цій команді вже немає місць' };
      battle.participants.push({ userId: user._id, username: user.username, level: user.level, role: user.role, team });
      battle.log.push({
        round: 0,
        type: 'system',
        text: `${user.username} [Рів. ${user.level}] приєднався${G.teamLabel(battle, team) ? ` до команди «${G.teamLabel(battle, team)}»` : ''}.`,
      });
      if (battle.participants.length >= battle.size) await begin(battle);
      return {};
    });
    if (out.error) return res.status(out.status || 400).json({ error: out.error });
    if (!out.battle) return res.status(404).json({ error: 'Бій не знайдено' });
    return res.json({ battle: format(out.battle, user._id) });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося приєднатися', details: err.message });
  }
});

// Вийти із заявки (до початку бою). Якщо вийшли всі — заявка скасована.
router.post('/:id/leave', async (req, res) => {
  try {
    const uid = req.user._id;
    const out = await mutate(req.params.id, (battle) => {
      if (battle.status !== 'waiting') return { error: 'Бій уже почався — можна лише здатися', status: 400 };
      if (!G.findParticipant(battle, uid)) return { error: 'Вас немає в цьому бою', status: 404 };
      battle.participants = battle.participants.filter((p) => String(p.userId) !== String(uid));
      if (!battle.participants.length) battle.status = 'cancelled';
      else if (String(battle.creatorId) === String(uid)) battle.creatorId = battle.participants[0].userId;
      battle.log.push({ round: 0, type: 'system', text: `${req.user.username} вийшов із заявки.` });
      return {};
    });
    if (out.error) return res.status(out.status || 400).json({ error: out.error });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося вийти із заявки' });
  }
});

// Почати «всі проти всіх», не чекаючи всіх місць (від 3 бійців) — лише той, хто збирає бій
router.post('/:id/start', async (req, res) => {
  try {
    const uid = req.user._id;
    const out = await mutate(req.params.id, async (battle) => {
      if (battle.status !== 'waiting') return { error: 'Бій уже почався або скасований' };
      if (String(battle.creatorId) !== String(uid)) return { error: 'Почати бій може лише той, хто його збирав', status: 403 };
      if (!G.canStart(battle)) {
        return { error: G.isFfa(battle) ? `Потрібно щонайменше ${G.MODES.ffa.min} бійці` : 'Команди ще не зібрані' };
      }
      battle.size = battle.participants.length;
      await begin(battle);
      return {};
    });
    if (out.error) return res.status(out.status || 400).json({ error: out.error });
    if (!out.battle) return res.status(404).json({ error: 'Бій не знайдено' });
    return res.json({ battle: format(out.battle, uid) });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося почати бій', details: err.message });
  }
});

// Хід: кого бити, куди, що блокувати, прийом
router.post('/:id/turn', async (req, res) => {
  try {
    const uid = req.user._id;
    const { attackZone, blockPair, targetId } = req.body || {};
    const technique = req.body?.technique || null;
    if (!ZONES.includes(attackZone)) return res.status(400).json({ error: 'Оберіть коректну зону удару' });
    if (!BLOCK_PAIRS[blockPair]) return res.status(400).json({ error: 'Оберіть коректну пару зон блоку' });
    if (!mongoose.isValidObjectId(targetId)) return res.status(400).json({ error: 'Оберіть суперника' });

    const battle = await GroupBattle.findOne({ _id: req.params.id, status: 'active' });
    if (!battle) return res.status(404).json({ error: 'Активний бій не знайдено' });
    const me = G.findParticipant(battle, uid);
    if (!me || !me.alive) return res.status(400).json({ error: 'Ви вже вибули з цього бою' });
    if (me.pending && me.pending.attackZone) return res.status(400).json({ error: 'Ви вже походили. Чекайте на інших.' });
    if (!G.enemiesOf(battle, me).some((e) => String(e.userId) === String(targetId))) {
      return res.status(400).json({ error: 'Цей боєць — не ваш суперник або вже вибув' });
    }
    const techError = techniqueError(technique, me.techniques || [], me.tactics);
    if (techError) return res.status(400).json({ error: techError });

    // Хід записуємо атомарно (інші гравці ходять одночасно); версія росте, щоб розрахунок раунду не загубив хід.
    const upd = await GroupBattle.updateOne(
      { _id: battle._id, status: 'active', round: battle.round, participants: { $elemMatch: { userId: uid, alive: true, pending: null } } },
      {
        $set: { 'participants.$.pending': { targetId, attackZone, blockPair, technique }, 'participants.$.idleRounds': 0 },
        $inc: { __v: 1 },
      }
    );
    if (!upd.modifiedCount) return res.status(409).json({ error: 'Раунд щойно змінився — оновіть і походіть ще раз' });

    const out = await tick(req, battle._id);
    const current = out.battle || (await GroupBattle.findById(battle._id));
    return res.json({ battle: format(current, uid) });
  } catch (err) {
    return res.status(500).json({ error: 'Помилка ходу', details: err.message });
  }
});

// Здатися: поразка й травма одразу, бій триває без вас
router.post('/:id/flee', async (req, res) => {
  try {
    const uid = req.user._id;
    let toSettle = [];
    const out = await mutate(req.params.id, (battle) => {
      toSettle = [];
      if (battle.status !== 'active') return { error: 'Активний бій не знайдено', status: 404 };
      const me = G.findParticipant(battle, uid);
      if (!me || !me.alive) return { error: 'Ви вже вибули з цього бою' };
      me.alive = false;
      me.fled = true;
      me.pending = null;
      battle.log.push({ round: battle.round, type: 'system', text: `${me.username} здався й покинув бій.` });
      toSettle = markResults(battle, [me], G.outcomeOf(battle));
      return {};
    });
    if (out.error) return res.status(out.status || 400).json({ error: out.error });
    if (!out.battle) return res.status(404).json({ error: 'Бій не знайдено' });
    if (toSettle.length) await settle(req, out.battle, toSettle);
    // Можливо, тепер усі живі вже походили.
    const after = await tick(req, out.battle._id);
    const fresh = await loadUser(uid);
    return res.json({ battle: format(after.battle || out.battle, uid), user: fresh.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося здатися', details: err.message });
  }
});

module.exports = router;
