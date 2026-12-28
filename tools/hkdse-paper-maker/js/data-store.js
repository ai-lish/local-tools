/* 本機版的資料來源：由使用者自行匯入資料檔，存放在這個瀏覽器的本機資料庫。
   本工具不附題目，亦不會上載任何內容。未匯入時仍可使用仿題。 */
(function () {
  'use strict';
  const DB_NAME = 'local-tools-hkdse-paper-maker', TOOL = 'hkdse-paper-data';
  const $ = id => document.getElementById(id), say = (t, bad) => { $('dstat').textContent = t; $('dstat').classList.toggle('bad', !!bad); };

  const done = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const end = t => new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error || Error('儲存中斷')); });
  function open() {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('data'); r.result.createObjectStore('prefs'); };
    return done(r);
  }

  /* 匯入檔只接受預期的格式，避免夾帶其他內容 */
  const num = v => typeof v === 'number' && isFinite(v) && v >= 0, str = v => typeof v === 'string';
  const pic = m => m && num(m.w) && num(m.h) && num(m.b) && m.w > 0 && m.h > 0 &&
    (m.c == null || num(m.c) && m.c <= m.h);
  const crop = m => pic(m) && num(m.lh) && m.lh > 0 && m.lh <= m.h &&
    num(m.xA) && num(m.yA) && num(m.mx) && m.xA <= m.mx && m.mx <= m.w && m.yA <= m.h;
  const packOf = (q, l) => q.id.slice(0, 7) + '-' + l;
  function check(o) {
    if (!o || o.tool !== TOOL) throw Error('這不是出卷工具的資料檔。');
    if (o.version !== 1) throw Error('資料檔版本不符，請重新下載資料檔。');
    if (!Array.isArray(o.DB) || !o.DB.length || !o.packs || typeof o.packs !== 'object') throw Error('資料檔不完整。');
    const ids = new Set(); let miss = 0;
    for (const q of o.DB) {
      const m = q && str(q.id) && /^P([12])-(20\d\d)Q(\d\d)$/.exec(q.id);
      const invalidOptional = q && ((q.te != null && !str(q.te)) ||
        (q.a != null && !str(q.a)) ||
        (q.pc != null && !str(q.pc) && !(typeof q.pc === 'number' && isFinite(q.pc))) ||
        (q.k != null && !str(q.k)) ||
        (q.m != null && !num(q.m)));
      const invalidMarks = q && q.p === 1 && (!num(q.m) || q.m <= 0);
      const invalidCrop = q && q.p === 2 && q.k === 's' &&
        (!crop(q.zh) || (q.en && !crop(q.en)));
      if (!m || ids.has(q.id) || q.p !== +m[1] || q.y !== +m[2] || q.n !== +m[3] || !/^(A1|A2|A|B)$/.test(q.s) || !str(q.tz) || !pic(q.zh) || (q.en && !pic(q.en)) || invalidOptional || invalidMarks || invalidCrop) throw Error('題目記錄格式不符：' + (q && q.id));
      ids.add(q.id);
      for (const l of q.en ? ['zh', 'en'] : ['zh']) { const p = o.packs[packOf(q, l)]; if (!p || !p[q.id + '-' + l]) miss++; }
    }
    if (miss) throw Error(`資料檔欠 ${miss} 張題圖，沒有匯入。`);
    for (const n in o.packs) {
      if (!/^P[12]-20\d\d-(zh|en)$/.test(n)) throw Error('題圖分組名稱不符：' + n);
      for (const k in o.packs[n]) if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/]+=*$/.test(o.packs[n][k])) throw Error('題圖格式不符：' + k);
    }
    const SCAN = {};
    for (const k in o.SCAN || {}) if (/^[12]-20\d\d-(zh|en)$/.test(k) && /^https:\/\/drive\.google\.com\/file\/d\/[\w-]+\/view$/.test(o.SCAN[k])) SCAN[k] = o.SCAN[k];
    return { DB: o.DB, SCAN, made: str(o.made) ? o.made : '' };
  }

  async function start() {
    let d = null, index = null, saved = null;
    try {
      d = await open(); const t = d.transaction(['data', 'prefs']);
      [index, saved] = await Promise.all([done(t.objectStore('data').get('index')), done(t.objectStore('prefs').get('last'))]);
    } catch (e) { say('這個瀏覽器不能儲存資料（可能是無痕模式），只可使用仿題。', true); $('dimp').disabled = true; }
    const get = async n => { const p = await done(d.transaction('data').objectStore('data').get('pack:' + n)); if (!p) throw Error('未有這份題圖，請重新匯入資料檔（' + n + '）。'); return p; };
    window.startPaperTool({
      kind: 'import', DB: index ? index.DB : [], SCAN: index ? index.SCAN : {}, saved, pack: get,
      save: o => { try { if (d) d.transaction('prefs', 'readwrite').objectStore('prefs').put(o, 'last'); } catch (e) { /* 儲存不到設定不影響出卷 */ } }
    });
    if (!d) return;
    if (index) { const y = index.DB.map(q => q.y); say(`已匯入 ${index.DB.length} 題（${Math.min(...y)}–${Math.max(...y)}）${index.made ? '，資料日期 ' + index.made : ''}`); $('dimp').textContent = '更換資料檔'; $('dimp').classList.remove('pri'); $('dclr').hidden = false; }
    else say('未匯入題目資料，現時只可使用仿題。資料檔由你自行保管，只會存放在這個瀏覽器，不會上載。');

    $('dimp').onclick = () => $('dfile').click();
    $('dfile').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      $('dimp').disabled = true; say('正在匯入，請稍候…');
      try {
        let o; try { o = JSON.parse(await f.text()); } catch (x) { throw Error('讀不到這個檔案，它不是有效的資料檔。'); }
        const idx = check(o), t = d.transaction('data', 'readwrite'), s = t.objectStore('data');
        s.clear(); s.put(idx, 'index'); for (const n in o.packs) s.put(o.packs[n], 'pack:' + n);
        await end(t); location.reload();
      } catch (x) { say((x.name === 'QuotaExceededError' ? '這個瀏覽器的儲存空間不足。' : x.message) + (index ? '原有資料沒有改變。' : ''), true); $('dimp').disabled = false; }
    };
    $('dclr').onclick = async () => {
      if (!confirm('清除這個瀏覽器內的題目資料和題單？你的資料檔不受影響，可以再次匯入。')) return;
      try { const t = d.transaction(['data', 'prefs'], 'readwrite'); t.objectStore('data').clear(); t.objectStore('prefs').clear(); await end(t); location.reload(); } catch (x) { say('清除失敗：' + x.message, true); }
    };
  }
  window.PaperDataCheck = check; // 供測試使用
  start();
})();
