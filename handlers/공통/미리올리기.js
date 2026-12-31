// 미리올리기.js — 버튼을 누르면 바로 나와야 하는 움직이는 그림을, 누르기 전에 그려서 보관 채널(config 의 GIF_STASH_CHANNEL_ID)에 올려 둔다.
// 그리는 데 1~3초, 올리는 데 1~3초, 디스코드가 앱용으로 바꾸는 데 1초쯤 걸리는데, 미리 올려 두면 카드에는 주소만 넣으면 되어 0.5초 안에 끝난다.
//
// 쓰는 법: const clip = prepare(client, () => paint('slotSpin', view), 'slot.gif');
//          const gif = await clip.take();             // 올려 둔 것 { url, length }. 못 올렸으면 그림 자체(Buffer). 못 그렸으면 오류
//          const { src, files } = media(gif, 'slot.gif'); // 카드에 넣을 주소와 함께 보낼 파일. 그 자리에서 그린 Buffer 도 그대로 넣을 수 있다
//          clip.drop();                               // 쓰지 않게 됐거나 다른 그림으로 바꾼 뒤: 보관 글을 지운다. 보여 주는 동안 지우면 그림이 깨진다
const { AttachmentBuilder, MessageFlags } = require('discord.js');
const { GIF_STASH_CHANNEL_ID } = require('../../config');

const NOTE = '-# 🎞️ 곧 보여 줄 움직이는 그림을 미리 올려 뒀어요. 저절로 지워져요.'; // 이 글로 봇이 다시 켜졌을 때 남은 것을 알아본다
const UPLOAD_WAIT_MS = 5000;        // 올리는 중에 쓰게 되면 이만큼까지만 기다리고 파일로 바로 보낸다
const KEEP_MS = 15 * 60 * 1000;     // 지우라는 말이 없어도 이만큼 지나면 지운다
const APP_WIDTH = 550;              // 앱이 받아 가는 그림의 폭. 한 번 받아 두면 디스코드가 바꿔 둔 것을 다시 쓴다

const wait = ms => new Promise(done => { setTimeout(done, ms).unref(); });
const failed = err => { console.error('움직이는 그림을 미리 올리지 못해 쓸 때 파일로 보냅니다:', err?.message ?? err); return null; };

async function upload(client, buf, name) {
  const channel = GIF_STASH_CHANNEL_ID && await client?.channels?.fetch(GIF_STASH_CHANNEL_ID);
  if (!channel?.send) return null;
  const post = await channel.send({ content: NOTE, files: [new AttachmentBuilder(buf, { name })], flags: MessageFlags.SuppressNotifications }), file = post.attachments?.first();
  return file?.url ? { post, file } : (post.delete?.().catch(() => {}), null);
}
// 디스코드가 앱용 그림(webp)으로 바꿔 두게 한 번 받는다. 기다리지 않고, 안 돼도 그만이다
function warm({ proxyURL, width, height }) {
  if (!proxyURL || !width) return;
  const url = new URL(proxyURL);
  for (const [k, v] of Object.entries({ format: 'webp', animated: 'true', width: APP_WIDTH, height: Math.round(APP_WIDTH * height / width) })) url.searchParams.set(k, v);
  fetch(url).then(res => res.arrayBuffer()).catch(() => {});
}

/** @param {() => Promise<Buffer | null>} make 그림을 그리는 함수. 부르는 즉시 시작한다 */
function prepare(client, make, name) {
  let dropped = false, post = null, timer = null;
  const erase = () => { clearTimeout(timer); const old = post; post = null; old?.delete().catch(() => {}); };
  const drawn = (async () => make())();
  const stored = drawn.catch(() => null).then(async buf => { // 못 그린 까닭은 take() 를 부른 쪽이 받는다
    if (!buf || dropped) return null;
    const up = await upload(client, buf, name);
    if (!up) return null;
    post = up.post;
    if (dropped) { erase(); return null; }
    timer = setTimeout(erase, KEEP_MS).unref();
    warm(up.file);
    return { url: up.file.url, length: buf.length };
  }).catch(failed);
  return {
    drawn: drawn.then(() => {}, () => {}), // 다 그렸을 때(못 그렸어도) 끝난다
    async take() {
      const buf = await drawn;
      return buf && ((await Promise.race([stored, wait(UPLOAD_WAIT_MS)])) || buf);
    },
    drop() { dropped = true; erase(); },
  };
}

const media = (gif, name) => (gif.url ? { src: gif.url, files: [] } : { src: `attachment://${name}`, files: [new AttachmentBuilder(gif, { name })] });

// 봇이 꺼지면서 지우지 못한 보관 글을 치운다(켜질 때 한 번)
async function sweep(client) {
  if (!GIF_STASH_CHANNEL_ID) return;
  const channel = await client.channels.fetch(GIF_STASH_CHANNEL_ID).catch(() => null), recent = await channel?.messages?.fetch({ limit: 100 }).catch(() => null);
  for (const m of recent?.values() ?? []) if (m.author?.id === client.user.id && m.content === NOTE) await m.delete().catch(() => {});
}

module.exports = { prepare, media, sweep, NOTE };
