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
      part.split('\n').forEach((line, idx, arr) => {
        if (line === '' && (idx === 0 || idx === arr.length - 1)) return;
        let m;
        if ((m = line.match(/^# (.*)$/))) out += `<h1>${inline(m[1])}</h1>`;
        else if ((m = line.match(/^## (.*)$/))) out += `<h2>${inline(m[1])}</h2>`;
        else if ((m = line.match(/^### (.*)$/))) out += `<h3>${inline(m[1])}</h3>`;
        else if ((m = line.match(/^-# (.*)$/))) out += `<div class="sub">${inline(m[1])}</div>`;
        else if ((m = line.match(/^> (.*)$/))) out += `<blockquote>${inline(m[1])}</blockquote>`;
        else out += `<div>${inline(line) || '&nbsp;'}</div>`;
      });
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
      case 2: return `<span class="btn s${c.style || 2}"${c.disabled ? ' disabled' : ''}>${emojiHtml(c.emoji)}${c.label ? inline(c.label) : ''}${c.style === 5 ? ' ↗' : ''}</span>`;
      case 3: case 5: case 6: case 7: case 8: return `<div class="select"><span>${esc(c.placeholder || '선택하세요')}</span><span>⌄</span></div>`;
      default: return '';
    }
  }

  const now = new Date();
  const timeLabel = `오늘 ${now.getHours() < 12 ? '오전' : '오후'} ${((now.getHours() + 11) % 12) + 1}:${String(now.getMinutes()).padStart(2, '0')}`;

  document.querySelectorAll('figure.dc[data-shot]').forEach(fig => {
    const shot = SHOTS[fig.dataset.shot];
    const channel = fig.dataset.channel || '채널';
    const cmd = fig.dataset.cmd;
    const body = shot
      ? shot.components.map(c => comp(c, shot.files)).join('')
      : `<div class="missing">화면을 불러오지 못했어요: ${esc(fig.dataset.shot)}</div>`;
    fig.innerHTML = `
      <div class="dc-win">
        <div class="dc-bar">${channel === 'DM' ? '<span class="hash">@</span>ARCADE BOT' : `<span class="hash">#</span>${esc(channel)}`}<span class="dots"><i></i><i></i><i></i></span></div>
        <div class="dc-body">
          ${cmd ? `<div class="dc-reply"><span class="u-av"></span><b>민호</b> 님이 <span class="cmd">${esc(cmd)}</span> 사용</div>` : ''}
          <div class="dc-msg">
            <div class="dc-av"><img src="favicon-white.svg" alt=""></div>
            <div class="dc-main">
              <div class="dc-who"><b>ARCADE BOT</b><span class="tag">앱</span><time>${timeLabel}</time></div>
              ${body}
              ${shot && shot.ephemeral ? '<div class="dc-eph">👁 본인만 볼 수 있어요 · <u>메시지 닫기</u></div>' : ''}
            </div>
          </div>
        </div>
      </div>
      ${fig.dataset.caption ? `<figcaption>${esc(fig.dataset.caption)}</figcaption>` : ''}`;
  });

  // 큰 그림(갤러리)은 눌러서 크게 보기
  const lb = document.getElementById('lightbox');
  document.addEventListener('click', e => {
    const img = e.target.closest('.gallery img');
    if (img) { lb.querySelector('img').src = img.src; lb.hidden = false; return; }
    if (e.target.closest('#lightbox')) lb.hidden = true;
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') lb.hidden = true; });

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
