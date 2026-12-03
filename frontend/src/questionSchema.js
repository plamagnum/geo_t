// JSON Schema формату імпорту запитань (для підказок і перевірки в редакторі).
const option = {
  oneOf: [
    { type: "string", minLength: 1 },
    {
      type: "object",
      properties: { text: { type: "string" }, image: { type: "string" }, correct: { type: "boolean" } },
      additionalProperties: false
    }
  ]
};

const question = {
  type: "object",
  required: ["text", "options"],
  properties: {
    text: { type: "string", minLength: 1, description: "Текст запитання" },
    type: { enum: ["single", "multiple"], description: "single — одна відповідь, multiple — кілька" },
    image: { type: "string", description: "Посилання на зображення" },
    options: { type: "array", minItems: 2, maxItems: 12, items: option },
    answer: { oneOf: [{ type: "integer", minimum: 0 }, { type: "array", items: { type: "integer", minimum: 0 } }], description: "Індекс(и) правильних варіантів, з нуля" },
    answers: { type: "array", items: { type: "integer", minimum: 0 } },
    explanation: { type: "string" },
    points: { type: "number", minimum: 0.5, maximum: 10 },
    topic: { type: "string" },
    grade: { enum: [6, 7, 8, 9, null] }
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
        grade: { enum: [6, 7, 8, 9, null] },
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
    }
  ]
};
