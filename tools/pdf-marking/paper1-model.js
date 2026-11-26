(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.PdfMarkingPaper1Model = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var FORMAT = "pdf-marking-paper1";
  var VERSION = 1;
  var SECTION_RE = /^\s*(甲[一二三四五六七八九十]+|乙部?|丙部?|丁部?|Part\s*[A-Z]\d*|Section\s*[A-Z]\d*)(?=\s|[（(]|$)/i;
  var SECTION_SCORE_RE = /[（(]\s*(\d+(?:\.5)?)\s*(?:分|marks?)\s*[）)]/ig;
  var SCORE_RE = /[（(]\s*(\d+(?:\.5)?)\s*(?:分|marks?)\s*[）)]/ig;
  var SUBPART_RE = /\(([a-z]|i{1,3}|iv|v|vi{1,3}|ix|x)\)/ig;
  var PAGE_HEADER_RE = /(?:頁\s*\d+\s*[\/／]\s*\d+|第\s*\d+\s*頁(?:\s*[\/／]\s*共?\s*\d+\s*頁)?|(?:p(?:age)?\s*\.?\s*)\d+\s*(?:of|[\/／])\s*\d+)/i;
  var END_MARKERS = new Set(["全卷完", "試卷完", "endofpaper"]);

  function finiteNumber(value) {
    var number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function roundHalf(value) {
    return Math.round(Number(value) * 2) / 2;
  }

  function textOf(item) {
    return String(item && (item.str != null ? item.str : item.text) || "");
  }

  function lineGroups(page, tolerance) {
    var items = (page.items || []).map(function (item) {
      return {
        text: textOf(item),
        x: Number(item.x) || 0,
        y: Number(item.y) || 0,
        width: Math.max(0, Number(item.width) || textOf(item).length * 4),
        height: Math.max(0, Number(item.height) || 0)
      };
    }).filter(function (item) { return item.text.trim(); });
    items.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var lines = [];
    items.forEach(function (item) {
      var line = lines.length ? lines[lines.length - 1] : null;
      var allowed = Math.max(tolerance || 3.5, item.height * 0.3);
      if (!line || Math.abs(item.y - line.y) > allowed) {
        line = { page: page.pageNumber, pageWidth: page.width, pageHeight: page.height, y: item.y, items: [] };
        lines.push(line);
      }
      line.items.push(item);
      line.y = line.items.reduce(function (sum, entry) { return sum + entry.y; }, 0) / line.items.length;
    });
    lines.forEach(function (line) {
      line.items.sort(function (a, b) { return a.x - b.x; });
      line.itemGaps = [];
      line.charX = [];
      line.charItemIndex = [];
      var parts = [];
      var previous = null;
      line.items.forEach(function (item, itemIndex) {
        var gap = previous ? item.x - (previous.x + previous.width) : 0;
        line.itemGaps[itemIndex] = gap;
        var tokenBoundaryGlue = previous && gap < 0.25 * Math.max(1, item.height, previous.height) &&
          (/[(（]$/.test(previous.text) || /^[)）]/.test(item.text) || /\d$/.test(previous.text) && /^\d/.test(item.text));
        var joinWithoutSpace = previous && (gap < 0.12 * Math.max(1, item.height, previous.height) || tokenBoundaryGlue);
        if (previous && !joinWithoutSpace) appendLineCharacter(line, parts, " ", item.x, itemIndex);
        for (var charIndex = 0; charIndex < item.text.length; charIndex += 1) {
          var character = item.text.charAt(charIndex);
          var characterX = item.x + item.width * charIndex / Math.max(1, item.text.length);
          if (/\s/.test(character)) {
            if (parts.length && parts[parts.length - 1] !== " ") appendLineCharacter(line, parts, " ", characterX, itemIndex);
          } else appendLineCharacter(line, parts, character, characterX, itemIndex);
        }
        previous = item;
      });
      while (parts.length && parts[parts.length - 1] === " ") {
        parts.pop(); line.charX.pop(); line.charItemIndex.pop();
      }
      var leading = 0;
      while (leading < parts.length && parts[leading] === " ") leading += 1;
      if (leading) { parts.splice(0, leading); line.charX.splice(0, leading); line.charItemIndex.splice(0, leading); }
      line.text = parts.join("");
      line.yPercent = line.pageHeight > 0 ? Math.max(0, Math.min(100, line.y / line.pageHeight * 100)) : 0;
      line.heightPercent = line.pageHeight > 0
        ? Math.max.apply(Math, line.items.map(function (item) { return item.height; })) / line.pageHeight * 100 : 0;
    });
    return lines;
  }

  function appendLineCharacter(line, parts, character, x, itemIndex) {
    parts.push(character);
    line.charX.push(x);
    line.charItemIndex.push(itemIndex);
  }

  function nestedParentLabel(label) {
    var match = String(label || "").toLowerCase().match(/^([a-z])\((i{1,3}|iv|v|vi{1,3}|ix|x)\)$/);
    return match ? match[1] : "";
  }

  function romanValue(label) {
    var roman = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"];
    var index = roman.indexOf(String(label || "").toLowerCase());
    return index < 0 ? null : index + 1;
  }

  function letterValue(label) {
    var value = String(label || "").toLowerCase();
    return /^[a-z]$/.test(value) ? value.charCodeAt(0) - 96 : null;
  }

  function topLevelSubparts(parts) {
    return (parts || []).filter(function (part) { return !nestedParentLabel(part.label); });
  }

  function leafSubparts(parts) {
    parts = parts || [];
    function hasScore(part) {
      return Boolean(part && (part.score != null || part.scoreValues && part.scoreValues.length));
    }
    return parts.filter(function (part) {
      var label = String(part.label || "").toLowerCase();
      var parent = nestedParentLabel(label);
      if (parent) {
        var parentPart = parts.find(function (entry) { return String(entry.label || "").toLowerCase() === parent; });
        var siblings = parts.filter(function (entry) { return nestedParentLabel(entry.label) === parent; });
        var anyChildScored = siblings.some(hasScore);
        return !(parentPart && hasScore(parentPart) && !anyChildScored);
      }

      var children = parts.filter(function (entry) { return nestedParentLabel(entry.label) === label; });
      if (!children.length) return true;
      if (children.some(hasScore)) return false;
      return hasScore(part);
    });
  }

  function nextSubpartDescriptor(question, label, nestedAdjacent) {
    var value = String(label || "").toLowerCase();
    var parts = question && question.subparts || [];
    var top = topLevelSubparts(parts);
    if (!top.length) {
      if (value === "a") return { label: value, parentLabel: "" };
      if (value === "i") return { label: value, parentLabel: "" };
      return null;
    }

    var firstTop = String(top[0].label || "").toLowerCase();
    var lastTop = String(top[top.length - 1].label || "").toLowerCase();
    var alphaMode = letterValue(firstTop) != null && firstTop !== "i";
    var activeParent = alphaMode ? lastTop : "";
    var children = activeParent ? parts.filter(function (part) { return nestedParentLabel(part.label) === activeParent; }) : [];
    var roman = romanValue(value);

    if (alphaMode && activeParent) {
      var expectedLetter = letterValue(activeParent);
      if (nestedAdjacent && roman === 1 && !children.length) {
        return { label: activeParent + "(i)", parentLabel: activeParent };
      }
      if (letterValue(value) != null && letterValue(value) === expectedLetter + 1) {
        return { label: value, parentLabel: "" };
      }
      if (roman != null && children.length && roman === children.length + 1) {
        return { label: activeParent + "(" + value + ")", parentLabel: activeParent };
      }
      if (roman === 1 && !children.length && expectedLetter < 8) {
        return { label: activeParent + "(i)", parentLabel: activeParent };
      }
      return null;
    }

    var lastRoman = romanValue(lastTop);
    if (lastRoman != null && roman != null && roman === lastRoman + 1) {
      return { label: value, parentLabel: "" };
    }
    return null;
  }

  function subpartsForLine(line, question) {
    var found = [];
    SUBPART_RE.lastIndex = 0;
    var match;
    var lastAccepted = null;
    while ((match = SUBPART_RE.exec(line.text))) {
      var prefix = line.text.slice(0, match.index);
      var atLineStart = /^\s*$/.test(prefix);
      var afterQuestionNumber = /^\s*\d{1,3}[.．]\s*$/.test(prefix);
      var nestedAdjacent = Boolean(lastAccepted && romanValue(match[1]) != null &&
        /^\s*$/.test(line.text.slice(lastAccepted.end, match.index)));
      var itemIndex = line.charItemIndex[match.index];
      var item = line.items[itemIndex];
      var firstIndexInItem = line.charItemIndex.findIndex(function (index, charIndex) {
        return index === itemIndex && !/\s/.test(line.text.charAt(charIndex));
      });
      var parallelAfterGap = Boolean(item && itemIndex > 0 && match.index === firstIndexInItem &&
        line.itemGaps[itemIndex] >= 2 * Math.max(1, item.height));
      var label = match[1].toLowerCase();
      if (!(atLineStart || afterQuestionNumber || parallelAfterGap || nestedAdjacent)) continue;
      var descriptor = nextSubpartDescriptor(question, label, nestedAdjacent);
      if (!descriptor) continue;
      var anchor = { label: descriptor.label, x: line.charX[match.index] || 0, page: line.page, y: line.y };
      found.push(anchor);
      if (question) question.subparts.push({ label: descriptor.label, score: null, scoreValues: [], x: anchor.x, page: anchor.page, y: anchor.y });
      lastAccepted = { label: label, end: match.index + match[0].length };
    }
    return found;
  }

  function scoresForLine(line) {
    var found = [];
    SCORE_RE.lastIndex = 0;
    var match;
    while ((match = SCORE_RE.exec(line.text))) {
      found.push({ value: roundHalf(Number(match[1])), x: line.charX[match.index] || 0, page: line.page, y: line.y });
    }
    return found.sort(function (a, b) { return a.x - b.x; });
  }

  function questionNumberFromLine(line, expected) {
    if (!line.text || !line.pageWidth) return null;
    var match = line.text.match(/^\s*(\d{1,3})[.．](?=\s|$)/);
    if (!match) return null;
    var startIndex = line.text.search(/\S/);
    if (startIndex < 0 || line.charX[startIndex] > line.pageWidth * 0.28) return null;
    var number = Number(match[1]);
    if (!Number.isInteger(number) || number < 1) return null;
    if (expected != null && number !== expected) return { gap: number, expected: expected };
    return { number: number };
  }

  function sectionFromLine(line) {
    var match = line.text.match(SECTION_RE);
    if (!match) return null;
    var scoreMatch = null;
    SECTION_SCORE_RE.lastIndex = 0;
    scoreMatch = SECTION_SCORE_RE.exec(line.text);
    var name = (scoreMatch ? line.text.slice(0, scoreMatch.index) : line.text).trim().replace(/[：:]$/, "");
    name = name.replace(/^(Section|Part)([A-Z]\d*)$/i, "$1 $2");
    return { name: name || match[1], score: scoreMatch ? roundHalf(Number(scoreMatch[1])) : null };
  }

  function paperMaximumFromLine(line) {
    var text = String(line && line.text || "").replace(/\s+/g, " ").trim();
    var compactText = text.replace(/\s+/g, "");
    var patterns = [
      { text: compactText, pattern: /本試卷(?:滿分|總分)(?:為|是|[:：])?[（(]?(\d+(?:\.5)?)(?:分|marks?)?[）)]?/i },
      { text: compactText, pattern: /本卷(?:滿分|得分)[:：]?[（(]?(\d+(?:\.5)?)(?:分|marks?)?[）)]?/i },
      { text: text, pattern: /(?:(?:maximum|full)\s+marks?(?:\s+for\s+this\s+(?:paper|exam|test))?|total\s+marks?\s+for\s+this\s+(?:paper|exam|test))\s*(?:is|[:：])?\s*[（(]?\s*(\d+(?:\.5)?)\s*(?:marks?)?\s*[）)]?/i }
    ];
    for (var index = 0; index < patterns.length; index += 1) {
      var match = patterns[index].text.match(patterns[index].pattern);
      if (match) return roundHalf(Number(match[1]));
    }
    return null;
  }

  function coverBoxPaperMaximum(pageLines) {
    var cover = (pageLines || []).find(function (record) { return Number(record.page.pageNumber) === 1; });
    if (!cover) return null;
    for (var lineIndex = 0; lineIndex < cover.lines.length; lineIndex += 1) {
      var labelLine = cover.lines[lineIndex];
      var match = /本卷\s*得分/.exec(labelLine.text);
      if (!match) continue;
      var labelItemIndexes = new Set();
      for (var charIndex = match.index; charIndex < match.index + match[0].length; charIndex += 1) {
        if (labelLine.charItemIndex[charIndex] != null) labelItemIndexes.add(labelLine.charItemIndex[charIndex]);
      }
      var labelItems = Array.from(labelItemIndexes).map(function (index) { return labelLine.items[index]; }).filter(Boolean);
      if (!labelItems.length) continue;
      var labelLeft = Math.min.apply(Math, labelItems.map(function (item) { return item.x; }));
      var labelRight = Math.max.apply(Math, labelItems.map(function (item) { return item.x + item.width; }));
      for (var below = lineIndex + 1; below <= Math.min(lineIndex + 3, cover.lines.length - 1); below += 1) {
        var candidate = cover.lines[below];
        var compact = candidate.text.replace(/\s+/g, "");
        if (!/^\d{1,3}(?:\.5)?$/.test(compact)) continue;
        var candidateLeft = Math.min.apply(Math, candidate.items.map(function (item) { return item.x; }));
        var candidateRight = Math.max.apply(Math, candidate.items.map(function (item) { return item.x + item.width; }));
        var center = (candidateLeft + candidateRight) / 2;
        if (center >= labelLeft - 2 && center <= labelRight + 2) return roundHalf(Number(compact));
      }
      return null;
    }
    return null;
  }

  function isPageHeaderLine(line) {
    return PAGE_HEADER_RE.test(String(line && line.text || ""));
  }

  function endMarkerText(text) {
    var compact = String(text || "").replace(/[\s~～〜﹏]+/g, "").toLowerCase();
    return END_MARKERS.has(compact);
  }

  function ignoredForEndMarker(line, options) {
    if (isPageHeaderLine(line)) return true;
    var top = Math.max(0, Number(options.topCropPercent) || 0);
    var bottom = Math.max(0, Number(options.bottomCropPercent) || 0);
    return line.yPercent < top || line.yPercent + line.heightPercent > 100 - bottom;
  }

  function detectRepeatedHeaderTopPercent(pages) {
    var candidates = [];
    var sourcePages = pages || [];
    sourcePages.forEach(function (page) {
      lineGroups(page, 3.5).forEach(function (line) {
        if (isPageHeaderLine(line)) {
          candidates.push({ page: page.pageNumber, y: line.yPercent, bottom: line.yPercent + line.heightPercent });
        }
      });
    });
    candidates.sort(function (a, b) { return a.y - b.y; });
    for (var start = 0; start < candidates.length; start += 1) {
      var cluster = candidates.filter(function (entry) { return Math.abs(entry.y - candidates[start].y) <= 1.25; });
      var pagesInCluster = new Set(cluster.map(function (entry) { return entry.page; }));
      if (pagesInCluster.size >= 2) {
        var headerBottom = Math.max.apply(Math, cluster.map(function (entry) { return entry.bottom; }));
        var firstContentTops = [];
        pagesInCluster.forEach(function (pageNumber) {
          var page = sourcePages.find(function (entry) { return Number(entry.pageNumber) === Number(pageNumber); });
          if (!page) return;
          var pageHeaderBottom = Math.max.apply(Math, cluster.filter(function (entry) {
            return Number(entry.page) === Number(pageNumber);
          }).map(function (entry) { return entry.bottom; }));
          var firstContent = lineGroups(page, 3.5).filter(function (line) {
            return !isPageHeaderLine(line) && line.yPercent > pageHeaderBottom;
          }).sort(function (a, b) { return a.yPercent - b.yPercent; })[0];
          if (firstContent) firstContentTops.push(firstContent.yPercent);
        });
        var proposed = headerBottom + 1.5;
        if (firstContentTops.length) {
          proposed = Math.min(proposed, Math.min.apply(Math, firstContentTops) - 0.2);
        }
        return Math.max(0, Math.floor(Math.min(50, proposed) * 10) / 10);
      }
    }
    return null;
  }

  function addMainScore(question, score) {
    if (question.mainScore == null) question.mainScore = score.value;
    else if (question.mainScore !== score.value) question.extraMainScores.push(score.value);
  }

  function scoreValues(part) {
    if (!part.scoreValues) part.scoreValues = [];
    return part.scoreValues;
  }

  function assignPartScore(part, score) {
    if (!part) return false;
    var values = scoreValues(part);
    if (part.score != null || values.length) return false;
    values.push(score.value);
    return true;
  }

  function attachScore(question, score, sameLineParts, questionStarted) {
    if (!question) return;
    if (sameLineParts.length) {
      var preceding = sameLineParts.filter(function (part) { return part.x <= score.x; });
      if (preceding.length) {
        var leftmostMatch = preceding.reduce(function (best, part) { return !best || part.x > best.x ? part : best; }, null);
        if (assignPartScore(question.subparts.find(function (part) { return part.label === leftmostMatch.label; }), score)) return;
      } else if (questionStarted) {
        addMainScore(question, score);
        return;
      }
    }

    var leaves = leafSubparts(question.subparts);
    var unscored = leaves.filter(function (part) { return part.score == null && !(part.scoreValues || []).length; });
    if (!questionStarted && unscored.length) {
      assignPartScore(unscored[unscored.length - 1], score);
      return;
    }
    addMainScore(question, score);
  }

  function finalizeQuestion(question, options) {
    var crop = options.crop || { topPercent: 0, bottomPercent: 0 };
    var parts = question.subparts;
    var leaves = leafSubparts(parts);
    var scoredIndexes = [];
    leaves.forEach(function (part, index) { if (part.score != null) scoredIndexes.push(index); });
    if (leaves.length > 1 && scoredIndexes.length === 1 && scoredIndexes[0] === leaves.length - 1 && question.mainScore == null) {
      question.mainScore = leaves[leaves.length - 1].score;
      leaves[leaves.length - 1].score = null;
      question.sharedSubpartScore = true;
    }
    var scored = leaves.filter(function (part) { return part.score != null; });
    var allScored = leaves.length > 0 && scored.length === leaves.length;
    var partSum = allScored ? roundHalf(scored.reduce(function (sum, part) { return sum + part.score; }, 0)) : null;
    question.subpartScore = partSum;
    question.score = allScored ? partSum : question.mainScore;
    question.scoreMismatch = allScored && question.mainScore != null && Math.abs(partSum - question.mainScore) > 0.001;
    question.scoreReviewed = false;
    question.start = question.start || { page: 1, percent: crop.topPercent || 0 };
    question.end = question.end || { page: options.pageCount, percent: 100 - (crop.bottomPercent || 0) };
    question.status = question.scoreMismatch ? "score-mismatch" : question.score == null ? "missing-score" : "read";
    return question;
  }

  function parseQuestionTextPages(pages, options) {
    options = options || {};
    var source = (pages || []).slice().sort(function (a, b) { return a.pageNumber - b.pageNumber; });
    var pageLines = source.map(function (page) { return { page: page, lines: lineGroups(page, options.lineTolerance || 3.5) }; });
    var sections = [];
    var questions = [];
    var sequenceGaps = [];
    var currentSection = "";
    var currentQuestion = null;
    var lastNumber = null;
    var expectedTotal = coverBoxPaperMaximum(pageLines);
    var pageRecords = pageLines.map(function (record) {
      var meaningful = record.lines.filter(function (line) { return !ignoredForEndMarker(line, options); });
      return { page: record.page, lines: record.lines, meaningful: meaningful,
        markers: meaningful.filter(function (line) { return endMarkerText(line.text); }) };
    });
    var lastContentIndex = pageRecords.length - 1;
    while (lastContentIndex >= 0) {
      var tail = pageRecords[lastContentIndex];
      if (tail.meaningful.length && tail.meaningful.every(function (line) { return endMarkerText(line.text); })) {
        lastContentIndex -= 1;
      } else break;
    }
    var finalContentPage = lastContentIndex >= 0 ? pageRecords[lastContentIndex].page.pageNumber :
      source.length ? source[0].pageNumber : 1;
    var samePageEndMarker = null;
    if (lastContentIndex >= 0) {
      var finalRecord = pageRecords[lastContentIndex];
      var finalMarkers = finalRecord.markers;
      if (finalMarkers.length) {
        var lastMarkerIndex = finalRecord.meaningful.lastIndexOf(finalMarkers[finalMarkers.length - 1]);
        if (finalRecord.meaningful.slice(lastMarkerIndex).every(function (line) { return endMarkerText(line.text); })) {
          samePageEndMarker = finalMarkers[finalMarkers.length - 1];
        }
      }
    }
    pageLines.forEach(function (record) {
      var page = record.page;
      var lines = record.lines;
      lines.forEach(function (line) {
        var detectedTotal = paperMaximumFromLine(line);
        if (detectedTotal != null) {
          if (expectedTotal == null) expectedTotal = detectedTotal;
          return;
        }

        var section = sectionFromLine(line);
        if (section) {
          currentSection = section.name;
          var existing = sections.find(function (entry) { return entry.name === section.name; });
          if (existing) {
            if (section.score != null) existing.score = section.score;
          } else sections.push({ name: section.name, score: section.score });
          return;
        }

        var candidate = questionNumberFromLine(line, null);
        if (candidate && candidate.number === 1 && lastNumber != null && lastNumber !== 1) {
          questions.length = 0;
          sequenceGaps.length = 0;
          currentQuestion = null;
          lastNumber = null;
        }
        var questionMark = questionNumberFromLine(line, lastNumber == null ? null : lastNumber + 1);
        var questionStarted = false;
        if (questionMark && questionMark.number) {
          lastNumber = questionMark.number;
          currentQuestion = {
            number: questionMark.number,
            section: currentSection,
            score: null,
            mainScore: null,
            extraMainScores: [],
            subparts: [],
            start: { page: line.page, percent: line.yPercent },
            end: null,
            scoreMismatch: false,
            scoreReviewed: false,
            manual: false
          };
          questions.push(currentQuestion);
          questionStarted = true;
        } else if (questionMark && questionMark.gap != null) {
          sequenceGaps.push({ page: line.page, found: questionMark.gap, expected: questionMark.expected });
        }

        var partAnchors = subpartsForLine(line, currentQuestion);
        if (partAnchors.length && currentQuestion) {
          partAnchors.forEach(function (anchor) {
            var part = currentQuestion.subparts.find(function (entry) { return entry.label === anchor.label; });
            anchor.scoreValues = part.scoreValues;
          });
        }

        var scoreTokens = scoresForLine(line);
        var scoresInAssignmentOrder = partAnchors.length ? scoreTokens : scoreTokens.slice().reverse();
        scoresInAssignmentOrder.forEach(function (score) {
          attachScore(currentQuestion, score, partAnchors, questionStarted);
        });
      });
    });

    questions.forEach(function (question, index) {
      question.subparts.forEach(function (part) {
        if (part.scoreValues && part.scoreValues.length) part.score = part.scoreValues[0];
        delete part.scoreValues;
        delete part.x; delete part.y; delete part.page;
      });
      var next = questions[index + 1];
      var topCropPercent = Math.max(0, Number(options.topCropPercent) || 0);
      var bottomCropPercent = Math.max(0, Number(options.bottomCropPercent) || 0);
      var nextStartsAtOrAboveCrop = next && Number(next.start.page) > Number(question.start.page) &&
        Number(next.start.percent) <= topCropPercent;
      question.end = nextStartsAtOrAboveCrop
        ? { page: Number(next.start.page) - 1, percent: 100 - bottomCropPercent }
        : next ? { page: next.start.page, percent: next.start.percent } :
        samePageEndMarker && samePageEndMarker.page === finalContentPage
          ? { page: finalContentPage, percent: samePageEndMarker.yPercent }
          : { page: finalContentPage, percent: 100 - (Number(options.bottomCropPercent) || 0) };
      finalizeQuestion(question, { pageCount: source.length || 1, crop: { topPercent: options.topCropPercent || 0, bottomPercent: options.bottomCropPercent || 0 } });
    });

    return {
      format: FORMAT,
      version: VERSION,
      sourcePageCount: source.length,
      expectedTotal: expectedTotal,
      suggestedTopCropPercent: detectRepeatedHeaderTopPercent(source),
      crop: { topPercent: Number(options.topCropPercent) || 0, bottomPercent: Number(options.bottomCropPercent) || 0 },
      sections: sections,
      questions: questions,
      sequenceGaps: sequenceGaps,
      hasText: source.some(function (page) { return (page.items || []).some(function (item) { return textOf(item).trim(); }); })
    };
  }

  function detectRepeatedPageHeaderTopPercent(pages) {
    return detectRepeatedHeaderTopPercent(pages);
  }

  function questionStatus(question) {
    if (question && question.scoreMismatch && !question.scoreReviewed) return "分數不一致";
    if (!question || question.score == null || !Number.isFinite(Number(question.score))) return "待補分數";
    if (question.manual || question.scoreReviewed) return "已修改";
    return "已讀取";
  }

  function refreshQuestionScore(question) {
    var parts = leafSubparts(question.subparts || []);
    var scored = parts.filter(function (part) { return part.score != null && Number.isFinite(Number(part.score)); });
    if (scored.length) question.sharedSubpartScore = false;
    var allScored = parts.length > 0 && scored.length === parts.length;
    var total = allScored ? roundHalf(scored.reduce(function (sum, part) { return sum + Number(part.score); }, 0)) : null;
    question.subpartScore = total;
    question.scoreMismatch = allScored && question.mainScore != null && Math.abs(total - Number(question.mainScore)) > 0.001;
    question.score = allScored ? total : question.mainScore;
    return question;
  }

  function serializeMarkSheetTsv(questions, mode) {
    return markSheetRows(questions, mode).map(function (row) {
      return row.map(function (value) { return String(value == null ? "" : value).replace(/[\t\r\n]/g, " "); }).join("\t");
    }).join("\r\n");
  }

  function createQuestion(questions, pageCount, section) {
    var nextNumber = (questions || []).reduce(function (maximum, question) {
      return Math.max(maximum, Number(question.number) || 0);
    }, 0) + 1;
    var question = {
      number: nextNumber, section: String(section || ""), score: null, mainScore: null,
      subpartScore: null, scoreMismatch: false, scoreReviewed: false, manual: true,
      start: { page: 1, percent: 0 }, end: { page: Math.max(1, Number(pageCount) || 1), percent: 100 }, subparts: []
    };
    (questions || []).push(question);
    return question;
  }

  function setQuestionScore(question, value) {
    var number = value === "" || value == null ? null : Number(value);
    question.mainScore = Number.isFinite(number) ? roundHalf(number) : null;
    question.manual = true;
    return refreshQuestionScore(question);
  }

  function setSubpartScore(question, index, value) {
    var part = question.subparts && question.subparts[index];
    if (!part) return false;
    var number = value === "" || value == null ? null : Number(value);
    part.score = Number.isFinite(number) ? roundHalf(number) : null;
    question.manual = true;
    refreshQuestionScore(question);
    return true;
  }

  function splitSubpart(question, index) {
    var part = question.subparts && question.subparts[index];
    if (!part) return [];
    var label = String(part.label || "a");
    var split = [
      { label: label + "-1", score: null },
      { label: label + "-2", score: null }
    ];
    question.subparts.splice(index, 1, split[0], split[1]);
    question.manual = true;
    refreshQuestionScore(question);
    return split;
  }

  function mergeSubparts(question, firstIndex, secondIndex) {
    if (!question.subparts || Math.abs(firstIndex - secondIndex) !== 1) return null;
    var low = Math.min(firstIndex, secondIndex);
    var first = question.subparts[low];
    var second = question.subparts[low + 1];
    if (!first || !second) return null;
    var merged = {
      label: String(first.label || "") + "+" + String(second.label || ""),
      score: first.score == null || second.score == null ? null : roundHalf(Number(first.score) + Number(second.score))
    };
    question.subparts.splice(low, 2, merged);
    question.manual = true;
    refreshQuestionScore(question);
    return merged;
  }

  function sectionSummaries(config) {
    var totals = {};
    (config.sections || []).forEach(function (section) { totals[section.name] = 0; });
    (config.questions || []).forEach(function (question) {
      if (question.score != null && Number.isFinite(Number(question.score))) totals[question.section || ""] = (totals[question.section || ""] || 0) + Number(question.score);
    });
    return (config.sections || []).map(function (section) {
      var actual = roundHalf(totals[section.name] || 0);
      return { name: section.name, actual: actual, expected: section.score,
        matches: section.score == null ? null : Math.abs(actual - section.score) < 0.001 };
    });
  }

  function wholePaperSummary(config) {
    var sections = config.sections || [];
    var expected = config.expectedTotal != null && Number.isFinite(Number(config.expectedTotal))
      ? roundHalf(Number(config.expectedTotal))
      : sections.length && sections.every(function (section) { return section.score != null; })
        ? roundHalf(sections.reduce(function (sum, section) { return sum + Number(section.score); }, 0)) : null;
    var actual = roundHalf((config.questions || []).reduce(function (sum, question) {
      return sum + (question.score == null ? 0 : Number(question.score));
    }, 0));
    return { actual: actual, expected: expected, matches: expected == null ? null : Math.abs(actual - expected) < 0.001 };
  }

  function questionCode(question, subpart) {
    var number = String(question.number == null ? "" : question.number).trim();
    var label = String(subpart && subpart.label || "").replace(/[()（）\s]/g, "");
    return "Q" + number + label;
  }

  function markSheetRows(questions, mode) {
    var rows = [];
    (questions || []).forEach(function (question) {
      var leaves = leafSubparts(question.subparts || []);
      var allSubpartsScored = leaves.length &&
        leaves.every(function (subpart) { return subpart.score != null && Number.isFinite(Number(subpart.score)); });
      if (mode === "subpart" && !question.sharedSubpartScore && allSubpartsScored) {
        leaves.forEach(function (subpart) {
          var code = questionCode(question, subpart);
          rows.push([code, code, subpart.score == null ? "" : String(subpart.score), "否", question.section || "", ""]);
        });
      } else {
        var code = questionCode(question);
        rows.push([code, code, question.score == null ? "" : String(question.score), "否", question.section || "", ""]);
      }
    });
    return rows;
  }

  function xlsxRows(questions, totalScore) {
    var rows = markSheetRows(questions, "question");
    var headers = ["班別", "學號", "姓名"].concat(rows.map(function (row) { return row[0]; })).concat(["總分"]);
    var marks = ["滿分", "", ""].concat(rows.map(function (row) { return row[2]; })).concat([totalScore == null ? "" : String(totalScore)]);
    return [headers, marks];
  }

  function normalizeConfig(raw) {
    return {
      format: FORMAT,
      version: VERSION,
      sourcePageCount: Number(raw.sourcePageCount),
      expectedTotal: raw.expectedTotal == null ? null : Number(raw.expectedTotal),
      crop: {
        topPercent: Number(raw.crop.topPercent),
        bottomPercent: Number(raw.crop.bottomPercent)
      },
      sections: raw.sections.map(function (section) {
        return { name: String(section.name), score: section.score == null ? null : Number(section.score) };
      }),
      questions: raw.questions.map(function (question) {
        return {
          number: Number(question.number), section: String(question.section || ""),
          score: question.score == null ? null : Number(question.score),
          mainScore: question.mainScore == null ? null : Number(question.mainScore),
          subpartScore: question.subpartScore == null ? null : Number(question.subpartScore),
          scoreMismatch: Boolean(question.scoreMismatch), scoreReviewed: Boolean(question.scoreReviewed),
          sharedSubpartScore: Boolean(question.sharedSubpartScore),
          manual: Boolean(question.manual),
          start: { page: Number(question.start.page), percent: Number(question.start.percent) },
          end: { page: Number(question.end.page), percent: Number(question.end.percent) },
          subparts: question.subparts.map(function (part) {
            return { label: String(part.label), score: part.score == null ? null : Number(part.score) };
          })
        };
      })
    };
  }

  function validateConfig(raw, currentPageCount) {
    var errors = [];
    var warnings = [];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: ["設定 JSON 必須是物件。"], warnings: [] };
    if (raw.format !== FORMAT) errors.push("設定格式標識不支援。");
    if (raw.version !== VERSION) errors.push("設定版本不支援；目前只支援版本 1。");
    if (!Number.isInteger(Number(raw.sourcePageCount)) || Number(raw.sourcePageCount) < 1) errors.push("來源 PDF 頁數缺失或不正確。");
    if (!raw.crop || typeof raw.crop !== "object") errors.push("裁切設定缺失。");
    if (!Array.isArray(raw.sections)) errors.push("分部清單缺失或格式不正確。");
    if (!Array.isArray(raw.questions)) errors.push("題目清單缺失或格式不正確。");
    if (errors.length) return { ok: false, errors: errors, warnings: warnings };

    var top = Number(raw.crop.topPercent);
    var bottom = Number(raw.crop.bottomPercent);
    if (raw.expectedTotal != null && (!Number.isFinite(Number(raw.expectedTotal)) || Number(raw.expectedTotal) < 0 || roundHalf(Number(raw.expectedTotal)) !== Number(raw.expectedTotal))) {
      errors.push("全卷滿分須為非負半分制數值。");
    }
    if (!Number.isFinite(top) || top < 0 || top > 50) errors.push("頁首裁切百分比須為 0 至 50。");
    if (!Number.isFinite(bottom) || bottom < 0 || bottom > 50) errors.push("頁尾裁切百分比須為 0 至 50。");
    if (Number.isFinite(top) && Number.isFinite(bottom) && top + bottom >= 100) errors.push("上下裁切百分比合計必須少於 100。");

    var sectionNames = new Set();
    raw.sections.forEach(function (section, index) {
      if (!section || typeof section !== "object" || !String(section.name || "").trim()) errors.push("第 " + (index + 1) + " 個分部缺少名稱。");
      else if (sectionNames.has(String(section.name).trim())) errors.push("分部名稱重複：「" + String(section.name).trim() + "」。");
      else sectionNames.add(String(section.name).trim());
      if (section && section.score != null && (!Number.isFinite(Number(section.score)) || Number(section.score) < 0 || roundHalf(Number(section.score)) !== Number(section.score))) {
        errors.push("分部「" + String(section.name || index + 1) + "」分數須為非負半分制數值。");
      }
    });

    var numbers = new Set();
    var sourcePageCount = Number(raw.sourcePageCount);
    raw.questions.forEach(function (question, index) {
      var label = "第 " + (index + 1) + " 題";
      if (!question || typeof question !== "object") { errors.push(label + "格式不正確。"); return; }
      var number = Number(question.number);
      if (!Number.isInteger(number) || number < 1) errors.push(label + "題號須為正整數。");
      else if (numbers.has(number)) errors.push("題號重複：Q" + number + "。");
      else numbers.add(number);
      if (question.score != null && (!Number.isFinite(Number(question.score)) || Number(question.score) < 0 || roundHalf(Number(question.score)) !== Number(question.score))) errors.push("Q" + (Number.isInteger(number) ? number : index + 1) + " 分數須為非負半分制數值。");
      if (!question.start || !question.end) { errors.push("Q" + (Number.isInteger(number) ? number : index + 1) + " 起點或終點缺失。"); return; }
      [ ["起點", question.start], ["終點", question.end] ].forEach(function (entry) {
        var point = entry[1];
        if (!Number.isInteger(Number(point.page)) || Number(point.page) < 1 || Number(point.page) > sourcePageCount) errors.push("Q" + (Number.isInteger(number) ? number : index + 1) + entry[0] + "頁碼超出來源 PDF 範圍。");
        if (!Number.isFinite(Number(point.percent)) || Number(point.percent) < 0 || Number(point.percent) > 100) errors.push("Q" + (Number.isInteger(number) ? number : index + 1) + entry[0] + "位置百分比須為 0 至 100。");
      });
      if (Number(question.start.page) > Number(question.end.page) ||
          Number(question.start.page) === Number(question.end.page) && Number(question.start.percent) > Number(question.end.percent)) {
        errors.push("Q" + (Number.isInteger(number) ? number : index + 1) + "起點在終點之後。");
      }
      if (!Array.isArray(question.subparts)) errors.push("Q" + (Number.isInteger(number) ? number : index + 1) + "分題清單格式不正確。");
      else question.subparts.forEach(function (part, partIndex) {
        if (!part || !String(part.label || "").trim()) errors.push("Q" + (Number.isInteger(number) ? number : index + 1) + "第 " + (partIndex + 1) + " 個分題缺少標籤。");
        if (part && part.score != null && (!Number.isFinite(Number(part.score)) || Number(part.score) < 0 || roundHalf(Number(part.score)) !== Number(part.score))) errors.push("Q" + (Number.isInteger(number) ? number : index + 1) + "分題分數須為非負半分制數值。");
      });
    });

    if (Number.isInteger(Number(currentPageCount)) && Number(currentPageCount) > 0) {
      if (Number(currentPageCount) !== sourcePageCount) warnings.push("目前 PDF 有 " + currentPageCount + " 頁，範本來源有 " + sourcePageCount + " 頁；已保留全部界線供核對。");
      raw.questions.forEach(function (question) {
        if (question && question.start && Number(question.start.page) > currentPageCount) errors.push("Q" + question.number + " 起點超出目前 PDF 頁數。");
        if (question && question.end && Number(question.end.page) > currentPageCount) errors.push("Q" + question.number + " 終點超出目前 PDF 頁數。");
      });
    }
    if (errors.length) return { ok: false, errors: errors, warnings: warnings };
    return { ok: true, config: normalizeConfig(raw), errors: [], warnings: warnings };
  }

  function serializeConfig(config) {
    var raw = Object.assign({ format: FORMAT, version: VERSION }, config || {});
    var result = validateConfig(raw);
    if (!result.ok) throw new Error(result.errors.join(" "));
    return JSON.stringify(result.config, null, 2) + "\n";
  }

  function importConfig(text, currentPageCount) {
    var raw;
    try { raw = JSON.parse(String(text)); }
    catch (error) { return { ok: false, errors: ["設定 JSON 無法讀取。"], warnings: [] }; }
    return validateConfig(raw, currentPageCount);
  }

  return {
    FORMAT: FORMAT,
    VERSION: VERSION,
    parseQuestionTextPages: parseQuestionTextPages,
    detectRepeatedPageHeaderTopPercent: detectRepeatedPageHeaderTopPercent,
    questionStatus: questionStatus,
    sectionSummaries: sectionSummaries,
    wholePaperSummary: wholePaperSummary,
    questionCode: questionCode,
    refreshQuestionScore: refreshQuestionScore,
    serializeMarkSheetTsv: serializeMarkSheetTsv,
    createQuestion: createQuestion,
    setQuestionScore: setQuestionScore,
    setSubpartScore: setSubpartScore,
    splitSubpart: splitSubpart,
    mergeSubparts: mergeSubparts,
    markSheetRows: markSheetRows,
    xlsxRows: xlsxRows,
    validateConfig: validateConfig,
    serializeConfig: serializeConfig,
    importConfig: importConfig
  };
});
