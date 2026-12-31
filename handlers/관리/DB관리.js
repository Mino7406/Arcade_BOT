// /관리 → DB 관리 — 저장 파일(DB/*.json)과 로그(DB/log/날짜.json)를 디스코드에서 바로 받는 화면.
// 서버에 접속하지 않고도 파일을 꺼낼 수 있게 한다. 받기 직전에 지금 상태를 저장하므로 파일은 항상 최신이다.
// 퀴즈 정답·연결한 게임 계정이 들어 있어 소유자(config.js 의 OWNER_IDS)만 쓸 수 있고, 파일은 누른 사람에게만 보인다.
// 토큰·API 키가 든 env 는 DB/ 밖에 있어 여기에 나오지 않는다.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MessageFlags, StringSelectMenuBuilder } = require('discord.js');
const { OWNER_IDS } = require('../../config');
const { menu, notice } = require('../공통/카드');
const { saveNow } = require('../공통/저장');
const { flushLogs, listLogFiles, logAction } = require('../공통/로그');
const { backRow } = require('./홈');

const DB_DIR = path.join(__dirname, '..', '..', 'DB');
const LOG_DIR = path.join(DB_DIR, 'log');
const PER_PAGE = 25;                  // 디스코드 선택 메뉴 한 개에 담을 수 있는 칸 수
const FILES_PER_MESSAGE = 10;         // 디스코드 메시지 하나에 붙일 수 있는 파일 수
const MESSAGE_MAX = 8 * 1024 * 1024;  // 메시지 하나에 모아 보낼 크기(한꺼번에 읽어 메모리가 튀지 않게). 이보다 큰 파일은 혼자 보낸다
const FILE_MAX = 20 * 1024 * 1024;    // 요청 하나는 25MiB 까지라 여유를 둔다
const DEFAULT_FILE_MAX = 10 * 1024 * 1024;

// 메뉴에 보일 이름(보이는 순서). 여기 없는 파일은 파일 이름 그대로 뒤에 붙는다.
const LABELS = {
  'levels.json': '레벨 · XP',
  'tier.json': '티어',
  'N-M.json': '진행 중인 내전 · 모집',
  'match-recovery.json': '삭제한 내전 · 모집 기록',
  'riot-accounts.json': '전적 — 연결한 계정',
  'riot-matches.json': '전적 — 받아 둔 경기',
  'riot-owners.json': '전적 — 이미지 띄운 사람',
  'raid.json': '레이드 일정 · 진행 상태',
  'hacktool.json': '해킹 툴 보유량',
  'gateway.json': '블랙월 게이트웨이 보유량',
  'reroll.json': '역린 보유량',
  'roulette.json': '룰렛 플레이 기록',
  'botmatch-xp.json': '봇전 하루 보상 누적',
  'xp-state.json': 'XP 스위치 · 지급 정지',
  'quiz.json': '퀴즈(정답 포함)',
  'patchnote.json': '소식 — 이미 알린 글',
  'dm-pref.json': 'DM 알림을 끈 유저',
  'panels.json': '게시한 패널 위치',
  'cobblemon_panels.json': '코블몬 패널 위치',
  'realm_roster.json': '렐름 승인 명단',
  'voiceRooms.json': '임시 음성채널',
  'test.tier.json': '티어(테스트 인원)',
};
const HIDDEN = new Set(['heartbeat.json']); // 종료 원인 기록용 임시 상태 — 다른 서버로 옮기면 오히려 잘못된 종료 기록이 남는다

const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const withSize = (file) => { try { return { ...file, size: fs.statSync(file.path).size }; } catch { return null; } };

function listDataFiles() {
  const order = Object.keys(LABELS);
  const rank = (name) => { const i = order.indexOf(name); return i < 0 ? order.length : i; };
  let entries = [];
  try { entries = fs.readdirSync(DB_DIR, { withFileTypes: true }); } catch { /* 폴더가 아직 없음 */ }
  return entries
    .filter(e => e.isFile() && e.name.endsWith('.json') && !HIDDEN.has(e.name))
    .map(e => withSize({ name: e.name, label: LABELS[e.name] ?? e.name, path: path.join(DB_DIR, e.name) }))
    .filter(Boolean)
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

// 최신 날짜부터
function listLogs() {
  let files = [];
  try { files = listLogFiles(); } catch { /* 폴더가 아직 없음 */ }
  return files
    .sort((a, b) => b.date.localeCompare(a.date) || b.part - a.part)
    .map(f => withSize({ name: f.name, label: f.part > 1 ? `${f.date} (${f.part})` : f.date, path: path.join(LOG_DIR, f.name) }))
    .filter(Boolean);
}

function selectRow(customId, placeholder, files) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder(placeholder)
      .setMinValues(1)
      .setMaxValues(Math.min(FILES_PER_MESSAGE, files.length))
      .addOptions(files.map(f => ({ label: f.label.slice(0, 100), value: f.name.slice(0, 100), description: `${f.name} · ${sizeText(f.size)}`.slice(0, 100) }))),
  );
}

// page: 로그 메뉴의 쪽(0부터). note: 방금 한 조작의 결과 한 줄.
function buildDbPanel({ page = 0, note } = {}) {
  const data = listDataFiles();
  const logs = listLogs();
  const pages = Math.max(1, Math.ceil(logs.length / PER_PAGE));
  const at = Math.min(Math.max(0, page), pages - 1);
  const total = (files) => sizeText(files.reduce((n, f) => n + f.size, 0));
  const pageButton = (to, label) => new ButtonBuilder().setCustomId(`admin:db:page:${to}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(to < 0 || to >= pages);

  return menu({
    header: '🗄️ DB 관리',
    sub: `고른 파일을 JSON으로 받아요 · 한 번에 ${FILES_PER_MESSAGE}개까지 · 나에게만 보여요`,
    note,
    blocks: [
      {
        text: `### 💾 데이터\n${data.length ? `파일 ${data.length}개 · ${total(data)}` : '저장된 파일이 없어요'}`,
        button: data.length ? new ButtonBuilder().setCustomId('admin:db:all').setLabel('전부 받기').setEmoji('📦').setStyle(ButtonStyle.Success) : undefined,
      },
      data.length ? { rows: selectRow('admin:db:data', '받을 데이터 파일 고르기', data.slice(0, PER_PAGE)) } : null,
      { text: `### 📜 로그\n${logs.length ? `파일 ${logs.length}개 · ${total(logs)}${pages > 1 ? ` · ${at + 1}/${pages}쪽` : ''}` : '저장된 로그가 없어요'}` },
      logs.length ? { rows: selectRow(`admin:db:log:${at}`, '받을 로그 날짜 고르기', logs.slice(at * PER_PAGE, (at + 1) * PER_PAGE)) } : null,
      pages > 1 ? { rows: new ActionRowBuilder().addComponents(pageButton(at - 1, '◀ 최근'), pageButton(at + 1, '이전 ▶')) } : null,
    ],
    rows: [backRow()],
  });
}

async function denyUnlessOwner(interaction) {
  if (OWNER_IDS.includes(interaction.user.id)) return false;
  await interaction.reply(notice('❌ **DB 관리는 봇 소유자만 쓸 수 있어요.**', { ephemeral: true }));
  return true;
}

// 'admin:db'(열기) · 'admin:db:page:<쪽>' · 'admin:db:all'(데이터 전부 받기 — 서버를 옮길 때)
async function handleDbButton(interaction) {
  if (await denyUnlessOwner(interaction)) return;
  if (interaction.customId === 'admin:db:all') { await sendZip(interaction); return; }
  await interaction.update(buildDbPanel({ page: Number(interaction.customId.split(':')[3]) || 0 }));
}

// 파일 하나를 읽는다: { name, data } 또는 보내지 못하는 이유 { error }. 첨부 한도를 넘으면 gzip 으로 줄여 본다.
function readFile(name, files, fileMax) {
  const file = files.find(f => f.name === name); // 지금 목록에 있는 파일만 읽는다(DB/ 밖의 경로가 올 수 없게)
  if (!file) return { error: `${name}(파일이 없음)` };
  try {
    const data = fs.readFileSync(file.path);
    if (data.length <= fileMax) return { name, data };
    const zipped = zlib.gzipSync(data);
    return zipped.length <= fileMax ? { name: `${name}.gz`, data: zipped } : { error: `${name}(압축해도 ${sizeText(zipped.length)}라 첨부 한도 초과)` };
  } catch (err) {
    return { error: `${name}(${err.code ?? err.message})` };
  }
}

// 선택 메뉴: 'admin:db:data' · 'admin:db:log:<쪽>'
async function handleDbSelect(interaction) {
  if (await denyUnlessOwner(interaction)) return;
  const [, , kind, page] = interaction.customId.split(':');
  await sendFiles(interaction, { kind, wanted: interaction.values, page: Number(page) || 0 });
}

// 고른 파일을 하나씩 보낸다: 지금 상태를 저장한 뒤 보내고, 화면에 결과 한 줄을 남긴다.
async function sendFiles(interaction, { kind, wanted, page = 0 }) {
  await interaction.deferUpdate();
  const fileMax = Math.min(interaction.attachmentSizeLimit ?? DEFAULT_FILE_MAX, FILE_MAX);
  const sent = [], failed = [];
  let batch = [], size = 0;
  // 파일만 담는 메시지라 카드(컴포넌트 V2)가 아닌 보통 메시지로 보낸다 — V2 는 첨부마다 파일 컴포넌트를 달아야만 보인다.
  const send = async () => {
    if (!batch.length) return;
    await interaction.followUp({ files: batch.map(f => new AttachmentBuilder(f.data, { name: f.name })), flags: MessageFlags.Ephemeral });
    sent.push(...batch.map(f => f.name));
    batch = []; size = 0;
  };
  let problem = null;
  try {
    if (kind === 'log') await flushLogs(); else saveNow();
    const files = kind === 'log' ? listLogs() : listDataFiles();
    for (const name of wanted) {
      const next = files.find(f => f.name === name)?.size ?? 0;
      if (batch.length >= FILES_PER_MESSAGE || size + next > MESSAGE_MAX) await send();
      const file = readFile(name, files, fileMax);
      if (file.error) { failed.push(file.error); continue; }
      batch.push(file);
      size += file.data.length;
    }
    await send();
  } catch (err) {
    console.error('DB 파일 보내기 실패:', err);
    problem = `⚠️ **파일을 보내지 못했어요:** ${err?.message ?? err}`;
  }
  if (sent.length) logAction(interaction, '관리', `DB 파일 받기 — ${sent.join(', ')}`);
  const note = [
    sent.length ? `📦 **파일 ${sent.length}개를 아래에 보냈어요.**` : null,
    failed.length ? `⚠️ **보내지 못한 파일:** ${failed.join(', ')}` : null,
    problem,
  ].filter(Boolean).join('\n');
  await interaction.editReply(buildDbPanel({ page, note }));
}

// ── 전부 받기(zip 하나로) ─────────────────────────────────────
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// zip 항목 하나: 원본은 바로 버리고 압축한 것만 들고 있는다. size 는 zip 안에서 차지하는 크기.
function zipEntry(name, data) {
  const nameBuf = Buffer.from(name);
  const packed = zlib.deflateRawSync(data);
  const info = Buffer.alloc(26); // 두 헤더에 똑같이 들어가는 부분
  info.writeUInt16LE(20, 0);        // 푸는 데 필요한 버전 2.0
  info.writeUInt16LE(0x0800, 2);    // 이름은 UTF-8
  info.writeUInt16LE(8, 4);         // deflate
  info.writeUInt16LE(0x21, 8);      // 날짜 1980-01-01(0 은 잘못된 날짜로 보는 프로그램이 있다)
  info.writeUInt32LE(crc32(data), 10);
  info.writeUInt32LE(packed.length, 14);
  info.writeUInt32LE(data.length, 18);
  info.writeUInt16LE(nameBuf.length, 22);
  return { name, nameBuf, packed, info, size: 76 + nameBuf.length * 2 + packed.length };
}

function buildZip(entries) {
  const locals = [], central = [];
  let offset = 0;
  for (const { nameBuf, packed, info } of entries) {
    locals.push(Buffer.from('PK\x03\x04', 'latin1'), info, nameBuf, packed);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), info, tail, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

// 데이터 파일 전부를 zip 하나로 보낸다. 첨부 한도(또는 MESSAGE_MAX)를 넘을 때만 여러 zip 으로 나눈다.
async function sendZip(interaction) {
  await interaction.deferUpdate();
  const fileMax = Math.min(interaction.attachmentSizeLimit ?? DEFAULT_FILE_MAX, FILE_MAX) - 22; // 22: zip 끝 기록
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
  const sent = [], failed = [];
  let batch = [], size = 0, zips = 0, problem = null;
  const send = async () => {
    if (!batch.length) return;
    const name = `DB-${day}${zips ? `-${zips + 1}` : ''}.zip`;
    await interaction.followUp({ files: [new AttachmentBuilder(buildZip(batch), { name })], flags: MessageFlags.Ephemeral });
    zips++;
    sent.push(...batch.map(e => e.name));
    batch = []; size = 0;
  };
  try {
    saveNow();
    for (const file of listDataFiles()) {
      let entry;
      try { entry = zipEntry(file.name, fs.readFileSync(file.path)); } catch (err) { failed.push(`${file.name}(${err.code ?? err.message})`); continue; }
      if (entry.size > fileMax) { failed.push(`${file.name}(압축해도 ${sizeText(entry.size)}라 첨부 한도 초과)`); continue; }
      if (size + entry.size > Math.min(fileMax, MESSAGE_MAX)) await send();
      batch.push(entry);
      size += entry.size;
    }
    await send();
  } catch (err) {
    console.error('DB zip 보내기 실패:', err);
    problem = `⚠️ **파일을 보내지 못했어요:** ${err?.message ?? err}`;
  }
  if (sent.length) logAction(interaction, '관리', `DB 전부 받기(zip) — ${sent.join(', ')}`);
  const note = [
    sent.length ? `📦 **파일 ${sent.length}개를 zip ${zips}개로 묶어 아래에 보냈어요.**` : null,
    failed.length ? `⚠️ **보내지 못한 파일:** ${failed.join(', ')}` : null,
    problem,
  ].filter(Boolean).join('\n');
  await interaction.editReply(buildDbPanel({ note }));
}

module.exports = { buildDbPanel, handleDbButton, handleDbSelect };
