// Здоров'я поза боєм: травми після поразки, повільне відновлення HP, платне лікування,
// розрив у рівнях між гравцями. Лише чисті функції — моделі й маршрути їх викликають.

const INJURY_MINUTES = 10;
// Травма слабшає силу, спритність та інтуїцію (витривалість і HP не чіпає).
const INJURIES = {
  light: { label: 'Легка травма', mult: 0.8 },
  heavy: { label: 'Важка травма', mult: 0.6 },
};
const INJURY_RANK = { light: 1, heavy: 2 };

// Відновлення HP від 0 до повного: 3 хв на 1 рівні, +2 хв за кожен наступний.
function regenFullMinutes(level) {
  return 3 + 2 * (Math.max(1, level) - 1);
}

// Швидке лікування за золото — з 3 рівня; ціна повного лікування росте з рівнем.
const QUICK_HEAL_LEVEL = 3;
function fullHealPrice(level) {
  return 20 + (level - QUICK_HEAL_LEVEL) * 15;
}

// Ціна лікування: частка від повної за відсотком втраченого HP, мінімум 5 золота.
// null — лікування за золото ще не відкрите (рівень нижче 3).
function healPrice(level, hp, maxHp) {
  if (level < QUICK_HEAL_LEVEL) return null;
  const missing = Math.max(0, maxHp - hp);
  if (!missing) return 0;
  return Math.max(5, Math.ceil((fullHealPrice(level) * missing) / maxHp));
}

function activeInjury(injury, now = Date.now()) {
  if (!injury || !injury.until || !INJURIES[injury.severity]) return null;
  return new Date(injury.until).getTime() > now ? injury : null;
}

// Нова травма: 10 хвилин від поразки; важча з двох лишається.
function nextInjury(current, severity, now = Date.now()) {
  const prev = activeInjury(current, now);
  const worst = prev && INJURY_RANK[prev.severity] > INJURY_RANK[severity] ? prev.severity : severity;
  return { severity: worst, until: new Date(now + INJURY_MINUTES * 60000) };
}

function injuredStats(stats, injury, now = Date.now()) {
  const inj = activeInjury(injury, now);
  if (!inj) return stats;
  const { mult } = INJURIES[inj.severity];
  const out = { ...stats };
  ['strength', 'agility', 'intuition'].forEach((k) => {
    out[k] = Math.max(1, Math.round(out[k] * mult));
  });
  return out;
}

function injuryView(injury, now = Date.now()) {
  const inj = activeInjury(injury, now);
  if (!inj) return null;
  const info = INJURIES[inj.severity];
  return {
    severity: inj.severity,
    label: info.label,
    percent: Math.round((1 - info.mult) * 100),
    until: new Date(inj.until).toISOString(),
  };
}

// Ліниве відновлення: скільки цілих HP набігло з hpAt. hpAt зсуваємо рівно на час
// цих HP, щоб дробові залишки не губилися між запитами.
function regenStep({ hp, maxHp, hpAt, level }, now = Date.now()) {
  if (hp >= maxHp || !hpAt) return { hp: Math.min(hp, maxHp), hpAt: new Date(now), gained: 0 };
  const msPerHp = (regenFullMinutes(level) * 60000) / maxHp;
  const since = now - new Date(hpAt).getTime();
  const gained = Math.min(maxHp - hp, Math.floor(Math.max(0, since) / msPerHp));
  if (!gained) return { hp, hpAt: new Date(hpAt), gained: 0 };
  const newHp = hp + gained;
  const nextAt = newHp >= maxHp ? now : new Date(hpAt).getTime() + gained * msPerHp;
  return { hp: newHp, hpAt: new Date(nextAt), gained };
}

// Звичайні гравці не б'ються між собою, якщо розрив у рівнях 4 і більше (адміністратори — без обмежень).
const LEVEL_GAP = 4;
function levelGapError(players) {
  const ordinary = players.filter((p) => p && p.role !== 'admin');
  if (ordinary.length < 2) return null;
  const levels = ordinary.map((p) => p.level);
  const min = Math.min(...levels);
  const max = Math.max(...levels);
  if (max - min < LEVEL_GAP) return null;
  return `Завеликий розрив у рівнях (${min} і ${max}): гравці можуть битися, лише якщо різниця менша за ${LEVEL_GAP}.`;
}

module.exports = {
  INJURY_MINUTES,
  INJURIES,
  regenFullMinutes,
  QUICK_HEAL_LEVEL,
  fullHealPrice,
  healPrice,
  activeInjury,
  nextInjury,
  injuredStats,
  injuryView,
  regenStep,
  LEVEL_GAP,
  levelGapError,
};
