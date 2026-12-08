// guide/만들기.js — 설명서 사이트를 guide/public 에 만든다.  실행: node guide/만들기.js
//
// 1) tests/카드화면.js 로 봇의 실제 빌더가 만든 화면 데이터(data.js)를 임시 폴더에 뽑는다.
// 2) guide/src/index.html 의 data-shot="그룹|제목" 에 적힌 화면만 골라 public/shots.js 로 쓴다.
// 3) 화면 속 그림(data URI)은 public/img/ 에 파일로 빼서 페이지가 가볍게 열리게 한다.
// 화면 문구나 디자인이 바뀌면 이 스크립트만 다시 돌리면 설명서도 같이 바뀐다.

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(__dirname, 'src');
const OUT = path.join(__dirname, 'public');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arcade-guide-'));
try {
  execFileSync(process.execPath, [path.join(ROOT, 'tests', '카드화면.js'), tmp], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(tmp, 'data.js'), 'utf8'), { window: win });

  const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
  const wanted = new Set([...html.matchAll(/data-shot="([^"]+)"/g)].map(m => m[1].replace(/&amp;/g, '&')));
  // flows.js(버튼 → 다음 화면)에 적힌 화면도 함께. edit 은 화면 이름의 앞부분이라 빼고 모은다.
  const fw = {};
  vm.runInNewContext(fs.readFileSync(path.join(SRC, 'flows.js'), 'utf8'), { window: fw });
  const collect = (a) => {
    if (!a) return;
    if (Array.isArray(a)) return a.forEach(collect);
    for (const k of ['update', 'reply', 'post', 'to']) {
      const v = a[k];
      if (typeof v === 'string') wanted.add(v);
      else if (v && v.any) v.any.forEach(x => wanted.add(x));
    }
    collect(a.then);
  };
  for (const [shot, btns] of Object.entries(fw.FLOWS.links)) { wanted.add(shot); Object.values(btns).forEach(collect); }

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'img'), { recursive: true });

  // 같은 그림은 한 번만 저장(내용 해시로 이름을 짓는다)
  const toFile = (uri) => {
    const m = /^data:image\/([\w+]+);base64,(.*)$/s.exec(uri || '');
    if (!m) return uri;
    const buf = Buffer.from(m[2], 'base64');
    const ext = { jpeg: 'jpg', 'svg+xml': 'svg' }[m[1]] || m[1];
    const name = `img/${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12)}.${ext}`;
    const file = path.join(OUT, name);
    if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
    return name;
  };

  const shots = {};
  const missing = [];
  for (const key of wanted) {
    const [group, title] = key.split('|');
    const s = win.SCREENS.find(x => x.group === group && x.title === title);
    if (!s) { missing.push(key); continue; }
    shots[key] = {
      components: s.components,
      ephemeral: !!s.ephemeral,
      files: s.files ? Object.fromEntries(Object.entries(s.files).map(([k, v]) => [k, toFile(v)])) : undefined,
    };
  }
  if (missing.length) {
    console.error('화면을 찾지 못했어요(tests/카드화면.js 의 그룹·제목과 맞춰 주세요):\n  ' + missing.join('\n  '));
    process.exit(1);
  }

  // 쓰인 이모지·썸네일 그림만 함께 내보낸다
  const used = JSON.stringify(shots);
  const emoji = Object.fromEntries(Object.entries(win.LOCAL_EMOJI || {})
    .filter(([n]) => used.includes(`:${n}:`) || used.includes(`"name":"${n}"`))
    .map(([n, u]) => [n, toFile(u)]));
  const thumb = Object.fromEntries(Object.entries(win.LOCAL_THUMB || {})
    .filter(([id]) => used.includes(id))
    .map(([id, u]) => [id, toFile(u)]));

  fs.writeFileSync(path.join(OUT, 'shots.js'),
    `window.SHOTS=${JSON.stringify(shots)};window.LOCAL_EMOJI=${JSON.stringify(emoji)};` +
    `window.LOCAL_THUMB=${JSON.stringify(thumb)};window.MENTION_NAMES=${JSON.stringify(win.MENTION_NAMES || {})};`);
  for (const f of fs.readdirSync(SRC)) fs.copyFileSync(path.join(SRC, f), path.join(OUT, f));

  // 레이드 몬스터 도감: Monster/<이름>/데이터.json (예전 구조 Monster/<이름>.json 도 읽는다)
  const notes = JSON.parse(fs.readFileSync(path.join(SRC, 'monster-notes.json'), 'utf8'));
  const monsterFiles = fs.readdirSync(path.join(ROOT, 'Monster'), { withFileTypes: true }).map(e =>
    e.isDirectory() ? path.join(ROOT, 'Monster', e.name, '데이터.json') : e.name.endsWith('.json') ? path.join(ROOT, 'Monster', e.name) : null)
    .filter(f => f && fs.existsSync(f));
  const monsters = monsterFiles.map(f => JSON.parse(fs.readFileSync(f, 'utf8')))
    .filter(m => m.id && m.enabled !== false && !m.testOnly)
    .map(m => ({
      id: m.id, name: m.name, emoji: m.emoji, lore: String(m.lore || '').replace(/\s*\([^)]*임시[^)]*\)/g, ''), hp: m.baseHp, hard: !!m.hard,
      rageName: m.rageName,
      notes: notes.notes[m.id] || [],
      moves: Object.entries(m.moves || {}).map(([k, v]) => ({ name: v.name, smash: k === 'smash' || /필살|에스카톤|게이트웨이/.test(v.name || '') })),
      sprite: m.sprite && { rows: m.sprite.rows, palette: m.sprite.palette, rage: m.sprite.rageColors || null },
    }))
    .sort((a, b) => ((notes.order.indexOf(a.id) + 1) || 99) - ((notes.order.indexOf(b.id) + 1) || 99));
  fs.writeFileSync(path.join(OUT, 'monsters.js'), `window.MONSTERS=${JSON.stringify(monsters)};`);
  fs.rmSync(path.join(OUT, 'monster-notes.json'));

  // 보상 아이템 그림
  for (const f of ['hacktool.png', 'blackwall.png', 'reroll.png']) {
    const src = path.join(ROOT, 'assets', '이모지', f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(OUT, 'img', f));
  }

  const size = fs.readdirSync(path.join(OUT, 'img')).reduce((a, f) => a + fs.statSync(path.join(OUT, 'img', f)).size, 0);
  console.log(`설명서 완성 → guide/public (화면 ${Object.keys(shots).length}장, 몬스터 ${monsters.length}종, 그림 ${(size / 1024 / 1024).toFixed(1)}MB)`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
