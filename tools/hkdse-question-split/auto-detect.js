(function (root) {
  "use strict";
  // 所有尺寸以頁寬或頁高比例表示；角度以度為單位。
  var C = {
    ink: 165, skewInk: 150, skewStep: 0.00125, skewSteps: 16, fineStep: 0.00025,
    margin: 0.0068, rowGap: 0.003, numberMin: 0.006, numberMax: 0.025,
    footerStart: 0.90, footerEnd: 0.98
  };
  function dark(image, x, y, threshold) {
    var i = (y * image.width + x) * 4, d = image.data;
    return d[i] + d[i + 1] + d[i + 2] < threshold * 3;
  }
  function estimateSkew(image, maxSlope) {
    // 卷一及單元卷可傳入較大的斜率範圍；不傳入時與卷二原有做法相同。
    var limitSlope = maxSlope || .02, skewSteps = maxSlope ? Math.round(maxSlope / C.skewStep) : C.skewSteps;
    var w = image.width, h = image.height, points = [], step = Math.max(1, Math.round(w / 700));
    for (var y = Math.floor(h * .08); y < h * .93; y += step)
      for (var x = Math.floor(w * .09); x < w * .90; x += step)
        if (dark(image, x, y, C.skewInk)) points.push([x - w / 2, y]);
    if (!points.length) return 0;
    function score(slope) {
      var bins = new Uint32Array(h + 2 * w + 2), sum = 0;
      for (var i = 0; i < points.length; i++) {
        var r = Math.round(points[i][1] + points[i][0] * slope + w);
        if (r >= 0 && r < bins.length) bins[r]++;
      }
      for (var j = 0; j < bins.length; j++) sum += bins[j] * bins[j];
      return sum;
    }
    var best = 0, bestScore = score(0);
    for (var k = -skewSteps; k <= skewSteps; k++) {
      var slope = k * C.skewStep, s = score(slope);
      if (s > bestScore) { best = slope; bestScore = s; }
    }
    var coarse = best;
    for (var n = -5; n <= 5; n++) {
      var fine = coarse + n * C.fineStep;
      if (Math.abs(fine) > limitSlope) continue;
      var fs = score(fine);
      if (fs > bestScore) { best = fine; bestScore = fs; }
    }
    return Math.atan(best) * 180 / Math.PI;
  }
  function detectPage(image, options) {
    var w = image.width, h = image.height, warnings = [], opts = options || {};
    if (w > h) return { questions:[], left:0, right:100,
      warnings:["此頁為橫向雙頁，暫不支援；請先分成單頁"] };
    // 參考頁寬 2067 像素；所有長度按實際頁寬縮放。
    function px(v) { return Math.max(1, Math.round(v * w / 2067)); }
    function lines(x0, x1, y0, y1, minInk) {
      var out = [];
      x0 = Math.max(0, Math.floor(x0)); x1 = Math.min(w, Math.ceil(x1));
      for (var y = Math.max(0, Math.floor(y0)); y < Math.min(h, y1); y++) {
        var count = 0, left = w, right = -1;
        for (var x = x0; x < x1; x++) if (dark(image, x, y, C.ink)) {
          count++; left = Math.min(left, x); right = x;
        }
        if (count < minInk) continue;
        var last = out[out.length - 1];
        if (last && y - last.bottom <= px(4)) {
          last.bottom = y; last.left = Math.min(last.left, left); last.right = Math.max(last.right, right);
        } else out.push({ top:y, bottom:y, left:left, right:right });
      }
      return out;
    }
    function segments(top, bottom, x0, x1, gap) {
      var result = [];
      for (var x = Math.max(0,Math.floor(x0)); x < Math.min(w,x1); x++) {
        var hit = false;
        for (var y = top; y <= bottom; y++) if (dark(image,x,y,C.ink)) { hit = true; break; }
        if (!hit) continue;
        var last = result[result.length-1];
        if (last && x-last.right <= gap) last.right=x;
        else result.push({left:x,right:x});
      }
      return result;
    }
    var foot = lines(w*.08,w*.30,h*.90,h*.98,px(2)).reverse().find(function (r) {
      return r.right-r.left > w*.09 && r.bottom-r.top < px(50);
    });
    var bottom = foot ? foot.top-px(40) : h*.90;
    if (!foot) warnings.push("找不到頁腳；已按左邊界及題號字塊估算。");
    var origin = foot ? foot.left : w*.09;
    // 先找整行，再量第一個墨水段，避免窄窗截斷標題。
    var candidates = [];
    for (var s0 = origin-px(70); s0 <= origin+px(70); s0 += px(8)) {
      lines(s0, s0+px(62), h*.045, bottom, 1).forEach(function (r) {
        var hh=r.bottom-r.top; if (hh < px(14) || hh >= px(48)) return;
        var a=segments(r.top,r.bottom,s0-px(20),s0+px(150),px(19))[0];
        if (!a || a.left < s0 || a.left > s0+px(16) || a.right-a.left <= px(10) || a.right-a.left >= px(62)) return;
        if (candidates.some(function (c) { return Math.abs(c.top-r.top) < px(20); })) return;
        candidates.push({top:r.top,bottom:r.bottom,left:a.left,right:a.right});
      });
    }
    // 長題卷沒有外框的頁：只取最左一欄，避免把 (a)、(b) 當成題號。
    if (opts.leftmost && candidates.length) {
      var edge = Math.min.apply(null, candidates.map(function (c) { return c.left; }));
      candidates = candidates.filter(function (c) { return c.left <= edge+px(26); });
    }
    // 以候選點配對估算欄位斜率，容許梯形掃描的線性漂移。
    var best = [], bestError = Infinity;
    function consider(intercept, slope) {
      if (Math.abs(slope) > px(100)/h) return;
      var matched = candidates.filter(function(r) {
        return Math.abs(r.left-(intercept+slope*r.top)) <= px(26);
      });
      var error = matched.reduce(function(sum,r) { return sum+Math.abs(r.left-intercept-slope*r.top); },0);
      if (matched.length > best.length || (matched.length === best.length && error < bestError)) {
        best=matched; bestError=error;
      }
    }
    candidates.forEach(function(a) {
      consider(a.left,0);
      candidates.forEach(function(b) {
        if (b.top-a.top < h*.15) return;
        var slope=(b.left-a.left)/(b.top-a.top);
        consider(a.left-slope*a.top,slope);
      });
    });
    var nums=best.sort(function(a,b){return a.top-b.top;});
    if (!nums.length) return {questions:[],left:Math.max(0,origin/w*100),right:95,
      warnings:warnings.concat("沒有找到題號，已略過此頁。")};
    var left=Math.max(0,Math.min.apply(null,nums.map(function(r){return r.left;}))-px(30));
    var right=Math.min(w-1,Math.round(left+w*.82)), y0=nums[0].top-px(20);
    var cols=segments(Math.max(0,y0),Math.floor(bottom),left,w*.985,px(25)).filter(function(c){return c.right-c.left>=px(8);});
    cols.forEach(function(c){ if(c.left<=right+px(10) && c.right+px(14)>right) right=Math.min(w-1,c.right+px(14)); });
    var ink=lines(left,right,h*.04,bottom,px(2));
    var tops=nums.map(function(num) {
      var top=num.top;
      for(var i=ink.length-1;i>=0;i--) {
        var r=ink[i]; if(r.top>num.bottom) continue;
        if(r.bottom<top-px(22)) break;
        top=Math.min(top,r.top);
      }
      return top;
    });
    function pct(y) { return Math.round(y/h*10000)/100; }
    var questions=nums.map(function(num,index) {
      var limit=index+1<nums.length?tops[index+1]:bottom;
      var content=ink.filter(function(r){return r.top>=tops[index] && r.bottom<limit;});
      function speck(r){ if(r.bottom-r.top>=px(13)) return false; var z=0; segments(r.top,r.bottom,left,right,1).forEach(function(q){z+=q.right-q.left+1;}); return z<px(25); }
      content=content.filter(function(r,i){return i===0||!speck(r)||content.slice(i+1).some(function(q){return !speck(q);})&&r.top-content[i-1].bottom<=px(40);});
      while(content.length>1) {
        var last=content[content.length-1], prev=content[content.length-2];
        if(last.bottom-last.top<px(13) && last.top-prev.bottom>px(40)) {content.pop();continue;}
        var k=content.length-1;
        while(k>0 && content[k].top-content[k-1].bottom<px(40)) k--;
        if(!k || index!==nums.length-1) break;
        var top=content[k].top, height=last.bottom-top;
        var parts=segments(top,last.bottom,left,right,px(80));
        var gap=top-content[k-1].bottom;
        var endLabel=opts.lastPage && gap>=px(60) && height<px(60) &&
          parts.length===1 && parts[0].left>left+(right-left)*.35;
        var arrow=foot && foot.top-top<px(110) && height<px(40) && gap>=px(40) &&
          parts.length===1 && parts[0].left>left+(right-left)*.60;
        if(endLabel || arrow) content.splice(k); else break;
      }
      var above=0; ink.forEach(function(r){ if(r.bottom<tops[index]) above=Math.max(above,r.bottom); });
      var end=content.length?content[content.length-1].bottom:num.bottom;
      var pad=Math.round(w*C.margin);
      return {start:Math.max(0,pct(tops[index]-Math.min(pad,Math.floor((tops[index]-above)/2)))),end:Math.min(100,pct(Math.min(end+pad,index+1<nums.length?end+Math.floor((limit-end)/2):limit-1)))};
    });
    return {questions:questions,left:Math.round(left/w*1000)/10,
      right:Math.round(right/w*1000)/10,warnings:warnings};
  }
  // 卷一及 M1／M2 試題答題簿：外框內有題文及答題線。找不到外框時回傳 null。
  function detectFramed(image) {
    var w = image.width, h = image.height, d = image.data;
    // 極小或不完整的像素資料沒有可辨識的外框，避免建立負長度緩衝區。
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 100 || h < 100 ||
        !d || d.length < w*h*4) return null;
    if (w > h) return null;
    function px(v) { return Math.max(1, Math.round(v * w / 2067)); }
    function sum(x, y) { var i = (y * w + x) * 4; return d[i] + d[i+1] + d[i+2]; }
    function vertical(xa, xb, limit) {
      var y0 = Math.floor(h*.45), y1 = Math.floor(h*.86), ym = (y0+y1)/2, best = {cover:0}, r = px(3), step = 5;
      for (var k = -10; k <= 10; k++) {
        var slope = k * .0015;
        for (var x = Math.floor(w*xa); x < w*xb; x += 2) {
          var hit = 0, n = 0;
          for (var y = y0; y < y1; y += step) {
            var c = Math.round(x + slope*(y-ym)); n++;
            for (var q = -r; q <= r; q++) if (c+q >= 0 && c+q < w && sum(c+q, y) < limit*3) { hit++; break; }
          }
          var cover = hit/n;
          if (cover > best.cover + 1e-9 || (cover === best.cover && Math.abs(slope) < Math.abs(best.slope))) best = {cover:cover, x:x, slope:slope, ym:ym};
        }
      }
      return best;
    }
    var L, R, limit = 0;
    [175, 205, 225, 240].some(function (t) {
      L = vertical(.03, .22, t); R = vertical(.78, .97, t);
      if (L.cover > .85 && R.cover > .85) { limit = t; return true; } return false;
    });
    if (!limit) return null;
    function at(line, y) { return line.x + line.slope*(y-line.ym); }
    function follow(line, dir) {
      line.track = line.track || new Float32Array(h).fill(NaN);
      // 沿框線逐行跟蹤，容許輕微彎曲及短斷口。
      var y = Math.floor(h*.6), last = y, miss = 0, r = px(6), drift = 0;
      for (; y > h*.03 && y < h*.97; y += dir) {
        var hit = null, c = Math.round(at(line,y)+drift);
        for (var q = 0; q <= r && hit === null; q++) {
          if (c+q >= 0 && c+q < w && sum(c+q,y) < limit*3) hit = q;
          else if (c-q >= 0 && c-q < w && sum(c-q,y) < limit*3) hit = -q;
        }
        if (hit !== null) { last = y; miss = 0; drift += Math.max(-.2, Math.min(.2, hit)); line.track[y] = at(line,y)+drift; } else if (++miss > px(60)) break;
      }
      return last;
    }
    var tl = follow(L,-1), tr = follow(R,-1), top = Math.abs(tl-tr) > px(60) ? Math.min(tl,tr) : Math.max(tl,tr), foot = Math.min(follow(L,1), follow(R,1));
    // 掃描紙不平時外框略彎：逐段貼合框線內緣。
    function fit(line, inner) {
      var out = new Float32Array(h), size = px(40), reach = px(8), base = 0;
      for (var y = 0; y < h; y += size) {
        var y1 = Math.min(h, y+size), best = null, n = 0, total = 0, z;
        for (z = y; z < y1; z++) if (!isNaN(line.track[z])) { total += line.track[z]-at(line,z); n++; }
        if (n) base = total/n;
        for (var k = -reach; k <= reach; k++) {
          n = 0; for (z = y; z < y1; z++) { var c = Math.round(at(line,z)+base+k); if (c >= 0 && c < w && sum(c,z) < limit*3) n++; }
          if (n >= (y1-y)*.25 && (best === null || inner*k > inner*best)) best = k;
        }
        for (z = y; z < y1; z++) out[z] = at(line,z) + base + (best === null ? 0 : best);
      }
      // 頂部以上沿用第一段的位置。
      return out;
    }
    var Lx = fit(L,1), Rx = fit(R,-1);
    var inset = px(5), W = Math.floor(Math.min(at(R,top)-at(L,top), at(R,foot)-at(L,foot)) - 2*inset);
    function dark(u, y, t) { var x = Math.round(Lx[y] + inset + u); return x >= 0 && x < w && sum(x,y) < t*3; }
    // 答題線：橫跨外框大部分闊度，而且上下空白。
    var bin = px(12), ua = Math.floor(W*.14), nb = Math.floor((W*.96-ua)/bin), map = [], rules = [], pitch = 0, y, b, u;
    function findRules(tone) {
    map = [];
    for (y = 0; y < h; y++) {
      var row = new Uint8Array(nb);
      if (y >= top-px(20) && y <= foot+px(5)) for (b = 0; b < nb; b++) for (u = ua+b*bin; u < ua+(b+1)*bin; u++) if (dark(u,y,tone)) { row[b] = 1; break; }
      map.push(row);
    }
    function band(b, a, z) { for (var y = a; y <= z; y++) if (map[y] && map[y][b]) return true; return false; }
    // 幼線：每格墨水的上下跨度很小；文字行則高得多。
    function thin(y) {
      var ok = 0, all = 0, reach = px(14);
      for (var b = 0; b < nb; b++) {
        var a = -1, z = -1;
        for (var k = y-reach; k <= y+reach; k++) if (map[k] && map[k][b]) { if (a < 0) a = k; z = k; }
        if (a < 0) continue; all++; if (z-a <= px(10)) ok++;
      }
      return all && ok/all > .75;
    }
    var half = px(5), found = [], peak = 0, peakY = -1;
    for (y = top+px(20); y < foot-px(10); y++) {
      var c = 0, clear = 0, tail = 0;
      for (b = 0; b < nb; b++) {
        if (band(b,y-half,y+half)) { c++; if (b >= nb-10) tail++; }
        if (!band(b,y-half-px(12),y-half-px(5)) && !band(b,y+half+px(5),y+half+px(12))) clear++;
      }
      if (c/nb > .88 && clear/nb > .6 && tail >= 6 && thin(y)) { if (c > peak) { peak = c; peakY = y; } }
      else if (peakY >= 0 && y > peakY+px(12)) { found.push(peakY); peak = 0; peakY = -1; }
    }
    if (peakY >= 0) found.push(peakY);
    var gaps = found.slice(1).map(function (v,i) { return v-found[i]; }).sort(function (a,b) { return a-b; });
    var step = gaps.length ? gaps[Math.floor(gaps.length/2)] : 0;
    // 答題線等距；孤立的長線（例如表格）不算。
    if (step) found = found.filter(function (v,i) {
      return [i-2,i-1,i+1,i+2].some(function (j) { if (j < 0 || j >= found.length) return false; var g = Math.abs(v-found[j])/step; return Math.abs(g-1) < .12 || Math.abs(g-2) < .1; });
    });
    return {rules:found, pitch:step};
    }
    // 掃描深淺不一：取找到最多等距答題線的深淺門檻，同數取較低者。
    var tone = 0;
    [200, 215, 230, 242].forEach(function (t) { if (t < limit) return; var one = findRules(t); if (!tone || one.rules.length > rules.length) { tone = t; rules = one.rules; pitch = one.pitch; } });
    // 掃描橫紋可能穿過或貼着文字：明顯比同頁答題線淡，而且緊接一段文字的，不是答題線。
    function level(r) {
      var total = 0;
      for (var b = 0; b < nb; b++) {
        var low = 765;
        for (var y = r-px(5); y <= r+px(5); y++) for (var u = ua+b*bin; u < ua+(b+1)*bin; u++) { var x = Math.round(Lx[y]+inset+u); if (x >= 0 && x < w) low = Math.min(low, sum(x,y)); }
        total += low/3;
      }
      return total/nb;
    }
    function besideText(r) {
      function inked(b, a, z) { var n = 0; for (var y = a; y <= z; y++) for (var u = ua+b*bin; u < ua+(b+1)*bin; u++) if (dark(u,y,165)) n++; return n >= px(12); }
      for (var b = 0, run = 0; b < nb; b++) {
        if (inked(b,r-px(14),r-px(4)) || inked(b,r+px(4),r+px(14))) { if (++run >= 3) return true; } else run = 0;
      }
      return false;
    }
    if (rules.length >= 4) {
      var levels = rules.map(level), usual = levels.slice().sort(function (a,b) { return a-b; })[Math.floor(rules.length/2)];
      rules = rules.filter(function (r,i) { return !(levels[i] > Math.max(200,usual+100) && besideText(r)); });
    }
    function rowInk(y, a, z, t) { var n = 0; for (var u = a; u < z; u++) if (dark(u,y,t||165)) n++; return n; }
    // 外框頂線可能微斜：略過頂部仍屬框線的行。
    var y0 = 0;
    function longRun(y) { var run = 0, miss = 0; for (var u = 0; u < W; u++) { if (dark(u,y,limit)) { run += miss+1; miss = 0; if (run > px(150)) return true; } else if (++miss > 2) { run = 0; miss = 0; } } return false; }
    for (y = y0 = Math.max(0,Math.min(top,tl,tr)-px(12)); y < top+px(24); y++) if (longRun(y)) y0 = y;
    y0 += px(5);
    var areas = [], from = y0;
    rules.forEach(function (r) { if (r-from > pitch*1.35 || from === y0) areas.push([from, r-px(7)]); from = r+px(7); });
    if (!rules.length || foot-from > pitch*2.2) areas.push([from, foot-px(12)]);
    var items = [], loose = 0;
    areas.forEach(function (area, areaIndex) {
      var rows = [], y;
      for (y = area[0]; y <= area[1]; y++) {
        var n = rowInk(y,px(6),W-px(6)); if (n < px(2)) continue; // 不計兩側殘留的框線
        var last = rows[rows.length-1];
        if (last && y-last.bottom <= px(4)) { last.bottom = y; last.ink += n; } else rows.push({top:y,bottom:y,ink:n});
      }
      function extent(r) { var a = W, z = -1; for (var y = r.top; y <= r.bottom; y++) for (var u = 0; u < W; u++) if (dark(u,y,165)) { a = Math.min(a,u); z = Math.max(z,u); } return z-a+1; }
      function startsInNumberColumn(r) { for (var y = r.top; y <= r.bottom; y++) if (rowInk(y,0,px(66),195)) return true; return false; }
      function speck(r) { return r.bottom-r.top < px(14) && extent(r) < px(26); }
      rows = rows.filter(function (r) { return !(r.bottom-r.top < px(14) && extent(r) > W*.6); });
      while (rows.length && speck(rows[0])) rows.shift();
      while (rows.length && speck(rows[rows.length-1])) rows.pop();
      if (!rows.length) return;
      // 題號：窄欄內高度合適、右邊有空隙的字塊。
      var nums = [], run = null;
      for (y = area[0]; y <= area[1]; y++) if (rowInk(y,0,px(66),195)) {
        if (run && y-run.bottom <= px(4)) run.bottom = y; else { run = {top:y,bottom:y}; nums.push(run); }
      }
      nums = nums.filter(function (r) {
        var hh = r.bottom-r.top; if (hh < px(18) || hh >= px(50)) return false;
        var a = -1, z = -1;
        for (var u = 0; u < px(200); u++) {
          var on = false; for (var y = r.top; y <= r.bottom; y++) if (dark(u,y,195)) { on = true; break; }
          if (on) { if (a < 0) a = u; else if (u-z > px(17)) break; z = u; }
        }
        r.left = a; r.right = z; r.x = Math.round(Lx[r.top]+inset+a); return a >= 0 && a < px(60) && z-a > px(12) && z-a < px(52);
      });
      if (!nums.length) {
        var from = rows[0], to = rows[rows.length-1], previous = items[items.length-1];
        // 題目中的表格橫線可能被當成答題線；其後沒有題號的內容仍屬上一題。
        var between = previous ? rules.filter(function (v) { return v > previous.bottom-px(14) && v < from.top; }).length : 99;
        if (between < 5 && rows.some(function (r) { return r.bottom-r.top >= px(14) && extent(r) > W*.12; })) {
          previous.bottom = to.bottom+Math.max(0,Math.min(px(14),area[1]-to.bottom)); return;
        }
        if (to.bottom-from.top > px(16)) loose++;
        return;
      }
      var tops = nums.map(function (num) {
        var t = num.top;
        for (var i = rows.length-1; i >= 0; i--) { var r = rows[i]; if (r.top > num.bottom) continue; if (r.bottom < t-px(20)) break;
          // 上方的行若由題號欄開始，屬部別標題，不屬本題。
          if (r.bottom < num.top && startsInNumberColumn(r)) break; t = Math.min(t,r.top); }
        return t;
      });
      nums.forEach(function (num, i) {
        var limitY = i+1 < nums.length ? tops[i+1] : area[1]+1;
        var content = rows.filter(function (r) { return r.top >= tops[i] && r.bottom < limitY; });
        while (content.length > 1 && speck(content[content.length-1])) content.pop();
        var end = content.length ? content[content.length-1].bottom : num.bottom;
        var above = rows.filter(function (r) { return r.bottom < tops[i]; }).pop();
        var pad = px(14), roomUp = above ? Math.floor((tops[i]-above.bottom)/2) : tops[i]-area[0], roomDown = i+1 < nums.length ? Math.floor((limitY-end)/2) : area[1]-end;
        items.push({top:tops[i]-Math.max(0,Math.min(pad,roomUp)), bottom:end+Math.max(0,Math.min(pad,roomDown)), num:num});
      });
    });
    function pct(y) { return Math.round(y/h*10000)/100; }
    // 左右界跟貼合後的框線，只看題目所在的行；不切到題號或最右的文字。
    var left = at(L,top)+px(7), right = at(R,top)-px(7), numLeft = w, ink = 0;
    if (items.length) { left = 0; right = w; }
    items.forEach(function (q) {
      numLeft = Math.min(numLeft, q.num.x);
      for (var y = Math.max(0,Math.floor(q.top)); y <= q.bottom && y < h; y++) {
        left = Math.max(left, Lx[y]); right = Math.min(right, Rx[y]);
        for (var x = Math.floor(Rx[y])-px(12); x > w*.5 && x > ink; x--) if (sum(x,y) < 495) { ink = x; break; }
      }
    });
    if (items.length) { left = Math.min(left+px(8), numLeft-px(3)); right = Math.max(right-px(8), Math.min(right, ink+px(3))); }
    return {questions:items.map(function (q) { return {start:pct(q.top), end:pct(q.bottom)}; }), left:Math.round(left/w*1000)/10, right:Math.round(right/w*1000)/10,
      // 兩邊框線同向傾斜時，回報餘下斜度（度數），供重新轉正一次。
      skew:Math.min(Math.abs(L.slope),Math.abs(R.slope)) >= .003 && L.slope*R.slope > 0 && Math.abs(L.slope-R.slope) <= .0046 ? Math.atan((L.slope+R.slope)/2)*180/Math.PI : 0,
      warnings:loose ? ["有文字找不到題號，請核對"] : []};
  }
  root.HkdseAutoDetect = { estimateSkew:estimateSkew, detectPage:detectPage, detectFramed:detectFramed };
  if (typeof module !== "undefined" && module.exports) module.exports = root.HkdseAutoDetect;
})(typeof window !== "undefined" ? window : globalThis);
