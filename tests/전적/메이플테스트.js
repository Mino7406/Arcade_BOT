// 메이플 캐릭터 조회·그림 테스트: node tests/전적/메이플테스트.js  (확인용 그림 저장: --save → tests/전적/out/maple-*.png)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { Painter } = require(path.join(root, 'handlers', '레이드', '그림판.js'));
const { createMapleClient, MapleError, mapleErrorMessage } = require(path.join(root, 'handlers', '전적', '메이플API.js'));
const { createMapleService } = require(path.join(root, 'handlers', '전적', '메이플.js'));
const { renderMaple, warmMapleRender } = require(path.join(root, 'handlers', '전적', '메이플그림.js'));
const { createStatic } = require(path.join(root, 'handlers', '전적', '정적데이터.js'));
const { decodePng } = require(path.join(root, 'handlers', '공통', 'png.js'));
const { RESPONSES, AVATAR, row, page, sprite, tile } = require('./메이플자료.js');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-'));
const NAME = '단풍잎수집가', KEY = 'KEY-SECRET';
const nexonError = (name, status = 400) => () => Response.json({ error: { name, message: 'no' } }, { status });

// answers: 주소 끝부분 → 응답(함수면 그 결과). ranking: 랭킹 페이지 글자(null 이면 접속 실패)
function setup({ key = KEY, answers = {}, ranking = page(row(NAME)), png = Buffer.from('png') } = {}) {
  const t = { calls: [], queued: 0, penalties: 0, views: [], pictures: [], pruned: [], time: 0, answers, ranking };
  const fetchFn = async (address, { headers, signal }) => {
    const u = new URL(address);
    assert.ok(signal instanceof AbortSignal, '모든 요청에 시간 제한이 있다');
    if (u.host === 'maplestory.nexon.com') {
      t.calls.push('ranking');
      if (t.ranking === null) throw new Error('접속 안 됨');
      return new Response(t.ranking);
    }
    assert.strictEqual(headers['x-nxopen-api-key'], KEY);
    const part = u.pathname.replace('/maplestory/v1/', '');
    t.calls.push(part);
    const a = t.answers[part] ?? RESPONSES[part];
    if (part === 'character/skill') assert.strictEqual(u.searchParams.get('character_skill_grade'), '6');
    return typeof a === 'function' ? a(u) : Response.json(a);
  };
  const client = createMapleClient({ key, fetchFn, limiter: { schedule: f => { t.queued++; return f(); }, penalize: () => { t.penalties++; } } });
  t.service = createMapleService({
    client, now: () => t.time, render: async view => { t.views.push(view); return png; },
    statics: { urlIcon: async (kind, id, from) => { t.pictures.push(id); return `${kind}/${from}`; }, prune: (...a) => t.pruned.push(a) },
  });
  t.look = (name = NAME) => t.service.lookup({ name });
  return t;
}
// 조회하면서 콘솔에 남은 글자
async function quiet(run) {
  const { error } = console, said = [];
  console.error = (...a) => said.push(a.map(String).join(' '));
  try { return [await run(), said.join('\n')]; } finally { console.error = error; }
}

(async () => {
  // ── 조회: 값 ──
  let t = setup(), res = await t.look();
  const v = res.view;
  assert.ok(res.ok && res.png && res.id === NAME);
  assert.deepStrictEqual([v.kind, v.name, v.world, v.job, v.guild, v.level, v.exp, v.power], ['card', NAME, '스카니아', '아크메이지(불,독)', '리본', 285, 45.231, '1억 2,845만']);
  assert.deepStrictEqual(v.records, [['월드 랭킹', '2,938위'], ['유니온', 'Lv.9,123'], ['무릉도장', '72층'], ['인기도', '1,234']]);
  assert.deepStrictEqual(v.stats, [['INT', '68,123'], ['마력', '7,451'], ['보스 데미지', '412%'], ['방어율 무시', '95.12%'], ['최종 데미지', '85.4%'], ['크리티컬 데미지', '98.35%'], ['스타포스', '412'], ['아케인 / 어센틱', '1,350 / 560']], '주스탯과 공격력·마력은 큰 쪽');
  assert.deepStrictEqual(v.ability, [['보스 데미지 20%', '레전드리'], ['재사용 미적용 10%', '유니크'], ['패시브 레벨 1', '에픽']]);
  assert.strictEqual(v.sets, '아케인셰이드 4 · 에테르넬 3 · 칠흑의 보스 7 · 여명의 보스 2');
  assert.deepStrictEqual([v.gear.무기.stars, v.gear.무기.grade, v.gear.무기.more, v.gear.훈장.stars], [22, '레전드리', '레전드리', 0]);
  assert.ok(v.cores.length === 11 && v.cores.every(k => k.file), 'HEXA 코어 그림은 코어 이름, 붙은 스킬 이름, "/"로 나눈 이름으로 찾는다');
  assert.ok(v.sprite.endsWith('LOOK') && v.gear.무기.file);
  // 호출: 정한 것만 한 번씩, 전부 대기열을 거친다. 번호와 키는 어디에도 남지 않는다
  assert.deepStrictEqual(t.calls.filter(c => c !== 'ranking').sort(), Object.keys(RESPONSES).filter(k => k !== 'user/union-champion').sort());
  assert.strictEqual(t.queued, 11);
  assert.ok(!/SECRET/.test(JSON.stringify([res, t.pictures])) && t.pictures.every(id => /^[0-9a-f]{40}$/.test(id)));
  // 5분 동안은 다시 부르지 않는다(대소문자가 달라도 같은 캐릭터). 겹친 조회는 한 번만
  t = setup();
  await Promise.all([t.look('Mino'), t.look('mino')]);
  await t.look('MINO');
  assert.strictEqual(t.views.length, 1);
  t.time = 5 * 60_000;
  await t.look('Mino');
  assert.ok(t.views.length === 2 && t.calls.filter(c => c === 'id').length === 1, '캐릭터 번호는 더 오래 기억한다');

  // ── 못 받은 부분은 빈칸이고, 그 결과는 기억하지 않는다 ──
  t = setup({ answers: { 'character/dojang': nexonError('OPENAPI00001', 500), 'character/item-equipment': nexonError('OPENAPI00001', 500), 'user/union': {} }, ranking: null });
  res = await t.look();
  assert.ok(res.ok && !Object.keys(res.view.gear).length);
  assert.deepStrictEqual(res.view.records.slice(0, 3), [['월드 랭킹', '-'], ['유니온', '-'], ['무릉도장', '기록 없음']]);
  await t.look();
  assert.strictEqual(t.views.length, 2);
  // 429 는 쉬었다가 다시 부른다
  let refused = 2;
  t = setup({ answers: { 'user/union': () => (refused-- > 0 ? nexonError('OPENAPI00007', 429)() : Response.json(RESPONSES['user/union'])) } });
  res = await t.look();
  assert.ok(t.penalties === 2 && res.view.records[1][1] === 'Lv.9,123' && !res.partial);

  // ── 오류 ── 넥슨은 없는 닉네임에도, 틀린 키에도, 점검 중에도 400 으로 답한다
  for (const [name, status, kind] of [['OPENAPI00004', 400, 'not_found'], ['OPENAPI00003', 400, 'not_found'], ['?', 400, 'not_found'], ['OPENAPI00005', 400, 'denied'], ['OPENAPI00002', 403, 'denied'],
    ['OPENAPI00009', 400, 'preparing'], ['OPENAPI00010', 400, 'closed'], ['OPENAPI00011', 503, 'closed'], ['?', 500, 'unavailable']]) {
    t = setup({ answers: { id: nexonError(name, status) }, ranking: page() });
    let said;
    [res, said] = await quiet(() => t.look());
    assert.deepStrictEqual([res.ok, res.kind, res.message], [false, kind, mapleErrorMessage({ kind })], `${name} ${status}`);
    assert.strictEqual(t.calls.includes('ranking'), kind !== 'not_found', '없는 닉네임이면 랭킹을 찾아보지 않는다');
    assert.ok(!said.includes('SECRET'));
  }
  // 오래 접속하지 않은 캐릭터는 넥슨이 빈 정보를 준다
  t = setup({ answers: { 'character/basic': { character_name: null, character_level: null } }, ranking: page() });
  [res] = await quiet(() => t.look());
  assert.strictEqual(res.kind, 'no_data');

  // ── 키가 없거나 API 가 막히면 공식 랭킹에 나온 것으로 작은 카드 ──
  for (const opt of [{ key: '' }, { answers: { id: nexonError('OPENAPI00005') } }, { answers: { 'character/basic': nexonError('OPENAPI00010') } }]) {
    t = setup(opt);
    [res] = await quiet(() => t.look());
    assert.deepStrictEqual(res.view, { kind: 'ranking', name: NAME, job: '아크메이지(불,독)', level: 285, rank: '2,938위', sprite: `maple/${AVATAR}` });
    assert.ok(res.ok);
    if (opt.key === '') assert.deepStrictEqual(t.calls, ['ranking'], '키가 없으면 API 를 부르지 않는다');
  }
  t = setup({ key: '', ranking: page(row('다른사람')) });
  assert.strictEqual((await t.look()).kind, 'not_found');
  t = setup({ key: '', ranking: null });
  assert.strictEqual((await t.look()).kind, 'unavailable');
  t.ranking = page(row(NAME));
  assert.ok((await t.look()).ok, '실패는 기억하지 않는다');
  // 랭킹 읽기: 순위가 올랐든 내렸든 그대로든, 1~3등이 그림이든
  for (const [place, change, rank] of [['2,938', '-44', '2,938위'], ['8', '1', '8위'], ['4', '-', '4위'], ['<img src="https://x/num01.png" alt="1등" />', '-', '1위']]) {
    t = setup({ key: '', ranking: page(row('다른사람', '7'), row('Mino', place, change)) });
    res = await t.look('mino');
    assert.deepStrictEqual([res.view.rank, res.view.name], [rank, 'Mino']);
  }
  // 그림을 못 그리면 글자로 보여 준다
  t = setup({ png: null });
  res = await t.look();
  assert.ok(res.ok && res.png === null && res.text.includes('전투력 1억 2,845만') && res.text.includes('월드 랭킹 2,938위') && res.text.includes('INT 68,123'));

  // ── 한 사람의 캐릭터들: 연결한 것 + 같은 유니온의 챔피언 ──
  const byName = u => Response.json({ ocid: u.searchParams.get('character_name') });
  t = setup({ answers: { id: byName, 'character/basic': u => Response.json({ ...RESPONSES['character/basic'], character_name: u.searchParams.get('ocid') }) } });
  let people = await t.service.people(NAME);
  assert.deepStrictEqual(people.map(p => p.name), [NAME, '버섯사냥꾼', '하늘다람쥐'], '연결한 캐릭터가 맨 앞이고 겹치지 않는다');
  assert.deepStrictEqual([people[1].level, people[1].job, people[1].world], [285, '아크메이지(불,독)', '스카니아']);
  await t.service.list(people, '민호');
  assert.deepStrictEqual(t.views.at(-1), { kind: 'list', people, owner: '민호' });
  // 아무것도 알 수 없는 캐릭터는 빠지고, 물어볼 수 없으면 연결한 캐릭터 하나
  t = setup({ answers: { id: u => (u.searchParams.get('character_name') === '버섯사냥꾼' ? nexonError('OPENAPI00004')() : byName(u)) } });
  assert.strictEqual((await t.service.people(NAME)).length, 2);
  for (const opt of [{ key: '' }, { answers: { 'user/union-champion': nexonError('OPENAPI00001', 500) } }, { answers: { 'user/union-champion': { union_champion: [] } } }, { answers: { id: nexonError('OPENAPI00004') } }]) {
    assert.deepStrictEqual(await setup(opt).service.people(NAME), [{ name: NAME }]);
  }

  // ── 계정 연결: 게임에 적힌 닉네임. 키가 없어도 랭킹에 있으면 된다 ──
  assert.deepStrictEqual(await setup().service.verify('아무렇게나'), { name: NAME });
  assert.deepStrictEqual(await setup({ key: '', ranking: page(row('Mino')) }).service.verify('mino'), { name: 'Mino' });
  await assert.rejects(setup({ answers: { id: nexonError('OPENAPI00004') } }).service.verify('없음'), err => err instanceof MapleError && err.kind === 'not_found');

  // ── 받아 둔 그림은 30일이 지나면 지운다(넥슨 조건) ──
  t = setup();
  await t.service.warm();
  assert.deepStrictEqual(t.pruned, [['maple', 30 * 24 * 3600 * 1000]]);
  const store = createStatic({ dir: DIR, fetchBuffer: async () => Buffer.from('x') });
  const [old, fresh] = await Promise.all(['old', 'fresh'].map(k => store.urlIcon('maple', k, 'u')));
  fs.utimesSync(old, new Date(), new Date(Date.now() - 31 * 24 * 3600 * 1000));
  store.prune('maple', 30 * 24 * 3600 * 1000);
  store.prune('없는폴더', 1);
  assert.deepStrictEqual([fs.existsSync(old), fs.existsSync(fresh)], [false, true]);

  // ── 그림 ── 글자가 너무 작지 않고 그림 밖으로 나가지 않는다
  const texts = [], { text } = Painter.prototype;
  Painter.prototype.text = function (font, s, x, y, o) { texts.push({ s, x, y, size: o.size, w: this.textWidth(font, s, o.size, o.symbols) }); return text.call(this, font, s, x, y, o); };
  const check = (name, view, size) => {
    texts.length = 0;
    const png = renderMaple(view);
    assert.ok(Buffer.isBuffer(png), name);
    const { w, h } = decodePng(png);
    if (size) assert.deepStrictEqual([w, h], size, name);
    assert.ok(w <= 1120 && h <= 712 && png.length < 600 * 1024, `${name}: ${w}x${h} ${Math.round(png.length / 1024)}KB`);
    for (const x of texts) {
      assert.ok(x.size >= 21, `${name}: "${x.s}" 글자가 너무 작음(${x.size})`);
      assert.ok(!/NaN|undefined|null|\?/.test(x.s), `${name}: 잘못된 글자 "${x.s}"`);
      assert.ok(x.x >= 0 && x.x + x.w <= w && x.y > 0 && x.y < h, `${name}: "${x.s}" 가 그림 밖으로 나감`);
    }
    if (process.argv.includes('--save')) { fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true }); fs.writeFileSync(path.join(__dirname, 'out', `maple-${name}.png`), png); }
    return texts.map(x => x.s).join('\n');
  };
  const has = (out, ...wants) => { for (const w of wants) assert.ok(out.includes(w), `"${w}" 가 없음:\n${out}`); };
  assert.ok(warmMapleRender());
  const me = sprite(DIR), full = { ...v, sprite: me, gear: Object.fromEntries(Object.entries(v.gear).map(([k, g], i) => [k, { ...g, file: tile(DIR, i) }])), cores: v.cores.map((k, i) => ({ ...k, file: tile(DIR, 30 + i) })) };
  has(check('card', full, [1120, 712]), 'Lv.285', '아크메이지(불,독) · 스카니아', NAME, '리본', 'EXP 45.23%', '1억 2,845만', '2,938위', '★22', '★17', 'INT', '보스 데미지 20%', 'HEXA 매트릭스', '넥슨 오픈 API');
  // 그림을 하나도 못 받으면 장비와 코어는 이름으로
  const bare = { ...v, sprite: null, gear: Object.fromEntries(Object.entries(v.gear).map(([k, g]) => [k, { ...g, file: null }])), cores: v.cores.map(k => ({ ...k, file: null })) };
  has(check('names', bare, [1120, 712]), '보조', '인페르날 베놈', 'Lv.30');
  has(check('empty', { ...bare, gear: {}, cores: [], ability: [], sets: '', guild: '', exp: 0, power: '' }, [1120, 712]), '어빌리티가 없어요', 'HEXA 코어가 없어요', 'EXP 0.00%');
  const long = '아주 긴 이름 '.repeat(6);
  check('long', { ...bare, name: long, world: long, guild: long, sets: long.repeat(3), ability: Array(3).fill([long, '레전드리']), cores: Array(12).fill({ name: long, type: '스킬 코어', level: 30 }) }, [1120, 712]);
  has(check('ranking', { kind: 'ranking', name: NAME, job: '은월', level: 285, rank: '2,938위', sprite: me }, [700, 352]), '월드 랭킹', '2,938위', '공식 랭킹');
  check('ranking-long', { kind: 'ranking', name: long, job: long, level: 300, rank: '1위' }, [700, 352]);
  const who = (name, world = '스카니아', job = '비숍') => ({ name, level: 260, job, world, sprite: me });
  has(check('list', { kind: 'list', people: [who(NAME), who('버섯사냥꾼')], owner: '민호' }), '민호 캐릭터 선택', '1', '2', '아래에서 골라 주세요');
  assert.ok(!texts.some(x => x.s === '스카니아'), '월드가 모두 같으면 적지 않는다');
  for (const n of [3, 5, 6, 10]) has(check(`list${n}`, { kind: 'list', people: Array.from({ length: n }, (_, i) => who(i ? long : NAME, i ? '크로아' : '스카니아', '아크메이지(불,독)')), owner: long }), String(n), '크로아');
  Painter.prototype.text = text;
  const [none] = await quiet(() => renderMaple({ kind: '없음' }));
  assert.strictEqual(none, null, '그리다 실패하면 null');

  fs.rmSync(DIR, { recursive: true, force: true });
  console.log('메이플 전적 테스트 통과');
})().catch(err => { console.error(err); process.exit(1); });
