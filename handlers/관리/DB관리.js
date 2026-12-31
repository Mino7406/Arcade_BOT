// /관리 → DB 관리 — 저장 파일(DB/*.json)과 로그(DB/log/날짜.json)를 디스코드에서 바로 받고, 저장 파일을 올려서 갈아끼우는 화면.
// 서버에 접속하지 않고도 파일을 꺼내고 바꿀 수 있게 한다. 받기 직전에 지금 상태를 저장하므로 파일은 항상 최신이다.
// 갈아끼우기: 파일 올리기(모달) → 검사 결과와 확인 → 봇을 다시 켜면서 바뀐다(공통/DB교체.js).
// 퀴즈 정답·연결한 게임 계정이 들어 있어 소유자(config.js 의 OWNER_IDS)만 쓸 수 있고, 파일은 누른 사람에게만 보인다.
// 토큰·API 키가 든 env 는 DB/ 밖에 있어 여기에 나오지 않는다.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, FileUploadBuilder, LabelBuilder, MessageFlags, ModalBuilder, StringSelectMenuBuilder } = require('discord.js');
const { OWNER_IDS } = require('../../config');
const { menu, notice } = require('../공통/카드');
const { saveNow } = require('../공통/저장');
const swap = require('../공통/DB교체');
const { LABELS, knownName, checkFile } = require('../공통/DB파일');
const { flushLogs, listLogFiles, logAction } = require('../공통/로그');
const { backRow } = require('./홈');

const DB_DIR = path.join(__dirname, '..', '..', 'DB');
const LOG_DIR = path.join(DB_DIR, 'log');
const PER_PAGE = 25;                  // 디스코드 선택 메뉴 한 개에 담을 수 있는 칸 수
const FILES_PER_MESSAGE = 10;         // 디스코드 메시지 하나에 붙일 수 있는 파일 수
const MESSAGE_MAX = 8 * 1024 * 1024;  // 메시지 하나에 모아 보낼 크기(한꺼번에 읽어 메모리가 튀지 않게). 이보다 큰 파일은 혼자 보낸다
const FILE_MAX = 20 * 1024 * 1024;    // 요청 하나는 25MiB 까지라 여유를 둔다
const DEFAULT_FILE_MAX = 10 * 1024 * 1024;
const UPLOAD_MAX = 50 * 1024 * 1024;  // 올린 파일 하나를 메모리에 받을 크기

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

// 마지막 갈아끼우기가 어떻게 됐는지 한 줄
function swapText() {
  const r = swap.last();
  if (!r) return '받은 파일을 고쳐서 올리면 지금 데이터와 바꿔요';
  const what = `${r.names.map(n => `\`${n}\``).join(', ')} · <t:${Math.floor(r.at / 1000)}:R>`;
  if (r.state === 'done') return `✅ ${what} 갈아끼웠어요`;
  if (r.state === 'restored') return `⚠️ ${what} 올린 파일로는 봇이 켜지지 않아 원래 파일로 되돌렸어요`;
  return `⏳ ${what} 봇이 다시 켜지면 바뀌어요`;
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
    sub: `저장 파일을 JSON으로 받거나 올려서 바꿔요 · 한 번에 ${FILES_PER_MESSAGE}개까지 · 나에게만 보여요`,
    note,
    blocks: [
      {
        text: `### 💾 데이터\n${data.length ? `파일 ${data.length}개 · ${total(data)}` : '저장된 파일이 없어요'}`,
        button: data.length ? new ButtonBuilder().setCustomId('admin:db:all').setLabel('전부 받기').setEmoji('📦').setStyle(ButtonStyle.Success) : undefined,
      },
      data.length ? { rows: selectRow('admin:db:data', '받을 데이터 파일 고르기', data.slice(0, PER_PAGE)) } : null,
      { text: `### 🔁 갈아끼우기\n${swapText()}` },
      {
        rows: new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('admin:db:up').setLabel('파일 올리기').setEmoji('⬆️').setStyle(ButtonStyle.Primary),
          ...(swap.last()?.state === 'done' ? [new ButtonBuilder().setCustomId('admin:db:undo').setLabel('되돌리기').setEmoji('↩️').setStyle(ButtonStyle.Secondary)] : []),
        ),
      },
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
// 'admin:db:up'(올리기 창) · 'admin:db:undo'(되돌리기 확인) · 'admin:db:apply'(확인한 파일로 바꾸기)
async function handleDbButton(interaction) {
  if (await denyUnlessOwner(interaction)) return;
  const action = interaction.customId.split(':')[2];
  if (action === 'all') { await sendZip(interaction); return; }
  if (action === 'up') { await interaction.showModal(buildUploadModal()); return; }
  if (action === 'apply') { await applyUpload(interaction); return; }
  pending = null; // 다른 화면으로 가면 올려 둔 파일은 잊는다
  if (action === 'undo') {
    pending = swap.originals();
    await interaction.update(buildUploadPanel({ files: pending, title: '↩️ 마지막으로 바꾸기 전 파일로 되돌리기' }));
    return;
  }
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

// ── 올려서 갈아끼우기 ─────────────────────────────────────────
let pending = null; // 검사를 통과해 확인을 기다리는 파일: [{ name, data }]

function buildUploadModal() {
  return new ModalBuilder().setCustomId('admin:db:up_modal').setTitle('DB 파일 올리기').addLabelComponents(
    new LabelBuilder()
      .setLabel('바꿀 데이터 파일(.json 또는 .json.gz)')
      .setDescription('DB 관리에서 받은 파일과 이름이 같아야 해요. 로그는 올릴 수 없어요. 바로 바뀌지 않고 먼저 확인해요.')
      .setFileUploadComponent(new FileUploadBuilder().setCustomId('files').setMinValues(1).setMaxValues(FILES_PER_MESSAGE)),
  );
}

// 올린 파일 하나를 내려받아 검사한다: { name, data } 또는 { name, error }
async function takeUpload(attachment) {
  const name = knownName(attachment.name);
  if (!name) return { name: attachment.name, error: '모르는 파일이에요(이름을 `levels.json`처럼 원래대로 맞춰 주세요)' };
  if (attachment.size > UPLOAD_MAX) return { name, error: `너무 커요(${sizeText(attachment.size)})` };
  try {
    const res = await fetch(attachment.url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return { name, error: `내려받지 못했어요(HTTP ${res.status})` };
    return { name, ...checkFile(name, Buffer.from(await res.arrayBuffer())) };
  } catch (err) {
    return { name, error: `내려받지 못했어요(${err.cause?.code ?? err.message})` };
  }
}

// 확인 화면: 파일마다 지금 크기 → 새 크기, 못 쓰는 파일은 이유
function buildUploadPanel({ files, failed = [], title = '⬆️ 올린 파일 확인' }) {
  const sizes = Object.fromEntries(listDataFiles().map(f => [f.name, f.size]));
  const line = ({ name, data }) => {
    const now = sizes[name];
    const shrunk = now > 1024 && data.length < now / 2;
    return `${shrunk ? '⚠️' : '✅'} **${LABELS[name]}** \`${name}\` — ${now === undefined ? '지금 없는 파일' : sizeText(now)} → ${sizeText(data.length)}${shrunk ? ' · **절반보다 작아져요. 맞는 파일인지 확인하세요**' : ''}`;
  };
  return menu({
    header: title,
    color: files.length ? 'warn' : 'err',
    blocks: [
      files.length ? files.map(line).join('\n') : '**쓸 수 있는 파일이 없어요.**',
      failed.length ? failed.map(f => `❌ \`${f.name}\` — ${f.error}`).join('\n') : null,
      files.length ? '-# 지금 데이터가 이 파일로 바뀌고, 원래 파일은 보관해요(되돌리기 가능). 봇이 1분쯤 꺼졌다 켜지고 하던 미니게임은 끊겨요.' : null,
    ],
    rows: [new ActionRowBuilder().addComponents(
      ...(files.length ? [new ButtonBuilder().setCustomId('admin:db:apply').setLabel('바꾸고 다시 켜기').setEmoji('🔁').setStyle(ButtonStyle.Danger)] : []),
      new ButtonBuilder().setCustomId('admin:db').setLabel(files.length ? '취소' : '돌아가기').setStyle(ButtonStyle.Secondary),
    )],
  });
}

// 모달 'admin:db:up_modal': 올린 파일을 검사해 확인 화면을 보여 준다
async function handleDbModal(interaction) {
  if (await denyUnlessOwner(interaction)) return;
  await interaction.deferUpdate();
  const files = [], failed = [];
  for (const attachment of interaction.fields.getUploadedFiles('files', true).values()) {
    const file = await takeUpload(attachment);
    if (!file.error && files.some(f => f.name === file.name)) file.error = '같은 파일을 두 번 올렸어요(먼저 올린 것을 써요)';
    (file.error ? failed : files).push(file);
  }
  pending = files.length ? files : null;
  await interaction.editReply(buildUploadPanel({ files, failed }));
}

async function applyUpload(interaction) {
  const files = pending;
  pending = null;
  if (!files?.length) { await interaction.update(buildDbPanel({ note: '⚠️ **확인하던 파일이 없어요.** 다시 올려 주세요.' })); return; }
  swap.schedule({ files, by: interaction.user.id });
  logAction(interaction, '관리', `DB 파일 갈아끼우기 — ${files.map(f => f.name).join(', ')}`);
  if (!swap.supervised()) { await interaction.update(buildDbPanel({ note: '⏳ **파일을 준비해 뒀어요.** 이 서버에서는 봇이 저절로 다시 켜지지 않으니 직접 다시 켜 주세요.' })); return; }
  try {
    await interaction.update(notice('🔁 **파일을 바꾸려고 봇을 다시 켜는 중이에요.**\n-# 1분쯤 뒤 `/관리` → DB 관리에서 결과를 확인하세요. 새 파일로 켜지지 않으면 원래 파일로 되돌려요.'));
  } finally {
    swap.restartSoon();
  }
}

module.exports = { buildDbPanel, buildUploadPanel, handleDbButton, handleDbSelect, handleDbModal };
