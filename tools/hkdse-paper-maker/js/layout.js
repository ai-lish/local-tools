/* 把題單排成頁面。 */
(function () {
  'use strict';
  const { PX, BODY, tex, tw, Page } = window.Core;
  const LS = 8.47; // 公開試答題線距（24pt）
  // 卷二原卷每頁首題（由原卷掃描讀出）
  const STD = [1, 4, 8, 12, 16, 19, 22, 25, 28, 31, 34, 37, 40, 43];
  const P2PAGES = {
    2012: [1, 4, 8, 12, 16, 19, 22, 25, 28, 31, 35, 38, 40, 43], 2013: [1, 4, 8, 12, 16, 19, 22, 26, 29, 31, 33, 36, 39, 42],
    2014: [1, 4, 8, 12, 16, 19, 22, 25, 28, 31, 34, 38, 40, 43], 2015: STD, 2016: [1, 4, 8, 11, 15, 18, 21, 24, 28, 31, 34, 37, 40, 43],
    2017: [1, 4, 8, 12, 15, 18, 21, 24, 28, 31, 33, 37, 40, 43], 2018: [1, 4, 7, 11, 15, 18, 21, 24, 28, 31, 33, 36, 40, 43],
    2019: [1, 5, 9, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40, 43], 2020: STD, 2021: [1, 4, 8, 12, 15, 18, 21, 24, 28, 31, 34, 37, 40, 43],
    2022: [1, 5, 9, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40, 43], 2023: STD, 2024: STD, 2025: [1, 4, 8, 12, 15, 18, 21, 25, 28, 31, 34, 37, 40, 43]
  };
  function p1Pages(q) { // 卷一原卷每題佔頁：0 = 與鄰題同頁
    if (q.n <= 6) return 0;
    if (q.n <= 11) return 1;
    if (q.n <= 14) return 2;
    if (q.y === 2016) return q.n <= 18 ? 1 : q.n === 19 ? 2 : 3;
    return q.n <= 16 ? 1 : q.n <= 18 ? 2 : 3;
  }
  const L = (o, zh, en) => (o.lang === 'en' ? en : zh);
  const biL = (o, zh, en) => (o.lang === 'en' ? en : o.lang === 'zh' ? zh : zh + '  ' + en);
  const isLong = (it, o) => (it.k === 'q' && it.q.p === 1) || (it.form ? it.form !== 'mc' : o.p2 === 'long');
  const marks = it => it.mk || (it.k === 'q' && it.q.p === 1 ? it.q.m : 3);

  /* 一題的內容方塊 */
  function blocks(it, o, W) {
    const long = isLong(it, o), out = [];
    if (it.k === 'q') {
      const q = it.q;
      let ls = o.lang === 'bi' ? ['zh', 'en'].filter(l => q[l]) : [q[o.lang] ? o.lang : 'zh'];
      ls.forEach((l, i) => {
        const m = q[l], mask = long && q.p === 2 && q.k === 's' && it.form !== 'keep', half = o.lang === 'bi' && l === 'zh' && m.c && q.k === 's' && it.form !== 'keep', h0 = half ? m.c : mask ? m.lh : m.h; // half：選項不含中文字，只在英文部分印一次
        const k = Math.min(1, W / (m.w / PX)) * (o.k || 1), nb = (m.b < 18 || m.b > 60) ? 30 : m.b;
        const showM = long && q.p === 2 && i === ls.length - 1;
        out.push({ h: h0 / PX * k + (showM ? 6 : 0), nb: nb / PX * k, put(p, x, y, right) {
          p.img(q.id + '-' + l, x, y, k, half ? { ...m, h: m.c } : m, mask && !half);
          if (showM) p.txt(L(o, `（${marks(it)} 分）`, `(${marks(it)} marks)`), right, y + h0 / PX * k + 4, BODY, { a: 'right' });
        } });
      });
      return out;
    }
    const g = it.g, st = tex(g.stem, BODY), bodyX = 10;
    if (long) {
      const pos = /pow$|quot|coprime/.test(g.type) && g.type !== 'negpow' ? 0 : 1;
      const rows = [];
      if (o.lang !== 'en') rows.push(['化簡 ', pos ? '，並以正指數表示答案。' : '。']);
      if (o.lang !== 'zh') rows.push(['Simplify ', pos ? ' and express your answer with positive indices.' : '.']);
      const a = Math.max(st.a, 4), rh = a + st.d + 3.5;
      out.push({ h: rh * rows.length, nb: a, put(p, x, y, right) {
        rows.forEach((r, i) => {
          const yb = y + a + i * rh; let cx = x + bodyX;
          p.txt(r[0], cx, yb, BODY); cx += tw(r[0], BODY) + 1; st.put(p, cx, yb); cx += st.w + 0.6; p.txt(r[1], cx, yb, BODY);
          if (i === rows.length - 1) p.txt(L(o, `（${marks(it)} 分）`, `(${marks(it)} marks)`), right, yb, BODY, { a: 'right' });
        });
      } });
    } else {
      const op = g.options.map(z => tex(z.tex, BODY)), rh = op.map(b => Math.max(8.2, b.a + b.d + 3.4)), a = Math.max(st.a, 4);
      if (o.fmt === 'hw' && op.every(b => b.w < 27)) { // 功課版：四個選項排成一行，省紙
        const oa = Math.max(...op.map(b => b.a)), od = Math.max(...op.map(b => b.d)), y1 = a + st.d + 4.5 + oa;
        out.push({ h: Math.max(16, y1 + od + 2), nb: a, put(p, x, y) {
          st.put(p, x + bodyX, y + a); p.txt('=', x + bodyX + st.w + 1.6, y + a, BODY);
          op.forEach((b, i) => { const cx = x + bodyX + i * 38; p.txt('ABCD'[i] + '.', cx, y + y1, BODY); b.put(p, cx + 7, y + y1); });
        } });
        return out;
      }
      const top = a + st.d + 4.5;
      out.push({ h: top + rh.reduce((s, v) => s + v, 0), nb: a, put(p, x, y) {
        st.put(p, x + bodyX, y + a); p.txt('=', x + bodyX + st.w + 1.6, y + a, BODY);
        let yy = y + top;
        op.forEach((b, i) => { const base = yy + (rh[i] - b.a - b.d) / 2 + b.a; p.txt('ABCD'[i] + '.', x + 21.3, base, BODY); b.put(p, x + 32, base); yy += rh[i]; });
      } });
    }
    return out;
  }
  const SEC = { A1: ['甲部(1)', 'SECTION A(1)'], A2: ['甲部(2)', 'SECTION A(2)'], A: ['甲部', 'SECTION A'], B: ['乙部', 'SECTION B'] };

  function footer(p, o, n, odd) {
    p.txt((o.code ? o.code + '–' : '') + n, 25.7, 283.5, 9.5 * 25.4 / 72);
    p.txt(n, 105, 283.5, BODY, { a: 'center' });
    if (odd) {
      const s = L(o, '續  後  頁', 'Go on to the next page'), x0 = 150, x1 = 181, y0 = 279, y1 = 285.6;
      p.poly([[x0, y0], [x1, y0], [x1, y0 - 2], [x1 + 6, (y0 + y1) / 2], [x1, y1 + 2], [x1, y1], [x0, y1]], 0.35);
      p.txt(s, (x0 + x1 + 3) / 2, 283.5, L(o, 11, 9) * 25.4 / 72, { a: 'center' });
    }
  }
  const NOTE = ['寫於邊界以外的答案，將不予評閱。', 'Answers written in the margins will not be marked.'];
  function frame(o, n) { // 答題簿頁
    const p = new Page(), top = n % 2 ? 52.8 : 29.5, bot = 267;
    p.rect(23.6, top, 164.4, bot - top, 0.35);
    if (n % 2) {
      p.rect(124.5, 12, 63.5, 32, 0.35);
      p.txt(L(o, '姓名：', 'Name:'), 128, 22, BODY); p.line(142, 23, 184, 23, 0.2);
      p.txt(L(o, '班別：', 'Class:'), 128, 35, BODY); p.line(142, 36, 158, 36, 0.2);
      p.txt(L(o, '學號：', 'No.:'), 161, 35, BODY); p.line(174, 36, 184, 36, 0.2);
    }
    const small = 9.5 * 25.4 / 72;
    for (const x of [20.6, 191.2]) {
      const runs = o.lang === 'bi' ? [[0, 105], [1, 200]] : [[o.lang === 'en' ? 1 : 0, 150]];
      for (const [e, cy] of runs) {
        if (e) p.txt(NOTE[1], x + 1.1, cy, small, { a: 'center', rot: -Math.PI / 2 });
        else [...NOTE[0]].forEach((ch, i, a) => {
          const y = cy + (i - a.length / 2) * 4.1;
          if ('，。'.includes(ch)) p.txt(ch, x + 1.6, y - 1.6, small, { a: 'center' }); else p.txt(ch, x, y, small, { a: 'center' });
        });
      }
    }
    p.txt(biL(o, ...NOTE), 105.8, 271.5, small, { a: 'center' });
    footer(p, o, n, n % 2 === 1);
    return { p, top, bot, last: 0 };
  }
  function rules(p, y0, y1, x0, x1, ls) { // y0 起至 y1 的橫線
    let n = 0; for (let y = y0 + ls; y <= y1 + 0.01; y += ls) { p.line(x0, y, x1, y, 0.18, 'rule'); n++; } return n;
  }
  const num = (p, n, x, y) => p.txt(n + '.', x, y, BODY);

  /* 公開試版面：答題簿 */
  function written(items, o, n0, whole) {
    const out = [], NX = 25, X0 = 35, X1 = 185.2, W = 160.3; let pn = n0 - 1;
    const add = () => { const f = frame(o, ++pn); out.push(f); return f; };
    const U = items.map((it, i) => {
      const bs = blocks(it, o, W), q = it.q, first = whole && q && (i === 0 || items[i - 1].q.s !== q.s);
      let pg = it.pg; if (pg == null) pg = it.k === 'q' && q.p === 1 ? (whole ? p1Pages(q) : marks(it) <= 5 ? 0 : marks(it) <= 7 ? 1 : marks(it) <= 11 ? 2 : 3) : 0;
      const sum = first ? items.filter(z => z.q && z.q.s === q.s).reduce((s, z) => s + marks(z), 0) : 0;
      return { it, bs, h: bs.reduce((s, b) => s + b.h + 2, 0), pg, min: (it.ln || (it.k === 'q' && q.p === 1 ? 5 : 4)) * LS, max: it.k === 'q' && q.p === 1 ? 2 : 3,
        head: first ? biL(o, `${SEC[q.s][0]}（${sum} 分）`, `${SEC[q.s][1]} (${sum} marks)`) : null };
    });
    const header = (f, u) => { if (!u.head) return f.top + 4; f.p.txt(u.head, NX, f.top + 6.5, BODY, { b: 1, f: 'sans' }); return f.top + 11; };
    let i = 0, no = o.firstNo || 1;
    while (i < U.length) {
      const u = U[i];
      if (u.pg === 0) {
        const top = (pn + 1) % 2 ? 52.8 : 29.5, H = 267 - top - (u.head ? 11 : 4) - 2;
        let j = i, sum = 0;
        while (j < U.length && j - i < u.max && U[j].pg === 0 && (j === i || !U[j].head) && sum + U[j].h + U[j].min + 3 <= H) { sum += U[j].h + U[j].min + 3; j++; }
        if (j > i) {
          const f = add(); let y = header(f, u); const ex = (H - sum) / (j - i);
          for (; i < j; i++) {
            const v = U[i], y1 = y + v.h + v.min + ex; let yy = y;
            v.bs.forEach((b, t) => { if (!t) num(f.p, no, NX, yy + b.nb); b.put(f.p, NX, yy, X1); yy += b.h + 2; });
            rules(f.p, yy - 1, i === j - 1 ? f.bot - 2 : y1, X0, X1, LS); y = y1 + 3; no++;
          }
          continue;
        }
      }
      let f = add(), y = header(f, u), used = 1;
      u.bs.forEach((b, t) => {
        if (y + b.h > f.bot - 2 && y > f.top + 12) { f = add(); used++; y = f.top + 4; }
        if (!t) num(f.p, no, NX, y + b.nb);
        b.put(f.p, NX, y, X1); y += b.h + 2;
      });
      if (y + LS * 3 > f.bot && (u.pg || 1) <= used) { rules(f.p, y - 1, f.bot - 2, X0, X1, LS); f = add(); used++; y = f.top + 1; }
      rules(f.p, y - 1, f.bot - 2, X0, X1, LS);
      while (used < (u.pg || 1)) { f = add(); used++; rules(f.p, f.top, f.bot - 2, X0, X1, LS); }
      i++; no++;
    }
    const e = out[out.length - 1];
    if (e && !o.more) { e.p.ops = e.p.ops.filter(z => !(z.tag === 'rule' && z.y1 > e.bot - 12)); e.p.txt(biL(o, '– 試卷完 –', 'END OF PAPER'), 105.8, e.bot - 5, BODY, { a: 'center', b: 1 }); }
    return out.map(f => f.p);
  }

  /* 公開試版面：選擇題 */
  function mc(items, o, n0, whole) {
    const out = [], NX = 19.3, W = 176, TOP = 22, BOT = 268; let pn = n0 - 1, i = 0, no = o.firstNo || 1;
    const starts = whole && o.lang !== 'bi' ? new Set(P2PAGES[whole.y] || STD) : null;
    const U = items.flatMap((it, k) => {
      const b = blocks(it, o, W), first = whole && (k === 0 || items[k - 1].q.s !== it.q.s);
      const head = first ? biL(o, ...SEC[it.q.s]) : null, h = b.reduce((s, z) => s + z.h + 3, -3);
      if (b.length > 1 && h * 0.85 > BOT - TOP) return b.map((z, t) => ({ it, b: [z], h: z.h, head: t ? null : head, cont: t > 0 })); // 中英對照一頁放不下：分兩頁
      return { it, b, h, head };
    });
    while (i < U.length) {
      const p = new Page(); pn++; let y = TOP;
      if (whole && i === 0) {
        const a = items.filter(z => z.q.s === 'A').length, b = items.length - a, S = { b: 1, f: 'sans' };
        const t = o.lang === 'en' ? [`There are ${a} questions in Section A and ${b} questions in Section B.`, 'The diagrams in this paper are not necessarily drawn to scale.', 'Choose the best answer for each question.']
          : [`甲部共 ${a} 題，乙部共 ${b} 題。`, '本試卷的附圖不一定依比例繪成。', '選出每題最佳的答案。'];
        t.forEach((s, k) => p.txt(s, NX, y + k * 5.6, 11 * 25.4 / 72, S)); y += 22;
      }
      if (U[i].head) { p.txt(U[i].head, NX, y, BODY, { b: 1, f: 'sans' }); y += 9; }
      const H = BOT - y; let j = i, sum = 0, tight = 7;
      if (starts) { // 原卷同頁的題目放回同一頁；略高時收窄間距或縮小（最多縮至 80%）
        let e = i + 1; while (e < U.length && !starts.has(U[e].it.q.n) && !U[e].head) e++;
        const pg = U.slice(i, e), n = e - i, h = pg.reduce((s, u) => s + u.h, 0), lim = H - 3 * n, k = Math.min(1, lim / h);
        if (k >= 0.8) { tight = 3; if (k < 1) pg.forEach(u => { u.b = blocks(u.it, { ...o, k: k * 0.995 }, W); u.h = u.b.reduce((s, z) => s + z.h + 3, -3); }); }
      }
      while (j < U.length && (j === i || !U[j].head && !(starts && starts.has(U[j].it.q.n)) && sum + U[j].h + tight <= H)) { sum += U[j].h + tight; j++; }
      const end = j === U.length && !o.more, free = Math.max(0, H - sum - (end ? 8 : 0)), n = j - i, g = Math.min(whole ? 60 : 24, free / Math.max(1, n));
      if (sum - tight > H) U[i].b = blocks(U[i].it, { ...o, k: (H - 4) / U[i].h }, W); // 一題高過一頁（中英對照）：縮小
      for (; i < j; i++) {
        U[i].b.forEach((b, t) => { if (!t && !U[i].cont) num(p, no, NX, y + b.nb); b.put(p, NX, y, 185); y += b.h + 3; });
        y += tight - 3 + g; if (!(U[i + 1] && U[i + 1].cont)) no++;
      }
      if (end) p.txt(biL(o, '– 試卷完 –', 'END OF PAPER'), 105, 271, BODY, { a: 'center', b: 1 });
      footer(p, o, pn, pn % 2 === 1 && !end); out.push(p);
    }
    return out;
  }

  /* 封面：按公開試版式排列，不印考評局名稱、版權及條碼 */
  function cover(o, items, whole) {
    const p = new Page(), S = { b: 1, f: 'sans' }, mcOnly = items.every(it => !isLong(it, o)), total = items.reduce((s, it) => s + (isLong(it, o) ? marks(it) : 1), 0);
    const cx = mcOnly ? 105 : 59, en = o.lang === 'en', small = 10.5 * 25.4 / 72;
    p.line(4, 68, 67, 5, 1);
    [o.year || '', L(o, '數學', 'MATHEMATICS'), L(o, '必修部分', 'Compulsory Part')].forEach((s, i) => p.txt(s, 8.5, 24 + i * 5.2, 10 * 25.4 / 72, S));
    if (o.school) p.txt(o.school, cx, 50, BODY, { a: 'center' });
    let y = 70; const tl = o.title.split(/\s*[\/／|｜]\s*/); tl.forEach(s => { p.txt(s, cx, y, Math.min(16 * 25.4 / 72, 100 / Math.max(6, tw(s, 1, S))), { ...S, a: 'center' }); y += 9.5; });
    y += 4;
    const mins = o.time && !(whole && whole.p === 2 && !mcOnly && +o.time === 75) ? String(o.time) : ''; // 卷二改長題目後 75 分鐘不適用
    if (mins) p.txt(biL(o, `時限：${mins} 分鐘`, `Time allowed: ${mins} minutes`), cx, y, BODY, { a: 'center' }), y += 6;
    p.txt(biL(o, `全卷 ${items.length} 題，共 ${total} 分`, `${items.length} questions, ${total} marks`), cx, y, BODY, { a: 'center' });
    const z = mcOnly ? ['宣布開考後，先在答題紙填寫姓名、班別及學號。', '檢查試題有否缺漏，最後一題之後應有「試卷完」字樣。', '各題佔分相等，全部試題均須作答。', '每題只可選一個答案；多選者該題不給分。', '答錯不另扣分。']
      : ['先在本頁填寫姓名、班別及學號。', '各題均須作答，答案寫在預留的橫線上，不可寫於邊界以外。', '除特別指明外，須詳細列出所有算式。', '除特別指明外，數值答案須用真確值，或準確至三位有效數字的近似值表示。', '附圖不一定依比例繪成。'];
    const e = mcOnly ? ['Write your name, class and class number on the answer sheet first.', 'Check that no questions are missing. Look for the words ‘END OF PAPER’ after the last question.', 'All questions carry equal marks. Attempt all questions.', 'Mark only ONE answer for each question.', 'No marks will be deducted for wrong answers.']
      : ['Write your name, class and class number on this page first.', 'Attempt all questions. Write your answers on the lines provided and not in the margins.', 'Unless otherwise specified, all working must be clearly shown.', 'Unless otherwise specified, numerical answers should be exact or correct to 3 significant figures.', 'The diagrams are not necessarily drawn to scale.'];
    y = 128; const X = 24, WW = mcOnly ? 160 : 80;
    for (const [on, hd, arr] of [[!en, '考生須知', z], [o.lang !== 'zh', 'INSTRUCTIONS', e]]) {
      if (!on) continue;
      p.txt(hd, X, y, small, S); y += 8;
      arr.forEach((s, i) => { p.txt(hd === 'INSTRUCTIONS' ? `(${i + 1})` : `（${'一二三四五六'[i]}）`, X, y, small); for (const ln of wrap(s, small, WW - 10)) { p.txt(ln, X + 10, y, small); y += 5; } y += 2.6; });
      y += 4;
    }
    const bx = 122, by = mcOnly ? 95 : 10;
    if (!mcOnly) {
      p.line(114.5, 9, 114.5, 273, 0.6);
      p.rect(bx, by, 76, 31, 0.6); p.rect(bx + 1.2, by + 1.2, 73.6, 28.6, 0.25);
      p.txt(L(o, '姓名', 'Name'), bx + 5, by + 12, BODY); p.line(bx + 19, by + 13, bx + 70, by + 13, 0.2);
      p.txt(L(o, '班別', 'Class'), bx + 5, by + 24, BODY); p.line(bx + 19, by + 25, bx + 38, by + 25, 0.2);
      p.txt(L(o, '學號', 'No.'), bx + 42, by + 24, BODY); p.line(bx + 55, by + 25, bx + 70, by + 25, 0.2);
      // 計分表
      const n = items.length, col = n > 24 ? 2 : 1, per = Math.ceil(n / col), rh = Math.min(8, 200 / (per + 2)), cw = 76 / col; let ty = 50;
      for (let c = 0; c < col; c++) {
        const x = bx + c * cw, cnt = Math.min(per, n - c * per), rows = cnt + 1, w = [cw * 0.34, cw * 0.33, cw * 0.33];
        for (let r = 0; r <= rows; r++) p.line(x, ty + r * rh, x + cw, ty + r * rh, 0.2);
        let vx = x; for (let k = 0; k <= 3; k++) { p.line(vx, ty, vx, ty + rows * rh, 0.2); vx += w[k] || 0; }
        const cell = (s, k, r) => p.txt(s, x + w.slice(0, k).reduce((a, b) => a + b, 0) + w[k] / 2, ty + (r + 0.5) * rh + 1.3, Math.min(small, rh * 0.62), { a: 'center' });
        [L(o, '題號', 'Question'), L(o, '滿分', 'Max.'), L(o, '得分', 'Marks')].forEach((s, k) => cell(s, k, 0));
        for (let r = 0; r < cnt; r++) { const k = c * per + r; cell(k + 1, 0, r + 1); cell(isLong(items[k], o) ? marks(items[k]) : 1, 1, r + 1); }
      }
      p.txt(biL(o, '總分', 'Total') + `:              / ${total}`, bx, ty + (per + 1) * rh + 8, BODY, S);
    }
    p.txt((o.code ? o.code + '–' : '') + 1, 25.7, 283.5, 9.5 * 25.4 / 72); p.txt('1', 105, 283.5, BODY, { a: 'center' });
    return p;
  }
  function wrap(s, size, w, o) {
    const out = []; let cur = '';
    for (const t of s.match(/[A-Za-z0-9’‘'().,%–\-\/+×−]+\s*|./gu) || []) {
      if (cur && tw((cur + t).trimEnd(), size, o) > w && !/^[，。；：、）」]/.test(t)) { out.push(cur.trimEnd()); cur = t; } else cur += t;
    }
    if (cur.trim()) out.push(cur.trimEnd());
    return out;
  }

  /* 功課版 */
  function homework(items, o) {
    const out = [], NX = 20, X1 = 190, TOP = 16, BOT = 280, S = { b: 1, f: 'sans' }; let p, y;
    const add = () => { p = new Page(); out.push(p); y = TOP; };
    add();
    if (o.school) { p.txt(o.school, 105, y + 3, BODY, { a: 'center' }); y += 7; }
    o.title.split(/\s*[\/／|｜]\s*/).forEach(s => { p.txt(s, 105, y + 4, 15 * 25.4 / 72, { ...S, a: 'center' }); y += 8; });
    y += 5;
    const fs = [[L(o, '姓名', 'Name'), 50], [L(o, '班別', 'Class'), 22], [L(o, '學號', 'No.'), 16], [L(o, '日期', 'Date'), 26]]; let x = NX;
    fs.forEach(([s, w]) => { p.txt(s, x, y, BODY); x += tw(s, BODY) + 1.5; p.line(x, y + 1, x + w, y + 1, 0.2); x += w + 3; });
    const total = items.reduce((s, it) => s + (isLong(it, o) ? marks(it) : 1), 0);
    y += 7; p.txt(biL(o, `共 ${items.length} 題，滿分 ${total} 分`, `${items.length} questions, ${total} marks`), NX, y, 10 * 25.4 / 72); p.txt(biL(o, '得分：______', 'Score: ______'), X1, y, 10 * 25.4 / 72, { a: 'right' });
    y += 3; p.line(NX, y, X1, y, 0.35); y += 6;
    items.forEach((it, i) => {
      const long = isLong(it, o), bs = blocks(it, o, X1 - NX), h = bs.reduce((s, b) => s + b.h + 2, 0);
      const ln = it.ln != null ? it.ln : long ? (it.k === 'q' && it.q.p === 1 ? Math.max(5, Math.round(marks(it) * 1.8)) : 5) : 0;
      const first = bs[0].h + (long ? Math.min(3, ln) * 8 : 0), fit = h + Math.min(3, ln) * 8;
      if (y + Math.min(fit, BOT - TOP) > BOT && y + (bs.length > 1 && h > 120 ? first : fit) > BOT && y > TOP + 1) add();
      bs.forEach((b, t) => {
        if (t && y + b.h > BOT) add();
        if (!t) {
          num(p, i + 1, NX, y + b.nb);
          if (!long) p.rect(NX - 0.3, y + b.nb + 3.4, 7, 7, 0.25);
          if (o.src && it.k === 'q') p.txt(`${it.q.y} P${it.q.p} Q${it.q.n}`, X1, y - 0.8, 6.5 * 25.4 / 72, { a: 'right', c: '#555' });
        }
        b.put(p, NX, y, NX + 160.3); y += b.h + 2;
      });
      if (long) for (let k = 0; k < ln; k++) { if (y + 8 > BOT) add(); y += 8; p.line(NX + 10, y, X1, y, 0.18); }
      y += long ? 7 : 6;
    });
    out.forEach((q, i) => q.txt(`${i + 1} / ${out.length}`, 105, 289, 9 * 25.4 / 72, { a: 'center' }));
    return out;
  }

  /* 答案頁（老師用） */
  function answers(items, o) {
    const out = [], X0 = 18, X1 = 192, S = { b: 1, f: 'sans' }, F = 10 * 25.4 / 72, en = o.lang === 'en'; let p, y;
    const add = () => { p = new Page(); out.push(p); y = 20; };
    add(); p.txt(L(o, '答案及題目資料（教師用）', 'Answers and question details (teacher)'), X0, y, BODY, S); y += 5; p.txt(o.title, X0, y + 1, F); y += 6;
    const C = [[X0, 'n', '題號', 'No.'], [31, 's', '來源', 'Source'], [62, 't', '課題', 'Topic'], [140, 'm', '分', 'Marks'], [152, 'a', '答案', 'Answer'], [176, 'p', '答對率', 'Correct']];
    const hd = () => { C.forEach(c => p.txt(en ? c[3] : c[2], c[0], y, F * 0.95, S)); p.line(X0, y + 1.6, X1, y + 1.6, 0.3); y += 6.2; };
    hd();
    const gens = [];
    items.forEach((it, i) => {
      const long = isLong(it, o); let h = 5.4, b = null, a = '';
      if (it.k === 'g') { gens.push([i + 1, it]); if (long) { b = tex(it.g.options.find(z => z.ok).tex, F); h = Math.max(h, b.a + b.d + 2.4); } else a = it.g.answer; }
      else a = it.q.p === 2 ? it.q.a || '—' : L(o, '見評卷參考', 'see marking');
      if (y + h > 280) { add(); hd(); }
      const yb = y + (b ? Math.max(0, b.a - 2.5) : 0);
      p.txt(i + 1, X0, yb, F); p.txt(it.k === 'q' ? `${it.q.y} ${en ? 'P' : '卷'}${en ? it.q.p : '一二'[it.q.p - 1]} Q${it.q.n}` : L(o, '仿題', 'Generated'), 31, yb, F);
      let t = it.k === 'q' ? (en ? it.q.te || it.q.tz : it.q.tz) : L(o, it.zh, it.en); while (tw(t, F) > 75) t = t.slice(0, -2) + '…'.slice(0, 1);
      p.txt(t, 62, yb, F); p.txt(long ? marks(it) : 1, 142, yb, F);
      if (b) b.put(p, 152, yb); else p.txt(a, 152, yb, F);
      const pc = it.k === 'q' && it.q.p === 2 && it.q.pc; if (pc) p.txt(/%/.test(pc) ? pc : pc + '%', 178, yb, F);
      y += h;
    });
    if (gens.length) {
      if (y > 235) add(); else y += 6;
      p.txt(L(o, '仿題解法', 'Solutions to generated questions'), X0, y, BODY, S); y += 8;
      const G = 9 * 25.4 / 72;
      for (const [n, it] of gens) {
        const g = it.g, rows = [[tex(g.stem, F), '', '']].concat(g.steps.map(s => [tex(s.tex, F), s.zh, s.en])), long = isLong(it, o);
        const wr = long ? [] : g.options.map((z, k) => [z, k]).filter(z => !z[0].ok).map(([z, k]) => `${'ABCD'[k]}${en ? ': ' : '：'}` + (en ? z.en : z.zh)).join(en ? ';  ' : '；');
        const wl = long ? [] : wrap(L(o, '常見錯誤　', 'Common errors  ') + wr, G, X1 - 31), H = rows.reduce((s, r) => s + r[0].a + r[0].d + 2.6, 0) + wl.length * 4.4 + 4;
        if (y + H > 282) add();
        rows.forEach((r, k) => {
          const b = r[0]; y += b.a; if (!k) p.txt(n + '.', X0, y, F); else p.txt('=', 28, y, F);
          b.put(p, 33, y); if (k) p.txt(en ? r[2] : r[1], 110, y, G, { c: '#444' }); y += b.d + 2.6;
        });
        y += 1; wl.forEach(s => { p.txt(s, 31, y + 1, G, { c: '#444' }); y += 4.4; }); y += 3;
      }
    }
    return out;
  }

  /* 主程序：傳回頁面及題號次序 */
  function build(items, o) {
    if (!items.length) return { pages: [], items };
    let order = items, pages = [];
    if (o.fmt === 'hw') pages = homework(items, o);
    else {
      const M = items.filter(it => !isLong(it, o)), Wt = items.filter(it => isLong(it, o)), wh = o.whole;
      const lf = M.length && Wt.length && isLong(items[0], o); order = lf ? Wt.concat(M) : M.concat(Wt);
      if (o.cover) pages.push(cover(o, order, wh));
      const parts = lf ? [[written, Wt], [mc, M]] : [[mc, M], [written, Wt]]; let no = 1;
      for (const [fn, a] of parts) if (a.length) { pages = pages.concat(fn(a, { ...o, firstNo: no, more: a === parts[0][1] && parts[1][1].length > 0 }, pages.length + 1, wh)); no += a.length; }
    }
    if (o.ans) pages = pages.concat(answers(order, o));
    return { pages, items: order };
  }
  window.Layout = { build, blocks, isLong, marks, wrap };
})();
