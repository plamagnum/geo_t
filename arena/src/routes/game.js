const express = require('express');
const Bot = require('../models/Bot');
const Battle = require('../models/Battle');
const StudyReward = require('../models/StudyReward');
const { requireAuth } = require('../middleware/auth');
const { logEvent } = require('../services/events');
const { busyReason } = require('../services/busy');
const V = require('../services/vitals');
const { ZONES, BLOCK_PAIRS, weaponTypesView, ZONE_LABELS } = require('../services/combatEngine');
const { setsView } = require('../services/sets');
const { cunningOf, chooseSmartTurn, chooseSmartTechnique, rememberMove } = require('../services/botAI');
const {
  TECHNIQUES,
  TACTIC_LABELS,
  TACTIC_ICONS,
  TACTIC_CAP,
  slotsFor,
  loadoutOf,
  catalogFor,
  validateLoadout,
  techniqueError,
  resolveRound,
} = require('../services/techniques');

const router = express.Router();
router.use(requireAuth);

// Список доступних ботів для боїв
router.get('/bots', async (req, res) => {
  try {
    const bots = await Bot.find({ isActive: true }).sort({ level: 1, name: 1 });
    res.json({ bots });
  } catch (err) {
    res.status(500).json({ error: 'Не вдалося завантажити ботів' });
  }
});

// Типи зброї: формула сили удару й особливість (для магазину, персонажа й адмінки)
router.get('/weapon-types', (req, res) => {
  res.json({ types: weaponTypesView() });
});

// Комплекти речей і бонуси за 2 та 4 речі
router.get('/sets', (req, res) => {
  res.json({ sets: setsView() });
});

// Розподіл вільних очок характеристик гравцем
router.post('/stats/allocate', async (req, res) => {
  try {
    const { stat } = req.body;
    const allowed = ['strength', 'agility', 'intuition', 'endurance'];
    if (!allowed.includes(stat)) {
      return res.status(400).json({ error: 'Невідома характеристика' });
    }
    if (req.user.freeStats <= 0) {
      return res.status(400).json({ error: 'Немає вільних очок характеристик' });
    }

    req.user.stats[stat] += 1;
    req.user.freeStats -= 1;
    req.user.recalcVitals(false);
    if (stat === 'endurance') {
      req.user.hp = Math.min(req.user.maxHp, req.user.hp + 10);
    }
    await req.user.save();

    return res.json({ user: req.user.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Помилка оновлення характеристик' });
  }
});

// Рівень і навчальні успіхи, від яких залежить, які прийоми відкриті.
async function progressOf(user) {
  const marks = new Set(Object.values(TECHNIQUES).filter((t) => t.study).map((t) => t.study.mark));
  const minMark = marks.size ? Math.min(...marks) : 10;
  const studyCount = user.geoUserId
    ? await StudyReward.countDocuments({ geoUser: user.geoUserId, mark: { $gte: minMark } })
    : 0;
  return { level: user.level, studyCount };
}

// Каталог прийомів: що відкрито, що у слотах
router.get('/techniques', async (req, res) => {
  try {
    const progress = await progressOf(req.user);
    return res.json({
      catalog: catalogFor(progress),
      equipped: loadoutOf(req.user),
      slots: slotsFor(req.user.level),
      tactics: { labels: TACTIC_LABELS, icons: TACTIC_ICONS, cap: TACTIC_CAP },
    });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося завантажити прийоми' });
  }
});

// Вибрати прийоми у слоти (діє з наступного бою)
router.post('/techniques', async (req, res) => {
  try {
    const { equipped } = req.body || {};
    const progress = await progressOf(req.user);
    const error = validateLoadout(equipped, progress);
    if (error) return res.status(400).json({ error });
    req.user.techniques = equipped;
    await req.user.save();
    return res.json({ equipped: loadoutOf(req.user), user: req.user.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося зберегти прийоми' });
  }
});

// Швидке відновлення здоров'я поза боєм. Адміністратор — миттєво й безкоштовно (знімає й травму);
// гравці — з 3 рівня за золото (ціна росте з рівнем); до 3 рівня HP відновлюється лише само.
router.post('/heal', async (req, res) => {
  try {
    const user = req.user;
    const busy = await busyReason(user._id);
    if (busy) {
      return res.status(400).json({ error: `Не можна лікуватися зараз: ${busy.toLowerCase()}` });
    }
    user.recalcVitals(false);
    const isAdmin = user.role === 'admin';
    if (user.hp >= user.maxHp && !(isAdmin && user.injury)) {
      return res.status(400).json({ error: 'Здоров\'я і так повне' });
    }
    let price = 0;
    if (!isAdmin) {
      price = V.healPrice(user.level, user.hp, user.maxHp);
      if (price == null) {
        return res.status(400).json({
          error: `Швидке лікування відкривається з ${V.QUICK_HEAL_LEVEL} рівня. Поки що HP відновлюється само: від нуля до повного — ${V.regenFullMinutes(user.level)} хв.`,
        });
      }
      if (user.gold < price) {
        return res.status(400).json({ error: `Лікування коштує ${price} золота, а у вас ${user.gold}` });
      }
      user.gold -= price;
    } else {
      user.injury = null;
    }
    user.setHp(user.maxHp);
    await user.save();
    if (price) logEvent(req, user, 'heal', { gold: -price, details: `${user.maxHp} HP` });
    return res.json({ user: user.toSafeJSON(), price });
  } catch (err) {
    return res.status(500).json({ error: 'Помилка відновлення здоров\'я' });
  }
});

// Поточний активний бій та історія останніх боїв
router.get('/battles/state', async (req, res) => {
  try {
    const activeBattle = await Battle.findOne({
      playerId: req.user._id,
      status: 'active',
    }).sort({ createdAt: -1 });

    const history = await Battle.find({
      playerId: req.user._id,
      status: { $ne: 'active' },
    })
      .sort({ updatedAt: -1 })
      .limit(8)
      .select('botName botLevel status round reward updatedAt');

    return res.json({ activeBattle, history });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося отримати стан боїв' });
  }
});

// Почати бій із ботом
router.post('/battles/start', async (req, res) => {
  try {
    const { botId } = req.body;
    const fists = Boolean(req.body.fists);
    const busy = await busyReason(req.user._id);
    if (busy) {
      return res.status(400).json({ error: busy });
    }

    const bot = await Bot.findOne({ _id: botId, isActive: true });
    if (!bot) {
      return res.status(404).json({ error: 'Бота не знайдено' });
    }

    if (req.user.hp <= 0) {
      return res.status(400).json({ error: 'Здоров\'я на нулі. Зачекайте, поки HP відновиться.' });
    }

    const vitals = req.user.combatVitals({ fists });
    const battle = await Battle.create({
      playerId: req.user._id,
      botId: bot._id,
      botName: bot.name,
      botTitle: bot.title,
      botLevel: bot.level,
      status: 'active',
      round: 0,
      fists,
      playerHp: vitals.hp,
      playerMaxHp: vitals.maxHp,
      botHp: bot.maxHp,
      botMaxHp: bot.maxHp,
      playerTechniques: loadoutOf(req.user),
      log: [
        {
          round: 0,
          type: 'system',
          text: `${fists ? 'Кулачний бій' : 'Бій'} розпочато! ${req.user.username} [Рів. ${req.user.level}] проти ${bot.name} [Рів. ${bot.level}].${fists ? ' Без зброї й речей.' : ''}`,
        },
      ],
    });

    return res.status(201).json({ battle, user: req.user.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося розпочати бій', details: err.message });
  }
});

// Зробити хід у бою (1 зона удару + 2 суміжні зони блоку)
router.post('/battles/:id/turn', async (req, res) => {
  try {
    const { attackZone, blockPair } = req.body;
    const technique = req.body.technique || null;
    if (!ZONES.includes(attackZone)) {
      return res.status(400).json({ error: 'Оберіть коректну зону удару' });
    }
    const playerBlockZones = BLOCK_PAIRS[blockPair];
    if (!playerBlockZones) {
      return res.status(400).json({ error: 'Оберіть коректну пару зон блоку' });
    }

    const battle = await Battle.findOne({
      _id: req.params.id,
      playerId: req.user._id,
      status: 'active',
    });
    if (!battle) {
      return res.status(404).json({ error: 'Активний бій не знайдено' });
    }

    // Бої, розпочаті до появи прийомів, беруть поточні слоти.
    const allowed = battle.playerTechniques?.length ? battle.playerTechniques : loadoutOf(req.user);
    const techError = techniqueError(technique, allowed, battle.playerTactics);
    if (techError) {
      return res.status(400).json({ error: techError });
    }

    const bot = await Bot.findById(battle.botId);
    const botStats = bot
      ? bot.combatStats()
      : { strength: 5, agility: 5, intuition: 5, endurance: 5, weaponType: 'fists' };
    if (battle.fists) botStats.weaponType = 'fists';

    const playerEffective = req.user.getCombatStats({ fists: battle.fists });
    const history = battle.playerMoves || [];
    const cunning = cunningOf(bot || { level: battle.botLevel });
    const botTurn = chooseSmartTurn(history, cunning);
    const botTechnique = chooseSmartTechnique({
      level: battle.botLevel,
      tactics: battle.botTactics,
      effects: battle.botEffects,
      hp: battle.botHp,
      maxHp: battle.botMaxHp,
    }, history, cunning);
    battle.round += 1;

    const result = resolveRound(
      {
        name: req.user.username,
        stats: playerEffective,
        hp: battle.playerHp,
        maxHp: battle.playerMaxHp,
        attackZone,
        blockZones: playerBlockZones,
        technique,
        tactics: battle.playerTactics,
        effects: battle.playerEffects,
      },
      {
        name: battle.botName,
        stats: botStats,
        hp: battle.botHp,
        maxHp: battle.botMaxHp,
        attackZone: botTurn.attackZone,
        blockZones: botTurn.blockZones,
        technique: botTechnique,
        tactics: battle.botTactics,
        effects: battle.botEffects,
      }
    );

    const [me, them] = result.sides;
    battle.playerHp = me.hp;
    battle.botHp = them.hp;
    battle.playerTactics = me.tactics;
    battle.botTactics = them.tactics;
    battle.playerEffects = me.effects;
    battle.botEffects = them.effects;
    if (!battle.playerTechniques?.length) battle.playerTechniques = allowed;
    result.log.forEach((entry) => battle.log.push({ round: battle.round, ...entry }));
    battle.playerMoves = rememberMove(history, { attackZone, blockPair });
    // Підказка учню: бот угадав удар, бо гравець повторюється.
    if (botTurn.predicted === attackZone && result.strikes[0].type === 'block') {
      battle.log.push({
        round: battle.round,
        type: 'system',
        text: `${battle.botName} передбачив ваш удар у ${ZONE_LABELS[attackZone]}. Не повторюйтеся!`,
      });
    }

    req.user.setHp(battle.playerHp);

    if (battle.botHp <= 0 && battle.playerHp <= 0) {
      battle.status = 'draw';
      battle.log.push({
        round: battle.round,
        type: 'system',
        text: 'Нічия! Обидва бійці впали одночасно.',
      });
    } else if (battle.botHp <= 0) {
      battle.status = 'won';
      req.user.wins += 1;
      const xpGain = bot ? bot.rewardXp : 30;
      const goldGain = bot ? bot.rewardGold : 20;
      req.user.gold += goldGain;
      const leveledUp = req.user.addXp(xpGain);
      battle.reward = { xp: xpGain, gold: goldGain, leveledUp };
      battle.log.push({
        round: battle.round,
        type: 'system',
        text: `Перемога! Отримано +${xpGain} XP та +${goldGain} золота.${
          leveledUp ? ` Новий рівень: ${req.user.level} (+3 очки характеристик)!` : ''
        }`,
      });
    } else if (battle.playerHp <= 0) {
      battle.status = 'lost';
      req.user.applyDefeat({ hp: 0 });
      battle.log.push({
        round: battle.round,
        type: 'system',
        text: `Поразка! ${battle.botName} переміг у цьому бою. Легка травма на ${V.INJURY_MINUTES} хв.`,
      });
    }

    await req.user.save();
    await battle.save();
    if (battle.status !== 'active') {
      logEvent(req, req.user, 'pve', { result: battle.status, gold: battle.reward?.gold, xp: battle.reward?.xp, details: `${battle.botName} (рів. ${battle.botLevel})` });
    }

    return res.json({ battle, user: req.user.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Помилка виконання ходу', details: err.message });
  }
});

// Здатися в бою
router.post('/battles/:id/flee', async (req, res) => {
  try {
    const battle = await Battle.findOne({
      _id: req.params.id,
      playerId: req.user._id,
      status: 'active',
    });
    if (!battle) {
      return res.status(404).json({ error: 'Активний бій не знайдено' });
    }

    battle.status = 'lost';
    battle.fled = true;
    battle.log.push({
      round: battle.round,
      type: 'system',
      text: `${req.user.username} залишив арену. Зараховано поразку, легка травма на ${V.INJURY_MINUTES} хв.`,
    });
    req.user.applyDefeat({ hp: battle.playerHp });
    await req.user.save();
    await battle.save();
    logEvent(req, req.user, 'pve', { result: 'fled', details: `${battle.botName} (рів. ${battle.botLevel})` });

    return res.json({ battle, user: req.user.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Не вдалося завершити бій' });
  }
});

module.exports = router;
