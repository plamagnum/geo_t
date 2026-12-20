const Battle = require('../models/Battle');
const PvpBattle = require('../models/PvpBattle');
const GroupBattle = require('../models/GroupBattle');

// Чим зайнятий гравець: бій із ботом, PvP (заявка чи бій), груповий бій.
// Повертає текст причини або null.
async function busyReason(userId) {
  const [pve, pvp, group] = await Promise.all([
    Battle.findOne({ playerId: userId, status: 'active' }).select('_id'),
    PvpBattle.findOne({
      status: { $in: ['waiting', 'active'] },
      $or: [{ challengerId: userId }, { opponentId: userId }],
    }).select('status'),
    GroupBattle.findOne({
      status: { $in: ['waiting', 'active'] },
      participants: { $elemMatch: { userId, settled: false } },
    }).select('status'),
  ]);
  if (pve) return 'Спочатку завершіть бій проти бота';
  if (pvp) {
    return pvp.status === 'waiting' ? 'У вас відкрита PvP-заявка' : 'У вас триває PvP-бій';
  }
  if (group) {
    return group.status === 'waiting' ? 'Ви записані в груповий бій' : 'У вас триває груповий бій';
  }
  return null;
}

module.exports = { busyReason };
