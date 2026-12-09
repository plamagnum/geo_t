// JSON Schema формату імпорту запитань (для підказок і перевірки в редакторі).
const GRADES = [5, 6, 7, 8, 9, 10, 11, null];

const option = {
  oneOf: [
    { type: "string", minLength: 1 },
    {
      type: "object",
      properties: {
        text: { type: "string" },
        image: { type: "string" },
        correct: { type: "boolean" },
        match: { type: "string", description: "Тип match: права частина пари" }
      },
      additionalProperties: false
    }
  ]
};
const indexOrText = { oneOf: [{ type: "integer", minimum: 0 }, { type: "string" }] };

// Назви перевірок для проєктів Scratch (див. backend/src/services/scratch.js).
const SCRATCH_CHECKS = ["sprites", "backdrops", "costumes", "sounds", "scripts", "blocks", "variables", "greenflag", "keys", "click", "motion", "animation", "backdropSwitch", "say", "sound", "loop", "repeat", "forever", "repeatUntil", "condition", "ifElse", "variable", "list", "arithmetic", "compare", "logic", "random", "strings", "ask", "touching", "timer", "broadcast", "clone", "procedure", "pen", "opcode"];

const question = {
  type: "object",
  required: ["text"],
  properties: {
    text: { type: "string", minLength: 1, description: "Текст запитання" },
    type: {
      enum: ["single", "multiple", "text", "order", "match", "program", "scratch"],
      description: "single — одна відповідь, multiple — кілька, text — ввести слово/число, order — упорядкувати, match — відповідність, program — програма на Python з тестами, scratch — проєкт Scratch з вимогами"
    },
    image: { type: "string", description: "Посилання на зображення" },
    code: { type: "string", description: "Фрагмент коду під текстом запитання" },
    mono: { type: "boolean", description: "Показувати варіанти моноширинним шрифтом (рядки коду)" },
    options: { type: "array", maxItems: 20, items: option, description: "Варіанти; для order — у правильному порядку" },
    answer: { oneOf: [indexOrText, { type: "array", items: indexOrText }], description: "Індекс(и) правильних варіантів з нуля або (для text) правильна відповідь" },
    answers: { type: "array", items: indexOrText },
    accepted: { type: "array", items: { type: "string" }, description: "Тип text: усі правильні варіанти написання" },
    caseSensitive: { type: "boolean", description: "Тип text: враховувати регістр" },
    pairs: { type: "array", items: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 2 }, description: "Тип match: [ліва частина, права частина]" },
    extra: { type: "array", items: { type: "string" }, description: "Тип match: зайві відповіді" },
    starter: { type: "string", description: "Тип program: початковий код у редакторі учня" },
    solution: { type: "string", description: "Тип program: еталонний розв'язок (бачить лише вчитель)" },
    requirements: {
      type: "array",
      maxItems: 30,
      description: "Тип scratch: вимоги до проєкту — назва перевірки або { check, min, value }",
      items: {
        oneOf: [
          { enum: SCRATCH_CHECKS },
          {
            type: "object",
            required: ["check"],
            properties: { check: { enum: SCRATCH_CHECKS }, min: { type: "integer", minimum: 1 }, value: { type: "string", description: "Для check = opcode: код блока, напр. motion_glideto" } },
            additionalProperties: false
          }
        ]
      }
    },
    starterFile: { type: "string", description: "Тип scratch: файл-заготовка (/uploads/scratch/….sb3)" },
    tests: {
      type: "array",
      maxItems: 30,
      description: "Тип program: тести — вхідні дані (рядки для input()) і очікуваний вивід",
      items: {
        type: "object",
        required: ["output"],
        properties: {
          input: { type: "string" },
          output: { type: "string" },
          hidden: { type: "boolean", description: "Прихований тест: учень бачить лише результат" }
        },
        additionalProperties: false
      }
    },
    explanation: { type: "string" },
    points: { type: "number", minimum: 0.5, maximum: 10 },
    topic: { type: "string" },
    grade: { enum: GRADES }
  },
  additionalProperties: false
};

export const importSchema = {
  oneOf: [
    { type: "array", items: question },
    {
      type: "object",
      required: ["questions"],
      properties: {
        topic: { type: "string" },
        grade: { enum: GRADES },
        questions: { type: "array", minItems: 1, items: question }
      },
      additionalProperties: false
    }
  ]
};

export const importExample = {
  topic: "Літосфера",
  grade: 7,
  questions: [
    {
      text: "Яка найвища вершина світу?",
      options: ["Еверест (Джомолунгма)", "Кіліманджаро", "Аконкагуа", "Говерла"],
      answer: 0,
      explanation: "Висота Евересту — 8848 м."
    },
    {
      text: "Які з цих гір є вулканами?",
      type: "multiple",
      options: [
        { text: "Кіліманджаро", correct: true },
        { text: "Етна", correct: true },
        { text: "Монблан", correct: false }
      ],
      points: 2
    },
    {
      text: "Який материк перетинають і екватор, і обидва тропіки?",
      options: ["Африка", "Австралія", "Південна Америка", "Євразія"],
      answer: 0
    },
    {
      text: "Як називається найвища вершина України?",
      type: "text",
      accepted: ["Говерла", "гора Говерла"]
    },
    {
      text: "Розташуйте оболонки Землі від центру до поверхні",
      type: "order",
      options: ["Ядро", "Мантія", "Земна кора"]
    },
    {
      text: "Установіть відповідність між вулканом і материком",
      pairs: [["Кіліманджаро", "Африка"], ["Етна", "Євразія"], ["Котопахі", "Південна Америка"]],
      extra: ["Австралія"],
      points: 2
    }
  ]
};
