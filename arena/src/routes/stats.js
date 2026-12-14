const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Item = require('../models/Item');
const Battle = require('../models/Battle');
const PvpBattle = require('../models/PvpBattle');
const StudyReward = require('../models/StudyReward');
const QuizReward = require('../models/QuizReward');
const ArenaEvent = require('../models/ArenaEvent');
const { EVENT_TYPES } = require('../models/ArenaEvent');
const { RETENTION_DAYS } = require('../services/events');

// Статистика для адміністратора: бої, золото за джерелами, покупки, IP-адреси й пристрої.
// Бої й нагороди за навчання рахуються з власних колекцій (уся історія), покупки й продажі —
// з журналу подій (з моменту його появи).
const router = express.Router();

const isId = (v) => mongoose.isValidObjectId(v);
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const byId = (rows, key = '_id') => new Map(rows.map((r) => [String(r[key]), r]));

async function pveByUser(match = {}) {
  return Battle.aggregate([
    { $match: { status: { $ne: 'active' }, ...match } },
    {
      $group: {
        _id: '$playerId',
        won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        lost: { $sum: { $cond: [{ $eq: ['$status', 'lost'] }, 1, 0] } },
        draw: { $sum: { $cond: [{ $eq: ['$status', 'draw'] }, 1, 0] } },
        fled: { $sum: { $cond: [{ $eq: ['$fled', true] }, 1, 0] } },
        gold: { $sum: { $ifNull: ['$reward.gold', 0] } },
        xp: { $sum: { $ifNull: ['$reward.xp', 0] } },
        last: { $max: '$updatedAt' },
      },
    },
  ]);
}

async function pvpByUser(match = {}) {
  return PvpBattle.aggregate([
    { $match: { status: 'finished', ...match } },
    { $project: { p: ['$challengerId', '$opponentId'], winnerId: 1, isDraw: 1, fled: 1, gold: { $ifNull: ['$reward.gold', 0] }, xp: { $ifNull: ['$reward.xp', 0] }, updatedAt: 1 } },
    { $unwind: '$p' },
    { $match: { p: { $ne: null } } },
    {
      $group: {
        _id: '$p',
        total: { $sum: 1 },
        won: { $sum: { $cond: [{ $and: [{ $ne: ['$isDraw', true] }, { $eq: ['$winnerId', '$p'] }] }, 1, 0] } },
        draw: { $sum: { $cond: [{ $eq: ['$isDraw', true] }, 1, 0] } },
        gold: { $sum: { $cond: [{ $eq: ['$winnerId', '$p'] }, '$gold', 0] } },
        xp: { $sum: { $cond: [{ $eq: ['$winnerId', '$p'] }, '$xp', 0] } },
        last: { $max: '$updatedAt' },
      },
    },
  ]);
}

async function rewardsByGeoUser(Model) {
  return Model.aggregate([{ $group: { _id: '$geoUser', n: { $sum: 1 }, gold: { $sum: '$gold' }, xp: { $sum: { $ifNull: ['$xp', 0] } } } }]);
}

async function eventsByUser() {
  const rows = await ArenaEvent.aggregate([
    { $group: { _id: { user: '$user', type: '$type' }, n: { $sum: 1 }, gold: { $sum: '$gold' }, xp: { $sum: '$xp' } } },
  ]);
  const ips = await ArenaEvent.aggregate([
    { $match: { ip: { $ne: '' } } },
    { $group: { _id: '$user', ips: { $addToSet: '$ip' }, uas: { $addToSet: '$ua' } } },
    { $project: { ips: { $size: '$ips' }, uas: { $size: '$uas' } } },
  ]);
  const map = new Map();
  for (const r of rows) {
    const key = String(r._id.user);
    if (!map.has(key)) map.set(key, {});
    map.get(key)[r._id.type] = { n: r.n, gold: r.gold, xp: r.xp };
  }
  return { types: map, devices: byId(ips) };
}

const empty = { n: 0, gold: 0, xp: 0 };

// Таблиця гравців з усіма показниками.
router.get('/players', async (req, res) => {
  try {
    const [users, pve, pvp, study, quiz, events] = await Promise.all([
      User.find({}).select('username role realName className level xp gold wins losses lastSeenAt lastIp lastUa geoUserId createdAt inventory').lean(),
      pveByUser(),
      pvpByUser(),
      rewardsByGeoUser(StudyReward),
      rewardsByGeoUser(QuizReward),
      eventsByUser(),
    ]);
    const pveMap = byId(pve);
    const pvpMap = byId(pvp);
    const studyMap = byId(study);
    const quizMap = byId(quiz);
    const players = users.map((u) => {
      const id = String(u._id);
      const e = events.types.get(id) || {};
      const b = pveMap.get(id) || { won: 0, lost: 0, draw: 0, fled: 0, gold: 0, xp: 0, last: null };
      const p = pvpMap.get(id) || { total: 0, won: 0, draw: 0, gold: 0, xp: 0, last: null };
      const s = (u.geoUserId && studyMap.get(u.geoUserId)) || empty;
      const q = (u.geoUserId && quizMap.get(u.geoUserId)) || empty;
      const buy = e.buy || empty;
      const sell = e.sell || empty;
      const admin = e.admin || empty;
      const earned = { pve: b.gold, pvp: p.gold, study: s.gold, quiz: q.gold, sell: sell.gold, admin: admin.gold };
      return {
        id,
        username: u.username,
        role: u.role,
        realName: u.realName || '',
        className: u.className || '',
        level: u.level,
        xp: u.xp,
        gold: u.gold,
        items: (u.inventory || []).length,
        pve: { won: b.won, lost: b.lost, draw: b.draw, fled: b.fled, total: b.won + b.lost + b.draw },
        pvp: { won: p.won, lost: p.total - p.won - p.draw, draw: p.draw, total: p.total },
        earned,
        earnedTotal: earned.pve + earned.pvp + earned.study + earned.quiz + earned.sell + Math.max(0, earned.admin),
        spent: -buy.gold,
        bought: buy.n,
        sold: sell.n,
        quizSolved: q.n,
        studyRewards: s.n,
        logins: (e.login?.n || 0) + (e.sso?.n || 0) + (e.register?.n || 0),
        ips: events.devices.get(id)?.ips || 0,
        devices: events.devices.get(id)?.uas || 0,
        lastSeenAt: u.lastSeenAt,
        lastIp: u.lastIp || '',
        lastUa: u.lastUa || '',
        lastBattleAt: [b.last, p.last].filter(Boolean).sort().pop() || null,
        createdAt: u.createdAt,
      };
    });
    res.json({ players, retentionDays: RETENTION_DAYS });
  } catch (err) {
    res.status(500).json({ error: 'Не вдалося зібрати статистику', details: err.message });
  }
});

// Загальні підсумки.
router.get('/summary', async (req, res) => {
  try {
    const weekAgo = new Date(Date.now() - 7 * 86400000);
    const dayAgo = new Date(Date.now() - 86400000);
    const [players, active7, active1, pve, pvp, events, study, quiz] = await Promise.all([
      User.countDocuments({ role: 'player' }),
      User.countDocuments({ lastSeenAt: { $gte: weekAgo } }),
      User.countDocuments({ lastSeenAt: { $gte: dayAgo } }),
      Battle.aggregate([{ $match: { status: { $ne: 'active' } } }, { $group: { _id: '$status', n: { $sum: 1 }, gold: { $sum: { $ifNull: ['$reward.gold', 0] } }, fled: { $sum: { $cond: [{ $eq: ['$fled', true] }, 1, 0] } } } }]),
      PvpBattle.aggregate([{ $match: { status: 'finished' } }, { $group: { _id: null, n: { $sum: 1 }, draws: { $sum: { $cond: [{ $eq: ['$isDraw', true] }, 1, 0] } }, gold: { $sum: { $ifNull: ['$reward.gold', 0] } } } }]),
      ArenaEvent.aggregate([{ $group: { _id: '$type', n: { $sum: 1 }, gold: { $sum: '$gold' } } }]),
      StudyReward.aggregate([{ $group: { _id: null, n: { $sum: 1 }, gold: { $sum: '$gold' } } }]),
      QuizReward.aggregate([{ $group: { _id: null, n: { $sum: 1 }, gold: { $sum: '$gold' } } }]),
    ]);
    const pveBy = Object.fromEntries(pve.map((r) => [r._id, r]));
    const ev = Object.fromEntries(events.map((r) => [r._id, r]));
    res.json({
      players,
      active7,
      active1,
      pve: { won: pveBy.won?.n || 0, lost: pveBy.lost?.n || 0, draw: pveBy.draw?.n || 0, fled: pveBy.lost?.fled || 0, gold: pveBy.won?.gold || 0 },
      pvp: { total: pvp[0]?.n || 0, draws: pvp[0]?.draws || 0, gold: pvp[0]?.gold || 0 },
      study: { n: study[0]?.n || 0, gold: study[0]?.gold || 0 },
      quiz: { n: quiz[0]?.n || 0, gold: quiz[0]?.gold || 0 },
      shop: { bought: ev.buy?.n || 0, spent: -(ev.buy?.gold || 0), sold: ev.sell?.n || 0, refunded: ev.sell?.gold || 0 },
      admin: { n: ev.admin?.n || 0, gold: ev.admin?.gold || 0 },
      logins: (ev.login?.n || 0) + (ev.sso?.n || 0),
    });
  } catch (err) {
    res.status(500).json({ error: 'Не вдалося зібрати статистику', details: err.message });
  }
});

// Магазин: що купують і продають, і в кого предмет зараз є.
router.get('/shop', async (req, res) => {
  try {
    const [items, trade, owned] = await Promise.all([
      Item.find({}).select('name slot price minLevel isActive').lean(),
      ArenaEvent.aggregate([
        { $match: { type: { $in: ['buy', 'sell'] } } },
        { $group: { _id: { item: '$item.id', type: '$type' }, n: { $sum: 1 }, gold: { $sum: '$gold' }, users: { $addToSet: '$user' }, name: { $last: '$item.name' } } },
      ]),
      User.aggregate([{ $unwind: '$inventory' }, { $group: { _id: '$inventory', n: { $sum: 1 } } }]),
    ]);
    const ownedMap = byId(owned);
    const rows = new Map(items.map((i) => [String(i._id), { id: String(i._id), name: i.name, slot: i.slot, price: i.price, minLevel: i.minLevel, active: i.isActive, bought: 0, sold: 0, spent: 0, refunded: 0, buyers: 0, owners: ownedMap.get(String(i._id))?.n || 0 }]));
    for (const t of trade) {
      const key = String(t._id.item);
      if (!rows.has(key)) rows.set(key, { id: key, name: `${t.name} (видалено)`, slot: '', price: 0, bought: 0, sold: 0, spent: 0, refunded: 0, buyers: 0, owners: 0 });
      const r = rows.get(key);
      if (t._id.type === 'buy') Object.assign(r, { bought: t.n, spent: -t.gold, buyers: t.users.length });
      else Object.assign(r, { sold: t.n, refunded: t.gold });
    }
    res.json({ items: [...rows.values()].sort((a, b) => b.bought - a.bought || b.owners - a.owners) });
  } catch (err) {
    res.status(500).json({ error: 'Не вдалося зібрати статистику магазину', details: err.message });
  }
});

// Журнал подій з фільтрами.
router.get('/events', async (req, res) => {
  try {
    const filter = {};
    if (req.query.user && isId(req.query.user)) filter.user = new mongoose.Types.ObjectId(String(req.query.user));
    if (req.query.type) filter.type = { $in: String(req.query.type).split(',').filter((t) => EVENT_TYPES.includes(t)) };
    if (req.query.ip) filter.ip = { $regex: `^${escapeRegex(String(req.query.ip).trim().slice(0, 64))}` };
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const page = Math.max(1, Number(req.query.page) || 1);
    const [events, total] = await Promise.all([
      ArenaEvent.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('user', 'username realName className').lean(),
      ArenaEvent.countDocuments(filter),
    ]);
    res.json({ events, total, page, limit });
  } catch (err) {
    res.status(500).json({ error: 'Не вдалося завантажити журнал', details: err.message });
  }
});

// Зведення за IP: які гравці з неї заходили.
router.get('/ips', async (req, res) => {
  try {
    const rows = await ArenaEvent.aggregate([
      { $match: { ip: { $ne: '' } } },
      { $group: { _id: '$ip', users: { $addToSet: '$user' }, n: { $sum: 1 }, uas: { $addToSet: '$ua' }, first: { $min: '$createdAt' }, last: { $max: '$createdAt' } } },
      { $addFields: { userCount: { $size: '$users' }, uaCount: { $size: '$uas' } } },
      { $sort: { userCount: -1, last: -1 } },
      { $limit: 300 },
    ]);
    const users = byId(await User.find({ _id: { $in: rows.flatMap((r) => r.users.slice(0, 40)) } }).select('username realName className').lean());
    res.json({
      ips: rows.map((r) => ({
        ip: r._id, n: r.n, first: r.first, last: r.last, userCount: r.userCount, uaCount: r.uaCount,
        users: r.users.slice(0, 40).map((id) => users.get(String(id))).filter(Boolean).map((u) => ({ id: u._id, username: u.username, realName: u.realName, className: u.className })),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: 'Не вдалося зібрати статистику IP', details: err.message });
  }
});

// Усе про одного гравця.
router.get('/players/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Персонажа не знайдено' });
    const user = await User.findById(req.params.id).populate('inventory', 'name slot price').lean();
    if (!user) return res.status(404).json({ error: 'Персонажа не знайдено' });
    const id = user._id;
    const group = (field) => ArenaEvent.aggregate([
      { $match: { user: id, [field]: { $ne: '' } } },
      { $group: { _id: `$${field}`, n: { $sum: 1 }, first: { $min: '$createdAt' }, last: { $max: '$createdAt' } } },
      { $sort: { last: -1 } },
      { $limit: 100 },
    ]);
    const [events, ips, uas, pve, pvp] = await Promise.all([
      ArenaEvent.find({ user: id }).sort({ createdAt: -1 }).limit(300).lean(),
      group('ip'),
      group('ua'),
      Battle.find({ playerId: id, status: { $ne: 'active' } }).sort({ updatedAt: -1 }).limit(30).select('botName botLevel status fled round reward updatedAt').lean(),
      PvpBattle.find({ status: 'finished', $or: [{ challengerId: id }, { opponentId: id }] }).sort({ updatedAt: -1 }).limit(30)
        .select('challengerId challengerName opponentName winnerId isDraw fled round reward updatedAt').lean(),
    ]);
    res.json({
      user: {
        id: String(id), username: user.username, role: user.role, realName: user.realName, className: user.className, level: user.level, xp: user.xp, gold: user.gold,
        lastSeenAt: user.lastSeenAt, lastIp: user.lastIp, lastUa: user.lastUa, createdAt: user.createdAt,
        inventory: (user.inventory || []).filter(Boolean).map((i) => ({ name: i.name, slot: i.slot, price: i.price })),
      },
      events,
      ips: ips.map((r) => ({ ip: r._id, n: r.n, first: r.first, last: r.last })),
      uas: uas.map((r) => ({ ua: r._id, n: r.n, first: r.first, last: r.last })),
      pve: pve.map((b) => ({ at: b.updatedAt, rival: `${b.botName} (рів. ${b.botLevel})`, result: b.fled ? 'fled' : b.status, rounds: b.round, gold: b.reward?.gold || 0, xp: b.reward?.xp || 0 })),
      pvp: pvp.map((b) => {
        const mine = String(b.challengerId) === String(id);
        const won = !b.isDraw && String(b.winnerId) === String(id);
        return { at: b.updatedAt, rival: mine ? b.opponentName : b.challengerName, result: b.isDraw ? 'draw' : won ? 'won' : b.fled ? 'fled' : 'lost', rounds: b.round, gold: won ? b.reward?.gold || 0 : 0 };
      }),
    });
  } catch (err) {
    res.status(500).json({ error: 'Не вдалося завантажити гравця', details: err.message });
  }
});

module.exports = router;
