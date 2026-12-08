// app.js — <figure class="dc" data-shot="그룹|제목"> 자리에 봇이 실제로 만든 메시지(shots.js)를 디스코드 모양으로 그린다.
// 그리는 규칙은 tests/카드화면.html 과 같다(컴포넌트 v2: 컨테이너·섹션·텍스트·썸네일·갤러리·구분선·버튼·선택 메뉴).
(function () {
  const SHOTS = window.SHOTS || {};
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const emojiSrc = (name, id) => (window.LOCAL_EMOJI || {})[name] || `https://cdn.discordapp.com/emojis/${id}.png?size=48`;

  function inline(s) {
    s = esc(s);
    s = s.replace(/&lt;a?:(\w+):(\d+)&gt;/g, (_, n, id) => `<img class="emoji" src="${emojiSrc(n, id)}" alt=":${n}:" loading="lazy">`);
    s = s.replace(/&lt;@&amp;(\d+)&gt;/g, '<span class="mention">@역할</span>');
    s = s.replace(/&lt;@!?(\d+)&gt;/g, (_, id) => `<span class="mention">@${esc((window.MENTION_NAMES || {})[id] || '멤버')}</span>`);
    s = s.replace(/&lt;#(\d+)&gt;/g, '<span class="mention">#채널</span>');
    s = s.replace(/&lt;t:(\d+):([a-zA-Z])&gt;/g, (_, t, f) => f === 'R' ? '곧' : new Date(Number(t) * 1000).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/__([^_]+)__/g, '<u>$1</u>');
    s = s.replace(/\*([^*\n]+)\*/g, '<i>$1</i>');
    return s;
  }

  function markdown(src) {
    let out = '';
    src.split(/```/).forEach((part, i) => {
      if (i % 2 === 1) { out += '<pre>' + esc(part.replace(/^\w*\n/, '').replace(/\n$/, '')) + '</pre>'; return; }
      // 디스코드처럼: '>>> ' 뒤로는 끝까지 인용, '> ' 는 그 줄만 인용. 인용 안에서도 제목·작은 글씨·목록을 그린다.
      let quoteAll = false, quote = '';
      const flush = () => { if (quote) { out += `<blockquote>${quote}</blockquote>`; quote = ''; } };
      const block = s => {
        let m;
        if ((m = s.match(/^# (.*)$/))) return `<h1>${inline(m[1])}</h1>`;
        if ((m = s.match(/^## (.*)$/))) return `<h2>${inline(m[1])}</h2>`;
        if ((m = s.match(/^### (.*)$/))) return `<h3>${inline(m[1])}</h3>`;
        if ((m = s.match(/^-# (.*)$/))) return `<div class="sub">${inline(m[1])}</div>`;
        if ((m = s.match(/^\s*[-*] (.*)$/))) return `<div class="li">${inline(m[1])}</div>`;
        return `<div>${inline(s) || '&nbsp;'}</div>`;
      };
      part.split('\n').forEach((line, idx, arr) => {
        if (line === '' && (idx === 0 || idx === arr.length - 1) && !quote) return;
        let m;
        if (!quoteAll && (m = line.match(/^>>> ?(.*)$/))) { quoteAll = true; line = m[1]; }
        if (quoteAll) { quote += block(line); return; }
        if ((m = line.match(/^> ?(.*)$/))) { quote += block(m[1]); return; }
        flush();
        out += block(line);
      });
      flush();
    });
    return `<div class="text">${out}</div>`;
  }

  const emojiHtml = e => !e ? '' : e.id ? `<img class="emoji" src="${emojiSrc(e.name, e.id)}" alt="">` : esc(e.name || '');
  const fileUrl = (url, files) => url.startsWith('attachment://') ? ((files || {})[url.slice(13)] || '') : url;

  function comp(c, files) {
    switch (c.type) {
      case 17: {
        const color = c.accent_color != null ? '#' + c.accent_color.toString(16).padStart(6, '0') : '#4e5058';
        return `<div class="container" style="--accent:${color}">${(c.components || []).map(x => comp(x, files)).join('')}</div>`;
      }
      case 9: return `<div class="section"><div class="body">${(c.components || []).map(x => comp(x, files)).join('')}</div>${c.accessory ? comp(c.accessory, files) : ''}</div>`;
      case 10: return markdown(c.content || '');
      case 11: {
        let url = fileUrl(c.media.url, files);
        const em = /\/emojis\/(\d+)\./.exec(url);
        if (em && (window.LOCAL_THUMB || {})[em[1]]) url = window.LOCAL_THUMB[em[1]];
        if (/\/embed\/avatars\//.test(url)) url = 'favicon.svg'; // 예시 데이터의 기본 프로필(서버 아이콘 자리)은 봇 아이콘으로
        return url ? `<img class="thumb" src="${url}" alt="" loading="lazy">` : '<div class="thumb"></div>';
      }
      case 12: return `<div class="gallery">${(c.items || []).map(it => {
        const url = fileUrl(it.media.url, files);
        return url ? `<img src="${url}" alt="" loading="lazy">` : '<div class="missing">이미지</div>';
      }).join('')}</div>`;
      case 14: return `<hr class="sep${c.divider === false ? ' nodiv' : ''}">`;
      case 1: return `<div class="row">${(c.components || []).map(x => comp(x, files)).join('')}</div>`;
      case 2: {
        const k = btnKey(c);
        return `<span class="btn s${c.style || 2}" data-k="${esc(k)}"${c.disabled ? ' disabled' : ''}>${emojiHtml(c.emoji)}${c.label ? inline(c.label) : ''}${c.style === 5 ? ' ↗' : ''}</span>`;
      }
      case 3: case 5: case 6: case 7: case 8: return `<div class="select" data-k="@select"><span>${esc(c.placeholder || '선택하세요')}</span><span>⌄</span></div>`;
      default: return '';
    }
  }

  // ── 버튼 → 다음 화면 (flows.js) ─────────────────────────────
  const FLOWS = window.FLOWS || { links: {}, modals: {} };
  const norm = s => String(s || '').replace(/[\s️]/g, '');
  const LINKS = Object.fromEntries(Object.entries(FLOWS.links).map(([shot, m]) => [shot, Object.fromEntries(Object.entries(m).map(([k, v]) => [norm(k), v]))]));
  function btnKey(c) { return norm(((c.emoji && !c.emoji.id && c.emoji.name) || '') + (c.label || '')); }
  const findLink = (links, k) => links[k] || Object.entries(links).find(([key]) => key.endsWith('*') && k.startsWith(key.slice(0, -1)))?.[1];
  const pick = x => (x && typeof x === 'object' && x.any) ? x.any[Math.floor(Math.random() * x.any.length)] : x;

  const now = new Date();
  const timeLabel = `오늘 ${now.getHours() < 12 ? '오전' : '오후'} ${((now.getHours() + 11) % 12) + 1}:${String(now.getMinutes()).padStart(2, '0')}`;
  let uid = 0;

  function messageHtml(m) {
    const shot = SHOTS[m.key];
    const links = LINKS[m.key] || {};
    let body = shot ? shot.components.map(c => comp(c, shot.files)).join('') : `<div class="missing">화면을 불러오지 못했어요: ${esc(m.key)}</div>`;
    // 연결된 버튼에 표시
    body = body.replace(/data-k="([^"]*)"/g, (all, k) => findLink(links, k.replace(/&amp;/g, '&').replace(/&quot;/g, '"')) ? `${all} data-live="1"` : all);
    return `
      ${m.channel ? `<div class="dc-jump">📍 <b>#${esc(m.channel)}</b> 채널에 올라왔어요</div>` : ''}
      ${m.cmd ? `<div class="dc-reply"><span class="u-av"></span><b>민호</b> 님이 <span class="cmd">${esc(m.cmd)}</span> 사용</div>` : ''}
      <div class="dc-msg">
        <div class="dc-av"><img src="favicon-white.svg" alt=""></div>
        <div class="dc-main">
          <div class="dc-who"><b>ARCADE BOT</b><span class="tag">앱</span><time>${timeLabel}</time></div>
          ${body}
          ${shot && shot.ephemeral ? '<div class="dc-eph">👁 본인만 볼 수 있어요 · <u>메시지 닫기</u></div>' : ''}
        </div>
      </div>`;
  }

  function setupFigure(fig) {
    const channel = fig.dataset.channel || '채널';
    const cmd = fig.dataset.cmd;
    const initial = () => [{ id: ++uid, key: fig.dataset.shot, cmd }];
    let msgs = initial();
    let timers = [];
    let touched = false;

    fig.innerHTML = `
      <div class="dc-win">
        <div class="dc-bar">${channel === 'DM' ? '<span class="hash">@</span>ARCADE BOT' : `<span class="hash">#</span>${esc(channel)}`}
          <button class="dc-reset" type="button" hidden>↺ 처음부터</button><span class="dots"><i></i><i></i><i></i></span></div>
        <div class="dc-body"></div>
        <div class="dc-compose">${cmd
          ? `<span class="slash">${esc(cmd)}</span><span class="hint">눌러서 명령 다시 실행</span><button class="dc-send" type="button" aria-label="명령 실행">↵</button>`
          : `<span class="ph">#${esc(channel === 'DM' ? 'ARCADE BOT' : channel)}에 메시지 보내기</span>`}</div>
        <div class="dc-toast" hidden></div>
      </div>
      ${fig.dataset.caption ? `<figcaption>${esc(fig.dataset.caption)}</figcaption>` : ''}`;
    const win = fig.querySelector('.dc-win');
    const bodyEl = fig.querySelector('.dc-body');
    const resetBtn = fig.querySelector('.dc-reset');
    const toastEl = fig.querySelector('.dc-toast');
    if (Object.keys(LINKS).some(k => k === fig.dataset.shot)) win.classList.add('live');

    function render(scrollId) {
      bodyEl.innerHTML = msgs.map(m => `<div class="dc-item" data-id="${m.id}">${messageHtml(m)}</div>`).join('');
      resetBtn.hidden = !touched;
      if (scrollId) {
        const el = bodyEl.querySelector(`[data-id="${scrollId}"]`);
        if (el) { el.classList.add('pop'); bodyEl.scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' }); }
      }
    }
    let toastTimer;
    function toast(text) {
      toastEl.textContent = text; toastEl.hidden = false;
      toastEl.classList.remove('show'); void toastEl.offsetWidth; toastEl.classList.add('show');
      clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
    }
    function apply(a, m) {
      if (!a) return;
      if (a.modal) { openModal(a.modal, () => run(a.then, m)); return; }
      if (a.toast) toast(a.toast);
      if (a.update) { m.key = pick(a.update); const el = bodyEl.querySelector(`[data-id="${m.id}"]`); render(); const again = bodyEl.querySelector(`[data-id="${m.id}"]`); again && again.classList.add('flash'); void el; }
      if (a.edit) { const t = msgs.find(x => x.key.startsWith(a.edit)); if (t) { t.key = pick(a.to); render(); const el = bodyEl.querySelector(`[data-id="${t.id}"]`); el && el.classList.add('flash'); } }
      if (a.reply || a.post) {
        const nm = { id: ++uid, key: pick(a.reply || a.post), channel: a.post && a.channel };
        const i = msgs.indexOf(m);
        if (a.reply && i >= 0) msgs.splice(i + 1, 0, nm); else msgs.push(nm);
        render(nm.id);
      }
    }
    function run(action, m) {
      const list = Array.isArray(action) ? action : [action];
      let t = 0;
      list.forEach(a => {
        t += (a && a.after) || 0;
        if (t) timers.push(setTimeout(() => apply(a, m), t)); else apply(a, m);
      });
    }
    function reset() {
      timers.forEach(clearTimeout); timers = [];
      msgs = initial(); touched = false; render(); bodyEl.scrollTop = 0;
    }

    fig.addEventListener('click', e => {
      if (e.target.closest('.dc-reset')) { reset(); return; }
      if (e.target.closest('.dc-send')) { reset(); const el = bodyEl.firstElementChild; el && el.classList.add('pop'); return; }
      const b = e.target.closest('[data-k]');
      if (!b || !bodyEl.contains(b)) return;
      if (b.hasAttribute('disabled')) { toast('지금은 누를 수 없는 버튼이에요'); return; }
      const item = b.closest('.dc-item');
      const m = msgs.find(x => String(x.id) === item.dataset.id);
      const action = findLink(LINKS[m.key] || {}, b.dataset.k);
      if (!action) { toast('설명서에서는 이 버튼까지는 따라가지 않아요'); return; }
      touched = true; win.classList.add('used');
      run(action, m);
      resetBtn.hidden = false;
    });
    render();
  }

  // ── 입력창(모달) ──
  const modalEl = document.getElementById('modal');
  let modalDone = null;
  function openModal(id, done) {
    const md = (FLOWS.modals || {})[id];
    if (!md) { done(); return; }
    modalDone = done;
    modalEl.querySelector('.md-title').textContent = md.title;
    modalEl.querySelector('.md-fields').innerHTML = md.fields.map(f => `
      <label class="md-field"><span>${esc(f.label)}${f.required ? ' <i>*</i>' : ''}</span>
        ${f.long ? `<textarea rows="3" placeholder="${esc(f.placeholder || '')}">${esc(f.value || '')}</textarea>` : `<input type="text" placeholder="${esc(f.placeholder || '')}" value="${esc(f.value || '')}">`}
      </label>`).join('');
    modalEl.hidden = false;
    modalEl.querySelector('.md-submit').focus();
  }
  function closeModal(submit) {
    modalEl.hidden = true;
    const d = modalDone; modalDone = null;
    if (submit && d) d();
  }
  modalEl.addEventListener('click', e => {
    if (e.target.closest('.md-submit')) closeModal(true);
    else if (e.target.closest('.md-cancel') || e.target === modalEl) closeModal(false);
  });

  document.querySelectorAll('figure.dc[data-shot]').forEach(setupFigure);

  // 큰 그림(갤러리)은 눌러서 크게 보기
  const lb = document.getElementById('lightbox');
  document.addEventListener('click', e => {
    const img = e.target.closest('.gallery img');
    if (img) { lb.querySelector('img').src = img.src; lb.hidden = false; return; }
    if (e.target.closest('#lightbox')) lb.hidden = true;
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { lb.hidden = true; if (!modalEl.hidden) closeModal(false); } });

  // 목차: 지금 보는 섹션 표시 + 좁은 화면에서 열고 닫기
  const toc = document.getElementById('toc');
  const toggle = document.querySelector('.toc-toggle');
  toggle.addEventListener('click', () => { const open = toc.classList.toggle('open'); toggle.setAttribute('aria-expanded', open); });
  toc.addEventListener('click', e => { if (e.target.closest('a')) { toc.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); } });
  const links = new Map([...toc.querySelectorAll('a')].map(a => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      links.forEach(a => a.classList.remove('on'));
      links.get(en.target.id)?.classList.add('on');
    });
  }, { rootMargin: '-30% 0px -60% 0px' });
  document.querySelectorAll('.sec').forEach(s => io.observe(s));
})();

// ── 레이드 몬스터 도감 ──────────────────────────────────────
(function () {
  const list = window.MONSTERS || [];
  const box = document.getElementById('monsters');
  if (!box) return;
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  document.getElementById('monsterCount').textContent = list.length ? `${list.length}종` : '';

  // 봇이 쓰는 픽셀 그림(rows: 글자 하나 = 칸 하나, '.' = 빈칸, 글자 색 = palette)을 캔버스에 그린다
  // 분노: 봇 전투 화면처럼 몸 둘레 붉은 기운 + 피어오르는 불씨 + 머리 위 분노 마크를 더하고,
  // 알바트리온은 눈이 붉게, 블랙월 AI는 화면이 깨지듯 가로 띠가 어긋난다.
  function draw(canvas, m, rage) {
    const sprite = m.sprite, rows = sprite.rows || [];
    const h = rows.length, w = Math.max(...rows.map(r => r.length));
    const cell = Math.max(2, Math.floor(Math.min(150 / w, 124 / h)));
    const pad = Math.max(3, Math.round(12 / cell)); // 기운·불씨가 들어갈 여백(분노 전후 크기가 같게 항상 둔다)
    const W = (w + pad * 2) * cell, H = (h + pad * 2) * cell;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const pal = Object.assign({}, sprite.palette, rage ? sprite.rage : null);
    if (rage && m.id === 'alatreon') pal.e = '#ff2a2a';
    const filled = (x, y) => { const ch = (rows[y] || '')[x]; return ch && ch !== '.' && ch !== ' ' && pal[ch]; };
    const ox = pad * cell, oy = pad * cell;
    if (rage) {
      // 바닥 불빛
      ctx.globalAlpha = 0.3; ctx.fillStyle = '#ff3b2f';
      ctx.fillRect(ox - cell, oy + h * cell - cell, (w + 2) * cell, cell * 1.5);
      ctx.globalAlpha = 1;
      // 붉은 기운: 실루엣을 2칸(검붉은색) → 1칸(붉은색) 넓혀 뒤에 찍는다
      for (const [r, color] of [[2, '#7a1410'], [1, '#ff3b2f']]) {
        ctx.fillStyle = color;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          if (!filled(x, y)) continue;
          ctx.fillRect(ox + (x - r) * cell, oy + (y - r) * cell, cell * (r * 2 + 1), cell * (r * 2 + 1));
        }
      }
    }
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if (!filled(x, y)) return;
      ctx.fillStyle = pal[ch]; ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
    }));
    if (!rage) return;
    // 피어오르는 불씨(위치 고정)
    for (const [fx, fy, s] of [[0.06, 0.55, 1.4], [0.1, 0.25, 1], [0.04, 0.8, 0.9], [0.92, 0.6, 1.4], [0.95, 0.3, 1], [0.88, 0.12, 0.9], [0.2, 0.06, 0.9], [0.78, 0.04, 1]]) {
      const sz = Math.max(3, cell * s);
      ctx.fillStyle = '#ff7a3d'; ctx.fillRect(fx * W - sz / 2, fy * H - sz / 2, sz, sz);
      ctx.fillStyle = '#ffb36b'; ctx.fillRect(fx * W - sz / 4, fy * H - sz * 1.6, sz / 2, sz / 2);
    }
    // 분노 마크: 머리 오른쪽 위에 네 갈래 핏줄
    const mx = ox + w * cell - 4, my = oy + 2, L = Math.max(10, cell * 3), t = Math.max(3, cell * 0.9);
    ctx.fillStyle = '#ff2a1f';
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.fillRect(mx + sx * L * 0.3 - t / 2, my + Math.min(sy * L, sy * L * 0.35), t, L * 0.65);
      ctx.fillRect(mx + Math.min(sx * L, sx * L * 0.35), my + sy * L * 0.3 - t / 2, L * 0.65, t);
    }
    if (m.id === 'void') {
      // 깨진 화면: 가로 띠 몇 개를 옆으로 밀고, 붉은 채널을 따로 어긋나게
      const img = ctx.getImageData(0, 0, W, H);
      const red = ctx.createImageData(W, H);
      for (let i = 0; i < img.data.length; i += 4) { red.data[i] = img.data[i]; red.data[i + 3] = img.data[i + 3] * 0.55; }
      const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
      tmp.getContext('2d').putImageData(red, 0, 0);
      ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(tmp, cell * 1.5, 0); ctx.globalCompositeOperation = 'source-over';
      for (const [fy, fh, dx] of [[0.18, 0.06, 6], [0.42, 0.05, -8], [0.61, 0.08, 10], [0.83, 0.04, -5]]) {
        const y = Math.round(fy * H), bh = Math.max(2, Math.round(fh * H));
        const band = ctx.getImageData(0, y, W, bh);
        ctx.clearRect(0, y, W, bh); ctx.putImageData(band, dx * cell / 3, y);
      }
    }
  }

  box.innerHTML = list.map((m, i) => `
    <article class="monster${m.hard ? ' hard' : ''}">
      <div class="m-art"><canvas data-i="${i}"></canvas>
        ${m.sprite && m.sprite.rage ? `<button type="button" class="m-rage" data-i="${i}" aria-pressed="false">😡 분노</button>` : ''}</div>
      <div class="m-body">
        <div class="m-head"><b>${esc(m.emoji)} ${esc(m.name)}</b><span class="m-tag">${m.hard ? '고난이도' : '일반'}</span></div>
        <p class="m-lore">${esc(m.lore)}</p>
        <dl class="m-stats"><div><dt>체력(4인 기준)</dt><dd>${Number(m.hp || 0).toLocaleString('ko-KR')}</dd></div><div><dt>분노하면</dt><dd>${esc(m.rageName || '-')}</dd></div></dl>
        ${m.notes.length ? `<ul class="m-notes">${m.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
        <div class="m-moves">${m.moves.map(v => `<span class="${v.smash ? 'smash' : ''}">${esc(v.name)}</span>`).join('')}</div>
      </div>
    </article>`).join('');

  box.querySelectorAll('canvas').forEach(c => { const m = list[c.dataset.i]; if (m.sprite) draw(c, m, false); });
  box.addEventListener('click', e => {
    const b = e.target.closest('.m-rage'); if (!b) return;
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on);
    const m = list[b.dataset.i];
    draw(box.querySelector(`canvas[data-i="${b.dataset.i}"]`), m, on);
  });
})();
