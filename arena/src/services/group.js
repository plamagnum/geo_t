// Групові бої: 2×2, 3×3 і «всі проти всіх». Чисті функції над учасниками бою
// (документ GroupBattle або звичайні об'єкти в тестах).
const { BLOCK_PAIRS, ZONES } = require('./combatEngine');
const { resolveMelee, emptyTactics, normTactics } = require('./techniques');

const MODES = {
  team2: { label: '2×2', teams: 2, perTeam: 2, size: 4 },
  team3: { label: '3×3', teams: 2, perTeam: 3, size: 6 },
  ffa: { label: 'Всі проти всіх', min: 3, max: 6 },
};
const TEAM_NAMES = ['Червоні', 'Сині'];
const TURN_SECONDS = 90;
// Хто стільки раундів поспіль не ходив сам — вибуває (як утеча).
const MAX_IDLE = 3;
// Заявка, до якої довго ніхто не приєднується, скасовується.
const WAITING_MINUTES = 30;

const isFfa = (battle) => battle.mode === 'ffa';
const sameId = (a, b) => String(a) === String(b);

function sizeFor(mode, size) {
  const info = MODES[mode];
  if (!info) return null;
  if (mode !== 'ffa') return info.size;
  const n = Math.round(Number(size) || info.max);
  return Math.min(info.max, Math.max(info.min, n));
}

function teamLabel(battle, team) {
  return isFfa(battle) ? null : TEAM_NAMES[team] || `Команда ${team + 1}`;
}

function findParticipant(battle, userId) {
  return battle.participants.find((p) => sameId(p.userId, userId)) || null;
}

function enemiesOf(battle, p) {
  return battle.participants.filter((e) => e.alive && e.team !== p.team);
}

// Команда для нового учасника: у командних режимах — обрана (якщо є місце), у «всі проти всіх» — нова.
function teamForJoin(battle, wanted) {
  if (isFfa(battle)) {
    return battle.participants.reduce((m, p) => Math.max(m, p.team), -1) + 1;
  }
  const { perTeam, teams } = MODES[battle.mode];
  const count = (t) => battle.participants.filter((p) => p.team === t).length;
  const team = Number(wanted);
  if (Number.isInteger(team) && team >= 0 && team < teams) {
    return count(team) < perTeam ? team : null;
  }
  // Не вказано — у меншу команду.
  const free = [...Array(teams).keys()].filter((t) => count(t) < perTeam);
  if (!free.length) return null;
  return free.sort((a, b) => count(a) - count(b))[0];
}

// Чи можна починати: командні — коли зібрані всі; «всі проти всіх» — від 3 бійців.
function canStart(battle) {
  if (isFfa(battle)) return battle.participants.length >= MODES.ffa.min;
  return battle.participants.length >= battle.size;
}

// Команди, у яких ще є живі бійці.
function aliveTeams(battle) {
  return [...new Set(battle.participants.filter((p) => p.alive).map((p) => p.team))];
}

// Бій скінчився? { finished, winnerTeam, isDraw }
function outcomeOf(battle) {
  const teams = aliveTeams(battle);
  if (teams.length > 1) return { finished: false };
  if (teams.length === 1) return { finished: true, winnerTeam: teams[0], isDraw: false };
  return { finished: true, winnerTeam: null, isDraw: true };
}

// Нагорода переможцю — за кожного суперника (і того, хто втік).
function rewardFor(battle, p) {
  const enemies = battle.participants.filter((e) => e.team !== p.team);
  return enemies.reduce(
    (acc, e) => ({ xp: acc.xp + 40 + e.level * 10, gold: acc.gold + 25 + e.level * 6 }),
    { xp: 0, gold: 0 }
  );
}

// У «всі проти всіх» травма важка.
function injuryFor(battle) {
  return isFfa(battle) ? 'heavy' : 'light';
}

function pick(list, rnd) {
  return list[Math.floor(rnd() * list.length)];
}

// Хід за того, хто не встиг: випадковий живий суперник, зона й блок.
function autoMove(battle, p, rnd = Math.random) {
  const enemies = enemiesOf(battle, p);
  return {
    targetId: enemies.length ? pick(enemies, rnd).userId : null,
    attackZone: pick(ZONES, rnd),
    blockPair: pick(Object.keys(BLOCK_PAIRS), rnd),
    technique: null,
  };
}

const plain = (v) => (v && typeof v.toObject === 'function' ? v.toObject() : v);

// Розрахувати раунд. Змінює учасників і лог бою; повертає { log, fallen, outcome }.
// fallen — хто вибув у цьому раунді (упав або через бездіяльність).
function resolveGroupRound(battle, rnd = Math.random) {
  const round = battle.round;
  const log = [];
  const fallen = [];

  // Бездіяльні: хто знов не походив — ближче до вибуття.
  battle.participants
    .filter((p) => p.alive && !(p.pending && p.pending.attackZone))
    .forEach((p) => {
      p.idleRounds = (p.idleRounds || 0) + 1;
      if (p.idleRounds >= MAX_IDLE) {
        p.alive = false;
        p.fled = true;
        p.result = 'fled';
        fallen.push(p);
        log.push({ type: 'system', text: `${p.username} надто довго не ходив і вибув із бою.` });
      }
    });

  const alive = battle.participants.filter((p) => p.alive);
  if (aliveTeams(battle).length > 1) {
    const fighters = alive.map((p) => {
      let move = p.pending && p.pending.attackZone ? plain(p.pending) : null;
      if (!move) {
        move = autoMove(battle, p, rnd);
        log.push({ type: 'system', text: `${p.username} не встиг походити — б'є навмання.` });
      }
      // Ціль уже вибула — б'ємо іншого живого суперника.
      const enemies = enemiesOf(battle, p);
      let targetId = move.targetId;
      if (!enemies.some((e) => sameId(e.userId, targetId))) {
        targetId = enemies.length ? pick(enemies, rnd).userId : null;
      }
      return {
        id: String(p.userId),
        name: p.username,
        stats: plain(p.stats),
        hp: p.hp,
        maxHp: p.maxHp,
        targetId: targetId != null ? String(targetId) : null,
        attackZone: move.attackZone,
        blockZones: BLOCK_PAIRS[move.blockPair] || BLOCK_PAIRS['head-chest'],
        technique: move.technique || null,
        tactics: normTactics(plain(p.tactics)),
        effects: (p.effects || []).map((e) => ({ key: e.key, rounds: e.rounds })),
      };
    });

    const result = resolveMelee(fighters);
    log.push(...result.log);
    result.fighters.forEach((f) => {
      const p = alive.find((x) => String(x.userId) === f.id);
      p.hp = f.hp;
      p.tactics = f.tactics;
      p.effects = f.effects;
      if (p.hp <= 0) {
        p.alive = false;
        fallen.push(p);
        log.push({ type: 'system', text: `${p.username} падає без сил!` });
      }
    });
  }

  battle.participants.forEach((p) => {
    p.pending = null;
  });
  log.forEach((e) => battle.log.push({ round, ...e }));
  return { log, fallen, outcome: outcomeOf(battle) };
}

// Чи настав час рахувати раунд: усі живі походили або вийшов час.
function readyToResolve(battle, now = Date.now()) {
  if (battle.status !== 'active') return false;
  const waiting = battle.participants.filter((p) => p.alive && !(p.pending && p.pending.attackZone));
  if (!waiting.length) return true;
  return Boolean(battle.turnDeadline) && new Date(battle.turnDeadline).getTime() <= now;
}

// Підготувати учасника до бою зі знімка гравця.
function snapshotParticipant(p, user, { fists }, loadout) {
  const vitals = user.combatVitals({ fists });
  p.username = user.username;
  p.level = user.level;
  p.role = user.role;
  p.hp = Math.max(1, vitals.hp);
  p.maxHp = vitals.maxHp;
  p.stats = user.getCombatStats({ fists });
  p.techniques = loadout;
  p.tactics = emptyTactics();
  p.effects = [];
  p.alive = true;
  p.pending = null;
  p.idleRounds = 0;
  return p;
}

module.exports = {
  MODES,
  TEAM_NAMES,
  TURN_SECONDS,
  MAX_IDLE,
  WAITING_MINUTES,
  isFfa,
  sizeFor,
  teamLabel,
  findParticipant,
  enemiesOf,
  teamForJoin,
  canStart,
  aliveTeams,
  outcomeOf,
  rewardFor,
  injuryFor,
  autoMove,
  resolveGroupRound,
  readyToResolve,
  snapshotParticipant,
};
