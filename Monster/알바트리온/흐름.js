// 흐름.js — 에스카톤 저지먼트 결과 장면 진행(임계 0 → 방출 1 → 식음 2 → 여운 3). 예전에는 레이드/index.js 안에 있었다.
// 레이드/index.js 가 처음 쓸 때 화면 도구(isCurrent·requestRender·clearTimer·finishRaid·afterFlush)를 넘겨 한 번 만든다.

function createEscatonFlow({ isCurrent, requestRender, clearTimer, finishRaid, afterFlush }) {
  const ESC_STAGE_MS = [1300, 3000, 3600, 4400]; // 에스카톤 저지먼트 결과 장면: 임계 → 방출 → 식음 → 여운. 전멸·버티기 모두 네 장면을 거친 뒤 넘어간다(사그라드는 두 장면을 길게 — 전멸 때 마지막 장면까지 보이게)
  const ESC_END_EXTRA_MS = 3000; // 에스카톤으로 레이드가 끝날 때 마지막(소거) 장면에 더 얹는 시간
  // 에스카톤 결과 장면의 단계(임계 0 → 방출 1 → 식음 2 → 여운 3)를 차례로 보여 준다.
  // 예전에는 시작 시각 기준 고정 시각(1.8초·4.8초…)에 단계를 넘겼는데, 그림 업로드가 느리면 그 단계가 잠깐만 보이거나 건너뛰어지고
  // 빠르면 길게 보여서 장면마다 길이가 들쭉날쭉했다. 이제는 각 단계 그림이 디스코드에 실제로 올라간 뒤부터 정해진 시간(ESC_STAGE_MS)만큼 보여 주고 넘긴다.
  const ESC_FLUSH_WAIT_MS = 8000; // 그림이 안 올라가는 경우(오류 등)에도 이 시간 뒤에는 넘어간다
  const sleepMs = (ms) => new Promise(res => setTimeout(res, ms));
  async function playEscStages(r, turn, onDone) {
    const alive = () => isCurrent(r) && r.phase === 'battle' && r.battle?.turn === turn && r.showingResult;
    for (let i = 0; i < ESC_STAGE_MS.length; i++) {
      await Promise.race([afterFlush(r), sleepMs(ESC_FLUSH_WAIT_MS)]); // 이 단계 그림이 올라갈 때까지
      if (!alive()) return;
      await sleepMs(ESC_STAGE_MS[i]); // 올라간 뒤부터 최소 이 시간은 보여 준다
      if (!alive()) return;
      if (i + 1 < ESC_STAGE_MS.length) { r.escStage = i + 1; requestRender(r, { image: true, immediate: true }); }
    }
    onDone();
  }
  // 에스카톤에 전멸했을 때: 결과 화면을 폭발 → 식음 → 불씨만으로 보여 준 다음에야 패배·종료 처리를 한다.
  function showEscatonEnd(r, outcome) {
    clearTimer(r);
    r.showingResult = true;
    r.escStage = 0;
    const turn = r.battle.turn;
    requestRender(r, { image: true, immediate: true });
    playEscStages(r, turn, () => { // 마지막 '완전히 소거된' 장면이 그림 갱신 지연에 묻히지 않게 종료 때는 더 오래 둔다
      r.timer = setTimeout(() => {
        if (!isCurrent(r) || r.phase !== 'battle' || r.battle?.turn !== turn) return;
        r.showingResult = false;
        r.escStage = undefined;
        finishRaid(r, outcome);
      }, ESC_END_EXTRA_MS);
    });
  }
  return { playEscStages, showEscatonEnd };
}

module.exports = { escaton: createEscatonFlow };
