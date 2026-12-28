/* 版面引擎、數式繪製、PDF 輸出。所有座標以 mm 為單位；預覽與 PDF 用同一套繪圖程式。 */
(function () {
  'use strict';
  const PX = 200 / 25.4; // 題圖為 200 dpi
  const SERIF = '"Times New Roman","Songti TC","PMingLiU","MingLiU","Noto Serif TC",serif';
  const SANS = '"Helvetica Neue","PingFang HK","Microsoft JhengHei","Noto Sans TC",Arial,sans-serif';
  const PT = 25.4 / 72, BODY = 12 * PT;
  const mctx = document.createElement('canvas').getContext('2d');

  function font(o, px) { return (o.i ? 'italic ' : '') + (o.b ? 'bold ' : '') + px + 'px ' + (o.f === 'sans' ? SANS : SERIF); }
  function tw(s, size, o) { mctx.font = font(o || {}, 100); return mctx.measureText(s).width * size / 100; }

  /* ---------- 數式（LaTeX 子集） ---------- */
  function hbox(list) {
    let w = 0, a = 0, d = 0; const at = [];
    for (const b of list) { at.push(w); w += b.w; a = Math.max(a, b.a); d = Math.max(d, b.d); }
    return { w, a, d, put(p, x, y) { list.forEach((b, i) => b.put && b.put(p, x + at[i], y)); } };
  }
  const gap = w => ({ w, a: 0, d: 0 });
  function glyph(s, S, o) {
    return { w: tw(s, S, o) + (o && o.i ? S * 0.03 : 0), a: S * 0.68, d: S * (/[()gpqy]/.test(s) ? 0.2 : 0.02), put(p, x, y) { p.txt(s, x, y, S, o); } };
  }
  function tex(src, S) {
    let i = 0;
    const ws = () => { while (src[i] === ' ') i++; };
    function group(S2, sup) { ws(); if (src[i] !== '{') throw Error('tex { ' + src); i++; const b = seq('}', S2, sup); i++; return b; }
    function paren(inner, S2) {
      if (inner.a + inner.d < S2 * 1.05) return hbox([glyph('(', S2), inner, glyph(')', S2)]);
      const pw = S2 * 0.34, a = inner.a + S2 * 0.1, d = inner.d + S2 * 0.1;
      const side = m => ({ w: pw, a, d, put(p, x, y) { p.paren(x + pw * (m ? 0.2 : 0.8), y - a, y + d, pw * 0.55 * (m ? 1 : -1), S2 * 0.05); } });
      return hbox([side(0), inner, side(1)]);
    }
    function atom(S2, sup) {
      ws();
      if (src.startsWith('\\frac', i)) {
        i += 5; const s3 = sup ? S2 * 0.85 : S2, n = group(s3, sup), m = group(s3, sup);
        const w = Math.max(n.w, m.w) + S2 * 0.2, ax = S2 * 0.24, g = S2 * 0.14;
        return { w: w + S2 * 0.1, a: ax + g + n.d + n.a, d: -ax + g + m.a + m.d + S2 * 0.04,
          put(p, x, y) { x += S2 * 0.05; n.put(p, x + (w - n.w) / 2, y - ax - g - n.d); m.put(p, x + (w - m.w) / 2, y - ax + g + m.a + S2 * 0.04); p.line(x, y - ax, x + w, y - ax, S2 * 0.045); } };
      }
      if (src.startsWith('\\left(', i)) { i += 6; const b = seq('\\right)', S2, sup); i += 7; return paren(b, S2); }
      if (src.startsWith('\\cdot', i)) { i += 5; return hbox([gap(S2 * 0.14), glyph('·', S2), gap(S2 * 0.14)]); }
      if (src.startsWith('\\alpha', i)) { i += 6; return glyph('α', S2, { i: 1 }); }
      const m = /^\d+/.exec(src.slice(i));
      if (m) { i += m[0].length; return glyph(m[0], S2); }
      const c = src[i++];
      if (c === '+' || c === '-' || c === '=') {
        const g = glyph(c === '-' ? '−' : c, S2);
        return sup ? g : hbox([gap(S2 * 0.18), g, gap(S2 * 0.18)]);
      }
      if (/[a-z]/i.test(c)) return glyph(c, S2, { i: 1 });
      return glyph(c, S2);
    }
    function seq(end, S2, sup) {
      const out = [];
      for (;;) {
        ws();
        if (end ? src.startsWith(end, i) : i >= src.length) break;
        if (i >= src.length) throw Error('tex end ' + src);
        if (src[i] === '^') {
          i++; const e = group(S2 * 0.68, true), b = out.pop();
          const up = Math.max(S2 * 0.36, b.a - S2 * 0.68 * 0.42) + (e.d > S2 * 0.05 ? e.d : 0);
          out.push({ w: b.w + e.w + S2 * 0.06, a: Math.max(b.a, up + e.a), d: b.d, put(p, x, y) { b.put(p, x, y); e.put(p, x + b.w + S2 * 0.05, y - up); } });
        } else out.push(atom(S2, sup));
      }
      return hbox(out);
    }
    return seq('', S, false);
  }

  /* ---------- 頁 ---------- */
  class Page {
    constructor() { this.ops = []; this.keys = new Set(); }
    txt(s, x, y, size, o) { this.ops.push({ t: 'x', s: String(s), x, y, size, o: o || {} }); }
    line(x1, y1, x2, y2, w, tag) { this.ops.push({ t: 'l', x1, y1, x2, y2, w: w || 0.2, tag }); }
    rect(x, y, w, h, lw) { this.ops.push({ t: 'r', x, y, w, h, lw: lw || 0.25 }); }
    poly(pts, lw) { this.ops.push({ t: 'p', pts, lw: lw || 0.25 }); }
    paren(x, y1, y2, b, w) { this.ops.push({ t: 'c', x, y1, y2, b, w }); }
    img(key, x, y, k, m, long) { this.keys.add(key); this.ops.push({ t: 'i', key, x, y, k, m, long }); }
  }
  function draw(ctx, page, s, images) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    const order = o => (o.t === 'i' ? 0 : 1); // 題圖先畫，文字及橫線在上
    for (const o of page.ops.slice().sort((a, b) => order(a) - order(b))) {
      ctx.fillStyle = ctx.strokeStyle = (o.o && o.o.c) || '#000';
      if (o.t === 'x') {
        ctx.font = font(o.o, o.size * s); ctx.textAlign = o.o.a || 'left'; ctx.textBaseline = 'alphabetic';
        if (o.o.rot) { ctx.save(); ctx.translate(o.x * s, o.y * s); ctx.rotate(o.o.rot); ctx.fillText(o.s, 0, 0); ctx.restore(); }
        else ctx.fillText(o.s, o.x * s, o.y * s);
      } else if (o.t === 'l') { ctx.lineWidth = Math.max(0.6, o.w * s); ctx.beginPath(); ctx.moveTo(o.x1 * s, o.y1 * s); ctx.lineTo(o.x2 * s, o.y2 * s); ctx.stroke(); }
      else if (o.t === 'r') { ctx.lineWidth = Math.max(0.6, o.lw * s); ctx.strokeRect(o.x * s, o.y * s, o.w * s, o.h * s); }
      else if (o.t === 'p') { ctx.lineWidth = Math.max(0.6, o.lw * s); ctx.beginPath(); o.pts.forEach((q, i) => ctx[i ? 'lineTo' : 'moveTo'](q[0] * s, q[1] * s)); ctx.closePath(); ctx.stroke(); }
      else if (o.t === 'c') { ctx.lineWidth = Math.max(0.6, o.w * s); ctx.beginPath(); ctx.moveTo(o.x * s, o.y1 * s); ctx.quadraticCurveTo((o.x + o.b * 1.9) * s, (o.y1 + o.y2) / 2 * s, o.x * s, o.y2 * s); ctx.stroke(); }
      else if (o.t === 'i') {
        const im = images[o.key]; if (!im) continue;
        const h = o.long ? o.m.lh : o.m.h, u = o.k / PX * s;
        if (h > 0) ctx.drawImage(im, 0, 0, o.m.w, h, o.x * s, o.y * s, o.m.w * u, h * u);
        if (o.long && h > o.m.yA) { ctx.fillStyle = '#fff'; ctx.fillRect(o.x * s + (o.m.xA - 6) * u, o.y * s + o.m.yA * u, (o.m.mx - o.m.xA + 6) * u, (h - o.m.yA) * u + 1); }
      }
    }
  }

  /* ---------- PDF ---------- */
  async function deflate(u8) {
    const st = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(st).arrayBuffer());
  }
  async function makePdf(pages, getImages, title, onStep) {
    const DPI = 300, W = 2480, H = 3508, s = DPI / 25.4;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true, alpha: false });
    const enc = new TextEncoder(), parts = []; let pos = 0; const off = [];
    const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); pos += b.length; };
    const obj = (n, body, stream) => {
      off[n] = pos; put(n + ' 0 obj\n' + body);
      if (stream) { put('\nstream\n'); put(stream); put('\nendstream'); }
      put('\nendobj\n');
    };
    put('%PDF-1.5\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
    const kids = [];
    for (let p = 0; p < pages.length; p++) {
      if (onStep) onStep(p + 1, pages.length);
      const images = await getImages(pages[p].keys);
      draw(ctx, pages[p], s, images);
      const d = ctx.getImageData(0, 0, W, H).data, row = W >> 1, g = new Uint8Array(row * H);
      for (let i = 0, j = 0; j < g.length; j++, i += 8) {
        const a = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8, b = (d[i + 4] * 77 + d[i + 5] * 150 + d[i + 6] * 29) >> 8;
        g[j] = (((a * 15 + 127) / 255 | 0) << 4) | ((b * 15 + 127) / 255 | 0);
      }
      const z = await deflate(g), n = 4 + p * 3; kids.push(n + ' 0 R');
      const c = 'q 595.276 0 0 841.89 0 0 cm /I Do Q';
      obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.276 841.89]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>>>`);
      obj(n + 1, `<</Length ${c.length}>>`, enc.encode(c));
      obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceGray/BitsPerComponent 4/Filter/FlateDecode/Length ${z.length}>>`, z);
      await new Promise(r => setTimeout(r));
    }
    obj(1, '<</Type/Catalog/Pages 2 0 R>>');
    obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${kids.join(' ')}]>>`);
    let hex = 'FEFF'; for (const ch of title) for (let k = 0; k < ch.length; k++) hex += ch.charCodeAt(k).toString(16).padStart(4, '0');
    obj(3, `<</Title<${hex.toUpperCase()}>>>`);
    const N = 4 + pages.length * 3, x = pos;
    put(`xref\n0 ${N}\n0000000000 65535 f \n`);
    for (let n = 1; n < N; n++) put(String(off[n]).padStart(10, '0') + ' 00000 n \n');
    put(`trailer\n<</Size ${N}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${x}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  window.Core = { PX, PT, BODY, tex, tw, Page, draw, makePdf };
})();
