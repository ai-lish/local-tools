(function (root) {
  "use strict";

  var geometry = root.PdfMarkingGeometry;
  var BUILTIN_PARAMS = geometry.omrTemplate(0, 0).params;
  var MIN_GRID_SCORE = BUILTIN_PARAMS.minGridScore;
  var MAX_GROUP_GAP_INK = BUILTIN_PARAMS.maxGroupGapInk;
  var MIN_LOCAL_CIRCLE_INK = BUILTIN_PARAMS.minLocalCircleInk;
  var MAX_LOCAL_CORRECTION_RATIO = BUILTIN_PARAMS.maxLocalCorrection;
  var FORCED_READ_REVIEW_FLAG = "整頁讀取中：所有題目須逐題確認後才計分";

  function clamp(value, low, high) { return Math.max(low, Math.min(high, value)); }

  function grayAt(data, width, height, x, y) {
    var px = clamp(x, 0, width - 1); var py = clamp(y, 0, height - 1);
    var x0 = Math.floor(px); var y0 = Math.floor(py);
    var x1 = Math.min(width - 1, x0 + 1); var y1 = Math.min(height - 1, y0 + 1);
    var fx = px - x0; var fy = py - y0;
    function gray(ix, iy) {
      var at = (iy * width + ix) * 4;
      return data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114;
    }
    var top = gray(x0, y0) * (1 - fx) + gray(x1, y0) * fx;
    var bottom = gray(x0, y1) * (1 - fx) + gray(x1, y1) * fx;
    return top * (1 - fy) + bottom * fy;
  }

  function ringInkAtCenter(data, width, height, center, params) {
    var radius = width * ((params || BUILTIN_PARAMS).radius);
    var total = 0;
    for (var i = 0; i < 8; i += 1) {
      var angle = i * Math.PI / 4;
      total += 1 - grayAt(data, width, height,
        center.x + Math.cos(angle) * radius,
        center.y + Math.sin(angle) * radius) / 255;
    }
    return total / 8;
  }

  function ringInk(data, width, height, bubble, calibration, params) {
    return ringInkAtCenter(data, width, height, geometry.mapBubble(bubble, width, height, calibration), params);
  }

  function refineBubbleCenter(data, width, height, bubble, calibration, params, correctionBounds) {
    var configuration = params || BUILTIN_PARAMS;
    var expected = geometry.mapBubble(bubble, width, height, calibration);
    var baseExpected = correctionBounds ? geometry.mapBubble(bubble, width, height, correctionBounds.baseCalibration) : null;
    var maximumOffset = correctionBounds ? Number(correctionBounds.maxOffset) : 0;
    var searchRadius = width * configuration.localSearch;
    var step = Math.max(1, width * 0.0008);
    var steps = Math.ceil(searchRadius / step);
    var best = { score: -1, dx: 0, dy: 0 };
    for (var yStep = -steps; yStep <= steps; yStep += 1) {
      var dy = yStep * step;
      for (var xStep = -steps; xStep <= steps; xStep += 1) {
        var dx = xStep * step;
        if (dx * dx + dy * dy > searchRadius * searchRadius) continue;
        // localOffsets 在進度檔內維持 ±0.01；仿射位移與本地細修相加亦不得越界。
        if (baseExpected && (Math.abs((expected.x + dx - baseExpected.x) / width) > maximumOffset ||
            Math.abs((expected.y + dy - baseExpected.y) / height) > maximumOffset)) continue;
        var score = ringInkAtCenter(data, width, height, { x: expected.x + dx, y: expected.y + dy }, configuration);
        var offsetSquared = dx * dx + dy * dy;
        var bestOffsetSquared = best.dx * best.dx + best.dy * best.dy;
        if (score > best.score || (score === best.score && offsetSquared < bestOffsetSquared)) {
          best = { score: score, dx: dx, dy: dy };
        }
      }
    }
    var offset = Math.hypot(best.dx, best.dy);
    var found = best.score >= configuration.minLocalCircleInk;
    var nearSearchBoundary = offset >= searchRadius - step * 0.25;
    var uncertain = !found || offset > width * configuration.maxLocalCorrection || nearSearchBoundary;
    return {
      center: { x: expected.x + best.dx, y: expected.y + best.dy },
      offsetX: best.dx / width,
      offsetY: best.dy / height,
      ringInk: best.score,
      found: found,
      uncertain: uncertain
    };
  }

  function questionGroupGaps(template) {
    return (template && template.params || BUILTIN_PARAMS).groupGapPoints;
  }

  function groupGapInk(data, width, height, calibration, template, params) {
    var gaps = questionGroupGaps(template);
    if (!gaps.length) return 0;
    return gaps.reduce(function (total, point) {
      return total + ringInk(data, width, height, point, calibration, params);
    }, 0) / gaps.length;
  }

  function groupGapMeasurements(data, width, height, calibration, template, params) {
    var configured = (template && template.params || BUILTIN_PARAMS).groupGaps || [];
    return configured.map(function (gap) {
      var values = gap.points.map(function (point) { return ringInk(data, width, height, point, calibration, params); });
      return { beforeNumber: gap.beforeNumber, afterNumber: gap.afterNumber,
        ink: values.reduce(function (sum, value) { return sum + value; }, 0) / Math.max(1, values.length) };
    });
  }

  function answerGroupLabel(type, questionNumbers) {
    var numbers = (Array.isArray(questionNumbers) ? questionNumbers : []).map(Number).filter(Number.isFinite);
    if (!numbers.length) return type === "tf" ? "是非題" : "選擇題";
    var first = Math.min.apply(Math, numbers);
    var last = Math.max.apply(Math, numbers);
    var range = first === last ? String(first) : first + "–" + last;
    return (type === "tf" ? "是非題" : "選擇題") + "第 " + range + " 題";
  }

  function buildAlignmentDiagnostics(input) {
    var value = input || {};
    var calibration = value.calibration || {};
    var params = value.params || BUILTIN_PARAMS;
    var gridScore = Number(value.gridScore);
    var groupGapValue = Number(value.groupGapInk);
    var count = Number(value.questionCount) || 0;
    var multiple = Number(value.multipleCount) || 0;
    var xLimit = Number(params.limits && params.limits.dx) || 0;
    var yLimit = Number(params.limits && params.limits.dy) || 0;
    var checks = [
      { id: "shift-x", label: "水平移位", value: Math.abs(Number(calibration.dx) || 0), limit: xLimit,
        passed: Math.abs(Number(calibration.dx) || 0) <= xLimit },
      { id: "shift-y", label: "垂直移位", value: Math.abs(Number(calibration.dy) || 0), limit: yLimit,
        passed: Math.abs(Number(calibration.dy) || 0) < yLimit },
      { id: "grid-score", label: "圈格定位分數", value: Number.isFinite(gridScore) ? gridScore : null,
        limit: params.minGridScore, passed: !Number.isFinite(gridScore) || gridScore >= params.minGridScore },
      { id: "group-gap-ink", label: "題組間隙黑墨平均", value: Number.isFinite(groupGapValue) ? groupGapValue : null,
        limit: params.maxGroupGapInk, passed: !Number.isFinite(groupGapValue) || groupGapValue < params.maxGroupGapInk },
      { id: "multi-deep", label: "多個深圈題目比例", value: count ? multiple / count : 0,
        limit: 0.6, passed: !count || multiple / count < 0.6 }
    ];
    var reasons = [];
    if (!checks[0].passed || !checks[1].passed) {
      reasons.push("整頁移位超出 1.2%：水平 " + (Math.abs(Number(calibration.dx) || 0) * 100).toFixed(2) + "%（" +
        (Math.abs(Number(calibration.dx) || 0) * 210).toFixed(1) + " mm），垂直 " +
        (Math.abs(Number(calibration.dy) || 0) * 100).toFixed(2) + "%（" +
        (Math.abs(Number(calibration.dy) || 0) * 297).toFixed(1) + " mm）。");
    }
    if (!checks[2].passed) reasons.push("圈格定位分數 " + gridScore.toFixed(3) + " 低於最低值 " + Number(params.minGridScore).toFixed(3) + "。");
    var gapMeasurements = Array.isArray(value.groupGapMeasurements) ? value.groupGapMeasurements : [];
    if (!checks[3].passed) {
      reasons.push("題組間隙黑墨平均 " + groupGapValue.toFixed(3) + " 達到上限 " + Number(params.maxGroupGapInk).toFixed(3) + "。");
      gapMeasurements.filter(function (gap) {
        return Number(gap.ink) >= Number(params.maxGroupGapInk);
      }).forEach(function (gap) {
        reasons.push("第 " + gap.beforeNumber + " 題與第 " + gap.afterNumber + " 題之間應為空白，但偵測到圈或墨水（" +
          Number(gap.ink).toFixed(2) + "，上限 " + Number(params.maxGroupGapInk).toFixed(2) +
          "）：請檢查答案欄次序或分組設定。");
      });
    }
    if (!checks[4].passed) reasons.push("多於一個深圈的題目 " + multiple + " / " + count + "（" + (multiple / count * 100).toFixed(1) + "%），達到 60% 門檻。");
    var groups = (Array.isArray(value.columnDisplacements) ? value.columnDisplacements : []).map(function (group, index) {
      var mean = group.values.length ? group.values.reduce(function (sum, entry) { return sum + entry; }, 0) / group.values.length : 0;
      return { label: group.label || "題組 " + (index + 1), meanMm: mean, sampleCount: group.values.length };
    });
    var worstGroups = groups.slice().sort(function (left, right) { return right.meanMm - left.meanMm; }).slice(0, 3);
    return { failed: checks.some(function (check) { return !check.passed; }), checks: checks, reasons: reasons, groupGaps: gapMeasurements, groups: groups, worstGroups: worstGroups,
      pageShift: { xPercent: (Number(calibration.dx) || 0) * 100, yPercent: (Number(calibration.dy) || 0) * 100,
        xMm: (Number(calibration.dx) || 0) * 210, yMm: (Number(calibration.dy) || 0) * 297 } };
  }

  function gridFit(data, width, height, template) {
    var points = template.bubbles;
    var params = template.params || BUILTIN_PARAMS;
    var best = { score: -1, dx: 0, dy: 0, angle: 0, scale: 1 };
    var evaluations = 0;
    function evaluate(dx, dy, angle, scale) {
      var calibration = { dx: dx, dy: dy, angle: angle, scale: scale };
      var score = 0;
      for (var i = 0; i < points.length; i += 1) score += ringInk(data, width, height, points[i], calibration, params);
      score /= Math.max(1, points.length);
      evaluations += 1;
      if (score > best.score) best = { score: score, dx: dx, dy: dy, angle: angle, scale: scale };
    }
    var xShifts = [-params.search.dx, -params.search.dx / 2, 0, params.search.dx / 2, params.search.dx];
    // The printed five-row group gaps break the periodic row pattern.
    var yShifts = [-params.search.dy, -params.search.dy / 2, 0, params.search.dy / 2, params.search.dy];
    var angles = [-params.search.angle, -params.search.angle / 2, 0, params.search.angle / 2, params.search.angle];
    var scales = [1 - params.search.scale, 1 - params.search.scale / 2, 1, 1 + params.search.scale / 2, 1 + params.search.scale];
    for (var xi = 0; xi < xShifts.length; xi += 1) {
      for (var yi = 0; yi < yShifts.length; yi += 1) {
        for (var ai = 0; ai < angles.length; ai += 1) {
          for (var si = 0; si < scales.length; si += 1) evaluate(xShifts[xi], yShifts[yi], angles[ai], scales[si]);
        }
      }
    }
    var coarse = best;
    for (var dxStep = -2; dxStep <= 2; dxStep += 1) {
      for (var dyStep = -2; dyStep <= 2; dyStep += 1) {
        for (var angleStep = -2; angleStep <= 2; angleStep += 1) {
          for (var scaleStep = -1; scaleStep <= 1; scaleStep += 1) {
            evaluate(coarse.dx + dxStep / width, coarse.dy + dyStep / height,
              coarse.angle + angleStep * 0.08, coarse.scale + scaleStep * 0.002);
          }
        }
      }
    }
    var centerSeed = { dx: best.dx, dy: best.dy, angle: best.angle, scale: best.scale };
    var centerBest = { score: questionCenterScore(data, width, height, template, centerSeed, params), calibration: centerSeed };
    for (var centerDx = -4; centerDx <= 4; centerDx += 1) {
      for (var centerDy = -6; centerDy <= 6; centerDy += 1) {
        var candidate = {
          dx: centerSeed.dx + centerDx / width,
          dy: clamp(centerSeed.dy + centerDy / height, -params.limits.dy, params.limits.dy),
          angle: centerSeed.angle,
          scale: centerSeed.scale
        };
        var centerScore = questionCenterScore(data, width, height, template, candidate, params);
        if (centerScore > centerBest.score) centerBest = { score: centerScore, calibration: candidate };
      }
    }
    var finalCalibration = centerBest.calibration;
    finalCalibration.fitScore = centerBest.score;
    finalCalibration.gridScore = best.score;
    finalCalibration.groupGapInk = groupGapInk(data, width, height, finalCalibration, template, params);
    finalCalibration.alignmentBoundary = Math.abs(finalCalibration.dx) > params.limits.dx || Math.abs(finalCalibration.dy) >= params.limits.dy - 0.0005 ||
      finalCalibration.groupGapInk >= params.maxGroupGapInk || best.score < params.minGridScore;
    var metadataFit = fitMetadata(data, width, height, template, finalCalibration, params);
    return {
      calibration: finalCalibration,
      metadataCalibration: metadataFit.calibration,
      score: best.score,
      improvement: Math.max(0, best.score - ringInkBaseline(data, width, height, points, params)),
      evaluations: evaluations
    };
  }

  function questionCenterScore(data, width, height, template, calibration, params) {
    var total = 0;
    template.items.forEach(function (item) {
      var values = item.choices.map(function (bubble) {
        return measureBubble(data, width, height, bubble, calibration, params);
      });
      total += Math.max.apply(null, values);
    });
    return total / Math.max(1, template.items.length);
  }

  function fitMetadata(data, width, height, template, baseCalibration, params) {
    var points = template.classGrade.concat(template.classForm, template.studentNumber.reduce(function (all, column) {
      return all.concat(column);
    }, []));
    var best = { score: -1, calibration: baseCalibration };
    // The header grid has its own printed offset from the question area.
    for (var dxStep = -params.metadataSearchPixels; dxStep <= params.metadataSearchPixels; dxStep += 1) {
      for (var dyStep = -params.metadataSearchPixels; dyStep <= params.metadataSearchPixels; dyStep += 1) {
        var calibration = {
          dx: baseCalibration.dx + dxStep / width,
          dy: baseCalibration.dy + dyStep / height,
          angle: baseCalibration.angle,
          scale: baseCalibration.scale
        };
        var score = 0;
        for (var i = 0; i < points.length; i += 1) {
          score += ringInk(data, width, height, points[i], calibration, params);
        }
        score /= Math.max(1, points.length);
        if (score > best.score) best = { score: score, calibration: calibration };
      }
    }
    best.calibration.metadataFitScore = best.score;
    return best;
  }

  function ringInkBaseline(data, width, height, points, params) {
    var score = 0;
    for (var i = 0; i < points.length; i += 1) score += ringInk(data, width, height, points[i], null, params);
    return score / Math.max(1, points.length);
  }

  function measureBubbleAtCenter(data, width, height, center, params) {
    var radius = width * ((params || BUILTIN_PARAMS).radius);
    var centerTotal = 0; var centerCount = 0;
    for (var y = -4; y <= 4; y += 1) {
      for (var x = -4; x <= 4; x += 1) {
        if (x * x + y * y > 16) continue;
        centerTotal += grayAt(data, width, height, center.x + x * radius / 4, center.y + y * radius / 4);
        centerCount += 1;
      }
    }
    var outerTotal = 0;
    for (var i = 0; i < 12; i += 1) {
      var angle = i * Math.PI / 6;
      outerTotal += grayAt(data, width, height,
        center.x + Math.cos(angle) * radius * 1.55,
        center.y + Math.sin(angle) * radius * 1.55);
    }
    var centerGray = centerTotal / Math.max(1, centerCount);
    var paperGray = outerTotal / 12;
    return clamp((paperGray - centerGray) / Math.max(85, paperGray), 0, 1);
  }

  function measureBubble(data, width, height, bubble, calibration, params) {
    return measureBubbleAtCenter(data, width, height, geometry.mapBubble(bubble, width, height, calibration), params);
  }

  function mean(values) {
    return values.reduce(function (sum, value) { return sum + value; }, 0) / Math.max(1, values.length);
  }

  function deriveThreshold(maxima) {
    var sorted = maxima.slice().sort(function (a, b) { return a - b; });
    if (!sorted.length) return { threshold: 0.24, blankLimit: 0.14, deepLimit: 0.32, allPale: true, spread: 0 };
    var split = -1; var largestGap = 0;
    for (var i = 0; i < sorted.length - 1; i += 1) {
      var gap = sorted[i + 1] - sorted[i];
      if (gap > largestGap) { largestGap = gap; split = i; }
    }
    var lowGroup; var highGroup;
    if (split >= 0 && largestGap >= 0.045) {
      lowGroup = sorted.slice(0, split + 1); highGroup = sorted.slice(split + 1);
    } else {
      lowGroup = sorted.slice(0, Math.max(1, Math.ceil(sorted.length * 0.35)));
      highGroup = sorted.slice(Math.max(0, Math.floor(sorted.length * 0.65)));
    }
    var low = lowGroup[Math.floor((lowGroup.length - 1) / 2)];
    var high = highGroup[Math.floor((highGroup.length - 1) / 2)];
    var spread = Math.max(0, high - low);
    var threshold = spread >= 0.045 ? low + spread * 0.5 : clamp(low + 0.12, 0.20, 0.58);
    var blankLimit = clamp(low + Math.max(0.015, spread * 0.08), 0.12, 0.24);
    return {
      threshold: threshold,
      blankLimit: blankLimit,
      deepLimit: clamp(threshold + Math.max(0.025, spread * 0.12), threshold, 0.72),
      allPale: high < 0.28,
      spread: spread,
      low: low,
      high: high
    };
  }

  function classifyItem(choices, values, thresholdInfo) {
    var ranked = choices.map(function (choice, index) { return { choice: choice, value: values[index] }; })
      .sort(function (a, b) { return b.value - a.value; });
    var top = ranked[0] || { choice: "", value: 0 };
    var second = ranked[1] || { choice: "", value: 0 };
    var deep = ranked.filter(function (entry) { return entry.value >= thresholdInfo.deepLimit; });
    var gapLimit = Math.max(0.08, thresholdInfo.spread * 0.18);
    if (deep.length > 1) {
      return { answer: deep.map(function (entry) { return entry.choice; }).sort().join(""), status: "review", reason: "多於一個深圈", values: values };
    }
    if (top.value <= thresholdInfo.blankLimit) {
      if (top.value - second.value >= gapLimit) {
        return { answer: top.choice, status: "review", reason: "填色偏淡，需確認是否作答", values: values };
      }
      return { answer: "", status: "blank", reason: "空白", values: values };
    }
    if (thresholdInfo.allPale) {
      return { answer: top.choice, status: "review", reason: "整頁填色偏淡", values: values };
    }
    var paleLimit = clamp(thresholdInfo.blankLimit + 0.08, 0.24, 0.32);
    if (top.value < paleLimit) {
      return { answer: top.choice, status: "review", reason: "填色偏淡，需確認是否作答", values: values };
    }
    if (top.value - second.value < gapLimit) {
      return { answer: top.choice, status: "review", reason: "最深與次深差距細", values: values };
    }
    return { answer: top.choice, status: "read", reason: "", values: values };
  }

  function classifySingle(options, values, thresholdInfo, label) {
    var localThreshold = deriveThreshold(values);
    var result = classifyItem(options.map(function (entry) { return entry.option; }), values, localThreshold);
    if (result.status === "blank") {
      result.status = "review";
      result.reason = "未能讀取";
    } else if (result.answer.length !== 1) {
      result.status = "review";
    }
    if (result.answer.length === 1) result.value = result.answer;
    if (result.status === "read") result.status = "read";
    if (result.answer.length > 1) result.value = "";
    result.label = label;
    return result;
  }

  var AFFINE_MIN_ANCHORS = 20;
  var AFFINE_OUTLIER_LIMIT = 0.002;
  var AFFINE_MAX_INTERCEPT = 0.02;
  var AFFINE_MAX_SLOPE = 0.025;
  var AFFINE_MAX_SHIFT = 0.008;
  // 殘差以頁面寬／高正規化；超過 0.2% 代表局部定位仍可能影響覆核位置。
  var AFFINE_RESIDUAL_WARNING_THRESHOLD = 0.002;

  function median(values) {
    if (!values.length) return 0;
    var sorted = values.slice().sort(function (left, right) { return left - right; });
    var middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function solve3x3(matrix, values) {
    var rows = matrix.map(function (row, index) { return row.slice().concat([values[index]]); });
    for (var column = 0; column < 3; column += 1) {
      var pivot = column;
      for (var candidate = column + 1; candidate < 3; candidate += 1) {
        if (Math.abs(rows[candidate][column]) > Math.abs(rows[pivot][column])) pivot = candidate;
      }
      if (Math.abs(rows[pivot][column]) < 1e-10) return null;
      var swap = rows[column]; rows[column] = rows[pivot]; rows[pivot] = swap;
      var divisor = rows[column][column];
      for (var entry = column; entry < 4; entry += 1) rows[column][entry] /= divisor;
      for (var other = 0; other < 3; other += 1) {
        if (other === column) continue;
        var factor = rows[other][column];
        for (var offset = column; offset < 4; offset += 1) rows[other][offset] -= factor * rows[column][offset];
      }
    }
    return [rows[0][3], rows[1][3], rows[2][3]];
  }

  function fitAffineAxis(anchors, field) {
    var matrix = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    var vector = [0, 0, 0];
    anchors.forEach(function (point) {
      var row = [1, point.x, point.y];
      for (var left = 0; left < 3; left += 1) {
        vector[left] += row[left] * point[field];
        for (var right = 0; right < 3; right += 1) matrix[left][right] += row[left] * row[right];
      }
    });
    return solve3x3(matrix, vector);
  }

  function predictedOffset(coefficients, point) {
    return coefficients[0] + coefficients[1] * point.x + coefficients[2] * point.y;
  }

  function normalizeAffine(value, template) {
    if (!value || !Array.isArray(value.dx) || !Array.isArray(value.dy) || value.dx.length !== 3 || value.dy.length !== 3) return null;
    if (!value.dx.concat(value.dy).every(function (coefficient) {
      return typeof coefficient === "number" && Number.isFinite(coefficient);
    })) return null;
    var affine = { dx: value.dx.map(Number), dy: value.dy.map(Number) };
    if (!affine.dx.concat(affine.dy).every(Number.isFinite) ||
        Math.abs(affine.dx[0]) > AFFINE_MAX_INTERCEPT || Math.abs(affine.dy[0]) > AFFINE_MAX_INTERCEPT ||
        Math.abs(affine.dx[1]) > AFFINE_MAX_SLOPE || Math.abs(affine.dx[2]) > AFFINE_MAX_SLOPE ||
        Math.abs(affine.dy[1]) > AFFINE_MAX_SLOPE || Math.abs(affine.dy[2]) > AFFINE_MAX_SLOPE) return null;
    var bubbles = (template && template.items || []).reduce(function (all, item) { return all.concat(item.choices || []); }, []);
    if (!bubbles.length) return null;
    var maximumShift = 0;
    bubbles.forEach(function (bubble) {
      var point = { x: bubble.x, y: bubble.y };
      maximumShift = Math.max(maximumShift,
        Math.abs(predictedOffset(affine.dx, point)), Math.abs(predictedOffset(affine.dy, point)));
    });
    return maximumShift > AFFINE_MAX_SHIFT ? null : affine;
  }

  function fitAffineCorrection(data, width, height, template, calibration, params) {
    var expandedParams = Object.assign({}, params, { localSearch: params.localSearch * 1.8 });
    var anchors = [];
    template.items.forEach(function (item) {
      item.choices.forEach(function (bubble) {
        var location = refineBubbleCenter(data, width, height, bubble, calibration, expandedParams);
        if (location.ringInk < 0.5) return;
        anchors.push({ x: bubble.x, y: bubble.y, dx: location.offsetX, dy: location.offsetY });
      });
    });
    if (anchors.length < AFFINE_MIN_ANCHORS) return null;
    var xSpan = Math.max.apply(Math, anchors.map(function (point) { return point.x; })) -
      Math.min.apply(Math, anchors.map(function (point) { return point.x; }));
    var ySpan = Math.max.apply(Math, anchors.map(function (point) { return point.y; })) -
      Math.min.apply(Math, anchors.map(function (point) { return point.y; }));
    if (xSpan < 0.2 || ySpan < 0.2) return null;
    var dx = fitAffineAxis(anchors, "dx"); var dy = fitAffineAxis(anchors, "dy");
    if (!dx || !dy) return null;
    var inliers = anchors.filter(function (point) {
      return Math.hypot(point.dx - predictedOffset(dx, point), point.dy - predictedOffset(dy, point)) <= AFFINE_OUTLIER_LIMIT;
    });
    if (inliers.length < AFFINE_MIN_ANCHORS || inliers.length / anchors.length < 0.7) return null;
    dx = fitAffineAxis(inliers, "dx"); dy = fitAffineAxis(inliers, "dy");
    if (!dx || !dy) return null;
    var affine = normalizeAffine({ dx: dx, dy: dy }, template);
    if (!affine) return null;
    var residuals = inliers.map(function (point) {
      return Math.hypot(point.dx - predictedOffset(affine.dx, point), point.dy - predictedOffset(affine.dy, point));
    });
    var maximumShift = 0;
    template.items.forEach(function (item) {
      item.choices.forEach(function (bubble) {
        var offset = geometry.affineOffsetForBubble(bubble, affine);
        maximumShift = Math.max(maximumShift, Math.abs(offset.dx), Math.abs(offset.dy));
      });
    });
    if (maximumShift < 0.0005) return null;
    return { affine: affine, anchorCount: anchors.length, inlierCount: inliers.length,
      fitResidualMedian: median(residuals), maximumShift: maximumShift };
  }

  function isAffineResultWorse(gridResult, affineResult) {
    return (!gridResult.pageFailure && affineResult.pageFailure) ||
      affineResult.multipleCount > gridResult.multipleCount ||
      (!gridResult.thresholds.allPale && affineResult.thresholds.allPale) ||
      affineResult.reviewCount > gridResult.reviewCount;
  }

  function selectAffineResult(gridResult, affineResult) {
    return isAffineResultWorse(gridResult, affineResult) ? gridResult : affineResult;
  }

  function analysePage(data, width, height, template, applied, metadataApplied, params, baseCalibration, options) {
    var constrained = applied.affine ? { baseCalibration: baseCalibration, maxOffset: 0.01 } : null;
    var itemLocations = template.items.map(function (item) {
      return item.choices.map(function (bubble) {
        return refineBubbleCenter(data, width, height, bubble, applied, params, constrained);
      });
    });
    var itemValues = template.items.map(function (item, itemIndex) {
      return item.choices.map(function (bubble, bubbleIndex) {
        return measureBubbleAtCenter(data, width, height, itemLocations[itemIndex][bubbleIndex].center, params);
      });
    });
    // 閾值與分類使用同一批（仿射及局部校正後）圈心，避免淡色頁沿用未校正座標而變成 allPale。
    var thresholdCircleValues = itemLocations.reduce(function (all, locations) {
      return all.concat(locations.map(function (location) {
        return measureBubbleAtCenter(data, width, height, location.center, params);
      }));
    }, []);
    var thresholdInfo = deriveThreshold(thresholdCircleValues);
    var multipleCount = 0;
    var questions = template.items.map(function (item, index) {
      var options = item.choices.map(function (bubble) { return bubble.option; });
      var result = classifyItem(options, itemValues[index], thresholdInfo);
      if (result.reason === "多於一個深圈") multipleCount += 1;
      result.number = item.number;
      result.type = item.type;
      result.reviewed = false;
      result.localOffsets = itemLocations[index].map(function (location) {
        return { dx: location.offsetX, dy: location.offsetY };
      });
      if (itemLocations[index].some(function (location) { return location.uncertain; })) {
        result.status = "review";
        result.reason = "定位不確定";
      }
      return result;
    });
    // 保留既有整頁失敗判準：只有最終顯示為多圈待覆核的題目才計入原有比例。
    var pageMultipleCount = questions.filter(function (item) { return item.reason === "多於一個深圈"; }).length;
    var lowGridScore = Number.isFinite(Number(applied.gridScore)) && applied.gridScore < params.minGridScore;
    var unexpectedGroupGapInk = Number.isFinite(Number(applied.groupGapInk)) && applied.groupGapInk >= params.maxGroupGapInk;
    var pageFailure = Boolean(applied.alignmentBoundary) || lowGridScore || unexpectedGroupGapInk ||
      (questions.length > 0 && pageMultipleCount / questions.length >= 0.6);
    var alignmentFailed = pageFailure;
    var gapMeasurements = groupGapMeasurements(data, width, height, applied, template, params);
    var displacementGroupsById = Object.create(null);
    template.items.forEach(function (item, itemIndex) {
      var columnIndex = Number.isInteger(item.columnIndex) ? item.columnIndex : 0;
      var rowGroupIndex = Number.isInteger(item.rowGroupIndex) ? item.rowGroupIndex : 0;
      var groupId = item.type + ":" + columnIndex + ":" + rowGroupIndex;
      var displacementGroup = displacementGroupsById[groupId];
      if (!displacementGroup) {
        displacementGroup = displacementGroupsById[groupId] = { type: item.type, columnIndex: columnIndex,
          rowGroupIndex: rowGroupIndex, numbers: [], values: [] };
      }
      displacementGroup.numbers.push(item.number);
      itemLocations[itemIndex].forEach(function (location, bubbleIndex) {
        var expected = geometry.mapBubble(item.choices[bubbleIndex], width, height, { dx: 0, dy: 0, angle: 0, scale: 1 });
        displacementGroup.values.push(Math.hypot((location.center.x - expected.x) / width * 210,
          (location.center.y - expected.y) / height * 297));
      });
    });
    var displacementGroups = Object.keys(displacementGroupsById).map(function (groupId) {
      var group = displacementGroupsById[groupId];
      return { label: answerGroupLabel(group.type, group.numbers), values: group.values };
    });
    var diagnostics = buildAlignmentDiagnostics({ calibration: applied, gridScore: applied.gridScore,
      groupGapInk: applied.groupGapInk, groupGapMeasurements: gapMeasurements, multipleCount: pageMultipleCount,
      questionCount: questions.length, params: params, columnDisplacements: displacementGroups });
    var highConfidenceResiduals = itemLocations.reduce(function (all, locations) {
      return all.concat(locations.filter(function (location) { return location.ringInk >= 0.5; })
        .map(function (location) { return Math.hypot(location.offsetX, location.offsetY); }));
    }, []);
    var residualMedian = median(highConfidenceResiduals);
    var pageFlags = [];
    if (!pageFailure && highConfidenceResiduals.length >= AFFINE_MIN_ANCHORS && residualMedian > AFFINE_RESIDUAL_WARNING_THRESHOLD) {
      pageFlags.push("定位校正後仍有較大殘差，請檢查整頁對齊");
    }
    var requiresGrade = template.classGrade.length > 0;
    var requiresForm = template.classForm.length > 0;
    var identityRequirements = { grade: requiresGrade, form: requiresForm, studentDigits: template.studentNumber.length };
    var grade = requiresGrade ? classifySingle(template.classGrade, template.classGrade.map(function (bubble) {
      return measureBubble(data, width, height, bubble, metadataApplied, params);
    }), thresholdInfo, "班別年級") : { status: "read", reason: "", value: "", label: "班別年級", values: [] };
    var form = requiresForm ? classifySingle(template.classForm, template.classForm.map(function (bubble) {
      return measureBubble(data, width, height, bubble, metadataApplied, params);
    }), thresholdInfo, "班別字母") : { status: "read", reason: "", value: "", label: "班別字母", values: [] };
    var idDigits = template.studentNumber.map(function (options, index) {
      return classifySingle(options, options.map(function (bubble) {
        return measureBubble(data, width, height, bubble, metadataApplied, params);
      }), thresholdInfo, "學號第 " + (index + 1) + " 位");
    });
    if (pageFailure || options && options.forceRead) {
      if (pageFailure) {
      pageFlags.push("整頁定位失敗：可能是空白頁、方向錯誤或分組位置不符，請核對本頁");
      }
      if (options && options.forceRead) {
        questions.forEach(function (question) {
          question.status = "review";
          question.reason = "整頁定位失敗後，需逐題確認";
          question.reviewed = false;
        });
        pageFlags.push(FORCED_READ_REVIEW_FLAG);
        pageFailure = false;
      } else if (pageFailure) {
        questions.forEach(function (question) {
          question.answer = "";
          question.status = "review";
          question.reason = "整頁定位失敗";
          question.reviewed = true;
        });
      }
    }
    if ((requiresGrade && grade.status !== "read") || (requiresForm && form.status !== "read")) pageFlags.push("班別讀取未確認");
    if (idDigits.some(function (digit) { return digit.status !== "read"; })) pageFlags.push("學號讀取未確認");
    var classRequired = requiresGrade || requiresForm;
    var classFieldsRead = (!requiresGrade || grade.status === "read") && (!requiresForm || form.status === "read");
    return {
      questions: questions,
      classValue: classRequired && classFieldsRead ? (requiresGrade ? grade.value : "") + (requiresForm ? form.value : "") : "",
      studentId: idDigits.every(function (digit) { return digit.status === "read"; }) ? idDigits.map(function (digit) { return digit.value; }).join("") : "",
      metadata: { grade: grade, form: form, idDigits: idDigits },
      identityRequirements: identityRequirements,
      calibration: applied,
      metadataCalibration: metadataApplied,
      pageFailure: pageFailure,
      alignmentFailed: alignmentFailed,
      forcedReadPending: Boolean(options && options.forceRead && alignmentFailed),
      alignmentDiagnostics: diagnostics,
      multipleCount: multipleCount,
      affineDiagnostics: { applied: Boolean(applied.affine), residualMedian: residualMedian,
        residualCount: highConfidenceResiduals.length },
      thresholds: thresholdInfo,
      pageFlags: pageFlags,
      reviewCount: (pageFailure ? 0 : questions.filter(function (item) { return item.status === "review"; }).length) + pageFlags.length
    };
  }

  function preparePaleMultiplePageForReview(result, template, params, options) {
    if (!result || !result.pageFailure || options && options.forceRead) return result;
    var calibration = result.calibration || {};
    var gridScore = Number(calibration.gridScore);
    var groupGapInk = Number(calibration.groupGapInk);
    if (calibration.alignmentBoundary !== false || !Number.isFinite(gridScore) || gridScore < params.minGridScore ||
        !Number.isFinite(groupGapInk) || groupGapInk >= params.maxGroupGapInk) return result;

    var checks = result.alignmentDiagnostics && Array.isArray(result.alignmentDiagnostics.checks)
      ? result.alignmentDiagnostics.checks : [];
    var multiDeepCheck = checks.find(function (check) { return check && check.id === "multi-deep"; });
    if (!multiDeepCheck || multiDeepCheck.passed !== false || Number(multiDeepCheck.value) < 0.6 ||
        checks.some(function (check) { return check && check.id !== "multi-deep" && check.passed !== true; })) return result;
    if (!Array.isArray(result.questions) || result.questions.length !== template.items.length ||
        result.questions.some(function (question, index) {
          var item = template.items[index];
          return !item || question.type !== item.type || question.number !== item.number ||
            !Array.isArray(question.values) || question.values.length !== item.choices.length;
        })) return result;

    var thresholds = result.thresholds || {};
    var gapLimit = Math.max(0.08, Number(thresholds.spread || 0) * 0.18);
    result.questions.forEach(function (question, index) {
      var item = template.items[index];
      var choices = item.choices.map(function (choice) { return choice.option; });
      var classified = classifyItem(choices, question.values, thresholds);
      var ranked = item.choices.map(function (choice, choiceIndex) {
        return { choice: choice.option, value: Number(question.values[choiceIndex]) };
      }).sort(function (left, right) { return right.value - left.value; });
      var top = ranked[0];
      var second = ranked[1] || { value: 0 };
      var tied = top && top.value === second.value;
      var gap = top ? top.value - second.value : 0;
      question.answer = classified.status === "blank" || tied ? "" : top.choice;
      question.status = "review";
      question.reviewed = false;
      question.reason = gap < gapLimit
        ? "填色太淺，最深與次深差距細，需確認"
        : "填色太淺，已按最深圈預填，需確認";
    });
    result.pageFlags = (Array.isArray(result.pageFlags) ? result.pageFlags : [])
      .filter(function (flag) { return String(flag || "").indexOf("整頁定位失敗：") !== 0; });
    if (result.pageFlags.indexOf(FORCED_READ_REVIEW_FLAG) < 0) result.pageFlags.push(FORCED_READ_REVIEW_FLAG);
    result.pageFailure = false;
    result.reviewCount = result.questions.filter(function (question) { return question.status === "review"; }).length + result.pageFlags.length;
    return result;
  }

  function detectPage(data, width, height, mcCount, tfCount, calibration, metadataCalibration, expandedTemplate, options) {
    var template = expandedTemplate || geometry.omrTemplate(mcCount, tfCount);
    var params = template.params || BUILTIN_PARAMS;
    var baseCalibration = Object.assign({ dx: 0, dy: 0, angle: 0, scale: 1 }, calibration || {});
    var existingAffine = normalizeAffine(baseCalibration.affine, template);
    if (existingAffine) baseCalibration.affine = existingAffine;
    else delete baseCalibration.affine;
    var metadataApplied = metadataCalibration || baseCalibration;
    var gridResult = analysePage(data, width, height, template, baseCalibration, metadataApplied, params, baseCalibration, options);
    if (options && options.forceRead) return gridResult;
    if (baseCalibration.affine || gridResult.pageFailure) return preparePaleMultiplePageForReview(gridResult, template, params, options);
    var fit = fitAffineCorrection(data, width, height, template, baseCalibration, params);
    if (!fit) return preparePaleMultiplePageForReview(gridResult, template, params, options);
    var affineCalibration = Object.assign({}, baseCalibration, { affine: fit.affine });
    var affineResult = analysePage(data, width, height, template, affineCalibration, metadataApplied, params, baseCalibration, options);
    affineResult.affineDiagnostics = Object.assign({}, affineResult.affineDiagnostics, {
      anchorCount: fit.anchorCount, inlierCount: fit.inlierCount, fitResidualMedian: fit.fitResidualMedian,
      maximumShift: fit.maximumShift, fallback: false
    });
    if (selectAffineResult(gridResult, affineResult) === gridResult) {
      gridResult.affineDiagnostics = Object.assign({}, gridResult.affineDiagnostics, {
        anchorCount: fit.anchorCount, inlierCount: fit.inlierCount, fitResidualMedian: fit.fitResidualMedian,
        maximumShift: fit.maximumShift, fallback: true
      });
      return preparePaleMultiplePageForReview(gridResult, template, params, options);
    }
    return preparePaleMultiplePageForReview(affineResult, template, params, options);
  }

  var UPSIDE_DOWN_FLAG = "這頁可能上下倒轉，請把 PDF 轉正後重新載入";

  // 只供整頁定位失敗後的提示：旋轉 180 度再讀一次，只回傳能否定位，讀數全部棄掉。
  function looksUpsideDown(data, width, height, mcCount, tfCount, expandedTemplate) {
    try {
      var rotated = new Uint8ClampedArray(data.length);
      var count = width * height;
      for (var index = 0; index < count; index += 1) {
        var from = (count - 1 - index) * 4;
        rotated[index * 4] = data[from];
        rotated[index * 4 + 1] = data[from + 1];
        rotated[index * 4 + 2] = data[from + 2];
        rotated[index * 4 + 3] = data[from + 3];
      }
      var fit = gridFit(rotated, width, height, expandedTemplate);
      return !detectPage(rotated, width, height, mcCount, tfCount, fit.calibration, fit.metadataCalibration,
        expandedTemplate).pageFailure;
    } catch (error) {
      return false;
    }
  }

  root.PdfMarkingOmr = {
    UPSIDE_DOWN_FLAG: UPSIDE_DOWN_FLAG,
    looksUpsideDown: looksUpsideDown,
    grayAt: grayAt,
    measureBubble: measureBubble,
    measureBubbleAtCenter: measureBubbleAtCenter,
    deriveThreshold: deriveThreshold,
    classifyItem: classifyItem,
    normalizeAffine: normalizeAffine,
    isAffineResultWorse: isAffineResultWorse,
    selectAffineResult: selectAffineResult,
    gridFit: gridFit,
    detectPage: detectPage,
    MIN_GRID_SCORE: MIN_GRID_SCORE,
    MAX_GROUP_GAP_INK: MAX_GROUP_GAP_INK,
    MIN_LOCAL_CIRCLE_INK: MIN_LOCAL_CIRCLE_INK,
    MAX_LOCAL_CORRECTION_RATIO: MAX_LOCAL_CORRECTION_RATIO,
    refineBubbleCenter: refineBubbleCenter,
    groupGapMeasurements: groupGapMeasurements,
    buildAlignmentDiagnostics: buildAlignmentDiagnostics,
    answerGroupLabel: answerGroupLabel,
    FORCED_READ_REVIEW_FLAG: FORCED_READ_REVIEW_FLAG
  };
  if (typeof module !== "undefined" && module.exports) module.exports = root.PdfMarkingOmr;
})(typeof window !== "undefined" ? window : globalThis);
