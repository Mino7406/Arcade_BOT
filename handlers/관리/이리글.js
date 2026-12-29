// 이리글.js — HTML 조각을 줄 단위 글로 바꾼다(공식 홈페이지 글과 갤러리 글 읽기가 함께 쓴다).

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const codePoint = n => { try { return String.fromCodePoint(n); } catch { return ''; } };
const decode = s => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => (
  dec ? codePoint(Number(dec)) : hex ? codePoint(parseInt(hex, 16)) : ENTITIES[name.toLowerCase()] ?? all));

// HTML 조각 → 줄 단위 글(줄바꿈 태그만 살리고 빈 줄은 뺀다)
function htmlToText(html) {
  return decode(html
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<br\s*\/?>|<\/?(?:p|div|li|ul|ol|tr|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[\u200b\ufeff]/g, '')
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

module.exports = { htmlToText, decode };
