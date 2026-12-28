(function (root) {
  'use strict';

  var types = [
    { id: 'powq', zh: '冪的冪再相除', en: 'Power of a power, then divide' },
    { id: 'negpow', zh: '負指數化為正指數', en: 'Negative index to positive index' },
    { id: 'linpow', zh: '含 n 的指數：乘積的冪', en: 'Index with n: power of a product' },
    { id: 'coprime', zh: '大指數：不同底數相乘', en: 'Large indices: product of different bases' },
    { id: 'bignum', zh: '大指數：相同底數相除', en: 'Large indices: quotient of the same base' },
    { id: 'linquot', zh: '含 n 的指數：商', en: 'Index with n: quotient' },
    { id: 'negden', zh: '分母含負指數', en: 'Negative index in the denominator' },
    { id: 'samepow', zh: '含 n 的指數：不同底數相乘', en: 'Index with n: product of different bases' }
  ];

  var VARS = ['x', 'y', 'a', 'b', 'm', 'k', '\\alpha'];
  var PRIMES = [2, 3, 5, 7];
  var U4 = [111, 222, 333];
  var U5 = [111, 222, 333, 444, 555, 666, 777, 888];
  for (var u0 = 120; u0 <= 330; u0 += 10) U4.push(u0);

  function lcg(seed) {
    return function () {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  function ri(r, a, b) { return a + Math.floor(r() * (b - a + 1)); }
  function pick(r, a) { return a[Math.floor(r() * a.length)]; }
  function shuffle(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a; }

  /* Linear polynomials are [constant, coefficient of n]. */
  function padd(x, y) { return [x[0] + y[0], x[1] + y[1]]; }
  function psub(x, y) { return [x[0] - y[0], x[1] - y[1]]; }
  function pmul(x, k) { return [x[0] * k, x[1] * k]; }
  function lf(p) {
    var c = p[0], b = p[1];
    if (!b) return String(c);
    var s = b === 1 ? 'n' : b === -1 ? '-n' : b + 'n';
    if (c > 0) s += '+' + c;
    else if (c < 0) s += '-' + (-c);
    return s;
  }
  function pw(base, e) {
    var s = String(e);
    if (s === '1') return String(base);
    if (s === '0') return '1';
    return base + '^{' + s + '}';
  }
  function mono(n, d, v, e) {
    var g = gcd(n, d);
    n /= g; d /= g;
    var top = n === 1 ? '' : String(n);
    var bot = d === 1 ? '' : String(d);
    if (e > 0) top += pw(v, e);
    if (e < 0) bot += pw(v, -e);
    if (!top) top = '1';
    return bot ? '\\frac{' + top + '}{' + bot + '}' : top;
  }
  function frac1(base, e) { return '\\frac{1}{' + pw(base, e) + '}'; }
  function powTex(base, p) {
    if (!p[1]) {
      if (!p[0]) return '1';
      if (p[0] < 0) return '\\frac{1}{' + pw(base, -p[0]) + '}';
    }
    return pw(base, lf(p));
  }

  /* Canonical values: products of prime powers and variable powers. */
  function factor(n) {
    var f = {}, d;
    for (d = 2; d * d <= n; d++) {
      while (n % d === 0) { f[d] = (f[d] || 0) + 1; n /= d; }
    }
    if (n > 1) f[n] = (f[n] || 0) + 1;
    return f;
  }
  function vempty() { return { z: false, m: {} }; }
  function vzero() { return { z: true, m: {} }; }
  function vadd(v, base, p, s) {
    var q = v.m[base] || [0, 0];
    v.m[base] = [q[0] + s * p[0], q[1] + s * p[1]];
    return v;
  }
  function vnum(n, p) {
    var v = vempty(), f = factor(n);
    for (var k in f) vadd(v, String(k), p, f[k]);
    return v;
  }
  function vvar(name, p) { return vadd(vempty(), name, p, 1); }
  function vrat(n, d) {
    var v = vempty(), f = factor(n), k;
    for (k in f) vadd(v, String(k), [f[k], 0], 1);
    f = factor(d);
    for (k in f) vadd(v, String(k), [f[k], 0], -1);
    return v;
  }
  function vmul(a, b) {
    if (a.z || b.z) return vzero();
    var v = vempty(), k;
    for (k in a.m) vadd(v, k, a.m[k], 1);
    for (k in b.m) vadd(v, k, b.m[k], 1);
    return v;
  }
  function vkey(v) {
    if (v.z) return '0';
    return '1|' + Object.keys(v.m).sort().map(function (k) {
      return k + ':' + v.m[k][0] + ',' + v.m[k][1];
    }).join('|');
  }
  function mon(n, d, v, e) {
    return { tex: mono(n, d, v, e), key: vkey(vmul(vrat(n, d), vvar(v, [e, 0]))) };
  }
  function wrong(o, zh, en) { o.zh = zh; o.en = en; return o; }

  function finish(type, stem, right, wrongs, steps, vars, r) {
    var seen = new Set([right.key]), ws = [];
    shuffle(wrongs.filter(Boolean), r).forEach(function (w) {
      if (ws.length < 3 && !seen.has(w.key)) { seen.add(w.key); ws.push(w); }
    });
    if (ws.length < 3) return null;
    var all = shuffle([right].concat(ws), r);
    var options = all.map(function (o) {
      return { tex: o.tex, ok: o === right, zh: o === right ? '' : o.zh, en: o === right ? '' : o.en };
    });
    return {
      type: type,
      stem: stem,
      options: options,
      answer: 'ABCD'[options.map(function (o) { return o.ok; }).indexOf(true)],
      steps: steps,
      vars: vars
    };
  }

  function powq(r) {
    var v = pick(r, VARS), a = ri(r, 2, 6);
    var k = ri(r, 2, a <= 3 ? 4 : 3), p = ri(r, 2, 9), q = ri(r, 2, 9);
    var ak = Math.pow(a, k), ds = [], b;
    for (b = 2; b <= ak / 2; b++) if (ak % b === 0) ds.push(b);
    if (!ds.length) return null;
    b = pick(r, ds);
    var e = p * k - q;
    if (e < 2) return null;

    var right = mon(ak, b, v, e), ws = [];
    if (p + k - q >= 2) {
      ws.push(wrong(mon(ak, b, v, p + k - q),
        '指數計成 ' + p + '+' + k + '，應為 ' + p + '×' + k, 'used the index ' + p + '+' + k + ' instead of ' + p + '×' + k));
    }
    ws.push(wrong(mon(a * k, b, v, e),
      '係數計成 ' + a + '×' + k + '，應為 ' + a + ' 的 ' + k + ' 次方', 'took the coefficient as ' + a + '×' + k + ' instead of ' + a + ' to the power ' + k));
    ws.push(wrong(mon(a, b, v, e),
      '係數 ' + a + ' 沒有取 ' + k + ' 次方', 'did not raise the coefficient ' + a + ' to the power ' + k));
    var e2 = Math.pow(p, k) - q;
    if (e2 >= 2 && e2 <= 80) {
      ws.push(wrong(mon(ak, b, v, e2),
        '指數計成 ' + p + ' 的 ' + k + ' 次方，應為 ' + p + '×' + k, 'used ' + p + ' to the power ' + k + ' as the index instead of ' + p + '×' + k));
    }
    var stem = '\\frac{' + pw('\\left(' + a + pw(v, p) + '\\right)', k) + '}{' + b + pw(v, q) + '}';
    var steps = [
      { tex: '\\frac{' + pw(a, k) + pw(v, p * k) + '}{' + b + pw(v, q) + '}',
        zh: '積的冪：各因數分別取冪', en: 'Power of a product: power each factor' },
      { tex: right.tex, zh: '同底數冪相除，指數相減', en: 'Divide powers: subtract indices' }
    ];
    return finish('powq', stem, right, ws, steps, [v], r);
  }

  function negpow(r) {
    var v = pick(r, VARS), a = ri(r, 2, 5), k = ri(r, 2, 5), p = ri(r, 2, 6);
    var ak = Math.pow(a, k);
    if (ak > 250) return null;
    var right = mon(1, ak, v, -p * k);
    var ws = [
      wrong(mon(1, a * k, v, -p * k),
        '係數計成 ' + a + '×' + k + '，應為 ' + a + ' 的 ' + k + ' 次方', 'took the coefficient as ' + a + '×' + k + ' instead of ' + a + ' to the power ' + k),
      wrong(mon(1, ak, v, -Math.pow(p, k)),
        '指數計成 ' + p + ' 的 ' + k + ' 次方，應為 ' + p + '×' + k, 'used ' + p + ' to the power ' + k + ' as the index instead of ' + p + '×' + k),
      wrong(mon(1, ak, v, -(p + k)),
        '指數計成 ' + p + '+' + k + '，應為 ' + p + '×' + k, 'used the index ' + p + '+' + k + ' instead of ' + p + '×' + k),
      wrong(mon(1, ak, v, k - p),
        '指數計成 ' + p + '−' + k + '，應為 ' + p + '×' + k, 'used the index ' + p + '−' + k + ' instead of ' + p + '×' + k)
    ];
    var stem = pw('\\left(' + a + pw(v, p) + '\\right)', -k);
    var steps = [
      { tex: pw(a, -k) + pw(v, -p * k), zh: '積的負冪：各因數取負冪', en: 'Negative power of a product' },
      { tex: right.tex, zh: '負指數等於倒數', en: 'A negative index means reciprocal' }
    ];
    return finish('negpow', stem, right, ws, steps, [v], r);
  }

  function linpow(r) {
    var s = pick(r, [2, 3, 5]), i = ri(r, 1, 3), j = ri(r, 2, 3);
    var c = ri(r, 1, 4), k = ri(r, 2, 4);
    var B = Math.pow(s, i), C = Math.pow(s, j);
    var e1 = [j * c, j], e2 = [j * c + i, j], e3 = [k * (i + j * c), j * k];
    var right = { tex: pw(s, lf(e3)), key: vkey(vnum(s, e3)) };
    var m1 = [i + k * j * c, j * k], m2 = [i * j * k * c, i * j * k], m3 = [k * (i + j + c), k];
    var ws = [
      { tex: B + '\\cdot ' + pw(s, lf(m1)), key: vkey(vmul(vrat(B, 1), vnum(s, m1))),
        zh: B + ' 沒有取 ' + k + ' 次方', en: 'did not raise ' + B + ' to the power ' + k },
      { tex: pw(s, lf(m2)), key: vkey(vnum(s, m2)),
        zh: '同底數冪相乘時，把指數相乘而不是相加', en: 'multiplied the indices instead of adding them' },
      { tex: pw(s, lf(m3)), key: vkey(vnum(s, m3)),
        zh: '把 ' + C + ' 寫成 ' + s + ' 的冪後，指數相加而不是相乘', en: 'after writing ' + C + ' as a power of ' + s + ', added the indices instead of multiplying' }
    ];
    var stem = pw('\\left(' + B + '\\cdot ' + pw(C, lf([c, 1])) + '\\right)', k);
    var steps = [
      { tex: pw('\\left(' + B + '\\cdot ' + pw(s, lf(e1)) + '\\right)', k),
        zh: '把 ' + C + ' 寫成 ' + s + ' 的冪', en: 'Write ' + C + ' as a power of ' + s },
      { tex: pw('\\left(' + pw(s, lf(e2)) + '\\right)', k),
        zh: '同底數冪相乘，指數相加', en: 'Multiply powers: add indices' },
      { tex: right.tex, zh: '冪的冪，指數相乘', en: 'Power of a power: multiply indices' }
    ];
    return finish('linpow', stem, right, ws, steps, ['n'], r);
  }

  function coprime(r) {
    var p = pick(r, PRIMES), q = pick(r, PRIMES.filter(function (x) { return x !== p; }));
    var i = ri(r, 2, 3), u = pick(r, U4), w = i * u, P = Math.pow(p, i);
    function grp(base, e) { return pw(base * q, e); }
    function key(a, b, e) { return vkey(vmul(vnum(a, [e, 0]), vnum(b, [e, 0]))); }
    var right = { tex: grp(p, w), key: key(p, q, w) };
    var ws = [
      { tex: grp(p, u + w), key: key(p, q, u + w),
        zh: '底數不同，不可把指數相加', en: 'added the indices although the bases are different' },
      { tex: grp(P, w), key: key(P, q, w),
        zh: '底數直接相乘為 ' + P + '×' + q + '，沒有先把 ' + P + ' 寫成 ' + p + ' 的冪', en: 'multiplied the bases ' + P + '×' + q + ' without writing ' + P + ' as a power of ' + p },
      { tex: grp(P, u + w), key: key(P, q, u + w),
        zh: '底數直接相乘，又把指數相加', en: 'multiplied the bases and added the indices' }
    ];
    var stem = pw(P, u) + '\\cdot ' + pw(q, w);
    var steps = [
      { tex: pw('\\left(' + pw(p, i) + '\\right)', u) + '\\cdot ' + pw(q, w),
        zh: '把 ' + P + ' 寫成 ' + p + ' 的冪', en: 'Write ' + P + ' as a power of ' + p },
      { tex: pw(p, w) + '\\cdot ' + pw(q, w),
        zh: '冪的冪，指數相乘', en: 'Power of a power: multiply indices' },
      { tex: right.tex, zh: '相同指數的冪可合併', en: 'Combine powers with the same index' }
    ];
    return finish('coprime', stem, right, ws, steps, [], r);
  }

  function bignum(r) {
    var p = pick(r, [2, 3, 5]), i = ri(r, 2, 3), u = pick(r, U5), w = pick(r, U5);
    var iu = i * u, e = iu - w, d = Math.abs(u - w), P = Math.pow(p, i);
    if (e <= 0 || !d) return null;
    var right = { tex: frac1(p, e), key: vkey(vnum(p, [-e, 0])) };
    var z = r() < 0.5 ? 0 : 1;
    var ws = [
      { tex: frac1(p, iu + w), key: vkey(vnum(p, [-(iu + w), 0])),
        zh: '把指數相加，應為相減', en: 'added the indices instead of subtracting them' },
      { tex: frac1(p, d), key: vkey(vnum(p, [-d, 0])),
        zh: '沒有把 ' + P + ' 寫成 ' + p + ' 的冪，便把指數相減', en: 'subtracted the indices without writing ' + P + ' as a power of ' + p },
      { tex: String(z), key: z ? vkey(vempty()) : vkey(vzero()),
        zh: z ? '誤以為相同底數相消後得 1' : '誤以為相同底數相消後得 0',
        en: z ? 'thought the equal bases cancel to 1' : 'thought the equal bases cancel to 0' }
    ];
    var stem = '\\left(\\frac{1}{' + pw(P, u) + '}\\right)\\cdot ' + pw(p, w);
    var steps = [
      { tex: '\\frac{1}{' + pw('\\left(' + pw(p, i) + '\\right)', u) + '}\\cdot ' + pw(p, w),
        zh: '把 ' + P + ' 寫成 ' + p + ' 的冪', en: 'Write ' + P + ' as a power of ' + p },
      { tex: '\\frac{1}{' + pw(p, iu) + '}\\cdot ' + pw(p, w),
        zh: '冪的冪，指數相乘', en: 'Power of a power: multiply indices' },
      { tex: right.tex, zh: '同底數冪相除，指數相減', en: 'Divide powers: subtract indices' }
    ];
    return finish('bignum', stem, right, ws, steps, [], r);
  }

  function linquot(r) {
    var p = pick(r, [2, 3, 5]), ex = [], x, e;
    for (e = 1, x = p; x <= 125; e++, x *= p) ex.push(e);
    ex = shuffle(ex, r);
    var rA = ex[0], rB = ex[1], rC = ex[2];
    var A = Math.pow(p, rA), B = Math.pow(p, rB), C = Math.pow(p, rC);
    var shape = ri(r, 0, 2), right, ws, stem, steps, ans;
    function pp(poly, zh, en) {
      return { tex: powTex(p, poly), key: vkey(vnum(p, poly)), zh: zh, en: en };
    }
    function valid(poly) {
      return poly[1] !== 0 || (poly[0] > 0 && Math.pow(p, poly[0]) <= 243);
    }

    if (shape === 0) {
      var a = ri(r, 1, 5), b = ri(r, 1, 5), c = ri(r, 1, 5), d = ri(r, 1, 5);
      var num = pmul([b, a], rA), den = pmul([d, c], rB);
      ans = psub(num, den);
      if (!valid(ans)) return null;
      right = pp(ans, '', '');
      ws = [
        pp(psub([b, rA * a], [d, rB * c]),
          '指數沒有加括號，常數項漏乘', 'left out the brackets, so the constant term of the index was not multiplied'),
        pp(padd(num, den), '相除時把指數相加，應為相減', 'added the indices instead of subtracting them'),
        pp(psub([b, a], [d, c]), '未化為相同底數便把指數相減', 'subtracted the indices before writing the powers with the same base')
      ];
      stem = '\\frac{' + pw(A, lf([b, a])) + '}{' + pw(B, lf([d, c])) + '}';
      steps = [
        { tex: '\\frac{' + pw(p, lf(num)) + '}{' + pw(p, lf(den)) + '}',
          zh: '全部寫成 ' + p + ' 的冪', en: 'Write everything as powers of ' + p },
        { tex: right.tex, zh: '同底數冪相除，指數相減', en: 'Divide powers: subtract indices' }
      ];
    } else if (shape === 1) {
      var a2 = ri(r, 1, 5), b2 = ri(r, 1, 5), d2 = ri(r, 1, 5), k = ri(r, 2, 4);
      var num2 = pmul([b2, a2], rA), inner = pmul([d2, 1], rB), den2 = pmul(inner, k);
      ans = psub(num2, den2);
      if (!valid(ans)) return null;
      right = pp(ans, '', '');
      ws = [
        pp(psub(num2, pmul([d2, k], rB)),
          '' + k + ' 沒有乘入指數的常數項', 'did not multiply the constant term of the index by ' + k),
        pp(padd(num2, den2), '相除時把指數相加，應為相減', 'added the indices instead of subtracting them'),
        pp(psub([b2, a2], pmul([d2, 1], k)),
          '未化為相同底數便把指數相減', 'subtracted the indices before writing the powers with the same base')
      ];
      stem = '\\frac{' + pw(A, lf([b2, a2])) + '}{' + pw('\\left(' + pw(B, lf([d2, 1])) + '\\right)', k) + '}';
      steps = [
        { tex: '\\frac{' + pw(p, lf(num2)) + '}{' + pw('\\left(' + pw(p, lf(inner)) + '\\right)', k) + '}',
          zh: '全部寫成 ' + p + ' 的冪', en: 'Write everything as powers of ' + p },
        { tex: '\\frac{' + pw(p, lf(num2)) + '}{' + pw(p, lf(den2)) + '}',
          zh: '冪的冪，指數相乘', en: 'Power of a power: multiply indices' },
        { tex: right.tex, zh: '同底數冪相除，指數相減', en: 'Divide powers: subtract indices' }
      ];
    } else {
      var a3 = ri(r, 1, 5);
      ans = [0, rA + rB * a3 - rC];
      if (!valid(ans)) return null;
      right = pp(ans, '', '');
      var missed = r() < 0.5 ? [rA, rB * a3 - rC] : [rB * a3, rA - rC];
      ws = [
        pp(missed, '其中一個指數漏了 n', 'left out n in one of the indices'),
        pp([0, rA + rB * a3 + rC], '相除時把指數相加，應為相減', 'added the indices instead of subtracting them'),
        pp([0, a3], '未化為相同底數便把指數相減', 'subtracted the indices before writing the powers with the same base')
      ];
      stem = '\\frac{' + pw('\\left(' + pw(A, 'n') + '\\right)', 1).replace('^{1}', '') +
        '\\left(' + pw(B, lf([0, a3])) + '\\right)}{' + pw(C, 'n') + '}';
      stem = '\\frac{\\left(' + pw(A, 'n') + '\\right)\\left(' + pw(B, lf([0, a3])) + '\\right)}{' + pw(C, 'n') + '}';
      steps = [
        { tex: '\\frac{' + pw(p, lf([0, rA])) + '\\cdot ' + pw(p, lf([0, rB * a3])) + '}{' + pw(p, lf([0, rC])) + '}',
          zh: '全部寫成 ' + p + ' 的冪', en: 'Write everything as powers of ' + p },
        { tex: right.tex, zh: '同底數冪相乘除，指數加減', en: 'Combine powers by adding and subtracting indices' }
      ];
    }
    return finish('linquot', stem, right, ws, steps, ['n'], r);
  }

  function negden(r) {
    var v = pick(r, VARS), shape = ri(r, 0, 1);
    var a = ri(r, 2, 6), b = ri(r, 2, 6), p = ri(r, 2, 5), k = ri(r, 2, 3), j = ri(r, 2, 3);
    var right, ws, stem, steps, coef, e;
    if (shape === 0) {
      coef = a * Math.pow(b, k);
      if (coef > 500) return null;
      e = 1 - p * k;
      right = mon(coef, 1, v, e);
      ws = [
        wrong(mon(coef, 1, v, 1 + p * k),
          '忽略了負指數的負號', 'ignored the negative sign of the index'),
        wrong(mon(a, b, v, e),
          '係數 ' + b + ' 沒有取 ' + k + ' 次方，亦留在分母', 'did not apply the power to the coefficient ' + b),
        wrong(mon(a, Math.pow(b, k), v, e),
          '係數 ' + b + ' 的負指數當作正指數', 'treated the negative power of the coefficient ' + b + ' as positive')
      ];
      stem = '\\frac{' + a + v + '}{' + pw('\\left(' + b + pw(v, -p) + '\\right)', -k) + '}';
      steps = [
        { tex: '\\frac{' + a + v + '}{' + pw(b, -k) + pw(v, p * k) + '}',
          zh: '冪的冪與負指數', en: 'Power of a power and negative indices' },
        { tex: '\\frac{' + a + '\\cdot ' + pw(b, k) + v + '}{' + pw(v, p * k) + '}',
          zh: '除以負冪等於乘以其倒數', en: 'Dividing by a negative power uses its reciprocal' },
        { tex: right.tex, zh: '同底數冪相除，指數相減', en: 'Divide powers: subtract indices' }
      ];
    } else {
      var an = Math.pow(a, j), bk = Math.pow(b, k);
      e = j + p * k;
      right = mon(an, bk, v, e);
      ws = [
        wrong(mon(an, bk, v, j - p * k),
          '忽略了負指數的負號', 'ignored the negative sign of the index'),
        wrong(mon(an, b, v, e),
          '係數 ' + b + ' 沒有取 ' + k + ' 次方', 'did not raise the coefficient ' + b + ' to the power ' + k),
        wrong(mon(an * bk, 1, v, e),
          '分母的係數錯誤移到分子', 'moved the coefficient of the denominator to the numerator')
      ];
      stem = '\\frac{' + pw('\\left(' + a + v + '\\right)', j) + '}{' + pw('\\left(' + b + pw(v, -p) + '\\right)', k) + '}';
      steps = [
        { tex: '\\frac{' + pw(a, j) + pw(v, j) + '}{' + pw(b, k) + pw(v, -p * k) + '}',
          zh: '積的冪：各因數分別取冪', en: 'Power of a product: power each factor' },
        { tex: '\\frac{' + pw(a, j) + pw(v, e) + '}{' + pw(b, k) + '}',
          zh: '除以負冪等於乘以其倒數', en: 'Dividing by a negative power uses its reciprocal' },
        { tex: right.tex, zh: '化簡係數', en: 'Simplify the coefficient' }
      ];
    }
    return finish('negden', stem, right, ws, steps, [v], r);
  }

  function samepow(r) {
    var p = pick(r, [2, 3, 5]), q = pick(r, [2, 3, 5].filter(function (x) { return x !== p; }));
    var i = ri(r, 2, 3), c = ri(r, 1, 4), A = Math.pow(p, i);
    var E = [i * c, i], F = [(i + 1) * c, i + 1];
    function grp(base, e) { return pw(base * q, lf(e)); }
    function key(base, e) { return vkey(vmul(vnum(base, e), vnum(q, e))); }
    var right = { tex: grp(p, E), key: key(p, E) };
    var ws = [
      { tex: grp(A, F), key: key(A, F),
        zh: '底數直接相乘，又把指數相加', en: 'multiplied the bases and added the indices' },
      { tex: grp(A, E), key: key(A, E),
        zh: '底數直接相乘為 ' + A + '×' + q + '，沒有先把 ' + A + ' 寫成 ' + p + ' 的冪', en: 'multiplied the bases ' + A + '×' + q + ' without writing ' + A + ' as a power of ' + p },
      { tex: grp(p, F), key: key(p, F),
        zh: '底數不同，不可把指數相加', en: 'added the indices although the bases are different' }
    ];
    var stem = pw(A, lf([c, 1])) + '\\cdot ' + pw(q, lf(E));
    var steps = [
      { tex: pw('\\left(' + pw(p, i) + '\\right)', lf([c, 1])) + '\\cdot ' + pw(q, lf(E)),
        zh: '把 ' + A + ' 寫成 ' + p + ' 的冪', en: 'Write ' + A + ' as a power of ' + p },
      { tex: pw(p, lf(E)) + '\\cdot ' + pw(q, lf(E)),
        zh: '冪的冪，指數相乘', en: 'Power of a power: multiply indices' },
      { tex: right.tex, zh: '相同指數的冪可合併', en: 'Combine powers with the same index' }
    ];
    return finish('samepow', stem, right, ws, steps, ['n'], r);
  }

  var makers = {
    powq: powq, negpow: negpow, linpow: linpow, coprime: coprime,
    bignum: bignum, linquot: linquot, negden: negden, samepow: samepow
  };

  function generate(typeId, rng) {
    if (!makers[typeId]) throw new Error('Unknown question type: ' + typeId);
    var r = typeof rng === 'function' ? rng : lcg(20240501), q, t;
    for (t = 0; t < 500; t++) {
      q = makers[typeId](r);
      if (q) return q;
    }
    r = lcg(987654321);
    for (t = 0; t < 5000; t++) {
      q = makers[typeId](r);
      if (q) return q;
    }
    throw new Error('Unable to generate a valid question');
  }

  root.IndexLaws = { types: types, generate: generate };
  if (typeof module !== 'undefined') module.exports = root.IndexLaws;
})(typeof window !== 'undefined' ? window : globalThis);
