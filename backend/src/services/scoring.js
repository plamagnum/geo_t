// Підрахунок балів за тест.
// single — бал лише за точну відповідь;
// multiple — частковий бал: (правильні вибрані − неправильні вибрані) / усі правильні, не менше 0.
export function scoreQuestion(question, selected) {
  const points = question.points || 1;
  const chosen = [...new Set((selected || []).map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < question.options.length);
  const correctIdx = question.options.map((o, i) => (o.correct ? i : -1)).filter((i) => i >= 0);
  if (!correctIdx.length) return { score: 0, points, correct: false };
  if (question.type === "single") {
    const ok = chosen.length === 1 && correctIdx.includes(chosen[0]);
    return { score: ok ? points : 0, points, correct: ok };
  }
  const hits = chosen.filter((i) => correctIdx.includes(i)).length;
  const wrong = chosen.length - hits;
  const share = Math.max(0, (hits - wrong) / correctIdx.length);
  return { score: Math.round(share * points * 100) / 100, points, correct: share === 1 };
}

// 12-бальна шкала: 0 % → 1, 100 % → 12.
export function toMark(percent) {
  if (!(percent >= 0)) return null;
  return Math.min(12, Math.max(1, Math.round(percent / 100 * 12)));
}

export function shuffle(array, random = Math.random) {
  const a = [...array];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
