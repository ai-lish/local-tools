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
  function estimateSkew(image) {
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
    for (var k = -C.skewSteps; k <= C.skewSteps; k++) {
      var slope = k * C.skewStep, s = score(slope);
      if (s > bestScore) { best = slope; bestScore = s; }
    }
    var coarse = best;
    for (var n = -5; n <= 5; n++) {
      var fine = coarse + n * C.fineStep;
      if (Math.abs(fine) > .02) continue;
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
  root.HkdseAutoDetect = { estimateSkew:estimateSkew, detectPage:detectPage };
  if (typeof module !== "undefined" && module.exports) module.exports = root.HkdseAutoDetect;
})(typeof window !== "undefined" ? window : globalThis);
