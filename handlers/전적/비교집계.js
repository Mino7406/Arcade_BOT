// 비교집계.js — 두 사람의 항목별 숫자를 견준다(순수 계산). 항목 하나: { label, value(숫자 | null = 기록 없음), text, low: 낮을수록 좋음 }

// → { rows: [{ label, text: [왼, 오], pull: 왼쪽 몫 0~1, best: 0 | 1 | null(같거나 견줄 수 없음) }], score: [왼, 오] }
function compareRows(left, right) {
  const rows = left.stats.map((a, i) => {
    const b = right.stats[i], both = a.value !== null && b.value !== null;
    // 줄다리기 막대에서 왼쪽이 차지하는 몫. 낮을수록 좋은 항목은 뒤집어, 언제나 잘한 쪽이 더 밀고 들어간다
    const [l, r] = a.low ? [b.value, a.value] : [a.value, b.value];
    const pull = !both || a.value === b.value || l + r === 0 ? 0.5 : l === Infinity ? 1 : r === Infinity ? 0 : l / (l + r);
    // 화면에 같은 숫자로 보이면 비긴 것으로 친다(52.1% 와 52.3% 를 가르지 않는다)
    const best = !both || a.text === b.text || a.value === b.value ? null : (a.value > b.value) === !a.low ? 0 : 1;
    return { label: a.label, text: [a.text, b.text], pull, best };
  });
  return { rows, score: [0, 1].map(i => rows.filter(r => r.best === i).length) };
}

module.exports = { compareRows };
