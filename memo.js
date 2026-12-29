/* 手書きメモ：問題を見ながら、指やペンで書く。運営管理アプリの memo.js を、経済学向けに作り直したもの。
   問題のグラフは紙の上（幅370）に敷き、その上に書ける。線は問題ごとに残し、新しく解き始めたら消す。
   線は [種類, x, y, x, y, …]　種類 p=ペン r=赤ペン h=塗る l=直線 a=矢印。位置は紙の上の座標（拡大・移動しても変わらない） */
window.MEMO = (() => {
  const KEY = 'keizai-memo', FREE = 'prh', W = { p: 2.4, r: 2.8, h: 18, l: 2.4, a: 2.4 };
  let all = {}; try { all = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { } };
  const d = document.createElement('dialog'); d.id = 'memo'; d.setAttribute('aria-label', '手書きメモ');
  const T = [['p', 'ペン'], ['r', '赤ペン'], ['h', '塗る'], ['l', '直線'], ['a', '矢印'], ['e', '消しゴム']];
  d.innerHTML = `<div class="mbar"><button type="button" id="mclose">← 問題に戻る</button><span class="num" id="mclock"></span><button type="button" id="mhide" aria-expanded="true">問題を隠す</button></div><div id="mq" tabindex="0" autofocus></div>
<div id="mpaper"><div id="mfig" class="fig"></div><canvas id="mc" aria-label="書き込む場所"></canvas></div>
<div class="mtools">${T.map(([k, t]) => `<button type="button" data-tool="${k}">${k === 'e' ? '' : `<i class="m-${k}" aria-hidden="true"></i>`}${t}</button>`).join('')}<button type="button" id="mundo">1つ戻す</button><button type="button" id="mclear">全部消す</button></div>`;
  document.body.append(d);
  const $ = i => d.querySelector('#' + i), c = $('mc'), g = c.getContext('2d');
  let id, list = [], past = [], tool = 'p', now = null, v = { x: 0, y: 0, k: 1 }, pts = new Map(), pinch = null, pen = false, wiped = false, pushed = false, after = null, col = {};
  const line = s => {
    g.strokeStyle = col[s[0]]; g.lineWidth = W[s[0]]; g.globalAlpha = s[0] === 'h' ? .35 : 1; g.beginPath(); g.moveTo(s[1], s[2]);
    if (s.length < 5) g.lineTo(s[1] + .1, s[2]); for (let i = 3; i < s.length; i += 2) g.lineTo(s[i], s[i + 1]);
    if (s[0] === 'a') { const [, x, y, X, Y] = s, r = Math.atan2(Y - y, X - x); for (const w of [-.5, .5]) { g.moveTo(X, Y); g.lineTo(X - 12 * Math.cos(r + w), Y - 12 * Math.sin(r + w)); } }
    g.stroke();
  };
  const draw = () => {
    const p = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, st = getComputedStyle(d);
    for (const k of 'prhla') col[k] = getComputedStyle(d.querySelector('.m-' + k)).color;
    if (c.width !== Math.round(w * p) || c.height !== Math.round(h * p)) { c.width = Math.round(w * p); c.height = Math.round(h * p); }
    $('mfig').style.transform = `translate(${v.x}px,${v.y}px) scale(${v.k})`;
    g.setTransform(p, 0, 0, p, 0, 0); g.clearRect(0, 0, w, h); g.strokeStyle = g.fillStyle = st.color; g.globalAlpha = .08; g.lineWidth = 1; g.beginPath();
    const s = 24 * v.k; for (let x = ((v.x % s) + s) % s; x < w; x += s) { g.moveTo(x, 0); g.lineTo(x, h); } for (let y = ((v.y % s) + s) % s; y < h; y += s) { g.moveTo(0, y); g.lineTo(w, y); } g.stroke();
    if (!list.length && !now) { const f = $('mfig').innerHTML, y = f ? h - 34 : h / 2 - 12; g.globalAlpha = .7; g.textAlign = 'center'; g.font = `500 14px ${st.fontFamily}`; g.fillText(f ? '図の上にも、指で書けます' : 'ここに指で書けます', w / 2, y); g.fillText('2本指で動かす・拡大する', w / 2, y + 22); }
    g.setTransform(p * v.k, 0, 0, p * v.k, p * v.x, p * v.y); g.lineCap = g.lineJoin = 'round';
    const a = now ? [...list, now] : list; a.filter(s => s[0] === 'h').forEach(line); a.filter(s => s[0] !== 'h').forEach(line);
    $('mundo').disabled = !past.length; $('mclear').disabled = !list.length;
  };
  const store = () => { list.length ? all[id] = list : delete all[id]; keep(); draw(); };
  const push = () => { past.push(list); if (past.length > 60) past.shift(); };
  const at = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const paper = ([x, y]) => [Math.round((x - v.x) / v.k * 10) / 10, Math.round((y - v.y) / v.k * 10) / 10];
  /* 点から線までの近さで、消す線を決める */
  const near = (s, x, y) => {
    const R = 12 / v.k + W[s[0]] / 2;
    for (let i = 1; i < s.length; i += 2) {
      const a = s[i], b = s[i + 1], A = s[i + 2] ?? a, B = s[i + 3] ?? b, l = (A - a) ** 2 + (B - b) ** 2, t = l ? Math.max(0, Math.min(1, ((x - a) * (A - a) + (y - b) * (B - b)) / l)) : 0;
      if (Math.hypot(a + t * (A - a) - x, b + t * (B - b) - y) < R) return true;
    } return false;
  };
  const wipe = ([x, y]) => { const n = list.filter(s => !near(s, x, y)); if (n.length !== list.length) { if (!wiped) { push(); wiped = true; } list = n; draw(); } };
  const two = () => { const [a, b] = [...pts.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
  c.onpointerdown = e => {
    e.preventDefault(); if (e.button) return; if (e.pointerType === 'pen') pen = true;
    try { c.setPointerCapture(e.pointerId); } catch (x) { }
    pts.set(e.pointerId, at(e));
    if (pts.size === 2) { now = null; pinch = { ...two(), v: { ...v } }; return draw(); }        /* 2本指は移動と拡大 */
    if (pts.size > 2 || pinch || (pen && e.pointerType === 'touch')) return;                       /* ペンを使う人の手のひらは無視 */
    const q = paper(at(e)); wiped = false;
    if (tool === 'e') wipe(q); else { now = FREE.includes(tool) ? [tool, ...q] : [tool, ...q, ...q]; draw(); }
  };
  c.onpointermove = e => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, at(e));
    if (pinch) { if (pts.size < 2) return; const t = two(), k = Math.max(.4, Math.min(3, pinch.v.k * t.d / pinch.d)), r = k / pinch.v.k; v = { k, x: t.x - (pinch.x - pinch.v.x) * r, y: t.y - (pinch.y - pinch.v.y) * r }; return draw(); }
    if (tool === 'e') return (!pen || e.pointerType !== 'touch') && wipe(paper(at(e)));
    if (!now) return;
    if (FREE.includes(now[0])) { const l = now.length, m = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const o of m.length ? m : [e]) { const [x, y] = paper(at(o)); if (Math.hypot(x - now[now.length - 2], y - now[now.length - 1]) > 1.5) now.push(x, y); } if (now.length === l) return; }
    else now.splice(3, 2, ...paper(at(e)));
    draw();
  };
  const up = e => {
    if (!pts.delete(e.pointerId)) return; if (pinch) { if (!pts.size) pinch = null; return; }
    if (now && e.type === 'pointerup' && (FREE.includes(now[0]) || Math.hypot(now[3] - now[1], now[4] - now[2]) >= 8)) { push(); list = [...list, now]; }
    now = null; store();
  };
  c.onpointerup = c.onpointercancel = up;
  const pickTool = k => { tool = k; d.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === k)); };
  d.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => pickTool(b.dataset.tool));
  $('mundo').onclick = () => { if (past.length) { list = past.pop(); store(); } };
  $('mclear').onclick = () => { push(); list = []; store(); };
  $('mhide').onclick = () => { const h = $('mq').hidden = !$('mq').hidden; $('mhide').textContent = h ? '問題を見る' : '問題を隠す'; $('mhide').setAttribute('aria-expanded', !h); draw(); };
  /* スマホの「戻る」で、問題の画面ごと抜けずにメモだけ閉じる */
  let skip = 0;
  const shut = back => {
    if (!d.open) return; d.close();
    if (pushed) { pushed = false; if (!back) { skip++; history.back(); } }
    if (after) after();
  };
  $('mclose').onclick = () => shut();
  d.addEventListener('cancel', e => { e.preventDefault(); shut(); });
  addEventListener('popstate', () => { if (skip) skip--; else shut(true); });
  if (window.ResizeObserver) new ResizeObserver(() => d.open && draw()).observe(c);
  return {
    open(q, html, fig, done) {
      if (d.open) return;
      id = q; list = all[q] || []; past = []; now = pinch = null; pen = false; pts.clear(); after = done;
      $('mq').innerHTML = html; $('mq').hidden = false; $('mhide').textContent = '問題を隠す'; $('mhide').setAttribute('aria-expanded', true); $('mfig').innerHTML = fig; $('mclock').textContent = ''; pickTool('p');
      d.showModal(); $('mq').scrollTop = 0; v = { x: 0, y: 0, k: 1 };
      if (fig) { v.k = Math.min(1.3, c.clientWidth / 370); v.x = Math.max(0, (c.clientWidth - 370 * v.k) / 2); v.y = 4; }
      try { history.pushState({ memo: 1 }, ''); pushed = true; } catch (e) { pushed = false; }
      draw();
    },
    has: q => !!all[q], clear: () => { all = {}; keep(); }, close: () => shut(), clock: t => { $('mclock').textContent = t; }
  };
})();
