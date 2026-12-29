{
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const dayOf = d => Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5);
const today = () => dayOf(new Date());
const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return dayOf(new Date(y, m - 1, d)); };
const fmtDate = n => { const d = new Date(n * 864e5); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const isoDate = n => new Date(n * 864e5).toISOString().slice(0, 10);
const KANA = 'アイウエオカ', AB = 'abcde';
const lesson = id => L.find(l => l.id === id), chOf = l => +l.id.split('-')[0];

/* ---------- 学習記録 ----------
   q: 問題ID → [段階0-5, 次に出す日, 正解数, 誤答数, 更新秒, 直近 1=間違い 2=あいまいな正解 3=自信ありの正解（以前の記録には無い）]
   l: 単元 → 終えた日 / days: 日 → [解いた数, 正解数] / mocks: 模試 / p: 問題集 番号 → [印, 更新秒] / rv: [日, その日に「今日の復習」で解いた数] */
const KEY = 'keizai-v1', GAP = [1, 1, 3, 7, 14, 30], W = [0, .5, .75, 1, 1, 1];
const blank = () => ({ q: {}, l: {}, days: {}, mocks: [], p: {}, goal: null, goalT: 0, rst: 0, rv: [0, 0] });
let S = blank(), sess = null;
try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); sess = JSON.parse(localStorage.getItem(KEY + '-s') || 'null'); } catch (e) { }
const sec = () => Math.floor(Date.now() / 1000);
const keepSess = () => { try { sess ? localStorage.setItem(KEY + '-s', JSON.stringify(sess)) : localStorage.removeItem(KEY + '-s'); } catch (e) { } };
let ref = null, timer = 0, sync = 'この端末に保存しています';
const saveLocal = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { sync = 'この端末に保存できませんでした。ブラウザの設定を確認してください'; } };
const save = () => { saveLocal(); if (ref) { clearTimeout(timer); timer = setTimeout(push, 2500); } };
const merge = (a, b) => {
  if ((a.rst || 0) !== (b.rst || 0)) return Object.assign(blank(), (a.rst || 0) > (b.rst || 0) ? a : b);
  const o = Object.assign(blank(), a, { q: { ...a.q }, l: { ...a.l }, days: { ...a.days }, p: { ...a.p } });
  for (const k in b.q) if (!o.q[k] || b.q[k][4] > o.q[k][4]) o.q[k] = b.q[k];
  for (const k in b.l) o.l[k] = Math.min(o.l[k] ?? 1e9, b.l[k]);
  for (const k in b.days) if (!o.days[k] || b.days[k][0] > o.days[k][0]) o.days[k] = b.days[k];
  for (const k in b.p) if (!o.p[k] || b.p[k][1] > o.p[k][1]) o.p[k] = b.p[k];
  o.mocks = [...a.mocks, ...b.mocks.filter(m => !a.mocks.some(x => x.t === m.t))].sort((x, y) => x.t - y.t);
  const ra = a.rv || [0, 0], rb = b.rv || [0, 0]; o.rv = rb[0] > ra[0] || rb[0] === ra[0] && rb[1] > ra[1] ? rb : ra;
  if ((b.goalT || 0) > (a.goalT || 0)) { o.goal = b.goal; o.goalT = b.goalT; }
  return o;
};
async function pull() { const s = await ref.get(); if (s.exists) { S = merge(S, JSON.parse(s.data().json)); saveLocal(); } return s; }
let busy = false;
async function push() {
  if (!ref || busy) return; busy = true;
  try { await pull(); await ref.set({ json: JSON.stringify(S), t: sec() }); sync = 'アカウントに保存済み。同じアカウントなら、別の端末でも続きから使えます'; }
  catch (e) { sync = 'この端末には保存済み。アカウントへの保存は、次に解いたときにもう一度試します'; }
  busy = false; const el = $('#sync'); if (el) el.textContent = sync;
}
async function connect() {
  if (!window.claude?.use) return;
  try {
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); if (!db || !user) return;
    const id = await user.id(); if (!id) return;
    const d = db.collection('data/users/' + id).doc('progress'); ref = d;
    await push(); if (['home', 'learn', 'log'].includes(view())) route();
  } catch (e) { }
}

/* ---------- 問題を作る ---------- */
const items = l => [...(l.tf || []).map((_, i) => l.id + 't' + i), ...(l.mc || []).map((_, i) => l.id + 'm' + i), ...(l.ch || []).map((_, i) => l.id + 'c' + i)];
/* 問題集1〜137の類題。IDは P番号 */
const nums = l => (l.q || '').split('、').filter(Boolean).flatMap(s => { const [a, b = a] = s.split('〜').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
const NB = Array.from({ length: 137 }, (_, i) => i + 1), LOF = {};
L.forEach(l => nums(l).forEach(n => LOF[n] ??= l.id));
const ALL = [...L.flatMap(items), ...NB.map(n => 'P' + n)];
const bits = (n, k) => Array.from({ length: k }, (_, i) => n >> (k - 1 - i) & 1);
const sgn = n => bits(n, 3).map((b, i) => AB[i] + '：' + (b ? '誤' : '正')).join('　');
/* 正解と、まぎらわしい4つを選んで並べる */
const fiveOf = right => [right, ...shuffle([0, 1, 2, 3, 4, 5, 6, 7].filter(n => n !== right)).slice(0, 4)].sort((a, b) => a - b);
function makeBook(n) {
  const alt = ALT[n] || {}, b = { ...BOOK[n] }; if (b.st) b.st = b.st.map((x, i) => alt[i] && Math.random() < .5 ? alt[i] : x);
  const q = { id: 'P' + n, lid: LOF[n], kind: 'bk', tag: `問題${n}の類題・${b.t}`, q: b.q, tx: b.tx, fig: b.fig, tb: b.tb };
  if (b.st) {
    q.st = b.st.map(x => x[1]); q.exs = b.st.map(x => (x[0] ? '正しい。' : '誤り。') + x[2]);
    if (b.st.length === 3) { const right = b.st.reduce((s, x) => s * 2 + (x[0] ? 0 : 1), 0), set = fiveOf(right); q.opts = set.map(sgn); q.a = set.indexOf(right); }
    else {
      const k = b.st.length, all = []; for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) all.push([i, j]);
      const ok = b.st.map((x, i) => x[0] ? i : -1).filter(i => i >= 0), hit = all.findIndex(p => p[0] === ok[0] && p[1] === ok[1]);
      const set = [hit, ...shuffle(all.map((_, i) => i).filter(i => i !== hit)).slice(0, 4)].sort((x, y) => x - y);
      q.opts = set.map(i => all[i].map(x => AB[x]).join('と')); q.a = set.indexOf(hit);
    }
  } else {
    const o = b.fx ? b.o : shuffle(b.o), t = x => Array.isArray(x) ? x[0] : x;
    q.opts = o.map(t); q.a = o.indexOf(b.o[b.a || 0]); if (b.ex) q.ex = b.ex; else q.oex = o.map(x => x[1]);
  }
  return q;
}
function make(id) {
  if (id[0] === 'P') return makeBook(+id.slice(1));
  const [, lid, k, i] = id.match(/^(\d+-\d+)([tmc])(\d+)$/), l = lesson(lid);
  if (k === 't') { const [ok, q, ex] = l.tf[i]; return { id, lid, kind: 'tf', q, a: ok ? 0 : 1, ex }; }
  if (k === 'm') { const [q, o, ex] = l.mc[i], opts = shuffle(o); return { id, lid, kind: 'mc', q, opts, a: opts.indexOf(o[0]), ex }; }
  const [q, o] = l.ch[i]; let opts; do opts = shuffle(o); while (opts.join() === o.join()); return { id, lid, kind: 'ord', q, opts, ord: o };
}
/* 本番と同じ「a・b・c の正誤の組み合わせ」を、○×の文から組み立てる */
function makeABC(l) {
  const ix = shuffle(l.tf.map((_, i) => i)).slice(0, 3), s = ix.map(i => l.tf[i]);
  const right = s.reduce((n, x) => n * 2 + (x[0] ? 0 : 1), 0);
  const set = fiveOf(right);
  return { kind: 'abc', lid: l.id, ids: ix.map(i => l.id + 't' + i), q: `「${l.t}」に関する記述の正誤の組み合わせとして、最も適切なものを選べ。`, st: s.map(x => x[1]), exs: s.map(x => (x[0] ? '正しい。' : '誤り。') + x[2]), opts: set.map(sgn), a: set.indexOf(right) };
}
/* あいまいな正解は、段階を上げずに同じ間隔でもう一度出す */
const mark = (id, ok, sure = true) => {
  const t = today(), s = (S.q[id] || [0, t, 0, 0, 0]).slice();
  if (!ok) { s[0] = 0; s[1] = t + 1; s[3]++; }
  else if (sure) { if (s[1] <= t || !s[0]) { s[0] = Math.min(5, s[0] + 1); s[1] = t + GAP[s[0]]; } s[2]++; }
  else { if (s[1] <= t) s[1] = t + Math.max(1, GAP[s[0]]); s[2]++; }
  s[4] = sec(); s[5] = ok ? sure ? 3 : 2 : 1; S.q[id] = s;
};
const soon = i => { if (S.q[i]) { S.q[i] = S.q[i].slice(); S.q[i][1] = Math.min(S.q[i][1], today() + 1); S.q[i][4] = sec(); if (S.q[i][5] !== 1) S.q[i][5] = 2; } };
function record(q, ok, sure = true) {
  if (q.id) mark(q.id, ok, sure);
  else if (q.ids) q.ids.forEach(i => ok && sure ? mark(i, true) : ok && !(S.q[i] || [0])[0] ? mark(i, true, false) : soon(i));
  const d = (S.days[today()] || [0, 0]).slice(); d[0]++; if (ok) d[1]++; S.days[today()] = d; save();
}
/* 復習の日付は運営管理アプリと同じ（間違い・あいまいは翌日、自信ありは間隔を延ばす）。苦手＝最後の答えが間違いかあいまい。
   今日の復習は1日 RV 問まで。間違い→あいまい→自信ありの順に出し、入らない分は日付を変えずに残すので、翌日以降に回る */
const RV = 30, rvLeft = () => Math.max(0, RV - (S.rv?.[0] === today() ? S.rv[1] : 0));
const need = i => { const s = S.q[i]; return !!s && (s[5] ? s[5] < 3 : !s[0] && s[3] > 0); };
const byWeak = (a, b) => S.q[b][3] / (S.q[b][2] + 1) - S.q[a][3] / (S.q[a][2] + 1);
const rk = i => !need(i) ? 3 : S.q[i][5] === 2 ? 2 : 1;
const due = () => ALL.filter(i => S.q[i] && S.q[i][1] <= today()).sort((a, b) => rk(a) - rk(b) || S.q[a][1] - S.q[b][1] || S.q[a][0] - S.q[b][0]);
const todo = () => due().slice(0, rvLeft());
const rvText = (n, d) => n ? `今日の復習 ${n}問` : d ? '今日の復習は終わりました' : '今日の復習はありません';
const rvNote = (n, d) => d > n ? `${n ? `ほかの${d - n}問` : `残りの${d}問`}は、明日以降に回します。` : '';
const weak = () => ALL.filter(need).sort(byWeak);
const power = s => !s ? 0 : s[5] === 2 ? .25 : W[s[0]];
const mastery = ls => { const a = ls.flatMap(items); return a.length ? a.reduce((n, i) => n + power(S.q[i]), 0) / a.length : 0; };
const pct = v => Math.round(v * 100);

/* ---------- 図 ---------- */
function drawFig(f, step) {
  const X = x => 26 + x * 3, Y = y => 236 - y * 2.12, P = s => s.trim().split(/\s+/).map(p => p.split(',').map(Number));
  const w = t => [...t].reduce((n, c) => n + (c.charCodeAt(0) < 256 ? 7.5 : 13), 0);
  const lab = (x, y, t, c, cls) => `<text class="${cls}" x="${Math.max(4, Math.min(x, 366 - w(t))).toFixed(1)}" y="${Math.max(24, Math.min(y, 232)).toFixed(1)}" fill="var(--${c})">${esc(t)}</text>`;
  let back = '', mid = '', top = '';
  for (const row of f.s.split('\n')) {
    const [head, c = 'k', t = '', from = 0, to = 99] = row.split('|'); if (step < +from || step > +to) continue;
    const kind = head[0], p = P(head.slice(2)), cls = +from === step && step ? 'new' : '', col = `var(--${c})`;
    const pts = p.map(([x, y]) => X(x).toFixed(1) + ',' + Y(y).toFixed(1)), [ex, ey] = p[p.length - 1];
    if (kind === 'f') { back += `<polygon class="${cls}" points="${pts.join(' ')}" fill="${col}" fill-opacity=".3"/>`; if (t) { const n = p.length, cx = p.reduce((s, q) => s + q[0], 0) / n, cy = p.reduce((s, q) => s + q[1], 0) / n; top += lab(X(cx) - w(t) / 2, Y(cy) + 5, t, c, cls); } }
    if (kind === 'l' || kind === 'c' || kind === 'd') {
      mid += `<polyline class="${cls}" points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="${kind === 'd' ? 1.5 : 3}" ${kind === 'd' ? 'stroke-dasharray="4 4"' : 'stroke-linecap="round" stroke-linejoin="round"'}/>`;
      if (t && kind === 'd') top += lab(X(ex) + 5, Y(Math.max(ey, 3)) - 4, t, c, cls);
      else if (t) { const [bx, by] = p[Math.max(0, p.length - (kind === 'c' ? 5 : 2))], dx = X(ex) - X(bx), sl = dx ? (Y(ey) - Y(by)) / dx : 0;
        if (Math.abs(dx) < 2) top += lab(X(ex) + 6, Y(ey) + 8, t, c, cls);
        else if (sl > .05) { const x = Math.min(X(ex) - 2, 366 - w(t)); top += lab(x, Y(ey) - (X(ex) - x) * sl - 9, t, c, cls); }
        else top += lab(Math.min(X(ex) + 4, 366) - w(t), Y(ey) - 8, t, c, cls); }
    }
    if (kind === 'p') { top += `<circle class="${cls}" cx="${X(ex)}" cy="${Y(ey)}" r="5.5" fill="${col}"/>`; if (t) top += lab(X(ex) + 10, Y(ey) + 5, t, c, cls); }
    if (kind === 't') top += lab(X(ex), Y(ey), t, c, cls);
    if (kind === 'a') { const [[x1, y1], [x2, y2]] = p.map(([x, y]) => [X(x), Y(y)]), a = Math.atan2(y2 - y1, x2 - x1), h = s => `${(x2 - 9 * Math.cos(a + s)).toFixed(1)},${(y2 - 9 * Math.sin(a + s)).toFixed(1)}`;
      top += `<path class="${cls}" d="M${x1.toFixed(1)},${y1.toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}M${h(.5)}L${x2.toFixed(1)},${y2.toFixed(1)}L${h(-.5)}" fill="none" stroke="${col}" stroke-width="2.5"/>`;
      if (t) top += Math.abs(x2 - x1) > Math.abs(y2 - y1) ? lab((x1 + x2) / 2 - w(t) / 2, (y1 + y2) / 2 - 7, t, c, cls) : lab(x2 + 7, (y1 + y2) / 2 + 5, t, c, cls); }
  }
  return `<svg viewBox="0 0 370 262" role="img" aria-label="${esc((f.c[step] || '').replace(/\*/g, ''))}">${back}<path d="M26,14V236H352" fill="none" stroke="var(--ink)" stroke-width="2"/>${mid}${top}<text x="4" y="11" fill="var(--ink)">${esc(f.y)}</text><text x="352" y="256" text-anchor="end" fill="var(--ink)">${esc(f.x)}</text></svg>`;
}
const table = (rows, head) => `<div class="scroll"><table><thead><tr>${(head || rows[0]).map(c => `<th>${md(c)}</th>`).join('')}</tr></thead><tbody>${(head ? rows : rows.slice(1)).map(r => `<tr>${r.map(c => `<td>${md(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const meter = v => `<div class="meter"><i style="width:${pct(v)}%"></i></div>`;

/* ---------- 画面 ---------- */
const TABS = [['home', 'ホーム', 'M3 11l9-8 9 8v10H3z'], ['learn', '学ぶ', 'M4 4h7v16H4zM13 4h7v16h-7z'], ['train', '練習', 'M4 20L20 4M14 4h6v6M4 12v8h8'], ['sheet', '早見表', 'M4 4h16v16H4zM4 10h16M10 4v16'], ['log', '記録', 'M5 21V11M12 21V3M19 21v-7']];
const view = () => location.hash.slice(1) || 'home';
const go = h => { if (view() === h) route(); else location.hash = h; };
const goalDay = () => { if (S.goal) return parseDate(S.goal); const g = parseDate('2027-01-03'), t = today(); return g >= t ? g : t + 7; };
function plan() {
  const t = today(), done = L.filter(l => l.id in S.l), td = done.filter(l => S.l[l.id] === t).length, left = L.length - done.length + td;
  const days = Math.max(1, goalDay() - t), quota = left ? Math.ceil(left / days) : 0;
  return { done: done.length, td, quota, next: L.find(l => !(l.id in S.l)), due: todo().length, all: due().length, days: goalDay() - t };
}
const act = {};
app.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) act[b.dataset.a](b.dataset.v, b); });
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.v); });
const btn = (a, v, t, c = '') => `<button class="btn ${c}" data-a="${a}" data-v="${esc(v)}">${t}</button>`;
act.go = v => go(v);

function home() {
  const p = plan(), all = mastery(L), left = Math.max(0, p.quota - p.td), open = sess && !sess.fin;
  app.innerHTML = `<div class="hero"><header><div><h1>経済学<br>基礎づくり</h1></div><div class="big num" aria-label="全体の定着度">${pct(all)}<i>％</i></div></header>
  <div class="bars">${CH.map(c => { const m = mastery(L.filter(l => chOf(l) === c.n)); return `<button data-a="chap" data-v="${c.n}" class="${m > .14 ? 'on' : ''}" aria-label="${c.n}章 ${c.t} 定着度${pct(m)}％"><span style="height:${pct(m)}%"></span><em class="num">${c.n || '準'}</em></button>`; }).join('')}<div class="goal"><small>目標 80％</small></div></div></div>
  <section class="today"><h2>${p.next ? (left ? `今日の新しい単元は、あと${left}つ` : '今日の新しい単元は終わりました') : '全単元が終わりました'}</h2>
  <p class="sub">${p.done}／${L.length}単元が終了。${p.days >= 0 ? `目標の${fmtDate(goalDay())}まで、あと${p.days}日。` : '目標日を過ぎました。記録の画面で変えられます。'}</p>${meter(p.quota ? Math.min(1, p.td / p.quota) : 1)}
  ${open ? btn('resume', '', '途中の問題を再開する', 'main') : ''}
  ${p.next ? btn('go', 'l-' + p.next.id, `次へ：${esc(p.next.t)}`, open ? '' : 'main') : btn('mock', '', '模試を受ける（25問・60分）', open ? '' : 'main')}
  ${btn('go', 'book', `問題集の類題　${137 - bookLeft().length}／137問`)}
  ${btn('review', '', rvText(p.due, p.all))}${p.all > p.due ? `<p class="sub" style="margin-top:8px">${rvNote(p.due, p.all)}</p>` : ''}</section>
  <section><h2>毎日の進め方</h2><ul class="k"><li><b>先に復習</b>（1日30問まで）、次に新しい単元。単元が終わったら、<b>同じ番号の類題</b>で仕上げます。計算や図は、問題の画面の<b>「手書きメモ」</b>に指で書けます。</li><li>忘れかけた頃に解き直すと、記憶に残ります。間違いとあいまいだけを解くときは、練習の「苦手つぶし」です。</li><li>棒グラフは、同じ問題に<b>日をあけて3回、「自信あり」で正解</b>すると満タンです。1回だけなら半分、「あいまい」なら4分の1です。</li><li>全章が80％に近づいたら模試へ。模試で7割を超えたら、問題集1〜137に進む合図です。</li></ul></section>`;
}
act.chap = v => { go('learn'); setTimeout(() => document.getElementById('c' + v)?.scrollIntoView(), 30); };
act.resume = () => { delete sess.note; go('quiz'); };
act.review = () => { const d = todo(); if (d.length) start('今日の復習', d.map(make), { rv: true }); };

function learn() {
  app.innerHTML = `<section><h1>学ぶ</h1><p class="sub">上から順番に。1単元は5〜8分ほどです。</p></section>` + CH.map(c => {
    const ls = L.filter(l => chOf(l) === c.n), m = mastery(ls);
    return `<section class="chap" id="c${c.n}"><h2>${c.n ? c.n + '章　' : ''}${c.t}</h2><small>${c.sub}・定着度${pct(m)}％</small><ul class="list">${ls.map(l => `<li><button data-a="go" data-v="l-${l.id}"><span class="num">${l.id}</span><span><strong>${esc(l.t)}</strong>${l.q ? `<small>問題集 ${l.q}</small>` : ''}</span><span class="st ${l.id in S.l ? 'done' : ''}">${l.id in S.l ? pct(mastery([l])) + '％' : '未学習'}</span></button></li>`).join('')}</ul></section>`;
  }).join('');
}

let figStep = 0;
function lessonView(id) {
  const l = lesson(id); if (!l) return go('learn'); figStep = 0; const f = l.fig, n = items(l).length;
  app.innerHTML = `<div class="top"><button data-a="go" data-v="learn">← 一覧</button><span class="sub">${CH[chOf(l)].t}</span></div>
  <div class="ask"><small>${l.id}　${esc(l.t)}</small><h1>${esc(l.ask)}</h1></div>
  <section><h2>身近な例</h2><p class="lead">${md(l.eg)}</p></section>
  ${f ? `<div class="fig" id="fig"></div>` : ''}
  <section>${l.tb ? `<h2>表で整理</h2>${table(l.tb)}<br>` : ''}<h2>覚えること</h2><ul class="k">${l.k.map(x => `<li>${md(x)}</li>`).join('')}</ul>
  ${l.calc ? `<h3>計算の型</h3><ol class="calc">${l.calc.map(x => `<li>${md(x)}</li>`).join('')}</ol>` : ''}
  ${l.w ? `<h3>ひっかけに注意</h3><div class="trap">${l.w.map(([a, b]) => `<div><s>${esc(a)}</s><p>${esc(b)}</p></div>`).join('')}</div>` : ''}</section>
  <section class="one"><small>一言で</small>${esc(l.one)}</section>
  <section>${btn('lesson', l.id, `確認問題を解く（${n}問）`, 'main')}${l.q ? btn('bkles', l.id, `問題集 ${l.q} の類題を解く`) : ''}</section>`;
  if (f) paintFig(f);
}
function paintFig(f) {
  const last = f.c.length - 1;
  $('#fig').innerHTML = `${drawFig(f, figStep)}<div class="cap" aria-live="polite">${md(f.c[figStep])}</div><div class="two"><button class="btn" data-a="fig" data-v="-1" ${figStep ? '' : 'disabled'}>戻る</button>${figStep < last ? `<button class="btn dark" data-a="fig" data-v="1">図を進める（${figStep + 1}／${last + 1}）</button>` : `<button class="btn" data-a="fig" data-v="0">最初から見る</button>`}</div>`;
}
act.fig = v => { figStep = +v ? figStep + +v : 0; paintFig(lesson(view().slice(2)).fig); };
act.lesson = id => { const l = lesson(id), it = items(l).map(make), by = k => it.filter(q => q.kind === k); start(l.t, [...shuffle(by('tf')), ...by('ord'), ...by('mc')], { lesson: id }); };

/* ---------- 問題集1〜137の類題 ---------- */
const bst = n => { const s = S.q['P' + n]; return !s ? 0 : s[5] === 2 ? 2 : s[0] === 0 ? 3 : s[0] >= 3 ? 1 : 2; };
const bookLeft = () => NB.filter(n => !bst(n)), bookNg = () => NB.filter(n => bst(n) === 3);
function book() {
  const left = bookLeft(), ng = bookNg();
  app.innerHTML = `<div class="top"><button data-a="go" data-v="train">← 練習</button></div><section><h1>問題集1〜137の類題</h1><p class="sub" style="margin-top:8px">お手持ちの問題集と同じ番号、同じ論点、同じ聞き方です。文章と数字は変えてあり、a・b・cの問題は解くたびに文が入れ替わります。</p>
  ${meter((137 - left.length) / 137)}<p><strong>${137 - left.length}／137問を解きました。</strong></p>
  ${left.length ? btn('bknext', left[0], `問題${left[0]}から順に10問`, 'main') : ''}${btn('bkng', '', ng.length ? `間違えたままの${ng.length}問を解き直す` : '間違えたままの問題はありません', left.length ? '' : ng.length ? 'main' : '')}</section>
  <section style="padding-top:0"><p class="sub">番号を押すと、その番号から章の終わりまで、最大10問を解きます。<br>赤＝間違えたまま　黄＝正解した（あいまいも含む）　青＝日をあけて3回、自信ありで正解</p>
  ${CH.slice(1).map(c => `<h3>${c.n}章　${c.t}</h3><div class="pal">${NB.filter(n => +LOF[n].split('-')[0] === c.n).map(n => `<button class="num m${bst(n)}" data-a="bkfrom" data-v="${n}" aria-label="問題${n} ${BOOK[n].t} ${['未', '定着', '正解', '間違い'][bst(n)]}">${n}</button>`).join('')}</div>`).join('')}</section>`;
}
const startBook = (t, a) => start(t, a.map(makeBook), { book: true });
act.bknext = () => startBook('問題集の類題', bookLeft().slice(0, 10));
act.bkng = () => { const a = bookNg(); if (a.length) startBook('類題の解き直し', a.slice(0, 20)); };
act.bkfrom = v => { v = +v; startBook('問題集の類題', NB.filter(n => n >= v && LOF[n].split('-')[0] === LOF[v].split('-')[0]).slice(0, 10)); };
act.bkles = id => { const l = lesson(id); startBook(`類題：${l.t}`, nums(l)); };

/* ---------- 練習 ---------- */
const RANGE = [['done', '学習済み'], ['all', '全範囲'], ['mi', 'ミクロ'], ['ma', 'マクロ'], ...CH.slice(1).map(c => ['' + c.n, c.n + '章'])];
let range = 'done';
const pool = () => { let a = L.filter(l => range === 'done' ? l.id in S.l : range === 'all' ? chOf(l) > 0 : range === 'mi' ? chOf(l) > 0 && chOf(l) < 6 : range === 'ma' ? chOf(l) > 5 : chOf(l) === +range); return a.length ? a : L.filter(l => chOf(l) > 0); };
function train() {
  const all = due().length, d = todo().length, w = weak().length;
  app.innerHTML = `<section><h1>練習</h1></section><section class="today"><h2>問題集1〜137の類題</h2><p class="sub">試験と同じ形式で、番号順に解けます。${137 - bookLeft().length}／137問が終了。</p>${btn('go', 'book', '類題を解く', 'main')}</section><section>
  <div class="item"><h3>今日の復習</h3><p class="sub">1日${RV}問まで。間違い、あいまい、忘れかけた頃の問題の順に出ます。${rvNote(d, all)}</p>${btn('review', '', d ? `${d}問を復習する` : all ? '今日の分は終わりました' : '今日の分はありません', d ? 'main' : '')}</div>
  <div class="item"><h3>苦手つぶし</h3><p class="sub">間違えた問題と、あいまいだった問題だけを出します。</p>${btn('weak', '', w ? `苦手 ${w}問から最大20問` : 'まだ苦手はありません')}</div>
  <h3>範囲を選んで練習</h3><div class="chips">${RANGE.map(([k, t]) => `<button data-a="range" data-v="${k}" aria-pressed="${k === range}">${t}</button>`).join('')}</div>
  ${range === 'done' && !Object.keys(S.l).length ? '<p class="sub">まだ終えた単元がないので、全範囲から出します。</p>' : ''}
  <div class="item"><h3>○×ノック</h3><p class="sub">1文ずつ正誤を判断します。本番の土台です。</p>${btn('knock', '', '20問はじめる')}</div>
  <div class="item"><h3>本番形式</h3><p class="sub">問題集の類題を中心に、選んだ範囲から出します。</p>${btn('exam', '', '10問はじめる')}</div>
  <div class="item"><h3>計算ドリル</h3><p class="sub">毎回ちがう数字で出ます。計算は「手書きメモ」に書けます。</p>${btn('drill', '', '10問はじめる')}<details><summary>型を1つ選んで練習する</summary><div class="chips">${DRILL.map((x, i) => `<button data-a="drill1" data-v="${i}">${x.t}</button>`).join('')}</div></details></div></section>
  <section class="today"><h2>模試（25問・60分・100点）</h2><p class="sub">全12章から、問題集1〜137の類題を中心に出ます。科目の合格ラインは60点、目標は70〜80点です。</p>${btn('mock', '', '模試をはじめる', 'main')}</section>`;
}
act.range = v => { range = v; const y = scrollY; train(); scrollTo(0, y); };
act.weak = () => { const w = weak(); if (w.length) start('苦手つぶし', w.slice(0, 20).map(make)); };
act.knock = () => start('○×ノック', shuffle(pool().flatMap(l => l.tf.map((_, i) => l.id + 't' + i))).slice(0, 20).map(make));
const examQ = ls => { const mc = ls.filter(l => l.mc); const ns = ls.flatMap(nums); if (ns.length && Math.random() < .7) return makeBook(ns[Math.floor(Math.random() * ns.length)]); return Math.random() < .5 || !mc.length ? makeABC(ls[Math.floor(Math.random() * ls.length)]) : make(shuffle(mc.flatMap(l => l.mc.map((_, i) => l.id + 'm' + i)))[0]); };
function uniq(n, f) { const out = [], seen = new Set(); for (let i = 0; i < n * 40 && out.length < n; i++) { const q = f(out.length), k = q.id || (q.ids ? q.ids.slice().sort().join() : q.q); if (!seen.has(k)) { seen.add(k); out.push(q); } } return out; }
act.exam = () => { const p = pool(); start('本番形式', uniq(10, () => examQ(p))); };
act.drill = () => { const ids = new Set(pool().map(l => l.id)), a = DRILL.filter(d => ids.has(d.l)), b = a.length ? a : DRILL; let bag = []; start('計算ドリル', uniq(10, () => { if (!bag.length) bag = shuffle(b); return makeDrill(bag.pop()); })); };
act.drill1 = i => start('計算：' + DRILL[i].t, uniq(8, () => makeDrill(DRILL[i])));
/* 章ごとの出題数（合計25） */
const DIST = [[1, 3], [2, 3], [3, 3], [4, 2], [5, 3], [6, 2], [7, 2], [8, 3], [9, 1], [10, 1], [11, 1], [12, 1]];
act.mock = () => {
  /* 章ごとに、解いた回数の少ない類題から選ぶ。計算は最大5問を数字の変わるドリルに替える */
  let calc = 0; const used = new Set(), seen = n => { const s = S.q['P' + n]; return s ? s[2] + s[3] : 0; };
  const qs = DIST.flatMap(([c, n]) => shuffle(NB.filter(x => +LOF[x].split('-')[0] === c)).sort((a, b) => seen(a) - seen(b)).slice(0, n)).map(n => {
    const dr = DRILL.filter(d => d.l === LOF[n] && !used.has(d));
    if (dr.length && calc < 5 && Math.random() < .35) { calc++; const d = shuffle(dr)[0]; used.add(d); return makeDrill(d); }
    return makeBook(n);
  });
  start('模試', qs, { mock: true, end: Date.now() + 36e5 });
};

/* ---------- 問題の画面 ---------- */
function start(title, qs, opt = {}) { if (sess?.mock && !sess.fin) { sess.note = '途中の模試があります。最後の問題で採点すると、ほかの練習を始められます。'; return go('quiz'); } MEMO.clear(); sess = { title, qs, i: 0, ans: qs.map(() => null), n: qs.length, ok: 0, ...opt }; keepSess(); go('quiz'); }
const isRight = (q, a) => q.kind === 'ord' ? a.length === q.ord.length && a.every((x, i) => q.opts[x] === q.ord[i]) : a === q.a;
const explain = q => {
  if (q.exs) return `<ol type="a">${q.exs.map(x => `<li>${md(x)}</li>`).join('')}</ol>`;
  if (q.oex) return `<ul class="oex">${q.oex.map((x, i) => `<li><i>${KANA[i]}</i><span>${md(x)}</span></li>`).join('')}</ul>`;
  if (q.steps) return `<ol>${q.steps.map(x => `<li>${md(x)}</li>`).join('')}</ol>`;
  if (q.kind === 'ord') return `<ol>${q.ord.map(x => `<li>${esc(x)}</li>`).join('')}</ol>`;
  return `<p>${md(q.ex)}</p>`;
};
/* ---------- 用語の意味 ----------
   問題文・選択肢・解説に出てくる語を拾う。長い語を先に取り、「平均可変費用」の中の「可変費用」などは数えない */
const TX = GLOSS.flatMap((g, i) => g.a.map(a => [a, i])).sort((x, y) => y[0].length - x[0].length), TMAP = new Map(TX);
const reTerm = new RegExp('不完全競争|' + TX.map(([a]) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).map(a => /^[A-Z]+$/.test(a) ? `\\b${a}\\b` : a).join('|'), 'g');
const hit = s => (String(s).match(reTerm) || []).map(x => TMAP.get(x)).filter(i => i !== undefined);
/* 多くの単元に出る、ありふれた語ほど後回しにする */
const LTX = L.map(l => new Set(hit([l.t, l.k, l.one, l.tf, l.mc, l.ch].flat(9).join('\n')))), PLAIN = ['GDP', '国民所得', 'シフト', '需要曲線', '供給曲線', '接線'], RARE = GLOSS.map((g, i) => PLAIN.includes(g.t) ? -.4 : g.t === '総費用' ? 0 : 1 / (1 + LTX.filter(s => s.has(i)).length));
function termsOf(q) {
  const p = new Map(), add = (s, w) => new Set(hit([s].flat(9).filter(x => typeof x === 'string').join('\n'))).forEach(i => p.set(i, (p.get(i) || 0) + w));
  add([q.q, q.tx, q.st], 3); add(q.kind === 'tf' ? '' : q.kind === 'ord' ? q.ord : q.opts[q.a], 2); add(q.opts, 1); add([q.ex, q.exs, q.oex, q.steps], 2);
  if (!p.size) add([lesson(q.lid).t, q.tag], 1);
  return [...p].map(([i, w]) => [i, w * (.5 + RARE[i])]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3).map(([i]) => GLOSS[i]);
}
const termBox = (g, open) => `<details class="term"${open ? ' open' : ''}><summary>${esc(g.t)}${open === undefined ? '' : 'とは？'}</summary><p>${esc(g.m)}</p><p class="eg">例：${esc(g.e)}</p></details>`;
const termList = (q, open) => { const a = termsOf(q); return a.length ? `<div class="terms"><h4>用語の意味</h4>${a.map((g, i) => termBox(g, open && !i)).join('')}</div>` : ''; };
const answerText = q => q.kind === 'tf' ? (q.a ? '×（誤り）' : '○（正しい）') : q.kind === 'ord' ? '下の順番' : `${KANA[q.a]}　${q.opts[q.a]}`;
/* 設問のうち、文章・図・表・記述の部分 */
/* 確認問題の図。0＝答える前（答えは伏せる）、1＝答えた後（答えを描き足す） */
const qfig = (q, step) => { const f = q.id && QF[q.id]; return f ? `<div class="fig qf">${drawFig(f, step)}${step || f.h ? `<div class="cap">${step ? md(f.c[1]) : f.h}</div>` : ''}</div>` : ''; };
const stem = q => `${q.tx ? `<p class="tx">${md(q.tx)}</p>` : ''}${q.fig ? `<div class="fig qf">${drawFig(q.fig, 0)}</div>` : ''}${q.tb ? table(q.tb) + '<br>' : ''}${q.st ? `<ul class="st3">${q.st.map((x, i) => `<li><i>${AB[i]}</i>${esc(x)}</li>`).join('')}</ul>` : ''}`;
/* 手書きメモ。問題文は上に、グラフは紙に敷く。線は、いま解いている組の何問目かで覚える */
const memoLabel = () => MEMO.has(sess.i) ? '手書きメモの続き' : '手書きメモを開く';
const memoSeen = i => MEMO.has(i) ? btn('memo', i, '自分の手書きメモを見る', 'memo') : '';
act.memo = v => {
  const i = +v, q = sess.qs[i], f = q.fig || (q.id && QF[q.id]), opts = q.kind === 'tf' || q.st ? '' : `<ol>${q.opts.map((o, n) => `<li><i>${q.kind === 'ord' ? '・' : KANA[n]}</i>${esc(o)}</li>`).join('')}</ol>`;
  MEMO.open(i, `<h2>${md(q.q)}</h2>${stem({ ...q, fig: null })}${f && f.h ? `<p class="sub">${f.h}</p>` : ''}${opts}`, f ? drawFig(f, 0) : '', () => { const b = $('#memo-b'); if (b && sess) b.textContent = memoLabel(); });
  if (sess.mock) tick();
};
let picks = [], pick = null;
/* 答えを選んだ後に押すボタン。間違えて「もう一度」出た問題は記録しないので、自信は聞かない */
const sureBar = () => `<div class="sure"><p class="sub" id="hint" role="status"></p>${sess.i >= sess.n ? btn('fix', 1, '答える', 'main') : `<div class="two">${btn('fix', 0, 'あいまい')}${btn('fix', 1, '自信あり', 'main')}</div>`}</div>`;
function syncBar() {
  const q = sess.qs[sess.i], no = q.kind === 'ord' ? picks.length < q.opts.length : pick === null;
  app.querySelectorAll('[data-a=fix]').forEach(b => b.disabled = no);
  $('#hint').textContent = no ? q.kind === 'ord' ? '全部に番号を付けてください' : '答えを選んでください' : `${q.kind === 'tf' ? '○×'[pick] : q.kind === 'ord' ? 'この順番' : KANA[pick]} で答える。${sess.i >= sess.n ? '' : '自信は？'}`;
}
function quiz() {
  if (!sess) return go('home');
  if (sess.fin) return result();
  const s = sess, q = s.qs[s.i], a = s.ans[s.i], shown = a !== null && !s.mock; if (a === null) { picks = []; pick = null; } s.sure ||= [];
  const cls = i => s.mock ? (a === i ? 'sel' : '') : !shown ? '' : i === q.a ? 'right' : i === a ? 'wrong' : '';
  let body;
  if (q.kind === 'tf') body = `<div class="tf">${['○', '×'].map((m, i) => `<button class="opt ${cls(i)}" data-a="ans" data-v="${i}" ${shown ? 'disabled' : ''}><i>${m}</i>${i ? '誤り' : '正しい'}</button>`).join('')}</div>`;
  else if (q.kind === 'ord') { const p = shown ? a : picks; body = `<p class="sub">起こる順にタップすると、番号が付きます。もう一度押すと、そこから取り消せます。</p>${q.opts.map((o, i) => { const n = p.indexOf(i); return `<button class="opt ${shown ? (q.ord[n] === o ? 'right' : 'wrong') : n >= 0 ? 'sel' : ''}" data-a="pick" data-v="${i}" ${shown ? 'disabled' : ''}><i>${n >= 0 ? n + 1 : '・'}</i><span>${esc(o)}</span></button>`; }).join('')}`; }
  else body = q.opts.map((o, i) => `<button class="opt ${cls(i)}" data-a="ans" data-v="${i}" ${shown ? 'disabled' : ''}><i>${KANA[i]}</i><span>${esc(o)}</span></button>`).join('');
  const ok = shown && isRight(q, a);
  app.innerHTML = `<div class="top"><button data-a="quit">中断</button>${meter((s.mock ? s.ans.filter(x => x !== null).length : s.i + (shown ? 1 : 0)) / s.qs.length)}<span class="num" id="clock">${s.mock ? '' : `${s.i + 1}／${s.qs.length}`}</span></div>
  <section class="q">${s.note ? `<div class="res ng" style="margin:0 0 16px"><p>${s.note}</p></div>` : ""}<small>${s.mock ? `第${s.i + 1}問` : esc(q.tag || lesson(q.lid).t)}${s.i >= s.n ? '・もう一度' : ''}</small><h2>${md(q.q)}</h2>
  ${stem(q)}${qfig(q, 0)}${shown ? '' : `<button class="btn memo" id="memo-b" data-a="memo" data-v="${s.i}">${memoLabel()}</button>`}${body}
  ${shown ? `<div class="res ${ok ? '' : 'ng'}" id="res" aria-live="polite"><h3>${ok ? '○ 正解' : '× 不正解'}</h3>${s.i < s.n && typeof s.sure[s.i] === 'boolean' ? `<p class="sub">${s.sure[s.i] ? ok ? '自信あり' : '自信ありで間違い。思い込みがないか、下の理由を確かめてください。' : ok ? 'あいまい。間隔を延ばさず、もう一度出します。' : 'あいまい'}</p>` : ''}${ok ? '' : `<p>正解：${esc(answerText(q))}</p>`}${explain(q)}${qfig(q, 1)}</div>${termList(q, true)}<br>${memoSeen(s.i)}${btn('next', '', '次へ', 'main')}` : s.mock ? '' : sureBar()}
  ${s.mock ? `<button class="btn" data-a="unsure" aria-pressed="${s.sure[s.i] === false}">${s.sure[s.i] === false ? '「あいまい」の印を外す' : '「あいまい」の印を付ける'}</button><br><div class="two"><button class="btn" data-a="move" data-v="-1" ${s.i ? '' : 'disabled'}>前へ</button>${s.i < s.qs.length - 1 ? `<button class="btn dark" data-a="move" data-v="1">次へ</button>` : `<button class="btn main" data-a="submit">採点する</button>`}</div><h3>問題一覧</h3><div class="pal">${s.qs.map((_, i) => `<button class="num ${s.ans[i] !== null ? 'm1' : ''} ${i === s.i ? 'cur' : ''}" data-a="jump" data-v="${i}"${s.sure[i] === false ? ` aria-label="${i + 1} あいまい"` : ''}>${i + 1}${s.sure[i] === false ? '<small>？</small>' : ''}</button>`).join('')}</div><p id="warn" role="status"></p>` : ''}</section>`;
  if (s.mock) tick(); else if (!shown) syncBar();
}
act.ans = v => {
  const s = sess; v = +v;
  if (s.mock) { s.ans[s.i] = v; keepSess(); const y = scrollY; quiz(); scrollTo(0, y); return; }
  pick = v; app.querySelectorAll('[data-a=ans]').forEach((b, i) => { b.classList.toggle('sel', i === v); b.setAttribute('aria-pressed', i === v); }); syncBar();
};
act.pick = v => { v = +v; const n = picks.indexOf(v); if (n >= 0) picks.splice(n); else picks.push(v); quizKeep(picks); syncBar(); };
act.fix = v => {
  const s = sess, q = s.qs[s.i]; if (s.ans[s.i] !== null) return;
  s.ans[s.i] = q.kind === 'ord' ? picks.slice() : pick; if (s.i < s.n) s.sure[s.i] = !!+v;
  settle(); keepSess(); const y = scrollY; quiz(); scrollTo(0, y); $('#res')?.scrollIntoView({ block: 'nearest' });
};
act.unsure = () => { const s = sess; s.sure[s.i] = s.sure[s.i] === false ? undefined : false; keepSess(); const y = scrollY; quiz(); scrollTo(0, y); };
function quizKeep(p) { [...app.querySelectorAll('[data-a=pick]')].forEach((b, i) => { const n = p.indexOf(i); b.classList.toggle('sel', n >= 0); b.querySelector('i').textContent = n >= 0 ? n + 1 : '・'; }); }
/* 記録するのは最初の1回だけ。間違えたら最後にもう一度出す */
function settle() { const s = sess, q = s.qs[s.i], ok = isRight(q, s.ans[s.i]); if (s.i < s.n) { if (s.rv) S.rv = [today(), RV - rvLeft() + 1]; record(q, ok, s.sure[s.i]); if (ok) s.ok++; } if (!ok) { const again = q.id ? make(q.id) : q; s.qs.push(again); s.ans.push(null); } }
act.next = () => { sess.i++; if (sess.i >= sess.qs.length) finish(); else { keepSess(); quiz(); scrollTo(0, 0); } };
act.move = v => { sess.i += +v; keepSess(); quiz(); scrollTo(0, 0); };
act.jump = v => { sess.i = +v; keepSess(); quiz(); scrollTo(0, 0); };
act.quit = () => { keepSess(); go('home'); };
let warned = false;
act.submit = () => { const n = sess.ans.filter(x => x === null).length; if (n && !warned) { warned = true; $('#warn').textContent = `未解答が${n}問あります。このまま採点するなら、もう一度「採点する」を押してください。`; return; } finish(); };
let clock = 0;
function tick() { clearTimeout(clock); if (!sess?.mock || sess.fin || view() !== 'quiz') return; const r = Math.max(0, Math.round((sess.end - Date.now()) / 1000)), el = $('#clock'); const tx = `残り ${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`; if (el) el.textContent = tx; MEMO.clock(tx); if (!r) return finish(); clock = setTimeout(tick, 1000); }
function finish() {
  const s = sess; warned = false; s.fin = true; MEMO.close();
  if (s.mock) { s.ok = 0; s.qs.forEach((q, i) => { const ok = s.ans[i] !== null && isRight(q, s.ans[i]); if (ok) s.ok++; record(q, ok, s.sure?.[i] !== false); }); S.mocks.push({ t: sec(), d: today(), s: s.ok * 4 }); }
  if (s.lesson && !(s.lesson in S.l)) S.l[s.lesson] = today();
  save(); keepSess(); result(); scrollTo(0, 0);
}
function result() {
  const s = sess, sc = s.mock ? s.ok * 4 : pct(s.ok / s.n), nx = (s.lesson && L.slice(L.indexOf(lesson(s.lesson))).find(l => !(l.id in S.l))) || plan().next, all = s.qs.slice(0, s.n).map((q, i) => [q, s.ans[i], s.sure?.[i] === false, i]), miss = ([q, a]) => a === null || !isRight(q, a), ng = all.filter(miss), un = all.filter(x => x[2] && !miss(x)), bad = [...ng, ...un];
  const msg = s.mock ? (sc >= 80 ? '目標達成です。問題集1〜137を解き始めましょう。' : sc >= 70 ? '目標圏内です。間違えた単元を見直せば、問題集に進めます。' : sc >= 60 ? '合格ラインには届いています。あと一歩、苦手な章を固めましょう。' : 'まだ伸びる途中です。下の間違いから、単元に戻って見直しましょう。')
    : ng.length ? '間違えた問題は、明日の復習にも出ます。' : un.length ? 'すべて一度で正解です。' : 'すべて自信を持って正解できました。日をあけて、もう一度出します。';
  app.innerHTML = `<section><small>${esc(s.title)}の結果</small><div class="score num">${sc}<i>${s.mock ? '点' : '％'}</i></div><p style="margin-top:14px"><strong>${s.n}問中 ${s.ok}問正解。</strong>${msg}${un.length ? `あいまいな正解は${un.length}問です。` : ''}</p>
  ${s.lesson && lesson(s.lesson).q ? btn('endles', s.lesson, `仕上げ：問題集 ${lesson(s.lesson).q} の類題`, 'main') : ''}${s.book ? btn('endgo', 'book', '類題の一覧へ', 'main') : ''}${s.book && nx ? btn('endgo', 'l-' + nx.id, `次の単元：${esc(nx.t)}`) : ''}${s.lesson && nx ? btn('endgo', 'l-' + nx.id, `次の単元：${esc(nx.t)}`, lesson(s.lesson).q ? '' : 'main') : ''}${btn('endgo', 'home', 'ホームへ戻る', s.lesson || s.book ? '' : 'main')}</section>
  ${bad.length ? `<section><h2>見直し</h2>${bad.map(([q, a, u, i]) => { const x = miss([q, a]); return `<div class="item"><small>${esc(q.tag || lesson(q.lid).t)}</small><p><strong>${md(q.q)}</strong></p>${stem(q)}<div class="res ${x ? 'ng' : ''}"><p>${a === null ? '未解答。' : x ? u ? 'あいまいで間違い。' : '' : 'あいまいな正解。'}正解：${esc(answerText(q))}</p>${explain(q)}${qfig(q, 1)}</div>${termList(q, false)}${memoSeen(i)}<button class="link" data-a="endgo" data-v="l-${q.lid}">単元「${esc(lesson(q.lid).t)}」を見直す</button></div>`; }).join('')}</section>` : ''}`;
}
act.endles = v => { sess = null; keepSess(); act.bkles(v); };
act.endgo = v => { sess = null; keepSess(); go(v); };

/* ---------- 早見表・記録 ---------- */
function sheet() {
  app.innerHTML = `<section><h1>早見表</h1><p class="sub">単元を終えた後の確認と、直前の見直しに。</p></section>${SHEET.map(s => `<section><h2>${s.t}</h2>${table(s.r, s.h)}</section>`).join('')}
  <section><h2>用語集</h2><p class="sub">解説に出る用語と同じ説明です。意味を思い出してから開くと、覚えやすくなります。</p><input type="search" id="tq" placeholder="用語をさがす" aria-label="用語をさがす"><div id="tl"></div></section>
  <section><h2>一言まとめ</h2>${CH.map(c => `<details><summary>${c.n ? c.n + '章　' : ''}${c.t}</summary><ul class="k">${L.filter(l => chOf(l) === c.n).map(l => `<li><strong>${esc(l.t)}</strong><br>${esc(l.one)}</li>`).join('')}</ul></details>`).join('')}</section>`;
  const draw = () => {
    const k = $('#tq').value.trim().toLowerCase(), a = GLOSS.filter(g => g.a.some(x => x.toLowerCase().includes(k)));
    $('#tl').innerHTML = k ? a.map(g => termBox(g)).join('') || '<p class="sub">見つかりませんでした。短い言葉でさがしてみてください。</p>'
      : CH.map(c => { const b = GLOSS.filter(g => g.c === c.n); return `<details><summary>${c.n ? c.n + '章　' : ''}${c.t}（${b.length}語）</summary><div class="terms">${b.map(g => termBox(g)).join('')}</div></details>`; }).join('');
  };
  $('#tq').addEventListener('input', draw); draw();
}
const MK = ['', '○', '△', '×'];
function log() {
  const d = Object.values(S.days), n = d.reduce((a, x) => a + x[0], 0), k = d.reduce((a, x) => a + x[1], 0); let st = 0, t = today(); if (!S.days[t]) t--; while (S.days[t]) { st++; t--; }
  const pm = [1, 2, 3].map(m => Object.values(S.p).filter(x => x[0] === m).length);
  app.innerHTML = `<section><h1>記録</h1><div class="stats"><div><span class="num">${n}</span><small>解いた数</small></div><div><span class="num">${n ? pct(k / n) : 0}％</span><small>正答率</small></div><div><span class="num">${st}日</span><small>連続</small></div></div></section>
  <section><h2>章ごとの定着度</h2>${CH.map(c => { const m = mastery(L.filter(l => chOf(l) === c.n)); return `<div class="row"><span>${c.t}</span>${meter(m)}<span class="num">${pct(m)}％</span></div>`; }).join('')}</section>
  <section><h2>模試の点数</h2>${S.mocks.length ? S.mocks.slice(-10).map(m => `<div class="row"><span>${fmtDate(m.d)}</span>${meter(m.s / 100)}<span class="num">${m.s}点</span></div>`).join('') : '<p class="sub">まだ受けていません。全単元を終えた頃に受けてみましょう。</p>'}</section>
  <section><h2>問題集チェック（1〜137）</h2><p class="sub">お手持ちの問題集を解いたら、番号を押して印を付けます。押すたびに ○ → △ → × → 空欄 と変わります。</p><p>○ ${pm[0]}　△ ${pm[1]}　× ${pm[2]}　残り ${137 - pm[0] - pm[1] - pm[2]}</p><div class="pal">${Array.from({ length: 137 }, (_, i) => { const m = (S.p[i + 1] || [0])[0]; return `<button data-a="pm" data-v="${i + 1}" class="num m${m}" aria-label="問題${i + 1} ${MK[m] || '未'}">${i + 1}<small>${MK[m] || '&nbsp;'}</small></button>`; }).join('')}</div></section>
  <section><h2>設定</h2><label for="goal">基礎を終える目標日</label><input type="date" id="goal" value="${isoDate(goalDay())}"><p class="sub" style="margin-top:6px">最終日は模試に使う計算で、1日の単元数を決めます。</p>
  <p class="sub" id="sync">${sync}</p>
  <details><summary>記録を書き出す・読み込む</summary><p class="sub">機種変更のときや、念のための控えに使います。</p><textarea id="io" aria-label="記録のデータ"></textarea><div class="two" style="margin-top:8px"><button class="btn" data-a="exp">書き出す</button><button class="btn" data-a="imp">この内容を読み込む</button></div><p id="iomsg" role="status"></p></details>
  <details><summary>記録をすべて消す</summary><p>学習の記録がすべて消え、元に戻せません。</p>${btn('reset', '', '記録をすべて消す')}</details></section>`;
  $('#goal').addEventListener('change', e => { if (e.target.value) { S.goal = e.target.value; S.goalT = sec(); save(); } });
}
act.pm = (v, b) => { const m = ((S.p[v] || [0])[0] + 1) % 4; S.p[v] = [m, sec()]; save(); const y = scrollY; log(); scrollTo(0, y); };
act.exp = () => { const io = $('#io'); io.value = JSON.stringify(S); io.select(); const m = $('#iomsg'); navigator.clipboard?.writeText(io.value).then(() => m.textContent = 'コピーしました。メモなどに貼って保存してください。', () => m.textContent = '枠の中の文字を長押ししてコピーしてください。'); };
act.imp = () => { try { const o = JSON.parse($('#io').value); if (!o || typeof o.q !== 'object' || typeof o.l !== 'object') throw 0; S = merge(S, Object.assign(blank(), o)); save(); log(); } catch (e) { $('#iomsg').textContent = '読み込めませんでした。書き出した文字を、すべて貼り付けてください。'; } };
act.reset = (v, b) => { if (b.dataset.v !== 'yes') { b.dataset.v = 'yes'; b.textContent = '本当に消す（元に戻せません）'; b.classList.add('main'); return; } MEMO.clear(); S = blank(); S.rst = sec(); sess = null; keepSess(); save(); log(); scrollTo(0, 0); };

/* ---------- 切り替え ---------- */
let prev = '';
function route() {
  const v = view(), m = { home, learn, train, sheet, log, quiz, book };
  $('#tabs').innerHTML = TABS.map(([k, t, d]) => `<button data-v="${k}" ${k === v || (k === 'learn' && v.startsWith('l-')) || (k === 'train' && v === 'book') ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${t}</button>`).join('');
  $('#tabs').style.display = v === 'quiz' ? 'none' : '';
  if (v.startsWith('l-')) lessonView(v.slice(2)); else (m[v] || home)();
  if (prev !== v) scrollTo(0, 0); prev = v;
}
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ref) push().then(() => { if (view() === 'home') route(); }); });
window.APP = { termsOf, due, todo, weak, record, make, makeBook, LOF, nums, act, makeABC, items, ALL, drawFig, merge, plan, mark, get S() { return S; }, get sess() { return sess; } };
route(); connect();
}
