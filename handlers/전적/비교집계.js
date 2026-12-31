// 비교집계.js — 두 사람의 항목별 숫자를 견준다(순수 계산). 항목 하나: { label, value(숫자 | null = 기록 없음), text, low: 낮을수록 좋음 }

// → { rows: [{ label, text: [왼, 오], share: [막대 길이 0~1], best: 0 | 1 | null(같거나 견줄 수 없음) }], score: [왼, 오] }
function compareRows(left, right) {
  const rows = left.stats.map((a, i) => {
    const b = right.stats[i], both = a.value !== null && b.value !== null;
    const top = Math.max(...[a.value, b.value].filter(Number.isFinite), 0);
    const share = [a, b].map(s => (s.value === null ? 0 : !Number.isFinite(s.value) ? 1 : top ? s.value / top : 0));
    // 화면에 같은 숫자로 보이면 비긴 것으로 친다(52.1% 와 52.3% 를 가르지 않는다)
    const best = !both || a.text === b.text || a.value === b.value ? null : (a.value > b.value) === !a.low ? 0 : 1;
    return { label: a.label, text: [a.text, b.text], share, best };
  });
  return { rows, score: [0, 1].map(i => rows.filter(r => r.best === i).length) };
}

module.exports = { compareRows };
