const express = require('express');
const User = require('../models/User');
const PvpBattle = require('../models/PvpBattle');
const { requireAuth } = require('../middleware/auth');
const { logEvent } = require('../services/events');
const { busyReason } = require('../services/busy');
const V = require('../services/vitals');
const { ZONES, BLOCK_PAIRS } = require('../services/combatEngine');
const { loadoutOf, normTactics, techniqueError, resolveRound, effectsView } = require('../services/techniques');

const router = express.Router();
router.use(requireAuth);

function formatBattleForUser(battle, userId) {
  if (!battle) return null;
  const uid = userId.toString();
  const isChallenger = battle.challengerId.toString() === uid;
  const myPending = isChallenger
    ? Boolean(battle.pendingMoves?.challenger?.attackZone)
    : Boolean(battle.pendingMoves?.opponent?.attackZone);
  const oppPending = isChallenger
    ? Boolean(battle.pendingMoves?.opponent?.attackZone)
    : Boolean(battle.pendingMoves?.challenger?.attackZone);

  return {
    id: battle._id,
    status: battle.status,
    round: battle.round,
    isChallenger,
    challengerId: battle.challengerId,
    challengerName: battle.challengerName,
    challengerLevel: battle.challengerLevel,
    challengerHp: battle.challengerHp,
    challengerMaxHp: battle.challengerMaxHp,
    opponentId: battle.opponentId,
    opponentName: battle.opponentName,
    opponentLevel: battle.opponentLevel,
    opponentHp: battle.opponentHp,
    opponentMaxHp: battle.opponentMaxHp,
    // Свої прийоми й очки — повністю; суперника — лише очки й активні ефекти (прийом ходу прихований).
    myTechniques: isChallenger ? battle.challengerTechniques || [] : battle.opponentTechniques || [],
    myTactics: normTactics(isChallenger ? battle.challengerTactics : battle.opponentTactics),
    opponentTactics: normTactics(isChallenger ? battle.opponentTactics : battle.challengerTactics),
    myEffects: effectsView(isChallenger ? battle.challengerEffects : battle.opponentEffects),
    opponentEffects: effectsView(isChallenger ? battle.opponentEffects : battle.challengerEffects),
    myPendingTechnique: (isChallenger ? battle.pendingMoves?.challenger?.technique : battle.pendingMoves?.opponent?.technique) || null,
    myMoveSubmitted: myPending,
    opponentMoveSubmitted: oppPending,
    fists: Boolean(battle.fists),
    winnerId: battle.winnerId,
    winnerName: battle.winnerName,
    isDraw: battle.isDraw,
    log: battle.log,
    updatedAt: battle.updatedAt,
  };
}

// Стан PvP арени: відкриті виклики, власний активний/очікуваний бій та історія
router.get('/state', async (req, res) => {
  try {
    const uid = req.user._id;
    const [openChallenges, myBattle, recentHistory] = await Promise.all([
      PvpBattle.find({ status: 'waiting' })
        .sort({ createdAt: -1 })
        .limit(20),
      PvpBattle.findOne({
        status: { $in: ['waiting', 'active'] },
        $or: [{ challengerId: uid }, { opponentId: uid }],
      }).sort({ updatedAt: -1 }),
      PvpBattle.find({
        status: 'finished',
        $or: [{ challengerId: uid }, { opponentId: uid }],
      })
        .sort({ updatedAt: -1 })
        .limit(8),
    ]);

    // Розрив у рівнях: які виклики гравець не може прийняти й чому.
    const rivals = await User.find({ _id: { $in: openChallenges.map((c) => c.challengerId) } }).select('level role');
    const rivalMap = new Map(rivals.map((r) => [String(r._id), r]));
    return res.json({
      user: req.user.toSafeJSON(),
      myBattle: formatBattleForUser(myBattle, uid),
      openChallenges: openChallenges.map((c) => ({
        ...formatBattleForUser(c, uid),
        blockedReason: V.levelGapError([req.user, rivalMap.get(String(c.challengerId)) || { level: c.challengerLevel }]),
      })),
      history: recentHistory.map((h) => formatBattleForUser(h, uid)),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося завантажити стан PvP арени' });
  }
});

// Створити відкриту заявку на PvP бій
router.post('/challenges', async (req, res) => {
  try {
    const uid = req.user._id;
    const fists = Boolean(req.body?.fists);
    const busy = await busyReason(uid);
    if (busy) {
      return res.status(400).json({ error: busy });
    }
    if (req.user.hp <= 0) {
      return res.status(400).json({ error: 'Здоров\'я на нулі. Зачекайте, поки HP відновиться.' });
    }

    const vitals = req.user.combatVitals({ fists });
    const battle = await PvpBattle.create({
      challengerId: uid,
      challengerName: req.user.username,
      challengerLevel: req.user.level,
      challengerHp: vitals.hp,
      challengerMaxHp: vitals.maxHp,
      challengerStats: req.user.getCombatStats({ fists }),
      challengerTechniques: loadoutOf(req.user),
      fists,
      status: 'waiting',
      round: 0,
      log: [
        {
          round: 0,
          type: 'system',
          text: `${req.user.username} [Рів. ${req.user.level}] кинув виклик${fists ? ' на кулачний бій' : ''} на PvP арені. Очікування супротивника...`,
        },
      ],
    });

    return res.status(201).json({ battle: formatBattleForUser(battle, uid) });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося створити PvP-виклик', details: err.message });
  }
});

// Скасувати власну заявку
router.post('/challenges/:id/cancel', async (req, res) => {
  try {
    const battle = await PvpBattle.findOne({
      _id: req.params.id,
      challengerId: req.user._id,
      status: 'waiting',
    });
    if (!battle) {
      return res.status(404).json({ error: 'Заявку не знайдено або бій уже почався' });
    }
    battle.status = 'cancelled';
    await battle.save();
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося скасувати заявку' });
  }
});

// Прийняти виклик іншого гравця
router.post('/challenges/:id/accept', async (req, res) => {
  try {
    const uid = req.user._id;
    const busy = await busyReason(uid);
    if (busy) {
      return res.status(400).json({ error: busy });
    }
    if (req.user.hp <= 0) {
      return res.status(400).json({ error: 'Здоров\'я на нулі. Зачекайте, поки HP відновиться.' });
    }

    const battle = await PvpBattle.findOne({ _id: req.params.id, status: 'waiting' });
    if (!battle) {
      return res.status(404).json({ error: 'Виклик уже недоступний' });
    }
    if (battle.challengerId.toString() === uid.toString()) {
      return res.status(400).json({ error: 'Не можна прийняти власний виклик' });
    }

    const challenger = await User.findById(battle.challengerId);
    if (challenger) {
      await challenger.populateGear();
      challenger.applyRegen();
    }
    const gap = V.levelGapError([req.user, challenger || { level: battle.challengerLevel }]);
    if (gap) {
      return res.status(400).json({ error: gap });
    }
    // Знімок суперника — на момент початку бою (HP могли відновитися, травма — минути).
    if (challenger) {
      const cv = challenger.combatVitals({ fists: battle.fists });
      battle.challengerLevel = challenger.level;
      battle.challengerHp = Math.max(1, cv.hp);
      battle.challengerMaxHp = cv.maxHp;
      battle.challengerStats = challenger.getCombatStats({ fists: battle.fists });
      battle.challengerTechniques = loadoutOf(challenger);
    }

    const vitals = req.user.combatVitals({ fists: battle.fists });
    battle.opponentId = uid;
    battle.opponentName = req.user.username;
    battle.opponentLevel = req.user.level;
    battle.opponentHp = vitals.hp;
    battle.opponentMaxHp = vitals.maxHp;
    battle.opponentStats = req.user.getCombatStats({ fists: battle.fists });
    battle.opponentTechniques = loadoutOf(req.user);
    battle.status = 'active';
    battle.round = 1;
    battle.log.push({
      round: 0,
      type: 'system',
      text: `${req.user.username} [Рів. ${req.user.level}] прийняв виклик! Поєдинок розпочато.`,
    });
    await battle.save();

    return res.json({ battle: formatBattleForUser(battle, uid) });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося прийняти виклик', details: err.message });
  }
});

// Зробити хід у PvP (синхронний розрахунок, коли обидва гравці подали ходи)
router.post('/battles/:id/turn', async (req, res) => {
  try {
    const { attackZone, blockPair } = req.body;
    const technique = req.body.technique || null;
    if (!ZONES.includes(attackZone)) {
      return res.status(400).json({ error: 'Оберіть коректну зону удару' });
    }
    if (!BLOCK_PAIRS[blockPair]) {
      return res.status(400).json({ error: 'Оберіть коректну пару зон блоку' });
    }

    const uid = req.user._id.toString();
    const battle = await PvpBattle.findOne({
      _id: req.params.id,
      status: 'active',
      $or: [{ challengerId: uid }, { opponentId: uid }],
    });
    if (!battle) {
      return res.status(404).json({ error: 'Активний PvP-бій не знайдено' });
    }

    const isChallenger = battle.challengerId.toString() === uid;
    const mySlot = isChallenger ? 'challenger' : 'opponent';
    if (battle.pendingMoves[mySlot]?.attackZone) {
      return res.status(400).json({ error: 'Ви вже зробили хід у цьому раунді. Очікуйте суперника.' });
    }

    const techError = techniqueError(technique, battle[`${mySlot}Techniques`] || [], battle[`${mySlot}Tactics`]);
    if (techError) {
      return res.status(400).json({ error: techError });
    }

    battle.pendingMoves[mySlot] = { attackZone, blockPair, technique };

    const cMove = battle.pendingMoves.challenger;
    const oMove = battle.pendingMoves.opponent;

    if (cMove?.attackZone && oMove?.attackZone) {
      const currentRound = battle.round;
      const result = resolveRound(
        {
          name: battle.challengerName,
          stats: battle.challengerStats,
          hp: battle.challengerHp,
          maxHp: battle.challengerMaxHp,
          attackZone: cMove.attackZone,
          blockZones: BLOCK_PAIRS[cMove.blockPair],
          technique: cMove.technique,
          tactics: battle.challengerTactics,
          effects: battle.challengerEffects,
        },
        {
          name: battle.opponentName,
          stats: battle.opponentStats,
          hp: battle.opponentHp,
          maxHp: battle.opponentMaxHp,
          attackZone: oMove.attackZone,
          blockZones: BLOCK_PAIRS[oMove.blockPair],
          technique: oMove.technique,
          tactics: battle.opponentTactics,
          effects: battle.opponentEffects,
        }
      );
      const [cSide, oSide] = result.sides;
      battle.challengerHp = cSide.hp;
      battle.opponentHp = oSide.hp;
      battle.challengerTactics = cSide.tactics;
      battle.opponentTactics = oSide.tactics;
      battle.challengerEffects = cSide.effects;
      battle.opponentEffects = oSide.effects;
      result.log.forEach((entry) => battle.log.push({ round: currentRound, ...entry }));

      battle.pendingMoves = {
        challenger: { attackZone: null, blockPair: null, technique: null },
        opponent: { attackZone: null, blockPair: null, technique: null },
      };

      const [challengerUser, opponentUser] = await Promise.all([
        User.findById(battle.challengerId),
        User.findById(battle.opponentId),
      ]);

      if (challengerUser) {
        await challengerUser.populateGear();
        challengerUser.setHp(battle.challengerHp);
      }
      if (opponentUser) {
        await opponentUser.populateGear();
        opponentUser.setHp(battle.opponentHp);
      }

      if (battle.challengerHp <= 0 && battle.opponentHp <= 0) {
        battle.status = 'finished';
        battle.isDraw = true;
        battle.log.push({
          round: currentRound,
          type: 'system',
          text: 'Нічия! Обидва бійці впали одночасно.',
        });
      } else if (battle.opponentHp <= 0 || battle.challengerHp <= 0) {
        battle.status = 'finished';
        const challengerWon = battle.opponentHp <= 0;
        const winner = challengerWon ? challengerUser : opponentUser;
        const loser = challengerWon ? opponentUser : challengerUser;
        const xpGain = 70 + (loser ? loser.level * 15 : 15);
        const goldGain = 45 + (loser ? loser.level * 10 : 10);

        battle.winnerId = challengerWon ? battle.challengerId : battle.opponentId;
        battle.winnerName = challengerWon ? battle.challengerName : battle.opponentName;
        battle.reward = { xp: xpGain, gold: goldGain };

        let leveledUp = false;
        if (winner) {
          winner.wins += 1;
          winner.gold += goldGain;
          leveledUp = winner.addXp(xpGain);
        }
        if (loser) {
          loser.applyDefeat();
        }

        battle.log.push({
          round: currentRound,
          type: 'system',
          text: `Переміг ${battle.winnerName}! Нагорода: +${xpGain} XP та +${goldGain} золота.${
            leveledUp ? ' Підвищено рівень!' : ''
          } Переможений отримав легку травму на ${V.INJURY_MINUTES} хв.`,
        });
      } else {
        battle.round += 1;
      }

      await Promise.all([
        challengerUser ? challengerUser.save() : Promise.resolve(),
        opponentUser ? opponentUser.save() : Promise.resolve(),
      ]);
      if (battle.status === 'finished') logPvp(req, battle, challengerUser, opponentUser);
    }

    await battle.save();
    const freshUser = await User.findById(req.user._id);
    await freshUser.populateGear();

    return res.json({
      battle: formatBattleForUser(battle, req.user._id),
      user: freshUser.toSafeJSON(),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Помилка виконання PvP ходу', details: err.message });
  }
});

// Здатися у PvP бою
router.post('/battles/:id/flee', async (req, res) => {
  try {
    const uid = req.user._id.toString();
    const battle = await PvpBattle.findOne({
      _id: req.params.id,
      status: 'active',
      $or: [{ challengerId: uid }, { opponentId: uid }],
    });
    if (!battle) {
      return res.status(404).json({ error: 'Активний PvP-бій не знайдено' });
    }

    const challengerFled = battle.challengerId.toString() === uid;
    battle.status = 'finished';
    battle.fled = true;
    battle.reward = { xp: 50, gold: 35 };
    battle.winnerId = challengerFled ? battle.opponentId : battle.challengerId;
    battle.winnerName = challengerFled ? battle.opponentName : battle.challengerName;
    battle.log.push({
      round: battle.round,
      type: 'system',
      text: `${req.user.username} здався. Перемога зарахована ${battle.winnerName}!`,
    });

    const [winner, loser] = await Promise.all([
      User.findById(battle.winnerId),
      User.findById(req.user._id),
    ]);
    if (winner) {
      await winner.populateGear();
      winner.setHp(challengerFled ? battle.opponentHp : battle.challengerHp);
      winner.wins += 1;
      winner.gold += 35;
      winner.addXp(50);
      await winner.save();
    }
    if (loser) {
      await loser.populateGear();
      loser.applyDefeat({ hp: challengerFled ? battle.challengerHp : battle.opponentHp });
      await loser.save();
    }
    await battle.save();
    logPvp(req, battle, challengerFled ? loser : winner, challengerFled ? winner : loser);

    return res.json({
      battle: formatBattleForUser(battle, req.user._id),
      user: loser ? loser.toSafeJSON() : req.user.toSafeJSON(),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося здатися в PvP бою' });
  }
});

// Подія для обох учасників. IP/браузер — лише того, хто зробив останній хід (інший зараз не діяв).
function logPvp(req, battle, challengerUser, opponentUser) {
  const actor = String(req.user._id);
  [[challengerUser, battle.opponentName], [opponentUser, battle.challengerName]].forEach(([user, rival]) => {
    if (!user) return;
    const won = !battle.isDraw && String(battle.winnerId) === String(user._id);
    let result = battle.isDraw ? 'draw' : won ? 'won' : 'lost';
    if (battle.fled && !won && String(user._id) === actor) result = 'fled';
    logEvent(String(user._id) === actor ? req : null, user, 'pvp', {
      result,
      gold: won ? battle.reward?.gold : 0,
      xp: won ? battle.reward?.xp : 0,
      details: rival || '',
    });
  });
}

module.exports = router;
