/* 介面。題目資料由 PaperSource 提供：
   { kind, DB, SCAN, saved, save(設定), pack(名稱) → Promise<{題圖鍵: data URL}> } */
window.startPaperTool = function (source) {
  'use strict';
  const $ = id => document.getElementById(id), DB = source.DB, SCAN = source.SCAN, byId = new Map(DB.map(q => [q.id, q])), G = window.IndexLaws, C = window.Core;
  const el = (t, a, ...k) => { const e = document.createElement(t); for (const n in a || {}) n in e ? (e[n] = a[n]) : e.setAttribute(n, a[n]); e.append(...k); return e; };
  const KEY = 'hkdse-paper-tool-1';
  const S = { items: [], whole: null, tab: 'whole', fmt: 'exam', lang: 'zh', p2: 'mc', title: '', school: '', time: 135, cover: true, ans: false, src: false, auto: true };

  /* 亂數：同一種子必得同一題 */
  const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  function hyd(it) {
    if (it.k === 'q') { it.q = byId.get(it.id); return it.q ? it : null; }
    const t = G.types.find(z => z.id === it.t); if (!t) return null;
    it.g = G.generate(it.t, rng(it.seed)); it.zh = '指數化簡（' + t.zh + '）'; it.en = 'Laws of indices'; return it;
  }
  const dry = it => { const o = { k: it.k }; for (const n of ['id', 't', 'seed', 'form', 'ln', 'pg', 'mk']) if (it[n] != null) o[n] = it[n]; return o; };
  function save() { source.save({ ...S, quiz: undefined, items: S.items.map(dry) }); }
  function restore(o) {
    for (const n of ['whole', 'fmt', 'lang', 'p2', 'title', 'school', 'time', 'cover', 'ans', 'src', 'auto']) if (o[n] !== undefined) S[n] = o[n];
    S.items = (o.items || []).map(hyd).filter(Boolean);
  }

  /* 題圖：按年份及語言載入 */
  const packs = {}, imgs = {};
  function pack(n) {
    return packs[n] || (packs[n] = source.pack(n).catch(e => { delete packs[n]; throw e; }));
  }
  const packOf = k => k.slice(0, 7) + k.slice(-3);
  async function src(k) { const d = (await pack(packOf(k)))[k]; if (!d) throw Error('資料內沒有題圖 ' + k); return d; }
  async function images(keys) {
    const o = {};
    await Promise.all([...keys].map(async k => {
      if (!imgs[k]) imgs[k] = (async () => { const d = await src(k), i = new Image(); await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(Error('題圖讀取失敗 ' + k)); i.src = d; }); return i; })();
      try { o[k] = await imgs[k]; } catch (e) { delete imgs[k]; throw e; }
    }));
    return o;
  }

  /* 選項 */
  function opts() {
    const w = S.whole && { p: +S.whole[1], y: +S.whole.slice(3) };
    return { fmt: S.fmt, lang: S.lang, p2: S.p2, title: S.title || '數學練習', school: S.school, time: S.time, cover: S.cover, ans: S.ans, src: S.src, whole: w, year: w ? w.y + '-DSE' : '', code: w ? `${w.y}-DSE-MATH-CP ${w.p}` : '' };
  }
  function autoTitle() {
    if (!S.auto) return;
    const w = opts().whole, en = S.lang === 'en';
    S.title = w ? (en ? `${w.y} HKDSE Mathematics / Paper ${w.p}` + (w.p === 1 ? ' / Question-Answer Book' : '') : `${w.y} 年香港中學文憑考試 / 數學　必修部分 / 試卷${'一二'[w.p - 1]}` + (w.p === 1 ? ' / 試題答題簿' : '')) : en ? 'Mathematics Exercise' : '數學練習';
    S.time = w ? (w.p === 1 ? 135 : 75) : '';
  }

  /* 預覽 */
  let R = { pages: [], items: [] }, io = null, gen = 0;
  function render() {
    save(); autoTitle(); syncOpts(); list();
    const me = ++gen, v = $('view');
    R = window.Layout.build(S.items, opts());
    if (io) io.disconnect(); v.textContent = '';
    if (!S.quiz) { $('view').hidden = false; $('quiz').hidden = true; } else quiz();
    const miss = S.lang === 'zh' ? [] : S.items.filter(it => it.k === 'q' && !it.q.en).map(it => `${it.q.y} 卷${'一二'[it.q.p - 1]} Q${it.q.n}`);
    const warn = [];
    if (miss.length) warn.push(`${miss.length} 題未有英文版，現印中文：` + miss.slice(0, 6).join('、') + (miss.length > 6 ? ' 等' : ''));
    const keep = S.items.filter(it => it.k === 'q' && it.q.p === 2 && it.q.k !== 's' && it.form !== 'keep' && window.Layout.isLong(it, opts())).length;
    if (keep) warn.push(`${keep} 題必須看選項才可作答（例如「下列何者正確」），改為長題目時保留選項。`);
    $('warn').hidden = !warn.length; $('warn').textContent = warn.join('　');
    $('st').textContent = R.pages.length ? `${S.items.length} 題，${R.pages.length} 頁` : '';
    $('pdf').disabled = $('prt').disabled = !R.pages.length;
    if (!R.pages.length) { v.append(el('p', { className: 'empty', textContent: '題單未有題目。請在左邊載入全卷、選題，或加入仿題。' })); return; }
    const W = Math.round(794 * +$('zoom').value), H = Math.round(W * 297 / 210), dpr = Math.min(2, window.devicePixelRatio || 1);
    io = new IntersectionObserver(es => es.forEach(async e => {
      if (!e.isIntersecting || e.target.dataset.done) return;
      const c = e.target; c.dataset.done = 1;
      try { const m = await images(R.pages[+c.dataset.i].keys); if (me !== gen) return; c.width = W * dpr; c.height = H * dpr; C.draw(c.getContext('2d'), R.pages[+c.dataset.i], W * dpr / 210, m); c.dataset.ready = 1; }
      catch (x) { $('warn').hidden = false; $('warn').textContent = x.message; }
    }), { root: v, rootMargin: '600px' });
    R.pages.forEach((p, i) => { const c = el('canvas', { className: 'pg' }); c.width = 2; c.height = 2; c.dataset.i = i; c.style.width = W + 'px'; c.style.height = H + 'px'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', '第 ' + (i + 1) + ' 頁'); v.append(c); io.observe(c); });
  }

  /* 題單 */
  const SRC = it => it.k === 'q' ? `${it.q.y} 卷${'一二'[it.q.p - 1]} Q${it.q.n}　${it.q.tz}` : '仿題　' + it.zh;
  function touched() { S.whole = null; S.auto && autoTitle(); }
  function list() {
    $('cnt').textContent = S.items.length || '';
    const b = $('items'); b.textContent = '';
    if (!S.items.length) { b.append(el('p', { className: 'note', textContent: '題單未有題目。' })); return; }
    const o = opts();
    S.items.forEach((it, i) => {
      const mv = d => () => { const j = i + d; if (j < 0 || j >= S.items.length) return; S.items.splice(j, 0, S.items.splice(i, 1)[0]); touched(); render(); };
      const p2 = it.k === 'g' || it.q.p === 2, long = window.Layout.isLong(it, o), c = el('div', { className: 'c' });
      if (p2) {
        const s = el('select', { ariaLabel: '題目形式' }, new Option('跟整份設定', ''), new Option('選擇題', 'mc'), new Option('長題目', 'long'), new Option('長題目（保留選項）', 'keep')); s.value = it.form || '';
        s.onchange = () => { it.form = s.value || undefined; render(); }; c.append(s);
      }
      if (long) {
        const n = el('input', { type: 'number', min: 0, max: 60, value: it.ln != null ? it.ln : '', placeholder: '自動' }); n.onchange = () => { it.ln = n.value === '' ? undefined : +n.value; render(); };
        c.append(el('label', {}, S.fmt === 'hw' ? '橫線 ' : '最少橫線 ', n));
        if (p2) { const m = el('input', { type: 'number', min: 1, max: 20, value: window.Layout.marks(it) }); m.onchange = () => { it.mk = +m.value || undefined; render(); }; c.append(el('label', {}, '分數 ', m)); }
        if (S.fmt === 'exam') { const s = el('select', {}, new Option('自動', ''), new Option('與鄰題同頁', '0'), new Option('1 頁', '1'), new Option('2 頁', '2'), new Option('3 頁', '3')); s.value = it.pg != null ? it.pg : ''; s.onchange = () => { it.pg = s.value === '' ? undefined : +s.value; render(); }; c.append(el('label', {}, '佔頁 ', s)); }
      }
      const t = el('div', { className: 't' }, el('b', { textContent: i + 1 + '.' }), el('span', { textContent: SRC(it), title: SRC(it) }));
      if (it.k === 'g') t.append(el('button', { textContent: '換數字', onclick: () => { it.seed = newSeed(); hyd(it); render(); } }));
      t.append(el('button', { textContent: '↑', ariaLabel: '上移', onclick: mv(-1) }), el('button', { textContent: '↓', ariaLabel: '下移', onclick: mv(1) }), el('button', { textContent: '✕', ariaLabel: '刪除', onclick: () => { S.items.splice(i, 1); touched(); render(); } }));
      b.append(el('div', { className: 'it' }, t, c));
    });
  }

  /* 選題 */
  const has = id => S.items.some(it => it.id === id);
  let hits = [], rio = null;
  function topics() {
    const p = +$('fp').value, m = new Map(); DB.filter(q => q.p === p).forEach(q => m.set(q.tz, (m.get(q.tz) || 0) + 1));
    const t = $('ft'), old = t.value; t.textContent = ''; t.append(new Option('全部課題', ''));
    [...m].sort((a, b) => a[0].localeCompare(b[0], 'zh-HK')).forEach(([k, n]) => t.append(new Option(`${k}（${n}）`, k))); t.value = m.has(old) ? old : '';
    const s = $('fs'), so = s.value; s.textContent = ''; [['', '全部部分']].concat(p === 1 ? [['A1', '甲部(1)'], ['A2', '甲部(2)'], ['B', '乙部']] : [['A', '甲部'], ['B', '乙部']]).forEach(([v, x]) => s.append(new Option(x, v))); s.value = so; if (!s.value) s.value = '';
  }
  function find() {
    const p = +$('fp').value, t = $('ft').value, s = $('fs').value, a = +$('fa').value, b = +$('fb').value;
    hits = DB.filter(q => q.p === p && (!t || q.tz === t) && (!s || q.s === s) && q.y >= Math.min(a, b) && q.y <= Math.max(a, b)).sort((x, y) => y.y - x.y || x.n - y.n);
    $('fn').textContent = `找到 ${hits.length} 題`;
    const r = $('res'); r.textContent = ''; if (rio) rio.disconnect();
    rio = new IntersectionObserver(es => es.forEach(async e => { if (!e.isIntersecting) return; rio.unobserve(e.target); const i = e.target, q = byId.get(i.dataset.id); try { i.src = await src(q.id + '-' + (S.lang === 'en' && q.en ? 'en' : 'zh')); } catch (x) { i.alt = x.message; } }), { root: $('p-pick'), rootMargin: '500px' });
    hits.forEach(q => {
      const btn = el('button', {}), box = el('article', { className: 'q' });
      const up = () => { const on = has(q.id); btn.textContent = on ? '移除' : '加入'; box.classList.toggle('on', on); };
      btn.onclick = () => { if (has(q.id)) S.items = S.items.filter(it => it.id !== q.id); else S.items.push(hyd({ k: 'q', id: q.id })); touched(); up(); render(); };
      const m = q.zh, i = el('img', { alt: `${q.y} Q${q.n}` }); i.dataset.id = q.id; i.style.width = Math.min(376, m.w / 4) + 'px'; i.style.aspectRatio = m.w + '/' + m.h;
      box.append(el('header', {}, el('b', { textContent: `${q.y} Q${q.n}` }), el('span', { textContent: q.tz + (q.p === 1 ? `・${q.m} 分` : q.pc ? `・答對 ${/%/.test(q.pc) ? q.pc : q.pc + '%'}` : ''), title: q.note || '' }), btn), i); up();
      r.append(box); rio.observe(i);
    });
  }

  /* 網上練習 */
  function quiz() {
    const z = $('quiz'); $('view').hidden = true; z.hidden = false; z.textContent = '';
    const L = S.items.filter(it => it.k === 'g' || (it.q.p === 2 && it.q.a)); let ok = 0, done = 0;
    const sc = el('div', { className: 'score' }), up = () => { sc.firstChild.textContent = `已答 ${done} / ${L.length}，答對 ${ok}`; };
    sc.append(el('span'), el('button', { textContent: '返回列印預覽', onclick: () => { S.quiz = false; render(); } }));
    if (L.some(it => it.k === 'g')) sc.append(el('button', { textContent: '仿題換數字再做', onclick: () => { S.items.forEach(it => { if (it.k === 'g') { it.seed = newSeed(); hyd(it); } }); render(); } }));
    up(); z.append(sc);
    if (!L.length) { z.append(el('p', { className: 'empty', textContent: '題單未有卷二題目或仿題，不能即時批改。' })); return; }
    const o = { ...opts(), p2: 'mc' }, scale = 4.6;
    L.forEach((it, i) => {
      const copy = { ...it, form: 'mc' }, bs = window.Layout.blocks(copy, o, 176), h = bs.reduce((s, b) => s + b.h + 3, 0), wmm = 178, p = new C.Page(); let y = 1;
      bs.forEach((b, t) => { if (!t) p.txt(i + 1 + '.', 0.5, y + b.nb, C.BODY); b.put(p, 0.5, y, 170); y += b.h + 3; });
      const c = el('canvas', { width: wmm * scale * 1.6, height: (h + 2) * scale * 1.6 }); c.style.width = wmm * scale + 'px';
      images(p.keys).then(m => C.draw(c.getContext('2d'), p, scale * 1.6, m), x => { $('warn').hidden = false; $('warn').textContent = x.message; });
      const fb = el('div', { className: 'fb', ariaLive: 'polite' }), key = it.k === 'g' ? it.g.answer : it.q.a.trim(), row = el('div', { className: 'o' });
      for (const x of 'ABCD') row.append(el('button', { textContent: x, onclick: e => {
        const r = x === key; done++; if (r) ok++; up();
        [...row.children].forEach(n => { n.disabled = true; if (n.textContent === key) n.classList.add('r'); }); if (!r) e.target.classList.add('w');
        const en = S.lang === 'en'; let t = r ? '答對。' : `答案是 ${key}。`;
        if (it.k === 'g') {
          if (!r) t += '你的錯誤：' + it.g.options['ABCD'.indexOf(x)][en ? 'en' : 'zh'] + '。';
          const q = new C.Page(); let yy = 1; [[it.g.stem, '']].concat(it.g.steps.map(s => [s.tex, en ? s.en : s.zh])).forEach(([s, w], n) => { const b = C.tex(s, C.BODY); yy += b.a + 1; if (n) q.txt('=', 2, yy, C.BODY); b.put(q, 7, yy); q.txt(w, 90, yy, 3.7, { c: '#444' }); yy += b.d + 2; });
          const d = el('canvas', { width: wmm * scale * 1.6, height: (yy + 1) * scale * 1.6 }); d.style.width = wmm * scale + 'px'; C.draw(d.getContext('2d'), q, scale * 1.6, {});
          fb.append(t, d);
        } else fb.append(t + (it.q.pc ? `全港答對率 ${/%/.test(it.q.pc) ? it.q.pc : it.q.pc + '%'}。` : ''));
      } }));
      z.append(el('div', { className: 'card' }, c, row, fb));
    });
  }

  /* PDF */
  const fname = () => (opts().title.replace(/\s*[\/／|｜]\s*/g, ' ') + (S.fmt === 'hw' ? ' 功課版' : '') + (S.lang === 'bi' ? ' 中英對照' : S.lang === 'en' ? ' Eng' : '')).replace(/[\\:*?"<>|\/]/g, ' ').trim();
  async function pdf() {
    $('pdf').disabled = $('prt').disabled = true; const t = $('st').textContent;
    try { return await C.makePdf(R.pages, images, fname(), (i, n) => { $('st').textContent = `正在製作 PDF：第 ${i} / ${n} 頁`; }); }
    catch (e) { $('warn').hidden = false; $('warn').textContent = 'PDF 製作失敗：' + e.message; }
    finally { $('st').textContent = t; $('pdf').disabled = $('prt').disabled = false; }
  }
  function down(b, n) { const u = URL.createObjectURL(b), a = el('a', { href: u, download: n }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }

  /* 介面 */
  function tab(t) { S.tab = t; document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t)); for (const n of ['whole', 'pick', 'gen', 'list']) $('p-' + n).hidden = n !== t; if (t === 'pick') find(); }
  function syncOpts() {
    document.querySelectorAll('[data-opt] button').forEach(b => b.setAttribute('aria-pressed', S[b.parentNode.dataset.opt] === b.dataset.v));
    for (const n of ['title', 'school', 'time']) if (document.activeElement !== $(n)) $(n).value = S[n]; for (const n of ['cover', 'ans', 'src']) $(n).checked = S[n]; $('cover').disabled = S.fmt === 'hw'; $('src').disabled = S.fmt !== 'hw';
  }
  function whole(p) { const y = +$('wy').value; S.items = DB.filter(q => q.p === p && q.y === y).sort((a, b) => a.n - b.n).map(q => hyd({ k: 'q', id: q.id })); S.whole = `P${p}-${y}`; S.auto = true; S.quiz = false; render(); $('view').scrollTop = 0; }
  const NOCOVER = { '2-2013-zh': 1, '2-2018-zh': 1 }; // 圖庫只有欠封面的掃描檔
  function scans() {
    const b = $('scan'), y = $('wy').value; b.textContent = '';
    for (const p of [1, 2]) for (const l of ['zh', 'en']) { const u = SCAN[`${p}-${y}-${l}`], n = `卷${'一二'[p - 1]}${l === 'zh' ? '中文' : '英文'}${u && NOCOVER[`${p}-${y}-${l}`] ? '（欠封面）' : ''}`; b.append(u ? el('button', { textContent: n, title: NOCOVER[`${p}-${y}-${l}`] ? '掃描檔欠封面，由第 2 頁開始' : '', onclick: () => window.open(encodeURI(u), '_blank', 'noopener') }) : el('span', { className: 'note', style: 'margin:0', textContent: n + '：未有 PDF' })); }
  }
  const years = [...new Set(DB.map(q => q.y))].sort((a, b) => b - a);
  for (const id of ['wy', 'fa', 'fb']) years.forEach(y => $(id).append(new Option(y, y))); $('fa').value = years[years.length - 1]; $('wy').value = 2024;
  $('gt').append(new Option('混合題型', '')); G.types.forEach(t => $('gt').append(new Option(t.zh, t.id)));
  document.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => tab(b.dataset.tab)));
  document.querySelectorAll('[data-opt] button').forEach(b => (b.onclick = () => { S[b.parentNode.dataset.opt] = b.dataset.v; render(); }));
  $('w1').onclick = () => whole(1); $('w2').onclick = () => whole(2); $('wy').onchange = scans;
  $('fp').onchange = () => { topics(); find(); }; for (const i of ['ft', 'fs', 'fa', 'fb']) $(i).onchange = find;
  const addQ = a => { a.filter(q => !has(q.id)).forEach(q => S.items.push(hyd({ k: 'q', id: q.id }))); touched(); render(); find(); };
  $('addall').onclick = () => { if (hits.length <= 60 || confirm(`共 ${hits.length} 題，全部加入？`)) addQ(hits); };
  $('rnd').onclick = () => { const a = hits.filter(q => !has(q.id)), n = Math.max(1, +$('rn').value || 1); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } addQ(a.slice(0, n)); };
  $('gadd').onclick = () => {
    const n = Math.min(40, Math.max(1, +$('gn').value || 1)), t = $('gt').value, seen = new Set(S.items.filter(it => it.k === 'g').map(it => it.g.stem)), ids = G.types.map(z => z.id);
    for (let i = 0; i < n; i++) { let it, k = 0; do { it = hyd({ k: 'g', t: t || ids[i % ids.length], seed: newSeed() }); } while (seen.has(it.g.stem) && ++k < 60); seen.add(it.g.stem); S.items.push(it); }
    touched(); render();
  };
  $('gnew').onclick = () => { S.items.forEach(it => { if (it.k === 'g') { it.seed = newSeed(); hyd(it); } }); render(); };
  $('clr').onclick = () => { S.items = []; touched(); render(); };
  $('sortq').onclick = () => { S.items.sort((a, b) => (a.k === 'g') - (b.k === 'g') || (a.k === 'q' && b.k === 'q' ? a.q.p - b.q.p || a.q.y - b.q.y || a.q.n - b.q.n : 0)); render(); };
  $('save').onclick = () => down(new Blob([JSON.stringify({ tool: KEY, ...S, items: S.items.map(dry) }, null, 1)], { type: 'application/json' }), fname() + ' 題單.json');
  $('open').onclick = () => $('file').click();
  $('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const o = JSON.parse(await f.text()); if (o.tool !== KEY) throw Error('這不是本工具的題單檔'); restore(o); render(); } catch (x) { $('warn').hidden = false; $('warn').textContent = '開啟失敗：' + x.message; } };
  let deb; const later = () => { clearTimeout(deb); deb = setTimeout(render, 350); };
  $('title').oninput = e => { S.title = e.target.value; S.auto = false; later(); }; $('school').oninput = e => { S.school = e.target.value; later(); }; $('time').oninput = e => { S.time = e.target.value; S.auto = false; later(); };
  for (const n of ['cover', 'ans', 'src']) $(n).onchange = e => { S[n] = e.target.checked; render(); };
  $('zoom').onchange = render; $('qz').onclick = () => { S.quiz = !S.quiz; render(); };
  $('pdf').onclick = async () => { const b = await pdf(); if (b) down(b, fname() + '.pdf'); };
  $('prt').onclick = async () => {
    const w = window.open('', '_blank'), b = await pdf();
    if (!b) { if (w) w.close(); return; }
    if (!w) { $('warn').hidden = false; $('warn').textContent = '瀏覽器擋住了新分頁，請改用「下載 PDF」再列印。'; return; }
    w.location = URL.createObjectURL(b);
  };
  if (source.saved) restore(source.saved);
  if (!DB.length) for (const i of ['w1', 'w2', 'addall', 'rnd']) $(i).disabled = true;
  if (window.innerWidth <= 900) $('zoom').value = '0.5';
  topics(); scans(); tab(DB.length ? 'whole' : 'gen'); render();
  window.App = { S, DB, render, opts, pdf, whole, hyd, images, get R() { return R; } };
};
