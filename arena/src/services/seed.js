const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Bot = require('../models/Bot');
const Item = require('../models/Item');
const mongoose = require('mongoose');

const DEFAULT_BOTS = [
  {
    name: 'Тіньовий Новобранець',
    cunning: 0,
    weaponType: 'fists',
    title: 'Тренувальний бот (Легкий)',
    level: 1,
    rewardXp: 40,
    rewardGold: 25,
    stats: { strength: 4, agility: 4, intuition: 4, endurance: 4 },
  },
  {
    name: 'Вартовий Арени',
    cunning: 0.25,
    weaponType: 'sword',
    title: 'Досвідчений мечник (Середній)',
    level: 3,
    rewardXp: 90,
    rewardGold: 60,
    stats: { strength: 8, agility: 7, intuition: 7, endurance: 8 },
  },
  {
    name: 'Залізний Берсерк',
    cunning: 0.4,
    weaponType: 'axe',
    title: 'Чемпіон підземелля (Складний)',
    level: 5,
    rewardXp: 180,
    rewardGold: 130,
    stats: { strength: 14, agility: 10, intuition: 12, endurance: 13 },
  },
  {
    name: 'Сахарський Кочівник',
    cunning: 0.1,
    weaponType: 'knife',
    title: 'Спритний розбійник пустелі (Легкий)',
    level: 2,
    rewardXp: 60,
    rewardGold: 40,
    stats: { strength: 7, agility: 9, intuition: 6, endurance: 7 },
  },
  {
    name: 'Карпатський Мольфар',
    cunning: 0.35,
    weaponType: 'mace',
    title: 'Знахар із гір, б\'є влучно (Середній)',
    level: 4,
    rewardXp: 130,
    rewardGold: 90,
    stats: { strength: 14, agility: 11, intuition: 16, endurance: 15 },
  },
  {
    name: 'Страж Евересту',
    cunning: 0.5,
    weaponType: 'mace',
    title: 'Повільний, але міцний велетень (Складний)',
    level: 6,
    rewardXp: 230,
    rewardGold: 170,
    stats: { strength: 25, agility: 10, intuition: 13, endurance: 32 },
  },
  {
    name: 'Амазонський Мисливець',
    cunning: 0.6,
    weaponType: 'knife',
    title: 'Ухиляється від більшості ударів (Складний)',
    level: 7,
    rewardXp: 290,
    rewardGold: 210,
    stats: { strength: 25, agility: 30, intuition: 18, endurance: 27 },
  },
  {
    name: 'Ісландський Вікінг',
    cunning: 0.7,
    weaponType: 'axe',
    title: 'Шукач вулканів і критичних ударів (Дуже складний)',
    level: 8,
    rewardXp: 350,
    rewardGold: 260,
    stats: { strength: 28, agility: 18, intuition: 28, endurance: 26 },
  },
  {
    name: 'Кракен Маріанської западини',
    cunning: 0.85,
    weaponType: 'fists',
    title: 'Бос із найглибшого місця Землі (Бос)',
    level: 10,
    rewardXp: 520,
    rewardGold: 400,
    stats: { strength: 36, agility: 22, intuition: 28, endurance: 38 },
  },
];

const DEFAULT_ITEMS = [
  {
    name: 'Іржавий кинджал',
    weaponType: 'knife',
    description: 'Проста стартова зброя для перших боїв на арені.',
    slot: 'weapon',
    price: 35,
    minLevel: 1,
    bonuses: { strength: 1, damageMin: 2, damageMax: 5 },
  },
  {
    name: 'Сталевий меч гладіатора',
    weaponType: 'sword',
    description: 'Добре збалансований клинок із високою пробивною силою.',
    slot: 'weapon',
    price: 120,
    minLevel: 2,
    bonuses: { strength: 3, intuition: 1, damageMin: 5, damageMax: 10 },
  },
  {
    name: 'Сокира руйнівника',
    weaponType: 'axe',
    description: 'Важка дворучна сокира для нищівних критичних ударів.',
    slot: 'weapon',
    price: 260,
    minLevel: 4,
    bonuses: { strength: 6, intuition: 3, damageMin: 9, damageMax: 17 },
  },
  {
    name: 'Шкіряний нагрудник',
    description: 'Легка броня, що не заважає ухилятися.',
    slot: 'armor',
    price: 45,
    minLevel: 1,
    bonuses: { agility: 1, endurance: 1, armor: 4 },
  },
  {
    name: 'Лицарська кольчуга',
    description: 'Надійний захист корпусу в затяжних дуелях.',
    slot: 'armor',
    price: 150,
    minLevel: 2,
    bonuses: { endurance: 3, armor: 10 },
  },
  {
    name: 'Залізний шолом',
    description: 'Захищає голову від випадкових критичних ударів.',
    slot: 'helmet',
    price: 60,
    minLevel: 1,
    bonuses: { endurance: 2, armor: 5 },
  },
  {
    name: 'Кільце спритності',
    description: 'Тонке срібне кільце, що прискорює реакцію бійця.',
    slot: 'ring',
    price: 75,
    minLevel: 1,
    bonuses: { agility: 3, intuition: 1 },
  },
  {
    name: 'Перстень кривавого вовка',
    description: 'Посилює лють та шанс критичного удару.',
    slot: 'ring',
    price: 190,
    minLevel: 3,
    bonuses: { strength: 3, intuition: 4, endurance: 2 },
  },
  {
    name: 'Дерев\'яна палиця',
    weaponType: 'mace',
    description: 'Найпростіша зброя: краще, ніж голі кулаки.',
    slot: 'weapon',
    price: 20,
    minLevel: 1,
    bonuses: { damageMin: 1, damageMax: 3 },
  },
  {
    name: 'Мисливський ніж',
    weaponType: 'knife',
    description: 'Легкий ніж для швидких ударів.',
    slot: 'weapon',
    price: 70,
    minLevel: 2,
    bonuses: { agility: 2, damageMin: 3, damageMax: 6 },
  },
  {
    name: 'Козацька шабля',
    weaponType: 'sword',
    description: 'Вигнутий клинок для спритних і сильних.',
    slot: 'weapon',
    price: 160,
    minLevel: 3,
    bonuses: { strength: 2, agility: 2, damageMin: 6, damageMax: 11 },
  },
  {
    name: 'Бойовий молот',
    weaponType: 'mace',
    description: 'Важкий молот: повільно, зате боляче.',
    slot: 'weapon',
    price: 300,
    minLevel: 5,
    bonuses: { strength: 5, endurance: 2, damageMin: 10, damageMax: 18 },
  },
  {
    name: 'Гуцульська бартка',
    weaponType: 'axe',
    description: 'Топірець карпатських горян.',
    slot: 'weapon',
    price: 380,
    minLevel: 6,
    bonuses: { strength: 4, agility: 3, intuition: 2, damageMin: 11, damageMax: 19 },
  },
  {
    name: 'Меч полярної ночі',
    weaponType: 'sword',
    description: 'Клинок із північної криці, холодний як Арктика.',
    slot: 'weapon',
    price: 600,
    minLevel: 8,
    bonuses: { strength: 7, intuition: 5, damageMin: 15, damageMax: 26 },
  },
  {
    name: 'Стьобана куртка',
    description: 'Тепла й трохи захищає.',
    slot: 'armor',
    price: 30,
    minLevel: 1,
    bonuses: { endurance: 1, armor: 2 },
  },
  {
    name: 'Лускатий обладунок',
    description: 'Металеві пластини, як луска риби.',
    slot: 'armor',
    price: 210,
    minLevel: 3,
    bonuses: { endurance: 2, armor: 12 },
  },
  {
    name: 'Кольчуга мандрівника',
    description: 'Легка кольчуга для далеких походів.',
    slot: 'armor',
    price: 270,
    minLevel: 4,
    bonuses: { agility: 2, endurance: 3, armor: 14 },
  },
  {
    name: 'Латний обладунок',
    description: 'Повний сталевий захист корпусу.',
    slot: 'armor',
    price: 450,
    minLevel: 6,
    bonuses: { endurance: 5, armor: 20 },
  },
  {
    name: 'Броня вулкана',
    description: 'Викувана з застиглої лави.',
    slot: 'armor',
    price: 700,
    minLevel: 9,
    bonuses: { strength: 3, endurance: 7, armor: 26 },
  },
  {
    name: 'Повстяна шапка',
    description: 'Краще, ніж нічого.',
    slot: 'helmet',
    price: 25,
    minLevel: 1,
    bonuses: { endurance: 1, armor: 2 },
  },
  {
    name: 'Рогатий шолом',
    description: 'Лякає суперників і додає сили.',
    slot: 'helmet',
    price: 130,
    minLevel: 3,
    bonuses: { strength: 2, armor: 7 },
  },
  {
    name: 'Шолом вартового',
    description: 'Шолом із забралом для довгих боїв.',
    slot: 'helmet',
    price: 240,
    minLevel: 5,
    bonuses: { intuition: 1, endurance: 3, armor: 10 },
  },
  {
    name: 'Корона гір',
    description: 'Прикраса вершин: мудрість і стійкість.',
    slot: 'helmet',
    price: 520,
    minLevel: 8,
    bonuses: { intuition: 4, endurance: 4, armor: 14 },
  },
  {
    name: 'Мідне кільце',
    description: 'Просте кільце, трохи додає сили.',
    slot: 'ring',
    price: 30,
    minLevel: 1,
    bonuses: { strength: 1 },
  },
  {
    name: 'Кільце мандрівника',
    description: 'Допомагає витримати довгу дорогу.',
    slot: 'ring',
    price: 90,
    minLevel: 2,
    bonuses: { agility: 1, endurance: 2 },
  },
  {
    name: 'Бурштиновий перстень',
    description: 'Бурштин із Полісся загострює чуття.',
    slot: 'ring',
    price: 200,
    minLevel: 4,
    bonuses: { agility: 2, intuition: 3 },
  },
  {
    name: 'Перстень велетня',
    description: 'Масивний перстень для міцних бійців.',
    slot: 'ring',
    price: 360,
    minLevel: 6,
    bonuses: { strength: 4, endurance: 4 },
  },
  {
    name: 'Перстень північного сяйва',
    description: 'Сяє, як аврора над Скандинавією.',
    slot: 'ring',
    price: 650,
    minLevel: 9,
    bonuses: { strength: 3, agility: 4, intuition: 5, endurance: 3 },
  },
  {
    name: 'Шабля запорожця',
    description: 'Легка шабля з Хортиці.',
    slot: 'weapon',
    weaponType: 'sword',
    set: 'cossack',
    price: 110,
    minLevel: 2,
    bonuses: { strength: 2, intuition: 1, damageMin: 4, damageMax: 8 },
  },
  {
    name: 'Жупан запорожця',
    description: 'Суконний жупан, підбитий повстю.',
    slot: 'armor',
    set: 'cossack',
    price: 100,
    minLevel: 2,
    bonuses: { endurance: 2, armor: 7 },
  },
  {
    name: 'Шапка запорожця',
    description: 'Смушева шапка з червоним шликом.',
    slot: 'helmet',
    set: 'cossack',
    price: 70,
    minLevel: 2,
    bonuses: { endurance: 1, armor: 4 },
  },
  {
    name: 'Перстень запорожця',
    description: 'Срібний перстень із клейнодом Січі.',
    slot: 'ring',
    set: 'cossack',
    price: 80,
    minLevel: 2,
    bonuses: { strength: 1, agility: 1 },
  },
  {
    name: 'Топірець опришка',
    description: 'Бартка з Чорногори, і зброя, і палиця.',
    slot: 'weapon',
    weaponType: 'axe',
    set: 'opryshok',
    price: 230,
    minLevel: 4,
    bonuses: { strength: 3, endurance: 2, damageMin: 7, damageMax: 13 },
  },
  {
    name: 'Кептар опришка',
    description: 'Кожушок із вовни карпатських овець.',
    slot: 'armor',
    set: 'opryshok',
    price: 220,
    minLevel: 4,
    bonuses: { endurance: 3, armor: 12 },
  },
  {
    name: 'Кресаня опришка',
    description: 'Капелюх із пером, що не злітає на вітрі.',
    slot: 'helmet',
    set: 'opryshok',
    price: 150,
    minLevel: 4,
    bonuses: { endurance: 2, armor: 7 },
  },
  {
    name: 'Перстень Довбуша',
    description: 'Кажуть, його носив ватажок опришків.',
    slot: 'ring',
    set: 'opryshok',
    price: 180,
    minLevel: 4,
    bonuses: { strength: 2, endurance: 2 },
  },
  {
    name: 'Кинджал кочівника',
    description: 'Вигнутий клинок туарегів.',
    slot: 'weapon',
    weaponType: 'knife',
    set: 'nomad',
    price: 280,
    minLevel: 5,
    bonuses: { agility: 4, damageMin: 8, damageMax: 14 },
  },
  {
    name: 'Бурнус кочівника',
    description: 'Легкий плащ від спеки й піску Сахари.',
    slot: 'armor',
    set: 'nomad',
    price: 260,
    minLevel: 5,
    bonuses: { agility: 2, endurance: 2, armor: 12 },
  },
  {
    name: 'Тюрбан кочівника',
    description: 'Синій тагельмуст захищає від сонця.',
    slot: 'helmet',
    set: 'nomad',
    price: 190,
    minLevel: 5,
    bonuses: { agility: 1, intuition: 1, armor: 7 },
  },
  {
    name: 'Перстень оази',
    description: 'Камінь кольору води в пустелі.',
    slot: 'ring',
    set: 'nomad',
    price: 230,
    minLevel: 5,
    bonuses: { agility: 3, intuition: 2 },
  },
  {
    name: 'Молот ярла',
    description: 'Важкий молот північного вождя.',
    slot: 'weapon',
    weaponType: 'mace',
    set: 'jarl',
    price: 480,
    minLevel: 7,
    bonuses: { strength: 5, damageMin: 12, damageMax: 20 },
  },
  {
    name: 'Кольчуга ярла',
    description: 'Кільця, викувані у фіордах Норвегії.',
    slot: 'armor',
    set: 'jarl',
    price: 450,
    minLevel: 7,
    bonuses: { endurance: 5, armor: 19 },
  },
  {
    name: 'Шолом ярла',
    description: 'Залізний шолом із наносником.',
    slot: 'helmet',
    set: 'jarl',
    price: 330,
    minLevel: 7,
    bonuses: { strength: 1, endurance: 3, armor: 11 },
  },
  {
    name: 'Перстень ярла',
    description: 'Золото, привезене з далекого походу.',
    slot: 'ring',
    set: 'jarl',
    price: 380,
    minLevel: 7,
    bonuses: { strength: 2, endurance: 3 },
  },
  {
    name: 'Меч льодовика',
    description: 'Клинок, гострий як крига Антарктиди.',
    slot: 'weapon',
    weaponType: 'sword',
    set: 'polar',
    price: 680,
    minLevel: 9,
    bonuses: { strength: 6, intuition: 5, damageMin: 15, damageMax: 25 },
  },
  {
    name: 'Хутряна парка',
    description: 'Тепла парка народів Півночі.',
    slot: 'armor',
    set: 'polar',
    price: 620,
    minLevel: 9,
    bonuses: { endurance: 6, armor: 22 },
  },
  {
    name: 'Капюшон полярника',
    description: 'Хутряний капюшон від заметілі.',
    slot: 'helmet',
    set: 'polar',
    price: 460,
    minLevel: 9,
    bonuses: { intuition: 2, endurance: 3, armor: 12 },
  },
  {
    name: 'Компас-перстень',
    description: 'Стрілка завжди вказує на північ.',
    slot: 'ring',
    set: 'polar',
    price: 560,
    minLevel: 9,
    bonuses: { agility: 3, intuition: 4, endurance: 2 },
  },
];

async function seedInitialData() {
  const adminUsername = process.env.ADMIN_USERNAME || 'admin';
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

  const existingAdmin = await User.findOne({ username: adminUsername });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(adminPassword, 10);
    const admin = new User({
      username: adminUsername,
      passwordHash,
      role: 'admin',
      level: 5,
      gold: 1000,
      freeStats: 10,
      stats: { strength: 12, agility: 10, intuition: 10, endurance: 12 },
    });
    admin.recalcVitals(true);
    await admin.save();
    console.log(`[SEED] Створено адміністратора: ${adminUsername}`);
  }

  await seedOnce('bot', Bot, DEFAULT_BOTS, 'бота');
  await seedOnce('item', Item, DEFAULT_ITEMS, 'предмет');
  await fillMissing(Bot, DEFAULT_BOTS, 'weaponType');
  await fillMissing(Item, DEFAULT_ITEMS, 'weaponType');
  await fillMissing(Bot, DEFAULT_BOTS, 'cunning');
}

// Нові поля (тип зброї, хитрість) для стандартних записів, створених до їх появи.
// Лише де поле ще не записано: вибір адміністратора не перезаписується.
async function fillMissing(Model, list, field) {
  for (const data of list) {
    if (data[field] === undefined) continue;
    await Model.updateOne({ name: data.name, [field]: { $exists: false } }, { $set: { [field]: data[field] } });
  }
}

// Стандартні боти й предмети створюються один раз: позначка в колекції seeds.
// Якщо адміністратор видалив стандартний запис, після перезапуску він не повернеться.
async function seedOnce(kind, Model, list, label) {
  const seeds = mongoose.connection.collection('seeds');
  await seeds.createIndex({ kind: 1, name: 1 }, { unique: true });
  for (const data of list) {
    if (await seeds.findOne({ kind, name: data.name })) continue;
    if (!(await Model.findOne({ name: data.name }))) {
      await Model.create(data);
      console.log(`[SEED] Створено ${label}: ${data.name}`);
    }
    try {
      await seeds.insertOne({ kind, name: data.name, at: new Date() });
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
  }
}

module.exports = { seedInitialData };
