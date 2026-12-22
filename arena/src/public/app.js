const state = {
  token: localStorage.getItem('combats_token') || '',
  user: null,
  bots: [],
  activeBattle: null,
  history: [],
  shopItems: [],
  shopFilter: 'all',
  pvpMyBattle: null,
  pvpChallenges: [],
  pvpHistory: [],
  pvpPollTimer: null,
  currentTab: 'arena',
  authMode: 'login',
  adminUsers: [],
  adminBots: [],
  adminItems: [],
  config: { sso: false, loginUrl: '/go/arena', siteUrl: '/' },
  study: null,
  quiz: null,
  quizResult: null,
  quizAnswer: null,
  // Прийоми: каталог (key → опис), вибір у слоти, вибраний на поточний хід.
  tech: null,
  techDraft: null,
  battleTechnique: null,
  pvpTechnique: null,
  pvpTechRound: null,
  weaponTypes: {},
  sets: {},
  // Групові бої: свій бій, бій, який доглядаємо (після вибуття чи кінця), заявки, історія.
  groupBattle: null,
  groupRecent: null,
  groupWatchId: null,
  groupOpen: [],
  groupHistory: [],
  groupPollTimer: null,
  groupTechnique: null,
  groupTechRound: null,
  groupTarget: null,
  groupDeadline: null,
  // Різниця годинників клієнта й сервера (для відліку відновлення HP).
  clockSkew: 0,
  userRef: null,
};

const TACTIC_KEYS = ['hit', 'crit', 'block', 'dodge', 'wound'];
const TACTIC_ICONS = { hit: '⚔️', crit: '💥', block: '🛡️', dodge: '💨', wound: '🩸' };
const TACTIC_NAMES = { hit: 'Удари', crit: 'Крити', block: 'Блоки', dodge: 'Ухилення', wound: 'Рани' };

const STAT_LABELS = {
  strength: 'Сила',
  agility: 'Спритність',
  intuition: 'Інтуїція',
  endurance: 'Витривалість',
};

const SLOT_LABELS = {
  weapon: 'Зброя',
  armor: 'Броня',
  helmet: 'Шолом',
  ring: 'Кільце',
};

const $ = (id) => document.getElementById(id);

function showToast(message, isError = false) {
  const el = $('toast');
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add('hidden'), 3200);
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  // Відносна адреса: арена може працювати як у корені домену, так і за адресою /arena/.
  const res = await fetch(path.replace(/^\//, ''), { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Помилка запиту');
  }
  return data;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ==================== WEAPON TYPES ====================

function weaponType(key) {
  return state.weaponTypes[key] || null;
}

// Тип зброї предмета: без типу — булава (як на сервері).
function itemWeaponKey(item) {
  return item?.slot === 'weapon' ? item.weaponType || 'mace' : null;
}

function weaponHtml(key, withFormula = true) {
  const w = weaponType(key);
  if (!w) return '';
  return `<div class="weapon-line"><strong>${escapeHtml(w.name)}</strong>${
    withFormula ? ` <span class="muted">· удар: ${escapeHtml(w.formula)}</span>` : ''
  }<div class="muted">${escapeHtml(w.trait)}</div></div>`;
}

function powerOf(stats, key) {
  const w = weaponType(key);
  if (!w) return stats.strength || 0;
  return Object.entries(w.power).reduce((sum, [k, c]) => sum + (stats[k] || 0) * c, 0);
}

// Та сама формула, що й combatEngine.damageRange.
function damageOf(stats, key) {
  const p = powerOf(stats, key);
  const min = Math.max(3, Math.round(p * 1.5) + (stats.damageMin || 0));
  const max = Math.max(min, Math.round(p * 2.4 + 4) + (stats.damageMax || 0));
  return { min, max };
}

// Яка буде шкода, якщо одягнути цю зброю замість поточної.
function damageWithWeapon(item) {
  const u = state.user;
  const eff = { ...(u.effectiveStats || u.stats) };
  const cur = u.equipment?.weapon?.bonuses || {};
  const next = item.bonuses || {};
  ['strength', 'agility', 'intuition', 'endurance', 'damageMin', 'damageMax'].forEach((k) => {
    eff[k] = (eff[k] || 0) - (cur[k] || 0) + (next[k] || 0);
  });
  return damageOf(eff, itemWeaponKey(item));
}

// ==================== SETS ====================

async function loadSets() {
  try {
    const data = await api('/api/game/sets');
    state.sets = Object.fromEntries(data.sets.map((x) => [x.key, x]));
    renderCharacter();
    updateItemSetHint();
  } catch (err) {
    showToast(err.message, true);
  }
}

// Скільки речей комплекту зараз одягнено.
function wornOfSet(key) {
  return (state.user?.sets || []).find((x) => x.key === key)?.count || 0;
}

function setTiersHtml(set, worn) {
  return set.tiers.map((t) => `<div class="set-tier${worn >= t.pieces ? ' on' : ''}">${t.pieces === set.size ? 'Повний набір' : `${t.pieces} речі`}: ${formatBonuses(t.bonuses)}</div>`).join('');
}

function setHtml(key) {
  const set = state.sets[key];
  if (!set) return '';
  const worn = wornOfSet(key);
  return `<div class="set-line"><strong>🧩 ${escapeHtml(set.name)}</strong> <span class="muted">одягнено ${worn} з ${set.size}</span>${setTiersHtml(set, worn)}</div>`;
}

async function loadWeaponTypes() {
  try {
    const data = await api('/api/game/weapon-types');
    state.weaponTypes = Object.fromEntries(data.types.map((t) => [t.key, t]));
    updateBotPreview();
    updateItemWeaponField();
    renderCharacter();
  } catch (err) {
    showToast(err.message, true);
  }
}

function formatBonuses(b = {}) {
  const parts = [];
  if (b.damageMin || b.damageMax) parts.push(`Шкода +${b.damageMin || 0}–${b.damageMax || 0}`);
  if (b.armor) parts.push(`Броня +${b.armor}`);
  if (b.strength) parts.push(`Сил +${b.strength}`);
  if (b.agility) parts.push(`Спр +${b.agility}`);
  if (b.intuition) parts.push(`Інт +${b.intuition}`);
  if (b.endurance) parts.push(`Вит +${b.endurance}`);
  return parts.length ? parts.join(' • ') : 'Без бонусів';
}

// ==================== AUTH ====================

function setAuthMode(mode) {
  state.authMode = mode;
  $('tab-login').classList.toggle('active', mode === 'login');
  $('tab-register').classList.toggle('active', mode === 'register');
  $('auth-submit').textContent =
    mode === 'login' ? 'Увійти на арену' : 'Створити персонажа і грати';
}

$('tab-login').addEventListener('click', () => setAuthMode('login'));
$('tab-register').addEventListener('click', () => setAuthMode('register'));

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = $('auth-username').value.trim();
  const password = $('auth-password').value;
  try {
    const endpoint = state.authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
    const data = await api(endpoint, {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('combats_token', data.token);
    showToast(state.authMode === 'login' ? 'Вітаємо на арені!' : 'Персонажа створено!');
    await enterApp();
  } catch (err) {
    showToast(err.message, true);
  }
});

$('btn-logout').addEventListener('click', () => {
  stopPvpPolling();
  stopGroupPolling();
  localStorage.removeItem('combats_token');
  state.token = '';
  state.user = null;
  state.activeBattle = null;
  state.pvpMyBattle = null;
  $('app-screen').classList.add('hidden');
  $('auth-screen').classList.remove('hidden');
});

// ==================== NAVIGATION ====================

function switchMainTab(tab) {
  state.currentTab = tab;
  ['arena', 'pvp', 'group', 'shop', 'study', 'admin'].forEach((t) => {
    $(`nav-${t}`).classList.toggle('active', t === tab);
    $(`view-${t}`).classList.toggle('hidden', t !== tab);
  });

  if (tab === 'pvp') {
    loadPvpState();
    startPvpPolling();
  } else {
    stopPvpPolling();
  }
  if (tab === 'group') {
    loadGroupState();
    startGroupPolling();
  } else {
    stopGroupPolling();
  }

  if (tab === 'shop') {
    loadShop();
  }
  if (tab === 'admin') {
    loadAdminData();
  }
  if (tab === 'study') {
    loadStudy();
    loadQuiz();
  }
}

$('nav-arena').addEventListener('click', () => switchMainTab('arena'));
$('nav-pvp').addEventListener('click', () => switchMainTab('pvp'));
$('nav-group').addEventListener('click', () => switchMainTab('group'));
$('nav-shop').addEventListener('click', () => switchMainTab('shop'));
$('nav-admin').addEventListener('click', () => switchMainTab('admin'));
$('nav-study').addEventListener('click', () => switchMainTab('study'));

// ==================== CHARACTER & ARENA (PvE) ====================

function renderCharacter() {
  const u = state.user;
  if (!u) return;

  const eff = u.effectiveStats || { ...u.stats, damageMin: 0, damageMax: 0, armor: 0 };

  $('header-user').textContent = `${u.username} • Рів. ${u.level} • ${u.gold} зол. (${u.role})`;
  $('nav-admin').classList.toggle('hidden', u.role !== 'admin');
  $('nav-study').classList.toggle('hidden', !u.linked || u.role === 'admin');

  $('char-name').textContent = u.username;
  $('char-level').textContent = `Рівень ${u.level}`;
  renderVitals();

  const nextXp = u.nextLevelXp || u.level * 100;
  $('char-xp-text').textContent = `${u.xp} / ${nextXp}`;
  $('char-xp-bar').style.width = `${Math.max(0, Math.min(100, (u.xp / nextXp) * 100))}%`;

  $('char-gold').textContent = u.gold;
  $('char-wins').textContent = u.wins;
  $('char-losses').textContent = u.losses;
  $('char-free-stats').textContent = `Вільних: ${u.freeStats}`;

  const list = $('char-stats-list');
  list.innerHTML = '';
  Object.entries(STAT_LABELS).forEach(([key, label]) => {
    const baseVal = u.stats[key];
    const bonus = (eff[key] || baseVal) - baseVal;
    const li = document.createElement('li');
    li.innerHTML = `
      <span>${label}</span>
      <div>
        <strong>${baseVal}</strong>${bonus > 0 ? ` <span class="bonus-tag">(+${bonus})</span>` : ''}
        ${
          u.freeStats > 0
            ? `<button class="btn btn-primary btn-xs" data-alloc="${key}">+1</button>`
            : ''
        }
      </div>
    `;
    list.appendChild(li);
  });

  list.querySelectorAll('[data-alloc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const data = await api('/api/game/stats/allocate', {
          method: 'POST',
          body: JSON.stringify({ stat: btn.dataset.alloc }),
        });
        state.user = data.user;
        renderCharacter();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  const dmg = u.damage || damageOf(eff, eff.weaponType || 'fists');
  $('char-combat-summary').innerHTML = `
    <span>Шкода: <strong>${dmg.min}–${dmg.max}</strong></span>
    <span>Броня: <strong>${eff.armor || 0}</strong></span>
  `;
  $('char-weapon-type').innerHTML = weaponHtml(eff.weaponType || 'fists');
  $('char-sets').innerHTML = (u.sets || []).map((x) => {
    const set = state.sets[x.key];
    return set ? `<div class="set-line"><strong>🧩 ${escapeHtml(set.name)}</strong> <span class="muted">${x.count} з ${set.size}</span>${setTiersHtml(set, x.count)}</div>` : '';
  }).join('');

  const eqList = $('char-equipped-list');
  eqList.innerHTML = '';
  Object.entries(SLOT_LABELS).forEach(([slot, label]) => {
    const item = u.equipment?.[slot];
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="muted">${label}</span>
      <strong>${item ? escapeHtml(item.name) : '—'}</strong>
    `;
    eqList.appendChild(li);
  });
}

// ---- Здоров'я поза боєм: відновлення з часом, травма, лікування ----

function fmtClock(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

// Оцінка HP зараз (сервер рахує так само: services/vitals.js → regenStep).
function estimateHp(u) {
  if (state.userRef !== u) {
    state.userRef = u;
    state.clockSkew = u.regen?.serverNow ? Date.now() - u.regen.serverNow : 0;
  }
  if (!u.regen || !u.regen.hpAt || u.hp >= u.maxHp) return u.hp;
  const msPerHp = (u.regen.fullMinutes * 60000) / u.maxHp;
  const since = Date.now() - state.clockSkew - new Date(u.regen.hpAt).getTime();
  return Math.min(u.maxHp, u.hp + Math.floor(Math.max(0, since) / msPerHp));
}

function healPriceFor(u, hp) {
  if (u.role === 'admin') return 0;
  if (!u.regen?.fullHealPrice) return null;
  const missing = u.maxHp - hp;
  if (missing <= 0) return 0;
  return Math.max(5, Math.ceil((u.regen.fullHealPrice * missing) / u.maxHp));
}

function renderVitals() {
  const u = state.user;
  if (!u) return;
  const hp = estimateHp(u);
  $('char-hp-text').textContent = `${hp} / ${u.maxHp}`;
  $('char-hp-bar').style.width = `${Math.max(0, Math.min(100, (hp / u.maxHp) * 100))}%`;

  const lines = [];
  if (u.injury) {
    const left = new Date(u.injury.until).getTime() - (Date.now() - state.clockSkew);
    if (left > 0) {
      lines.push(`<div class="injury-line">🤕 ${escapeHtml(u.injury.label)}: −${u.injury.percent}% сили, спритності й інтуїції ще ${fmtClock(left)}</div>`);
    }
  }
  if (hp < u.maxHp && u.regen) {
    const msPerHp = (u.regen.fullMinutes * 60000) / u.maxHp;
    lines.push(`<div class="muted">❤️ Відновлюється само: до повного ≈ ${fmtClock((u.maxHp - hp) * msPerHp)} (з нуля — ${u.regen.fullMinutes} хв)</div>`);
  }
  $('char-vitals').innerHTML = lines.join('');

  const btn = $('btn-heal');
  const price = healPriceFor(u, hp);
  if (u.role === 'admin') {
    btn.textContent = '⚡ Миттєве відновлення (адмін)';
    btn.disabled = hp >= u.maxHp && !u.injury;
  } else if (price == null) {
    btn.textContent = `💰 Лікування за золото — з ${u.regen?.quickHealLevel || 3} рівня`;
    btn.disabled = true;
  } else {
    btn.textContent = hp >= u.maxHp ? 'Здоров\'я повне' : `💰 Вилікуватися за ${price} зол.`;
    btn.disabled = hp >= u.maxHp || u.gold < price;
  }
}

// Щосекунди: відлік HP і травми, таймер ходу групового бою.
setInterval(() => {
  if (!state.user) return;
  renderVitals();
  if (state.groupDeadline && state.currentTab === 'group') {
    const el = $('group-timer');
    if (el) el.textContent = `⏱ ${fmtClock(state.groupDeadline - Date.now())}`;
  }
}, 1000);

$('btn-heal').addEventListener('click', async () => {
  try {
    const data = await api('/api/game/heal', { method: 'POST' });
    state.user = data.user;
    renderCharacter();
    showToast(data.price ? `Здоров'я відновлено за ${data.price} золота` : 'Здоров\'я повністю відновлено!');
  } catch (err) {
    showToast(err.message, true);
  }
});

// Те саме, що botAI.cunningOf: задана хитрість або за рівнем.
function cunningOf(bot) {
  if (typeof bot.cunning === 'number') return bot.cunning;
  return Math.min(0.85, Math.max(0, (bot.level || 1) - 1) * 0.1);
}

function cunningText(bot) {
  const c = Math.round(cunningOf(bot) * 100);
  if (c === 0) return '🎲 Б\'є навмання';
  if (c < 30) return `🧠 Хитрість ${c}%: іноді помічає повтори`;
  if (c < 60) return `🧠 Хитрість ${c}%: не повторюйтеся`;
  return `🧠 Хитрість ${c}%: читає ваші звички`;
}

function renderBots() {
  const grid = $('bots-grid');
  grid.innerHTML = '';
  if (!state.bots.length) {
    grid.innerHTML = '<div class="muted">Немає активних ботів. Додайте їх в адмін-панелі.</div>';
    return;
  }

  state.bots.forEach((bot) => {
    const card = document.createElement('div');
    card.className = 'bot-card';
    card.innerHTML = `
      <div>
        <h3>${escapeHtml(bot.name)}</h3>
        <div class="bot-meta">${escapeHtml(bot.title)} • Рівень ${bot.level}</div>
        <div class="bot-meta">HP: ${bot.maxHp} | Сил: ${bot.stats.strength} | Спр: ${bot.stats.agility} | Інт: ${bot.stats.intuition} | Вит: ${bot.stats.endurance}</div>
        <div class="bot-meta">Зброя: ${escapeHtml(weaponType(bot.weaponType || 'fists')?.name || '—')}</div>
        <div class="bot-meta" title="Як часто бот помічає ваші звички: куди ви б'єте і що блокуєте">${cunningText(bot)}</div>
        <div class="bot-meta">Нагорода: +${bot.rewardXp} XP, +${bot.rewardGold} золота</div>
      </div>
      <button class="btn btn-primary btn-sm" data-fight-bot="${bot._id}">В бій!</button>
    `;
    grid.appendChild(card);
  });

  grid.querySelectorAll('[data-fight-bot]').forEach((btn) => {
    btn.addEventListener('click', () => startBattle(btn.dataset.fightBot));
  });
}

function renderHistory() {
  const container = $('battle-history');
  container.innerHTML = '';
  if (!state.history.length) {
    container.innerHTML = '<div class="muted">Історія боїв поки порожня.</div>';
    return;
  }
  const statusMap = {
    won: { label: 'Перемога', cls: 'status-won' },
    lost: { label: 'Поразка', cls: 'status-lost' },
    draw: { label: 'Нічия', cls: 'status-draw' },
  };
  state.history.forEach((item) => {
    const st = statusMap[item.status] || { label: item.status, cls: '' };
    const div = document.createElement('div');
    div.className = 'history-item';
    div.innerHTML = `
      <span>vs ${escapeHtml(item.botName)} [Рів. ${item.botLevel}] (${item.round} раунд.)</span>
      <span class="${st.cls}">${st.label}${item.reward?.xp ? ` (+${item.reward.xp} XP)` : ''}</span>
    `;
    container.appendChild(div);
  });
}

function renderBattle() {
  const battle = state.activeBattle;
  if (!battle) {
    $('bot-lobby').classList.remove('hidden');
    $('battle-arena').classList.add('hidden');
    return;
  }

  $('bot-lobby').classList.add('hidden');
  $('battle-arena').classList.remove('hidden');

  $('battle-round').textContent = `${battle.round}${battle.fists ? ' • 🥊 кулачний' : ''}`;
  $('vs-player-name').textContent = `${state.user.username} [Рів. ${state.user.level}]`;
  $('vs-player-hp').textContent = `${battle.playerHp} / ${battle.playerMaxHp}`;
  $('vs-player-bar').style.width = `${Math.max(0, (battle.playerHp / battle.playerMaxHp) * 100)}%`;

  $('vs-bot-name').textContent = `${battle.botName} [Рів. ${battle.botLevel}]`;
  $('vs-bot-hp').textContent = `${battle.botHp} / ${battle.botMaxHp}`;
  $('vs-bot-bar').style.width = `${Math.max(0, (battle.botHp / battle.botMaxHp) * 100)}%`;

  const isActive = battle.status === 'active';
  $('battle-controls').classList.toggle('hidden', !isActive);
  $('battle-action-row').classList.toggle('hidden', !isActive);
  $('btn-flee').classList.toggle('hidden', !isActive);
  $('battle-finish-banner').classList.toggle('hidden', isActive);

  if (!isActive) {
    if (battle.status === 'won') {
      $('battle-finish-text').textContent = `Перемога! +${battle.reward?.xp || 0} XP та +${battle.reward?.gold || 0} золота.`;
    } else if (battle.status === 'lost') {
      $('battle-finish-text').textContent = 'Поразка! Легка травма на 10 хв. HP відновлюється само — зачекайте або вилікуйтеся.';
    } else {
      $('battle-finish-text').textContent = 'Нічия!';
    }
  }

  if (isActive) {
    const mine = battle.playerTechniques?.length ? battle.playerTechniques : state.user.techniques || [];
    renderTactics('battle-my-tactics', 'Ваші очки тактик', battle.playerTactics, effectsOf(battle.playerEffects));
    renderTactics('battle-enemy-tactics', `Очки ${battle.botName}`, battle.botTactics, effectsOf(battle.botEffects));
    renderTechBar('battle-techniques', mine, battle.playerTactics, state.battleTechnique, (key) => {
      state.battleTechnique = key;
      renderBattle();
    });
  }
  ['battle-my-tactics', 'battle-enemy-tactics', 'battle-techniques'].forEach((id) => $(id).classList.toggle('hidden', !isActive));

  const logEl = $('combat-log');
  logEl.innerHTML = '';
  [...battle.log].reverse().forEach((entry) => {
    const row = document.createElement('div');
    row.className = `log-entry log-${entry.type}`;
    row.textContent = `[Раунд ${entry.round}] ${entry.text}`;
    logEl.appendChild(row);
  });
}

async function startBattle(botId) {
  try {
    const data = await api('/api/game/battles/start', {
      method: 'POST',
      body: JSON.stringify({ botId, fists: $('pve-fists').checked }),
    });
    state.activeBattle = data.battle;
    state.user = data.user;
    renderCharacter();
    renderBattle();
  } catch (err) {
    showToast(err.message, true);
  }
}

$('btn-turn').addEventListener('click', async () => {
  if (!state.activeBattle) return;
  const attackZone = document.querySelector('input[name="attackZone"]:checked')?.value;
  const blockPair = document.querySelector('input[name="blockPair"]:checked')?.value;
  try {
    const data = await api(`/api/game/battles/${state.activeBattle._id}/turn`, {
      method: 'POST',
      body: JSON.stringify({ attackZone, blockPair, technique: state.battleTechnique }),
    });
    state.battleTechnique = null;
    state.activeBattle = data.battle;
    state.user = data.user;
    renderCharacter();
    renderBattle();
  } catch (err) {
    showToast(err.message, true);
  }
});

$('btn-flee').addEventListener('click', async () => {
  if (!state.activeBattle) return;
  try {
    const data = await api(`/api/game/battles/${state.activeBattle._id}/flee`, {
      method: 'POST',
    });
    state.activeBattle = data.battle;
    state.user = data.user;
    renderCharacter();
    renderBattle();
  } catch (err) {
    showToast(err.message, true);
  }
});

$('btn-back-lobby').addEventListener('click', async () => {
  state.activeBattle = null;
  await loadGameState();
});

// ==================== TACTICS & TECHNIQUES ====================

function techInfo(key) {
  return state.tech?.byKey?.[key] || null;
}

function techName(key) {
  return techInfo(key)?.name || key;
}

function costHtml(cost = {}) {
  return Object.entries(cost)
    .map(([k, v]) => `<span class="tech-cost" title="${TACTIC_NAMES[k] || k}">${TACTIC_ICONS[k] || k}${v}</span>`)
    .join(' ');
}

function canAffordTech(tactics, key) {
  const info = techInfo(key);
  if (!info) return false;
  return Object.entries(info.cost).every(([k, v]) => (tactics?.[k] || 0) >= v);
}

// Ефекти з документа бою PvE: [{ key, rounds }] → з назвами.
function effectsOf(effects) {
  return (effects || []).filter((e) => e.rounds > 0).map((e) => ({ ...e, name: techName(e.key) }));
}

function renderTactics(id, title, tactics = {}, effects = [], note = '') {
  const el = $(id);
  const cap = state.tech?.tactics?.cap || 25;
  el.innerHTML = `
    <div class="tactics-title">${escapeHtml(title)}</div>
    <div class="tactics-row">
      ${TACTIC_KEYS.map((k) => `
        <span class="tactic" title="${TACTIC_NAMES[k]} (до ${cap})">${TACTIC_ICONS[k]} <strong>${tactics?.[k] || 0}</strong></span>
      `).join('')}
    </div>
    ${effects.length ? `<div class="tactics-effects">${effects.map((e) => `<span class="badge">${escapeHtml(e.name)}: ${e.rounds} р.</span>`).join(' ')}</div>` : ''}
    ${note ? `<div class="muted tactics-note">${escapeHtml(note)}</div>` : ''}
  `;
}

// Кнопки прийомів у бою: можна вибрати один на хід, повторне натискання знімає вибір.
function renderTechBar(id, keys, tactics, selected, onSelect) {
  const el = $(id);
  if (!keys.length) {
    el.innerHTML = '<div class="muted">Прийомів у слотах немає — оберіть їх у лобі арени.</div>';
    return;
  }
  el.innerHTML = `
    <div class="tech-bar-title">Прийом на цей хід ${selected ? `— <strong>${escapeHtml(techName(selected))}</strong>` : '<span class="muted">(не обов\'язково)</span>'}</div>
    <div class="tech-bar-row">
      ${keys.map((key) => {
        const info = techInfo(key);
        const ok = canAffordTech(tactics, key);
        return `<button type="button" class="tech-btn${selected === key ? ' selected' : ''}" data-tech="${key}" ${ok ? '' : 'disabled'}
          title="${escapeHtml(info?.desc || '')}">
          <span class="tech-name">${escapeHtml(info?.name || key)}</span>
          <span class="tech-costs">${costHtml(info?.cost)}</span>
        </button>`;
      }).join('')}
    </div>
  `;
  el.querySelectorAll('[data-tech]').forEach((btn) => {
    btn.addEventListener('click', () => onSelect(selected === btn.dataset.tech ? null : btn.dataset.tech));
  });
}

async function loadTechniques() {
  try {
    const data = await api('/api/game/techniques');
    data.byKey = Object.fromEntries(data.catalog.map((t) => [t.key, t]));
    state.tech = data;
    state.techDraft = [...data.equipped];
    renderTechCatalog();
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderTechCatalog() {
  const t = state.tech;
  const el = $('tech-catalog');
  if (!t) return;
  const draft = state.techDraft || [];
  $('tech-slots').textContent = `${draft.length} / ${t.slots}`;
  const changed = draft.join(',') !== t.equipped.join(',');
  $('btn-tech-save').disabled = !changed;
  el.innerHTML = t.catalog.map((item) => {
    const on = draft.includes(item.key);
    const full = !on && draft.length >= t.slots;
    const disabled = !item.unlocked || full;
    const lock = !item.unlocked
      ? `<div class="tech-lock">🔒 ${escapeHtml(item.reason)}</div>`
      : item.study ? '<div class="tech-study">📚 За навчання</div>' : '';
    return `
      <label class="tech-card${on ? ' on' : ''}${item.unlocked ? '' : ' locked'}">
        <div class="tech-card-head">
          <input type="checkbox" data-tech-pick="${item.key}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''} />
          <strong>${escapeHtml(item.name)}</strong>
          <span class="tech-costs">${costHtml(item.cost)}</span>
        </div>
        <div class="tech-desc">${escapeHtml(item.desc)}</div>
        ${lock}
      </label>
    `;
  }).join('');
  el.querySelectorAll('[data-tech-pick]').forEach((box) => {
    box.addEventListener('change', () => {
      const key = box.dataset.techPick;
      state.techDraft = box.checked
        ? [...state.techDraft.filter((k) => k !== key), key]
        : state.techDraft.filter((k) => k !== key);
      renderTechCatalog();
    });
  });
}

$('btn-tech-save').addEventListener('click', async () => {
  try {
    const data = await api('/api/game/techniques', {
      method: 'POST',
      body: JSON.stringify({ equipped: state.techDraft || [] }),
    });
    state.user = data.user;
    state.tech.equipped = data.equipped;
    state.techDraft = [...data.equipped];
    renderTechCatalog();
    showToast('Прийоми збережено. Діють з наступного бою.');
  } catch (err) {
    showToast(err.message, true);
  }
});

// ==================== SHOP & EQUIPMENT ====================

async function loadShop() {
  try {
    const [meData, shopData] = await Promise.all([
      api('/api/auth/me'),
      api('/api/shop/items'),
    ]);
    state.user = meData.user;
    state.shopItems = shopData.items;
    renderCharacter();
    renderShopAndGear();
  } catch (err) {
    showToast(err.message, true);
  }
}

$('shop-filters').querySelectorAll('[data-slot-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.shopFilter = btn.dataset.slotFilter;
    $('shop-filters')
      .querySelectorAll('[data-slot-filter]')
      .forEach((b) => b.classList.toggle('active', b === btn));
    renderShopAndGear();
  });
});

function weaponCompareHtml(item) {
  const now = state.user.damage || damageOf(state.user.effectiveStats || state.user.stats, 'fists');
  const next = damageWithWeapon(item);
  const diff = (next.min + next.max) - (now.min + now.max);
  const cls = diff > 0 ? 'dmg-up' : diff < 0 ? 'dmg-down' : 'muted';
  return `${weaponHtml(itemWeaponKey(item))}
    <div class="bot-meta">З нею ваша шкода: <strong class="${cls}">${next.min}–${next.max}</strong> (зараз ${now.min}–${now.max})</div>`;
}

function renderShopAndGear() {
  const u = state.user;
  if (!u) return;

  $('shop-gold').textContent = u.gold;

  // Equipped slots
  const slotsEl = $('equipment-slots');
  slotsEl.innerHTML = '';
  Object.entries(SLOT_LABELS).forEach(([slot, label]) => {
    const item = u.equipment?.[slot];
    const row = document.createElement('div');
    row.className = 'slot-row';
    row.innerHTML = `
      <div>
        <div class="muted">${label}</div>
        <strong>${item ? escapeHtml(item.name) : 'Порожньо'}</strong>
        ${item ? `<div class="bonus-tag">${formatBonuses(item.bonuses)}</div>` : ''}
        ${item && slot === 'weapon' ? weaponHtml(itemWeaponKey(item), false) : ''}
        ${item?.set && state.sets[item.set] ? `<div class="set-line"><strong>🧩 ${escapeHtml(state.sets[item.set].name)}</strong></div>` : ''}
      </div>
      ${
        item
          ? `<button class="btn btn-ghost btn-xs" data-unequip="${slot}">Зняти</button>`
          : ''
      }
    `;
    slotsEl.appendChild(row);
  });

  slotsEl.querySelectorAll('[data-unequip]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await api(`/api/shop/unequip/${btn.dataset.unequip}`, { method: 'POST' });
        state.user = res.user;
        renderCharacter();
        renderShopAndGear();
        showToast('Спорядження знято');
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  // Inventory
  const invEl = $('inventory-list');
  invEl.innerHTML = '';
  const inv = u.inventory || [];
  if (!inv.length) {
    invEl.innerHTML = '<div class="muted">Інвентар порожній. Купіть спорядження у лавці!</div>';
  } else {
    inv.forEach((item) => {
      if (!item || !item._id) return;
      const equippedId = u.equipment?.[item.slot]?._id;
      const isEquipped = equippedId && equippedId === item._id;
      const row = document.createElement('div');
      row.className = 'inv-row';
      row.innerHTML = `
        <div>
          <strong>${escapeHtml(item.name)}</strong> <span class="muted">(${SLOT_LABELS[item.slot]})</span>
          <div class="bonus-tag">${formatBonuses(item.bonuses)}</div>
          ${item.slot === 'weapon' ? weaponHtml(itemWeaponKey(item), false) : ''}
          ${item.set && state.sets[item.set] ? `<div class="set-line"><strong>🧩 ${escapeHtml(state.sets[item.set].name)}</strong></div>` : ''}
        </div>
        <div class="action-group">
          ${
            isEquipped
              ? '<span class="badge badge-gold">Одягнено</span>'
              : `<button class="btn btn-primary btn-xs" data-equip="${item._id}">Одягнути</button>`
          }
          <button class="btn btn-danger btn-xs" data-sell="${item._id}">Продати (+${Math.max(1, Math.floor(item.price * 0.5))})</button>
        </div>
      `;
      invEl.appendChild(row);
    });

    invEl.querySelectorAll('[data-equip]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api(`/api/shop/equip/${btn.dataset.equip}`, { method: 'POST' });
          state.user = res.user;
          renderCharacter();
          renderShopAndGear();
          showToast('Предмет одягнено!');
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    invEl.querySelectorAll('[data-sell]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api(`/api/shop/sell/${btn.dataset.sell}`, { method: 'POST' });
          state.user = res.user;
          renderCharacter();
          renderShopAndGear();
          showToast(`Продано за +${res.refund} золота`);
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  // Shop catalog
  const grid = $('shop-items-grid');
  grid.innerHTML = '';
  const ownedIds = new Set(inv.map((i) => i?._id).filter(Boolean));
  const items = state.shopItems
    .filter((it) => state.shopFilter === 'all'
      || (state.shopFilter === 'sets' ? Boolean(it.set) : it.slot === state.shopFilter))
    // У фільтрі «Комплекти» — речі одного комплекту поруч.
    .sort((a, b) => (state.shopFilter === 'sets' ? (a.minLevel - b.minLevel) || String(a.set).localeCompare(String(b.set)) : 0));

  items.forEach((item) => {
    const owned = ownedIds.has(item._id);
    const canAfford = u.gold >= item.price;
    const card = document.createElement('div');
    card.className = 'bot-card';
    card.innerHTML = `
      <div>
        <h3>${escapeHtml(item.name)}</h3>
        <div class="bot-meta">${SLOT_LABELS[item.slot]} • Мін. рівень: ${item.minLevel}</div>
        <div class="bonus-tag" style="margin: 4px 0;">${formatBonuses(item.bonuses)}</div>
        ${item.slot === 'weapon' ? weaponCompareHtml(item) : ''}
        ${item.set ? setHtml(item.set) : ''}
        <div class="bot-meta">${escapeHtml(item.description || '')}</div>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
        <strong>${item.price} зол.</strong>
        <button class="btn btn-primary btn-sm" data-buy="${item._id}" ${owned || !canAfford ? 'disabled' : ''}>
          ${owned ? 'В інвентарі' : canAfford ? 'Купити' : 'Мало золота'}
        </button>
      </div>
    `;
    grid.appendChild(card);
  });

  grid.querySelectorAll('[data-buy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await api(`/api/shop/buy/${btn.dataset.buy}`, { method: 'POST' });
        state.user = res.user;
        renderCharacter();
        renderShopAndGear();
        showToast(`Куплено: ${res.item.name}`);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

// ==================== PvP ARENA ====================

function startPvpPolling() {
  stopPvpPolling();
  state.pvpPollTimer = setInterval(() => {
    if (state.currentTab === 'pvp' && state.token) {
      loadPvpState(true);
    }
  }, 2500);
}

function stopPvpPolling() {
  if (state.pvpPollTimer) {
    clearInterval(state.pvpPollTimer);
    state.pvpPollTimer = null;
  }
}

async function loadPvpState(silent = false) {
  try {
    const data = await api('/api/pvp/state');
    state.user = data.user;
    state.pvpMyBattle = data.myBattle;
    state.pvpChallenges = data.openChallenges;
    state.pvpHistory = data.history;
    renderCharacter();
    renderPvp();
  } catch (err) {
    if (!silent) showToast(err.message, true);
  }
}

function renderPvp() {
  const b = state.pvpMyBattle;

  if (b && (b.status === 'active' || b.status === 'finished')) {
    $('pvp-lobby').classList.add('hidden');
    $('pvp-arena').classList.remove('hidden');

    $('pvp-round').textContent = `${b.round}${b.fists ? ' • 🥊 кулачний' : ''}`;
    $('pvp-c-name').textContent = `${b.challengerName} [Рів. ${b.challengerLevel}]`;
    $('pvp-c-hp').textContent = `${b.challengerHp} / ${b.challengerMaxHp}`;
    $('pvp-c-bar').style.width = `${Math.max(0, (b.challengerHp / b.challengerMaxHp) * 100)}%`;

    $('pvp-o-name').textContent = `${b.opponentName} [Рів. ${b.opponentLevel}]`;
    $('pvp-o-hp').textContent = `${b.opponentHp} / ${b.opponentMaxHp}`;
    $('pvp-o-bar').style.width = `${Math.max(0, (b.opponentHp / b.opponentMaxHp) * 100)}%`;

    const isActive = b.status === 'active';
    $('btn-pvp-flee').classList.toggle('hidden', !isActive);
    $('pvp-controls').classList.toggle('hidden', !isActive || b.myMoveSubmitted);
    $('pvp-action-row').classList.toggle('hidden', !isActive || b.myMoveSubmitted);
    $('pvp-finish-banner').classList.toggle('hidden', isActive);

    const statusBanner = $('pvp-status-banner');
    if (isActive) {
      statusBanner.classList.remove('hidden');
      if (b.myMoveSubmitted) {
        statusBanner.textContent = '⏳ Ваш хід прийнято. Очікуємо вибір суперника...';
      } else if (b.opponentMoveSubmitted) {
        statusBanner.textContent = '⚡ Суперник уже зробив хід! Оберіть удар і блок.';
      } else {
        statusBanner.textContent = '⚔️ Оберіть зону удару та блок для цього раунду.';
      }
    } else {
      statusBanner.classList.add('hidden');
      $('pvp-finish-text').textContent = b.isDraw
        ? 'PvP дуель завершилась нічиєю!'
        : `Переможець дуелі: ${b.winnerName}!${String(b.winnerId) !== String(state.user.id) ? ' Ви отримали легку травму на 10 хв.' : ''}`;
    }

    if (state.pvpTechRound !== b.round) {
      state.pvpTechRound = b.round;
      state.pvpTechnique = null;
    }
    const showTech = isActive;
    ['pvp-my-tactics', 'pvp-enemy-tactics'].forEach((id) => $(id).classList.toggle('hidden', !showTech));
    $('pvp-techniques').classList.toggle('hidden', !showTech || b.myMoveSubmitted);
    if (showTech) {
      const enemyName = b.isChallenger ? b.opponentName : b.challengerName;
      const pending = b.myMoveSubmitted && b.myPendingTechnique
        ? `Прийом на цей раунд: «${techName(b.myPendingTechnique)}»`
        : '';
      renderTactics('pvp-my-tactics', 'Ваші очки тактик', b.myTactics, b.myEffects, pending);
      renderTactics('pvp-enemy-tactics', `Очки ${enemyName || 'суперника'}`, b.opponentTactics, b.opponentEffects);
      if (!b.myMoveSubmitted) {
        renderTechBar('pvp-techniques', b.myTechniques || [], b.myTactics, state.pvpTechnique, (key) => {
          state.pvpTechnique = key;
          renderPvp();
        });
      }
    }

    const logEl = $('pvp-log');
    logEl.innerHTML = '';
    [...b.log].reverse().forEach((entry) => {
      const row = document.createElement('div');
      row.className = `log-entry log-${entry.type}`;
      row.textContent = `[Раунд ${entry.round}] ${entry.text}`;
      logEl.appendChild(row);
    });
    return;
  }

  $('pvp-lobby').classList.remove('hidden');
  $('pvp-arena').classList.add('hidden');

  const isWaiting = Boolean(b && b.status === 'waiting');
  $('pvp-waiting-box').classList.toggle('hidden', !isWaiting);
  $('btn-pvp-create').disabled = isWaiting;

  const list = $('pvp-challenges-list');
  list.innerHTML = '';
  if (!state.pvpChallenges.length) {
    list.innerHTML = '<div class="muted">Відкритих викликів поки немає. Киньте виклик першим або відкрийте гру в іншому вікні під другим гравцем!</div>';
  } else {
    state.pvpChallenges.forEach((ch) => {
      const isMine = ch.challengerId === state.user.id;
      const card = document.createElement('div');
      card.className = 'bot-card';
      card.innerHTML = `
        <div>
          <h3>${escapeHtml(ch.challengerName)}</h3>
          <div class="bot-meta">Рівень ${ch.challengerLevel} • HP: ${ch.challengerHp}/${ch.challengerMaxHp}</div>
          ${ch.fists ? '<div class="bot-meta">🥊 Кулачний бій: без речей і зброї</div>' : ''}
          ${!isMine && ch.blockedReason ? `<div class="bot-meta warn-text">${escapeHtml(ch.blockedReason)}</div>` : ''}
        </div>
        ${
          isMine
            ? '<span class="badge badge-gold">Ваша заявка</span>'
            : `<button class="btn btn-primary btn-sm" data-accept-pvp="${ch.id}" ${ch.blockedReason ? 'disabled' : ''}>Прийняти бій!</button>`
        }
      `;
      list.appendChild(card);
    });

    list.querySelectorAll('[data-accept-pvp]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api(`/api/pvp/challenges/${btn.dataset.acceptPvp}/accept`, {
            method: 'POST',
          });
          state.pvpMyBattle = res.battle;
          renderPvp();
          showToast('PvP дуель розпочато!');
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  const histEl = $('pvp-history');
  histEl.innerHTML = '';
  if (!state.pvpHistory.length) {
    histEl.innerHTML = '<div class="muted">Ви ще не брали участі у PvP дуелях.</div>';
  } else {
    state.pvpHistory.forEach((h) => {
      const won = h.winnerId === state.user.id;
      const cls = h.isDraw ? 'status-draw' : won ? 'status-won' : 'status-lost';
      const label = h.isDraw ? 'Нічия' : won ? 'Перемога' : 'Поразка';
      const div = document.createElement('div');
      div.className = 'history-item';
      div.innerHTML = `
        <span>${escapeHtml(h.challengerName)} vs ${escapeHtml(h.opponentName || '—')} (${h.round} раунд.)</span>
        <span class="${cls}">${label}</span>
      `;
      histEl.appendChild(div);
    });
  }
}

$('btn-pvp-create').addEventListener('click', async () => {
  try {
    const res = await api('/api/pvp/challenges', { method: 'POST', body: JSON.stringify({ fists: $('pvp-fists').checked }) });
    state.pvpMyBattle = res.battle;
    showToast('Заявку на PvP створено');
    await loadPvpState();
  } catch (err) {
    showToast(err.message, true);
  }
});

$('btn-pvp-cancel').addEventListener('click', async () => {
  if (!state.pvpMyBattle) return;
  try {
    await api(`/api/pvp/challenges/${state.pvpMyBattle.id}/cancel`, { method: 'POST' });
    state.pvpMyBattle = null;
    showToast('Заявку скасовано');
    await loadPvpState();
  } catch (err) {
    showToast(err.message, true);
  }
});

$('btn-pvp-refresh').addEventListener('click', () => loadPvpState());

$('btn-pvp-turn').addEventListener('click', async () => {
  if (!state.pvpMyBattle) return;
  const attackZone = document.querySelector('input[name="pvpAttackZone"]:checked')?.value;
  const blockPair = document.querySelector('input[name="pvpBlockPair"]:checked')?.value;
  try {
    const res = await api(`/api/pvp/battles/${state.pvpMyBattle.id}/turn`, {
      method: 'POST',
      body: JSON.stringify({ attackZone, blockPair, technique: state.pvpTechnique }),
    });
    state.pvpTechnique = null;
    state.pvpMyBattle = res.battle;
    state.user = res.user;
    renderCharacter();
    renderPvp();
  } catch (err) {
    showToast(err.message, true);
  }
});

$('btn-pvp-flee').addEventListener('click', async () => {
  if (!state.pvpMyBattle) return;
  try {
    const res = await api(`/api/pvp/battles/${state.pvpMyBattle.id}/flee`, { method: 'POST' });
    state.pvpMyBattle = res.battle;
    state.user = res.user;
    renderCharacter();
    renderPvp();
  } catch (err) {
    showToast(err.message, true);
  }
});

$('btn-pvp-back').addEventListener('click', async () => {
  state.pvpMyBattle = null;
  await loadPvpState();
});

// ==================== ГРУПОВІ БОЇ ====================

const GROUP_RESULT = {
  won: { label: 'Перемога', cls: 'status-won' },
  lost: { label: 'Поразка', cls: 'status-lost' },
  fled: { label: 'Втеча', cls: 'status-lost' },
  draw: { label: 'Нічия', cls: 'status-draw' },
};

function startGroupPolling() {
  stopGroupPolling();
  state.groupPollTimer = setInterval(() => {
    if (state.currentTab === 'group' && state.token) loadGroupState(true);
  }, 2500);
}

function stopGroupPolling() {
  if (state.groupPollTimer) {
    clearInterval(state.groupPollTimer);
    state.groupPollTimer = null;
  }
}

async function loadGroupState(silent = false) {
  try {
    const data = await api('/api/group/state');
    state.user = data.user;
    state.groupBattle = data.myBattle;
    state.groupRecent = data.recent;
    state.groupOpen = data.open;
    state.groupHistory = data.history;
    renderCharacter();
    renderGroup();
  } catch (err) {
    if (!silent) showToast(err.message, true);
  }
}

// Який бій показувати на арені: свій активний або той, що доглядаємо (вибули / щойно скінчився).
function groupShown() {
  const b = state.groupBattle;
  if (b && b.status === 'active') {
    state.groupWatchId = b.id;
    return b;
  }
  const r = state.groupRecent;
  if (r && r.id === state.groupWatchId) return r;
  return null;
}

function teamTitle(b, team) {
  return b.teamNames ? b.teamNames[team] || `Команда ${team + 1}` : null;
}

function groupFighterHtml(b, p, canTarget) {
  const pct = p.maxHp ? Math.max(0, (p.hp / p.maxHp) * 100) : 0;
  const status = !p.alive ? (p.fled ? '🏳️ вибув' : '☠️ впав') : p.moved ? '✅ походив' : '⌛ думає';
  const checked = state.groupTarget === String(p.userId) ? 'checked' : '';
  return `
    <label class="group-fighter${p.isMe ? ' me' : ''}${p.alive ? '' : ' dead'}${canTarget ? ' targetable' : ''}">
      ${canTarget ? `<input type="radio" name="groupTarget" value="${p.userId}" ${checked} />` : ''}
      <div class="group-fighter-head">
        <strong>${escapeHtml(p.username)}</strong> <span class="muted">[${p.level}]</span>${p.isMe ? ' <span class="badge">ви</span>' : ''}
        <span class="group-fighter-status">${status}</span>
      </div>
      <div class="bar-label"><span>HP</span><span>${p.hp} / ${p.maxHp}</span></div>
      <div class="progress-track"><div class="progress-fill ${p.isMe ? 'hp-fill' : 'bot-hp-fill'}" style="width: ${pct}%"></div></div>
      ${p.effects?.length ? `<div class="tactics-effects">${p.effects.map((e) => `<span class="badge">${escapeHtml(e.name)}: ${e.rounds} р.</span>`).join(' ')}</div>` : ''}
    </label>`;
}

function renderGroupArena(b) {
  $('group-lobby').classList.add('hidden');
  $('group-arena').classList.remove('hidden');
  const me = b.me || {};
  const isActive = b.status === 'active';
  const canAct = isActive && me.alive && !me.moved;

  $('group-title').textContent = `${b.modeLabel}${b.fists ? ' • 🥊 кулачний' : ''}`;
  $('group-round').textContent = b.round;
  state.groupDeadline = isActive && b.secondsLeft != null ? Date.now() + b.secondsLeft * 1000 : null;
  $('group-timer').classList.toggle('hidden', !state.groupDeadline);
  if (state.groupDeadline) $('group-timer').textContent = `⏱ ${fmtClock(state.groupDeadline - Date.now())}`;

  // Ціль: лишаємо вибрану, якщо вона ще жива; інакше — перший живий суперник.
  const enemies = b.participants.filter((p) => p.alive && p.team !== me.team);
  if (!enemies.some((p) => String(p.userId) === state.groupTarget)) {
    state.groupTarget = enemies.length ? String(enemies[0].userId) : null;
  }

  const teams = [...new Set(b.participants.map((p) => p.team))].sort((x, y) => x - y);
  const columns = b.teamNames
    ? teams.map((t) => `
        <div class="group-team${t === me.team ? ' mine' : ''}">
          <h3>${escapeHtml(teamTitle(b, t))}${t === me.team ? ' (ваша)' : ''}</h3>
          ${b.participants.filter((p) => p.team === t).map((p) => groupFighterHtml(b, p, canAct && p.alive && p.team !== me.team)).join('')}
        </div>`)
    : [`<div class="group-team ffa">${b.participants.map((p) => groupFighterHtml(b, p, canAct && p.alive && !p.isMe)).join('')}</div>`];
  $('group-teams').innerHTML = columns.join('');
  $('group-teams').querySelectorAll('input[name="groupTarget"]').forEach((input) => {
    input.addEventListener('change', () => {
      state.groupTarget = input.value;
    });
  });

  const status = $('group-status');
  status.classList.toggle('hidden', !isActive);
  if (isActive) {
    const waiting = b.participants.filter((p) => p.alive && !p.moved).length;
    if (!me.alive) status.textContent = '👀 Ви вибули з бою. Можна доглянути, чим скінчиться.';
    else if (me.moved) status.textContent = `⏳ Хід прийнято${me.pendingTechnique ? ` (прийом «${techName(me.pendingTechnique)}»)` : ''}. Чекаємо ще ${waiting} ${waiting === 1 ? 'бійця' : 'бійців'}…`;
    else status.textContent = '⚔️ Оберіть суперника (клік по картці), зону удару й блок. Хто не встигне — б\'є навмання.';
  }

  if (state.groupTechRound !== b.round) {
    state.groupTechRound = b.round;
    state.groupTechnique = null;
  }
  $('group-my-tactics').classList.toggle('hidden', !isActive || !me.alive);
  $('group-techniques').classList.toggle('hidden', !canAct);
  if (isActive && me.alive) renderTactics('group-my-tactics', 'Ваші очки тактик', me.tactics, me.effects);
  if (canAct) {
    renderTechBar('group-techniques', me.techniques || [], me.tactics, state.groupTechnique, (key) => {
      state.groupTechnique = key;
      renderGroup();
    });
  }
  $('group-controls').classList.toggle('hidden', !canAct);
  $('group-action-row').classList.toggle('hidden', !canAct);
  $('btn-group-flee').classList.toggle('hidden', !isActive || !me.alive);

  const finished = b.status === 'finished';
  $('group-finish').classList.toggle('hidden', isActive && me.alive);
  if (!isActive || !me.alive) {
    const res = GROUP_RESULT[me.result] || null;
    let text = finished ? 'Бій завершено.' : 'Ви вибули з бою.';
    if (res) text += ` Ваш результат: ${res.label}.`;
    if (me.result === 'won') text += ` +${me.reward?.xp || 0} XP, +${me.reward?.gold || 0} золота.`;
    if (me.result === 'lost' || me.result === 'fled') text += ` ${b.mode === 'ffa' ? 'Важка' : 'Легка'} травма на 10 хв.`;
    $('group-finish-text').textContent = text;
  }

  const logEl = $('group-log');
  logEl.innerHTML = '';
  [...b.log].reverse().forEach((entry) => {
    const row = document.createElement('div');
    row.className = `log-entry log-${entry.type}`;
    row.textContent = `[Раунд ${entry.round}] ${entry.text}`;
    logEl.appendChild(row);
  });
}

function renderGroup() {
  const shown = groupShown();
  if (shown) {
    renderGroupArena(shown);
    return;
  }
  state.groupDeadline = null;
  $('group-lobby').classList.remove('hidden');
  $('group-arena').classList.add('hidden');
  $('group-size-wrap').classList.toggle('hidden', $('group-mode').value !== 'ffa');

  const mine = state.groupBattle && state.groupBattle.status === 'waiting' ? state.groupBattle : null;
  $('btn-group-create').disabled = Boolean(mine);
  const waitBox = $('group-waiting');
  waitBox.classList.toggle('hidden', !mine);
  if (mine) {
    const need = mine.size - mine.participants.length;
    waitBox.innerHTML = `
      <div>⏳ Ви записані в бій ${escapeHtml(mine.modeLabel)}${mine.fists ? ' (🥊 кулачний)' : ''}: ${mine.participants.length} з ${mine.size}.
        ${need > 0 ? `Чекаємо ще ${need}.` : ''}
        ${mine.mode === 'ffa' && mine.isCreator ? 'Можна почати від 3 бійців.' : ''}</div>
      <div class="header-actions">
        ${mine.canStart && mine.isCreator ? '<button id="btn-group-start" class="btn btn-primary btn-sm" type="button">Почати бій</button>' : ''}
        <button id="btn-group-leave" class="btn btn-danger btn-sm" type="button">Вийти із заявки</button>
      </div>`;
    $('btn-group-leave').addEventListener('click', () => groupAction(`/api/group/${mine.id}/leave`, 'Ви вийшли із заявки'));
    if ($('btn-group-start')) $('btn-group-start').addEventListener('click', () => groupAction(`/api/group/${mine.id}/start`, 'Бій розпочато!'));
  }

  const list = $('group-open-list');
  if (!state.groupOpen.length) {
    list.innerHTML = '<div class="muted">Відкритих наборів немає. Зберіть бій першим!</div>';
  } else {
    list.innerHTML = state.groupOpen.map((b) => {
      const inIt = b.participants.some((p) => p.isMe);
      const teams = b.teamNames
        ? b.teamNames.map((name, t) => {
            const members = b.participants.filter((p) => p.team === t);
            const free = b.perTeam - members.length;
            const canJoin = !inIt && !mine && free > 0 && !b.blockedReason;
            return `<div class="bot-meta"><strong>${escapeHtml(name)}</strong>: ${members.map((p) => `${escapeHtml(p.username)} [${p.level}]`).join(', ') || '—'}
              ${free > 0 ? `<span class="muted">(${free} вільн.)</span>` : ''}
              ${canJoin ? `<button class="btn btn-primary btn-xs" data-group-join="${b.id}" data-team="${t}">До «${escapeHtml(name)}»</button>` : ''}</div>`;
          }).join('')
        : `<div class="bot-meta">${b.participants.map((p) => `${escapeHtml(p.username)} [${p.level}]`).join(', ')} — ${b.participants.length} з ${b.size}</div>
           ${!inIt && !mine && !b.blockedReason ? `<button class="btn btn-primary btn-sm" data-group-join="${b.id}">Приєднатися</button>` : ''}`;
      return `<div class="bot-card group-card">
        <div>
          <h3>${escapeHtml(b.modeLabel)}${b.fists ? ' 🥊' : ''}</h3>
          ${teams}
          ${!inIt && b.blockedReason ? `<div class="bot-meta warn-text">${escapeHtml(b.blockedReason)}</div>` : ''}
          ${inIt ? '<span class="badge badge-gold">Ви тут</span>' : ''}
        </div>
      </div>`;
    }).join('');
    list.querySelectorAll('[data-group-join]').forEach((btn) => {
      btn.addEventListener('click', () => groupAction(`/api/group/${btn.dataset.groupJoin}/join`, 'Ви в бою!', { team: btn.dataset.team != null ? Number(btn.dataset.team) : undefined }));
    });
  }

  const hist = $('group-history');
  if (!state.groupHistory.length) {
    hist.innerHTML = '<div class="muted">Ви ще не брали участі в групових боях.</div>';
  } else {
    hist.innerHTML = state.groupHistory.map((h) => {
      const res = GROUP_RESULT[h.me?.result] || { label: '—', cls: '' };
      const names = h.participants.map((p) => escapeHtml(p.username)).join(', ');
      return `<div class="history-item">
        <span>${escapeHtml(h.modeLabel)}${h.fists ? ' 🥊' : ''}: ${names} (${h.round} раунд.)</span>
        <span class="${res.cls}">${res.label}${h.me?.result === 'won' ? ` (+${h.me.reward.xp} XP)` : ''}</span>
      </div>`;
    }).join('');
  }
}

async function groupAction(path, okText, body = {}) {
  try {
    const res = await api(path, { method: 'POST', body: JSON.stringify(body) });
    if (res.battle && res.battle.status === 'active') state.groupWatchId = res.battle.id;
    if (okText) showToast(okText);
    await loadGroupState();
  } catch (err) {
    showToast(err.message, true);
  }
}

$('group-mode').addEventListener('change', () => {
  $('group-size-wrap').classList.toggle('hidden', $('group-mode').value !== 'ffa');
});

$('btn-group-create').addEventListener('click', () => groupAction('/api/group/create', 'Набір у бій відкрито', {
  mode: $('group-mode').value,
  size: Number($('group-size').value),
  fists: $('group-fists').checked,
}));

$('btn-group-refresh').addEventListener('click', () => loadGroupState());

$('btn-group-turn').addEventListener('click', async () => {
  const b = groupShown();
  if (!b) return;
  const attackZone = document.querySelector('input[name="groupAttackZone"]:checked')?.value;
  const blockPair = document.querySelector('input[name="groupBlockPair"]:checked')?.value;
  if (!state.groupTarget) {
    showToast('Оберіть суперника', true);
    return;
  }
  try {
    const res = await api(`/api/group/${b.id}/turn`, {
      method: 'POST',
      body: JSON.stringify({ targetId: state.groupTarget, attackZone, blockPair, technique: state.groupTechnique }),
    });
    state.groupTechnique = null;
    state.groupBattle = res.battle;
    renderGroup();
    loadGroupState(true);
  } catch (err) {
    showToast(err.message, true);
  }
});

$('btn-group-flee').addEventListener('click', async () => {
  const b = groupShown();
  if (!b || !window.confirm('Здатися? Це поразка й травма на 10 хв.')) return;
  await groupAction(`/api/group/${b.id}/flee`, 'Ви покинули бій');
});

$('btn-group-back').addEventListener('click', () => {
  state.groupWatchId = null;
  state.groupDeadline = null;
  renderGroup();
});

// ==================== ADMIN PANEL (CRUD + UPGRADES) ====================

function switchAdminSubtab(sub) {
  ['users', 'bots', 'items', 'stats'].forEach((s) => {
    $(`admin-tab-${s}`).classList.toggle('active', s === sub);
    $(`admin-${s}-section`).classList.toggle('hidden', s !== sub);
  });
  if (sub === 'stats') loadStats();
}

$('admin-tab-users').addEventListener('click', () => switchAdminSubtab('users'));
$('admin-tab-bots').addEventListener('click', () => switchAdminSubtab('bots'));
$('admin-tab-items').addEventListener('click', () => switchAdminSubtab('items'));
$('admin-tab-stats').addEventListener('click', () => switchAdminSubtab('stats'));

$('btn-toggle-create-user').addEventListener('click', () => {
  $('create-user-form').classList.toggle('hidden');
});
$('btn-toggle-create-bot').addEventListener('click', () => {
  $('create-bot-form').classList.toggle('hidden');
});
$('btn-toggle-create-item').addEventListener('click', () => {
  $('create-item-form').classList.toggle('hidden');
});

async function loadAdminData() {
  try {
    const [uData, bData, iData] = await Promise.all([
      api('/api/admin/users'),
      api('/api/admin/bots'),
      api('/api/admin/items'),
    ]);
    state.adminUsers = uData.users;
    state.adminBots = bData.bots;
    state.adminItems = iData.items;
    renderAdminUsers();
    renderAdminBots();
    renderAdminItems();
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderAdminUsers() {
  const tbody = $('admin-users-tbody');
  tbody.innerHTML = '';

  state.adminUsers.forEach((u) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeHtml(u.username)}</strong>${
        u.realName ? `<br/><span class="muted">${escapeHtml(u.realName)}${u.className ? `, ${escapeHtml(u.className)}` : ''}</span>` : ''
      }</td>
      <td><span class="badge">${u.role}</span></td>
      <td>Рів. ${u.level}<br/><span class="muted">${u.hp}/${u.maxHp} HP</span></td>
      <td>${u.gold}</td>
      <td>Сил: ${u.stats.strength} | Спр: ${u.stats.agility} | Інт: ${u.stats.intuition} | Вит: ${u.stats.endurance}</td>
      <td>
        <div class="upgrade-group">
          <button class="btn btn-ghost btn-xs" data-upg-id="${u.id}" data-upg-key="strength">+1 Сил</button>
          <button class="btn btn-ghost btn-xs" data-upg-id="${u.id}" data-upg-key="agility">+1 Спр</button>
          <button class="btn btn-ghost btn-xs" data-upg-id="${u.id}" data-upg-key="intuition">+1 Інт</button>
          <button class="btn btn-ghost btn-xs" data-upg-id="${u.id}" data-upg-key="endurance">+1 Вит</button>
          <button class="btn btn-primary btn-xs" data-upg-id="${u.id}" data-upg-key="level">+1 Рів</button>
          <button class="btn btn-ghost btn-xs" data-upg-id="${u.id}" data-upg-key="gold">+100 Зол</button>
        </div>
      </td>
      <td>
        <div class="action-group">
          <button class="btn btn-ghost btn-xs" data-edit-user="${u.id}">Ред.</button>
          <button class="btn btn-danger btn-xs" data-del-user="${u.id}">Видал.</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('[data-upg-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.upgId;
      const key = btn.dataset.upgKey;
      const delta = key === 'gold' ? 100 : 1;
      try {
        const res = await api(`/api/admin/users/${id}/upgrade`, {
          method: 'POST',
          body: JSON.stringify({ [key]: delta, fullHeal: true }),
        });
        if (state.user && state.user.id === id) {
          state.user = res.user;
          renderCharacter();
        }
        showToast(`Покращено ${key} (+${delta}) для ${res.user.username}`);
        await loadAdminData();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  tbody.querySelectorAll('[data-edit-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = state.adminUsers.find((x) => x.id === btn.dataset.editUser);
      if (!target) return;
      openEditModal(target);
    });
  });

  tbody.querySelectorAll('[data-del-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Видалити цього персонажа?')) return;
      try {
        await api(`/api/admin/users/${btn.dataset.delUser}`, { method: 'DELETE' });
        showToast('Персонажа видалено');
        await loadAdminData();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

$('create-user-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        username: fd.get('username'),
        password: fd.get('password'),
        role: fd.get('role'),
        level: Number(fd.get('level')),
        gold: Number(fd.get('gold')),
        stats: {
          strength: Number(fd.get('strength')),
          agility: Number(fd.get('agility')),
          intuition: Number(fd.get('intuition')),
          endurance: Number(fd.get('endurance')),
        },
      }),
    });
    e.target.reset();
    e.target.classList.add('hidden');
    showToast('Персонажа створено');
    await loadAdminData();
  } catch (err) {
    showToast(err.message, true);
  }
});

function openEditModal(user) {
  const form = $('edit-user-form');
  form.id.value = user.id;
  form.username.value = user.username;
  form.password.value = '';
  form.role.value = user.role;
  form.level.value = user.level;
  form.gold.value = user.gold;
  form.freeStats.value = user.freeStats;
  form.strength.value = user.stats.strength;
  form.agility.value = user.stats.agility;
  form.intuition.value = user.stats.intuition;
  form.endurance.value = user.stats.endurance;
  $('edit-modal-title').textContent = `Редагування: ${user.username}`;
  $('edit-modal').classList.remove('hidden');
}

$('btn-close-modal').addEventListener('click', () => {
  $('edit-modal').classList.add('hidden');
});

$('edit-user-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const id = form.id.value;
  try {
    const res = await api(`/api/admin/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        username: form.username.value.trim(),
        password: form.password.value || undefined,
        role: form.role.value,
        level: Number(form.level.value),
        gold: Number(form.gold.value),
        freeStats: Number(form.freeStats.value),
        stats: {
          strength: Number(form.strength.value),
          agility: Number(form.agility.value),
          intuition: Number(form.intuition.value),
          endurance: Number(form.endurance.value),
        },
        fullHeal: true,
      }),
    });
    if (state.user && state.user.id === id) {
      state.user = res.user;
      renderCharacter();
    }
    $('edit-modal').classList.add('hidden');
    showToast('Зміни збережено');
    await loadAdminData();
  } catch (err) {
    showToast(err.message, true);
  }
});

function renderAdminBots() {
  const tbody = $('admin-bots-tbody');
  tbody.innerHTML = '';

  state.adminBots.forEach((b) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeHtml(b.name)}</strong></td>
      <td>${escapeHtml(b.title)}</td>
      <td>Рів. ${b.level} / ${b.maxHp} HP</td>
      <td>+${b.rewardXp} XP, +${b.rewardGold} зол.</td>
      <td>Сил: ${b.stats.strength} | Спр: ${b.stats.agility} | Інт: ${b.stats.intuition} | Вит: ${b.stats.endurance}<div class="muted">${escapeHtml(weaponType(b.weaponType || 'fists')?.name || '')} • хитрість ${Math.round(cunningOf(b) * 100)}%${typeof b.cunning === 'number' ? '' : ' (за рівнем)'}</div></td>
      <td>
        <div class="action-group">
          <button class="btn btn-ghost btn-xs" data-buff-bot="${b._id}">+2 Стати</button>
          <button class="btn btn-danger btn-xs" data-del-bot="${b._id}">Видал.</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('[data-buff-bot]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const bot = state.adminBots.find((x) => x._id === btn.dataset.buffBot);
      if (!bot) return;
      try {
        await api(`/api/admin/bots/${bot._id}`, {
          method: 'PUT',
          body: JSON.stringify({
            level: bot.level + 1,
            stats: {
              strength: bot.stats.strength + 2,
              agility: bot.stats.agility + 2,
              intuition: bot.stats.intuition + 2,
              endurance: bot.stats.endurance + 2,
            },
          }),
        });
        showToast(`Бота ${bot.name} підсилено`);
        await loadAdminData();
        await loadGameState();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  tbody.querySelectorAll('[data-del-bot]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Видалити цього бота?')) return;
      try {
        await api(`/api/admin/bots/${btn.dataset.delBot}`, { method: 'DELETE' });
        showToast('Бота видалено');
        await loadAdminData();
        await loadGameState();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

// Підсумок бота за тими ж формулами, що на сервері (Bot.maxHp і combatEngine.damageRange).
function updateBotPreview() {
  const fd = new FormData($('create-bot-form'));
  const n = (k, min = 1) => Math.max(min, Number(fd.get(k)) || min);
  const level = n('level');
  const stats = { strength: n('strength'), agility: n('agility'), intuition: n('intuition'), endurance: n('endurance') };
  const hp = 60 + stats.endurance * 10 + (level - 1) * 15;
  const { min, max } = damageOf(stats, fd.get('weaponType'));
  $('bot-form-preview').textContent = `${hp} HP • шкода ${min}–${max}`;
  $('bot-weapon-hint').innerHTML = weaponHtml(fd.get('weaponType'));
}

function updateItemWeaponField() {
  const form = $('create-item-form');
  const isWeapon = form.elements.slot.value === 'weapon';
  $('item-weapon-field').classList.toggle('hidden', !isWeapon);
  $('item-weapon-hint').innerHTML = isWeapon ? weaponHtml(form.elements.weaponType.value) : '';
}
$('create-item-form').addEventListener('change', updateItemWeaponField);

function updateItemSetHint() {
  const form = $('create-item-form');
  const select = form.elements.set;
  if (select.options.length <= 1) {
    Object.values(state.sets).forEach((x) => select.add(new Option(x.name, x.key)));
  }
  const set = state.sets[select.value];
  $('item-set-hint').innerHTML = set
    ? setTiersHtml(set, 0)
    : 'Річ без комплекту. Комплект дає бонус за 2 одягнені речі й більший — за повний набір із 4 (по речі на кожен слот).';
}
$('create-item-form').addEventListener('change', updateItemSetHint);
$('create-bot-form').addEventListener('input', updateBotPreview);
updateBotPreview();

$('create-bot-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api('/api/admin/bots', {
      method: 'POST',
      body: JSON.stringify({
        name: fd.get('name'),
        title: fd.get('title'),
        level: Number(fd.get('level')),
        rewardXp: Number(fd.get('rewardXp')),
        rewardGold: Number(fd.get('rewardGold')),
        weaponType: fd.get('weaponType'),
        cunning: fd.get('cunning'),
        stats: {
          strength: Number(fd.get('strength')),
          agility: Number(fd.get('agility')),
          intuition: Number(fd.get('intuition')),
          endurance: Number(fd.get('endurance')),
        },
      }),
    });
    e.target.reset();
    updateBotPreview();
    e.target.classList.add('hidden');
    showToast('Нового бота створено');
    await loadAdminData();
    await loadGameState();
  } catch (err) {
    showToast(err.message, true);
  }
});

function renderAdminItems() {
  const tbody = $('admin-items-tbody');
  tbody.innerHTML = '';
  state.adminItems.forEach((it) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeHtml(it.name)}</strong></td>
      <td>${SLOT_LABELS[it.slot] || it.slot}${it.slot === 'weapon' ? `<div class="muted">${escapeHtml(weaponType(itemWeaponKey(it))?.name || '')}</div>` : ''}</td>
      <td>${it.price} зол. / Рів. ${it.minLevel}${it.set && state.sets[it.set] ? `<div class="muted">🧩 ${escapeHtml(state.sets[it.set].name)}</div>` : ''}</td>
      <td class="bonus-tag">${formatBonuses(it.bonuses)}</td>
      <td><button class="btn btn-danger btn-xs" data-del-item="${it._id}">Видал.</button></td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('[data-del-item]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Видалити цей предмет із магазину?')) return;
      try {
        await api(`/api/admin/items/${btn.dataset.delItem}`, { method: 'DELETE' });
        showToast('Предмет видалено');
        await loadAdminData();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

$('create-item-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api('/api/admin/items', {
      method: 'POST',
      body: JSON.stringify({
        name: fd.get('name'),
        slot: fd.get('slot'),
        weaponType: fd.get('slot') === 'weapon' ? fd.get('weaponType') : null,
        set: fd.get('set') || null,
        price: Number(fd.get('price')),
        minLevel: Number(fd.get('minLevel')),
        description: fd.get('description'),
        bonuses: {
          strength: Number(fd.get('strength')),
          agility: Number(fd.get('agility')),
          intuition: Number(fd.get('intuition')),
          endurance: Number(fd.get('endurance')),
          damageMin: Number(fd.get('damageMin')),
          damageMax: Number(fd.get('damageMax')),
          armor: Number(fd.get('armor')),
        },
      }),
    });
    e.target.reset();
    e.target.classList.add('hidden');
    showToast('Предмет додано до магазину');
    await loadAdminData();
  } catch (err) {
    showToast(err.message, true);
  }
});

// ==================== STUDY (нагороди за навчання) ====================

const KIND_LABELS = { geoquiz: 'вгадай на карті', play: 'гра', test: 'тест', map: 'контурна карта' };

function renderStudy() {
  const data = state.study;
  const tbody = $('study-tbody');
  tbody.innerHTML = '';
  if (!data) return;
  $('study-hint').textContent =
    `Нагорода нараховується за кожне перевірене завдання з оцінкою від ${data.minMark}: ` +
    'оцінка × 5 золота і оцінка × 10 досвіду. Покращили оцінку — отримаєте різницю.';
  const total = data.total;
  $('study-summary').innerHTML = total.gold || total.xp
    ? `Можна забрати: <span class="badge badge-gold">+${total.gold} золота</span> <span class="badge">+${total.xp} XP</span>`
    : '<span class="muted">Нових нагород немає. Виконуйте завдання на сайті уроків!</span>';
  $('btn-claim').disabled = !(total.gold || total.xp);
  if (!data.items.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="muted">Ще немає перевірених завдань.</td></tr>';
    return;
  }
  data.items.forEach((item) => {
    const tr = document.createElement('tr');
    const kind = item.game ? 'гра' : KIND_LABELS[item.kind] || item.kind;
    let status = '<span class="muted">—</span>';
    if (item.pending.gold || item.pending.xp) status = '<span class="status-won">Можна забрати</span>';
    else if (item.claimed) status = '<span class="muted">Отримано</span>';
    else if (item.mark < data.minMark) status = '<span class="muted">Оцінка замала</span>';
    tr.innerHTML = `
      <td><strong>${escapeHtml(item.title)}</strong><br/><span class="muted">${escapeHtml(kind)}</span></td>
      <td>${Number(item.mark)}</td>
      <td>${item.reward.gold || item.reward.xp ? `${item.reward.gold} зол. • ${item.reward.xp} XP` : '—'}</td>
      <td>${status}</td>
    `;
    tbody.appendChild(tr);
  });
}

async function loadStudy() {
  try {
    state.study = await api('/api/study');
    renderStudy();
  } catch (err) {
    showToast(err.message, true);
  }
}

$('btn-claim').addEventListener('click', async () => {
  $('btn-claim').disabled = true;
  try {
    const res = await api('/api/study/claim', { method: 'POST' });
    state.user = res.user;
    renderCharacter();
    showToast(
      res.gold || res.xp
        ? `Нагорода за навчання: +${res.gold} золота і +${res.xp} XP${res.leveledUp ? '. Новий рівень!' : ''}`
        : 'Нових нагород немає'
    );
    await loadStudy();
  } catch (err) {
    showToast(err.message, true);
    $('btn-claim').disabled = false;
  }
});

// ==================== Питання за золото ====================

const timeOf = (value) => new Date(value).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
// Картинки запитань лежать на сайті уроків (той самий домен): /uploads/...
const safeImage = (src) => (/^(\/(?!\/)|https?:\/\/)/.test(src || '') ? escapeHtml(src) : '');

function renderQuiz() {
  const body = $('quiz-body');
  const data = state.quiz;
  if (!data) {
    body.innerHTML = '<p class="muted">Завантаження…</p>';
    return;
  }
  const { stats } = data;
  $('quiz-retry').textContent = data.retryMinutes;
  $('quiz-stats').textContent = stats.total ? `Розв'язано ${stats.solved} з ${stats.total}` : '';
  const q = data.question;
  if (!q) {
    let text = 'Учитель ще не додав запитань. Зазирніть пізніше!';
    if (stats.total && stats.waiting) text = `Решта запитань на паузі після помилок. Наступне стане доступним о ${timeOf(stats.nextAt)}.`;
    else if (stats.total) text = 'Ви правильно відповіли на всі запитання! Нові з\'являться, коли їх додасть учитель.';
    body.innerHTML = `<div class="quiz-empty"><p class="muted">${escapeHtml(text)}</p><button id="quiz-refresh" class="btn btn-ghost btn-sm" type="button">Оновити</button></div>`;
    $('quiz-refresh').addEventListener('click', () => loadQuiz());
    return;
  }

  const result = state.quizResult;
  const locked = Boolean(result);
  let answerHtml = '';
  if (q.type === 'text') {
    const given = locked && typeof state.quizAnswer === 'string' ? state.quizAnswer : '';
    answerHtml = `<input id="quiz-text" type="text" maxlength="200" autocomplete="off" placeholder="Ваша відповідь" value="${escapeHtml(given)}" ${locked ? 'disabled' : ''} />`;
  } else {
    const kind = q.type === 'multiple' ? 'checkbox' : 'radio';
    answerHtml = `${q.type === 'multiple' ? '<p class="muted">Оберіть усі правильні відповіді.</p>' : ''}<div class="quiz-options${q.mono ? ' quiz-mono' : ''}">${q.options
      .map((o) => `<label class="zone-btn"><input type="${kind}" name="quiz-option" value="${Number(o.index)}" ${locked ? 'disabled' : ''} ${locked && Array.isArray(state.quizAnswer) && state.quizAnswer.includes(o.index) ? 'checked' : ''} />
        ${o.image && safeImage(o.image) ? `<img src="${safeImage(o.image)}" alt="" draggable="false" />` : ''}<span>${escapeHtml(o.text)}</span></label>`)
      .join('')}</div>`;
  }

  let resultHtml = '';
  if (result) {
    const map = {
      correct: ['ok', `Правильно!${result.gold ? ` +${result.gold} золота` : ''}`],
      solved: ['ok', `Ви вже правильно відповіли на це запитання.${result.gold ? ` +${result.gold} золота` : ''}`],
      wrong: ['bad', `Неправильно. Спробувати це запитання знову можна о ${timeOf(result.retryAt)}.`],
      wait: ['bad', `Це запитання на паузі до ${timeOf(result.retryAt)}.`],
    };
    const [cls, text] = map[result.status] || ['bad', 'Не вдалося перевірити відповідь'];
    resultHtml = `<div class="quiz-result ${cls}"><strong>${escapeHtml(text)}</strong>${result.explanation ? `<p class="muted" style="margin:6px 0 0">${escapeHtml(result.explanation)}</p>` : ''}</div>`;
  }

  body.innerHTML = `
    <div class="quiz-card no-copy">
      <div><span class="badge badge-gold">+${Number(q.gold)} золота</span></div>
      <p class="quiz-text">${escapeHtml(q.text)}</p>
      ${q.code ? `<pre class="quiz-code">${escapeHtml(q.code)}</pre>` : ''}
      ${q.image && safeImage(q.image) ? `<img class="quiz-image" src="${safeImage(q.image)}" alt="" draggable="false" />` : ''}
      ${answerHtml}
      ${resultHtml}
      <div class="quiz-actions">
        ${locked
          ? '<button id="quiz-next" class="btn btn-primary btn-sm" type="button">Наступне запитання</button>'
          : `<button id="quiz-submit" class="btn btn-primary btn-sm" type="button">Відповісти</button>
             ${stats.open > 1 ? '<button id="quiz-skip" class="btn btn-ghost btn-sm" type="button">Інше запитання</button>' : ''}`}
      </div>
    </div>`;

  if (locked) {
    $('quiz-next').addEventListener('click', () => loadQuiz(q.id));
    return;
  }
  $('quiz-submit').addEventListener('click', submitQuiz);
  $('quiz-skip')?.addEventListener('click', () => loadQuiz(q.id));
  $('quiz-text')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitQuiz();
  });
}

async function loadQuiz(skip = '') {
  try {
    state.quiz = await api(`/api/study/quiz${skip ? `?skip=${encodeURIComponent(skip)}` : ''}`);
    state.quizResult = null;
    state.quizAnswer = null;
  } catch (err) {
    state.quiz = null;
    $('quiz-body').innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
    return;
  }
  renderQuiz();
}

async function submitQuiz() {
  const q = state.quiz?.question;
  if (!q) return;
  let answer;
  if (q.type === 'text') {
    answer = $('quiz-text').value.trim();
    if (!answer) return showToast('Введіть відповідь', true);
  } else {
    answer = [...document.querySelectorAll('input[name="quiz-option"]:checked')].map((el) => Number(el.value));
    if (!answer.length) return showToast('Оберіть відповідь', true);
  }
  $('quiz-submit').disabled = true;
  try {
    const res = await api(`/api/study/quiz/${encodeURIComponent(q.id)}`, { method: 'POST', body: JSON.stringify({ answer }) });
    state.quizResult = res;
    state.quizAnswer = answer;
    if (res.gold) {
      state.user = res.user;
      renderCharacter();
      showToast(`+${res.gold} золота!`);
    }
    if (res.status === 'correct' || res.status === 'solved') state.quiz.stats.solved += res.status === 'correct' ? 1 : 0;
    renderQuiz();
  } catch (err) {
    showToast(err.message, true);
    $('quiz-submit').disabled = false;
  }
}

// Не даємо скопіювати текст запитання, щоб шукати відповідь у пошуковику.
function inNoCopy(node) {
  const el = node?.nodeType === 1 ? node : node?.parentElement;
  return Boolean(el?.closest?.('.no-copy')) && !el.closest('input, textarea');
}
function selectionInNoCopy() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  return inNoCopy(range.startContainer) || inNoCopy(range.endContainer) ||
    [...document.querySelectorAll('.no-copy')].some((el) => range.intersectsNode(el));
}
['copy', 'cut'].forEach((type) => document.addEventListener(type, (e) => {
  if (inNoCopy(e.target) || selectionInNoCopy()) {
    e.preventDefault();
    e.clipboardData?.setData('text/plain', '');
  }
}, true));
['contextmenu', 'dragstart', 'selectstart'].forEach((type) => document.addEventListener(type, (e) => {
  if (inNoCopy(e.target)) e.preventDefault();
}, true));

// ==================== СТАТИСТИКА (адмін) ====================

const statsState = { view: 'players', players: [], summary: null, events: { page: 1, user: '', userName: '' }, retention: 180 };

// Короткий опис браузера з user-agent: «Chrome 131 · Android (телефон)».
function uaLabel(ua) {
  const s = String(ua || '');
  if (!s) return '—';
  const browsers = [[/EdgA?\/(\d+)/, 'Edge'], [/OPR\/(\d+)/, 'Opera'], [/YaBrowser\/(\d+)/, 'Яндекс'], [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/Firefox\/(\d+)/, 'Firefox'], [/FxiOS\/(\d+)/, 'Firefox'], [/CriOS\/(\d+)/, 'Chrome'], [/Chrome\/(\d+)/, 'Chrome'], [/Version\/(\d+)[\d.]* .*Safari\//, 'Safari']];
  let browser = 'браузер';
  for (const [re, name] of browsers) {
    const m = s.match(re);
    if (m) { browser = `${name} ${m[1]}`; break; }
  }
  let os = '';
  if (/Windows NT/.test(s)) os = 'Windows';
  else if (/Android (\d+)/.test(s)) os = `Android ${s.match(/Android (\d+)/)[1]}`;
  else if (/iPhone|iPad|iPod/.test(s)) os = 'iOS';
  else if (/CrOS/.test(s)) os = 'ChromeOS';
  else if (/Mac OS X/.test(s)) os = 'macOS';
  else if (/Linux/.test(s)) os = 'Linux';
  const mobile = /Mobi|iPhone|Android/.test(s);
  return `${mobile ? '📱' : '💻'} ${browser}${os ? ` · ${os}` : ''}`;
}

const fmtDate = (d) => (d ? new Date(d).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const goldDelta = (g) => (g > 0 ? `<span class="gold-plus">+${g}</span>` : g < 0 ? `<span class="gold-minus">${g}</span>` : '<span class="muted">0</span>');
const RESULT_LABELS = { won: 'перемога', lost: 'поразка', draw: 'нічия', fled: 'втеча' };
const EVENT_LABELS = { login: 'вхід (пароль)', sso: 'вхід через сайт', register: 'новий персонаж', pve: 'бій з ботом', pvp: 'PvP-бій', group: 'груповий бій', heal: 'лікування за золото', buy: 'купив', sell: 'продав', study: 'нагорода за оцінку', quiz: 'питання за золото', admin: 'зміна адміністратором' };

function eventText(e) {
  let text = EVENT_LABELS[e.type] || e.type;
  if (e.result) text += `: ${RESULT_LABELS[e.result] || e.result}`;
  if (e.item?.name) text += ` «${escapeHtml(e.item.name)}»`;
  if (e.details) text += ` <span class="muted">${escapeHtml(e.details)}</span>`;
  return text;
}

const playerName = (p) => `<strong>${escapeHtml(p.username)}</strong>${p.realName ? `<br/><span class="muted">${escapeHtml(p.realName)}${p.className ? `, ${escapeHtml(p.className)}` : ''}</span>` : ''}`;

function showStatsView(view) {
  statsState.view = view;
  ['players', 'events', 'shop', 'ips', 'player'].forEach((v) => $(`stats-view-${v}`).classList.toggle('hidden', v !== view));
  document.querySelectorAll('[data-stats-view]').forEach((b) => b.classList.toggle('active', b.dataset.statsView === view));
  $('stats-summary').classList.toggle('hidden', view === 'player');
}

function renderStatsSummary() {
  const s = statsState.summary;
  if (!s) return;
  const card = (num, lbl) => `<div class="stat-card"><div class="num">${num}</div><div class="lbl">${lbl}</div></div>`;
  $('stats-summary').innerHTML = [
    card(s.players, `гравців · активні за добу: ${s.active1}, за тиждень: ${s.active7}`),
    card(s.pve.won + s.pve.lost + s.pve.draw, `боїв з ботами · перемог ${s.pve.won}, поразок ${s.pve.lost} (втеч ${s.pve.fled}), нічиїх ${s.pve.draw}`),
    card(s.pvp.total, `PvP-боїв · нічиїх ${s.pvp.draws}`),
    card(s.pve.gold + s.pvp.gold, `золота за бої · боти ${s.pve.gold}, PvP ${s.pvp.gold}`),
    card(s.study.gold + s.quiz.gold, `золота за навчання · оцінки ${s.study.gold} (${s.study.n}), питання ${s.quiz.gold} (${s.quiz.n})`),
    card(s.shop.spent, `витрачено в магазині · покупок ${s.shop.bought}, продажів ${s.shop.sold} (+${s.shop.refunded})`),
    card(s.logins, `входів · змін адміністратором: ${s.admin.n}`),
  ].join('');
}

function sortedPlayers() {
  const q = $('stats-player-search').value.trim().toLowerCase();
  const key = $('stats-player-sort').value;
  const val = (p) => {
    if (key === 'pve') return p.pve.total;
    if (key === 'pvp') return p.pvp.total;
    if (key === 'lastSeenAt') return p.lastSeenAt ? new Date(p.lastSeenAt).getTime() : 0;
    return p[key] || 0;
  };
  return statsState.players
    .filter((p) => !q || [p.username, p.realName, p.className].some((v) => String(v || '').toLowerCase().includes(q)))
    .sort((a, b) => val(b) - val(a));
}

function renderStatsPlayers() {
  const tbody = $('stats-players-tbody');
  const rows = sortedPlayers();
  tbody.innerHTML = rows.length ? '' : '<tr><td colspan="8" class="muted">Гравців немає.</td></tr>';
  rows.forEach((p) => {
    const e = p.earned;
    const parts = [['боти', e.pve], ['PvP', e.pvp], ['оцінки', e.study], ['питання', e.quiz], ['продаж', e.sell], ['адмін', e.admin]].filter(([, v]) => v);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><button class="stats-link" type="button" data-player="${p.id}">${escapeHtml(p.username)}</button>${p.role === 'admin' ? ' <span class="badge">адмін</span>' : ''}${p.realName ? `<br/><span class="muted">${escapeHtml(p.realName)}${p.className ? `, ${escapeHtml(p.className)}` : ''}</span>` : ''}</td>
      <td>${p.level}</td>
      <td>${p.gold}</td>
      <td>${p.pve.won} / ${p.pve.lost}${p.pve.fled ? ` <span class="muted">(втеч ${p.pve.fled})</span>` : ''} / ${p.pve.draw}</td>
      <td>${p.pvp.won} / ${p.pvp.lost} / ${p.pvp.draw}</td>
      <td><strong>${p.earnedTotal}</strong>${parts.length ? `<br/><span class="muted small">${parts.map(([l, v]) => `${l} ${v}`).join(', ')}</span>` : ''}</td>
      <td>${p.bought ? `${p.bought} пок. · <span class="gold-minus">−${p.spent}</span>` : '—'}${p.sold ? `<br/><span class="muted small">продано ${p.sold}</span>` : ''}</td>
      <td class="small">${fmtDate(p.lastSeenAt)}${p.lastIp ? `<br/><span class="muted">${escapeHtml(p.lastIp)} · ${escapeHtml(uaLabel(p.lastUa))}</span>` : ''}${p.ips > 1 ? `<br/><span class="muted">IP-адрес: ${p.ips}, пристроїв: ${p.devices}</span>` : ''}</td>`;
    tbody.appendChild(tr);
  });
}

async function loadStatsEvents() {
  const ev = statsState.events;
  const params = new URLSearchParams({ page: ev.page, limit: 100 });
  if (ev.user) params.set('user', ev.user);
  if ($('stats-event-type').value) params.set('type', $('stats-event-type').value);
  if ($('stats-event-ip').value.trim()) params.set('ip', $('stats-event-ip').value.trim());
  const clear = $('stats-event-clear');
  clear.classList.toggle('hidden', !ev.user);
  clear.textContent = `✕ лише ${ev.userName || 'гравець'}`;
  try {
    const data = await api(`/api/admin/stats/events?${params}`);
    const tbody = $('stats-events-tbody');
    tbody.innerHTML = data.events.length ? '' : '<tr><td colspan="6" class="muted">Подій немає.</td></tr>';
    data.events.forEach((e) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="small">${fmtDate(e.createdAt)}</td>
        <td>${e.user ? `<button class="stats-link" type="button" data-player="${e.user._id}">${escapeHtml(e.user.username)}</button>${e.user.realName ? `<br/><span class="muted small">${escapeHtml(e.user.realName)}</span>` : ''}` : escapeHtml(e.username)}</td>
        <td>${eventText(e)}${e.xp ? ` <span class="muted">+${e.xp} XP</span>` : ''}</td>
        <td>${goldDelta(e.gold)}</td>
        <td>${e.ip ? `<button class="stats-link" type="button" data-ip="${escapeHtml(e.ip)}">${escapeHtml(e.ip)}</button>` : '<span class="muted">—</span>'}</td>
        <td class="small" title="${escapeHtml(e.ua)}">${e.ua ? escapeHtml(uaLabel(e.ua)) : '—'}</td>`;
      tbody.appendChild(tr);
    });
    const pages = Math.max(1, Math.ceil(data.total / data.limit));
    $('stats-events-page').textContent = `Сторінка ${data.page} з ${pages} · подій ${data.total}`;
    $('stats-events-prev').disabled = data.page <= 1;
    $('stats-events-next').disabled = data.page >= pages;
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadStatsShop() {
  try {
    const { items } = await api('/api/admin/stats/shop');
    const tbody = $('stats-shop-tbody');
    tbody.innerHTML = items.length ? '' : '<tr><td colspan="7" class="muted">Предметів немає.</td></tr>';
    items.forEach((i) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><strong>${escapeHtml(i.name)}</strong><br/><span class="muted small">${escapeHtml(SLOT_LABELS[i.slot] || i.slot || '')}${i.active === false ? ' · знято з продажу' : ''}</span></td>
        <td>${i.price}</td><td>${i.bought}</td><td>${i.buyers}</td><td>${i.spent}</td><td>${i.sold}${i.refunded ? ` <span class="muted">(+${i.refunded})</span>` : ''}</td><td>${i.owners}</td>`;
      tbody.appendChild(tr);
    });
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadStatsIps() {
  try {
    const { ips } = await api('/api/admin/stats/ips');
    const tbody = $('stats-ips-tbody');
    tbody.innerHTML = ips.length ? '' : '<tr><td colspan="5" class="muted">Записів немає.</td></tr>';
    ips.forEach((r) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><button class="stats-link" type="button" data-ip="${escapeHtml(r.ip)}">${escapeHtml(r.ip)}</button></td>
        <td><strong>${r.userCount}</strong>: ${r.users.map((u) => `<button class="stats-link" type="button" data-player="${u.id}">${escapeHtml(u.username)}</button>${u.realName ? ` <span class="muted small">(${escapeHtml(u.realName)}${u.className ? `, ${escapeHtml(u.className)}` : ''})</span>` : ''}`).join(', ')}</td>
        <td>${r.n}</td><td>${r.uaCount}</td><td class="small">${fmtDate(r.last)}</td>`;
      tbody.appendChild(tr);
    });
  } catch (err) {
    showToast(err.message, true);
  }
}

async function openStatsPlayer(id) {
  try {
    const d = await api(`/api/admin/stats/players/${id}`);
    const p = statsState.players.find((x) => x.id === id);
    const u = d.user;
    const row = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
    const table = (head, rows, empty = 'немає') => `<div class="table-wrap"><table class="data-table"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${head.length}" class="muted">${empty}</td></tr>`}</tbody></table></div>`;
    const card = (num, lbl) => `<div class="stat-card"><div class="num">${num}</div><div class="lbl">${lbl}</div></div>`;
    $('stats-view-player').innerHTML = `
      <button id="stats-player-back" class="btn btn-ghost btn-sm" type="button">← До списку</button>
      <h3 style="margin:12px 0 4px">${escapeHtml(u.username)} ${u.realName ? `<span class="muted">— ${escapeHtml(u.realName)}${u.className ? `, ${escapeHtml(u.className)}` : ''}</span>` : ''}</h3>
      <p class="muted">Рівень ${u.level} · ${u.xp} XP · золото ${u.gold} · персонаж створено ${fmtDate(u.createdAt)} · остання активність ${fmtDate(u.lastSeenAt)}${u.lastIp ? ` (${escapeHtml(u.lastIp)})` : ''}</p>
      ${p ? `<div class="stats-cards">
        ${card(`${p.pve.won}/${p.pve.lost}/${p.pve.draw}`, `боти: перемоги / поразки / нічиї${p.pve.fled ? ` · втеч ${p.pve.fled}` : ''}`)}
        ${card(`${p.pvp.won}/${p.pvp.lost}/${p.pvp.draw}`, 'PvP: перемоги / поразки / нічиї')}
        ${card(p.earnedTotal, `зароблено · боти ${p.earned.pve}, PvP ${p.earned.pvp}, оцінки ${p.earned.study}, питання ${p.earned.quiz}${p.earned.admin ? `, адмін ${p.earned.admin}` : ''}`)}
        ${card(p.spent, `витрачено · покупок ${p.bought}, продажів ${p.sold}`)}
        ${card(p.ips, `IP-адрес · пристроїв ${p.devices} · входів ${p.logins}`)}
      </div>` : ''}
      <div class="stats-two">
        <div><h3>IP-адреси</h3>${table(['IP', 'Подій', 'Перша', 'Остання'], d.ips.map((r) => row([`<button class="stats-link" type="button" data-ip="${escapeHtml(r.ip)}">${escapeHtml(r.ip)}</button>`, r.n, fmtDate(r.first), fmtDate(r.last)])))}</div>
        <div><h3>Пристрої</h3>${table(['Пристрій', 'Подій', 'Остання'], d.uas.map((r) => row([`<span title="${escapeHtml(r.ua)}">${escapeHtml(uaLabel(r.ua))}</span>`, r.n, fmtDate(r.last)])))}</div>
      </div>
      <div class="stats-two">
        <div><h3>Останні бої з ботами</h3>${table(['Час', 'Суперник', 'Результат', 'Раундів', 'Золото'], d.pve.map((b) => row([fmtDate(b.at), escapeHtml(b.rival), RESULT_LABELS[b.result] || b.result, b.rounds, goldDelta(b.gold)])))}</div>
        <div><h3>Останні PvP-бої</h3>${table(['Час', 'Суперник', 'Результат', 'Раундів', 'Золото'], d.pvp.map((b) => row([fmtDate(b.at), escapeHtml(b.rival || ''), RESULT_LABELS[b.result] || b.result, b.rounds, goldDelta(b.gold)])))}</div>
      </div>
      <div class="stats-two">
        <div><h3>Інвентар</h3>${table(['Предмет', 'Слот', 'Ціна'], u.inventory.map((i) => row([escapeHtml(i.name), escapeHtml(SLOT_LABELS[i.slot] || i.slot), i.price])), 'порожньо')}</div>
        <div><h3>Покупки й продажі</h3>${table(['Час', 'Дія', 'Золото'], d.events.filter((e) => e.type === 'buy' || e.type === 'sell').map((e) => row([fmtDate(e.createdAt), eventText(e), goldDelta(e.gold)])))}</div>
      </div>
      <h3 style="margin:16px 0 8px">Журнал подій (останні ${d.events.length})</h3>
      ${table(['Час', 'Подія', 'Золото', 'IP-адреса', 'Пристрій'], d.events.map((e) => row([fmtDate(e.createdAt), `${eventText(e)}${e.xp ? ` <span class="muted">+${e.xp} XP</span>` : ''}`, goldDelta(e.gold), e.ip ? escapeHtml(e.ip) : '—', `<span title="${escapeHtml(e.ua)}">${e.ua ? escapeHtml(uaLabel(e.ua)) : '—'}</span>`])), 'подій ще немає')}
      <p><button id="stats-player-log" class="btn btn-ghost btn-sm" type="button">Увесь журнал гравця →</button></p>`;
    $('stats-player-back').addEventListener('click', () => showStatsView('players'));
    $('stats-player-log').addEventListener('click', () => {
      statsState.events = { page: 1, user: id, userName: u.username };
      showStatsView('events');
      loadStatsEvents();
    });
    showStatsView('player');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadStats() {
  try {
    const [summary, players] = await Promise.all([api('/api/admin/stats/summary'), api('/api/admin/stats/players')]);
    statsState.summary = summary;
    statsState.players = players.players;
    $('stats-retention').textContent = `IP-адреси й дані про браузери зберігаються ${players.retentionDays} днів (LOG_RETENTION_DAYS), потім стираються; самі події лишаються.`;
    renderStatsSummary();
    renderStatsPlayers();
    if (statsState.view === 'events') loadStatsEvents();
    if (statsState.view === 'shop') loadStatsShop();
    if (statsState.view === 'ips') loadStatsIps();
  } catch (err) {
    showToast(err.message, true);
  }
}

document.querySelectorAll('[data-stats-view]').forEach((btn) => btn.addEventListener('click', () => {
  const view = btn.dataset.statsView;
  showStatsView(view);
  if (view === 'events') loadStatsEvents();
  if (view === 'shop') loadStatsShop();
  if (view === 'ips') loadStatsIps();
}));
$('btn-stats-refresh').addEventListener('click', loadStats);
$('stats-player-search').addEventListener('input', renderStatsPlayers);
$('stats-player-sort').addEventListener('change', renderStatsPlayers);
$('stats-event-type').addEventListener('change', () => { statsState.events.page = 1; loadStatsEvents(); });
let statsIpTimer = 0;
$('stats-event-ip').addEventListener('input', () => {
  clearTimeout(statsIpTimer);
  statsIpTimer = setTimeout(() => { statsState.events.page = 1; loadStatsEvents(); }, 300);
});
$('stats-event-clear').addEventListener('click', () => { statsState.events = { page: 1, user: '', userName: '' }; loadStatsEvents(); });
$('stats-events-prev').addEventListener('click', () => { statsState.events.page -= 1; loadStatsEvents(); });
$('stats-events-next').addEventListener('click', () => { statsState.events.page += 1; loadStatsEvents(); });
// Посилання на гравця чи IP у будь-якій таблиці статистики.
$('admin-stats-section').addEventListener('click', (e) => {
  const player = e.target.closest('[data-player]');
  if (player) return openStatsPlayer(player.dataset.player);
  const ip = e.target.closest('[data-ip]');
  if (ip) {
    $('stats-event-ip').value = ip.dataset.ip;
    statsState.events = { page: 1, user: '', userName: '' };
    showStatsView('events');
    loadStatsEvents();
  }
  return undefined;
});

// ==================== BOOTSTRAP ====================

async function loadGameState() {
  const [botsData, battlesData] = await Promise.all([
    api('/api/game/bots'),
    api('/api/game/battles/state'),
    loadTechniques(),
    loadWeaponTypes(),
    loadSets(),
  ]);
  state.bots = botsData.bots;
  state.activeBattle = battlesData.activeBattle;
  state.history = battlesData.history;
  renderBots();
  renderHistory();
  renderBattle();
}

async function enterApp() {
  $('auth-screen').classList.add('hidden');
  $('app-screen').classList.remove('hidden');
  renderCharacter();
  await loadGameState();
}

function applyConfig() {
  const sso = state.config.sso;
  $('sso-block').classList.toggle('hidden', !sso);
  $('auth-tabs').classList.toggle('hidden', sso);
  $('auth-form').classList.toggle('hidden', sso);
  $('auth-hint').classList.toggle('hidden', sso);
  $('mongo-link').classList.toggle('hidden', sso);
  $('site-link').classList.toggle('hidden', !sso);
  $('sso-login').href = state.config.loginUrl;
  $('site-link').href = state.config.siteUrl;
  if (sso) setAuthMode('login');
}

$('sso-admin-toggle').addEventListener('click', () => {
  $('auth-form').classList.toggle('hidden');
});

// Вхід за квитком із сайту уроків: адреса виду …/arena/#sso=<квиток>.
async function ssoFromHash() {
  const match = window.location.hash.match(/^#sso=(.+)$/);
  if (!match) return false;
  // Прибираємо квиток з адреси й історії браузера одразу.
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  try {
    const data = await api('/api/auth/sso', {
      method: 'POST',
      body: JSON.stringify({ ticket: decodeURIComponent(match[1]) }),
    });
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('combats_token', data.token);
    await enterApp();
    return true;
  } catch (err) {
    showToast(err.message, true);
    return false;
  }
}

async function init() {
  try {
    state.config = { ...state.config, ...(await api('/api/auth/config')) };
  } catch {
    /* старий сервер без /config — звичайний вхід */
  }
  applyConfig();
  if (await ssoFromHash()) return;
  if (!state.token) return;
  try {
    const data = await api('/api/auth/me');
    state.user = data.user;
    await enterApp();
  } catch {
    localStorage.removeItem('combats_token');
    state.token = '';
  }
}

init();
