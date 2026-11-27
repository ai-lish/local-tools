(function (root, factory) {
  "use strict";
  var api = factory(root.PdfMarkingModel, root.PdfMarkingPaper1Model);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.PdfMarkingPaper1MarksModel = api;
})(typeof window !== "undefined" ? window : globalThis, function (ChoiceModel, PaperModel) {
  "use strict";

  var FORMAT = "pdf-marking-paper1-marks";
  var VERSION = 1;

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function parseIdentity(filename) {
    var match = String(filename || "").match(/^(\d+\s*[A-Za-z])\s*(\d+)(?=\D|$)/);
    if (!match) return { className: "", studentId: "" };
    return { className: match[1].replace(/\s+/g, "").toUpperCase(), studentId: String(Number(match[2])) };
  }
  function compareStudents(left, right) {
    var collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
    var classOrder = collator.compare(String(left.className || "").trim(), String(right.className || "").trim());
    if (classOrder) return classOrder;
    var leftId = String(left.studentId || "").trim();
    var rightId = String(right.studentId || "").trim();
    if (ChoiceModel && typeof ChoiceModel.compareNumericIds === "function" && /^\d+$/.test(leftId) && /^\d+$/.test(rightId)) {
      return ChoiceModel.compareNumericIds(leftId, rightId);
    }
    return collator.compare(leftId, rightId);
  }
  function identityKey(student) {
    return String(student.className || "").trim().toUpperCase() + "|" + String(student.studentId || "").trim().replace(/^0+(?=\d)/, "");
  }
  function checkDuplicates(students) {
    var seen = new Map();
    var duplicates = [];
    (students || []).forEach(function (student, index) {
      var key = identityKey(student);
      if (!student.className || !/^\d+$/.test(String(student.studentId || ""))) return;
      if (seen.has(key)) duplicates.push({ key: key, indexes: [seen.get(key), index] });
      else seen.set(key, index);
    });
    return duplicates;
  }
  function splitCombined(pageCount, pagesPerStudent) {
    var total = Math.max(0, Math.trunc(Number(pageCount) || 0));
    var group = Math.max(1, Math.trunc(Number(pagesPerStudent) || 1));
    var ranges = [];
    for (var start = 1; start <= total; start += group) {
      var end = Math.min(total, start + group - 1);
      ranges.push({ pageStart: start, pageEnd: end, pageCount: end - start + 1, remainder: end - start + 1 < group });
    }
    return { ranges: ranges, remainderPages: total % group };
  }
  function buildItems(questions, mode) {
    var sourceQuestions = questions || [];
    return (PaperModel.markSheetRows(sourceQuestions, mode || "question") || []).map(function (row) {
      var match = String(row[0]).match(/^Q(\d+)/);
      var questionNumber = match ? Number(match[1]) : null;
      var question = sourceQuestions.find(function (candidate) { return Number(candidate.number) === questionNumber; });
      return { code: String(row[0]), label: String(row[1]), max: row[2] === "" ? null : Number(row[2]), questionNumber: questionNumber,
        pageNumber: question && question.start ? Number(question.start.page) : null };
    });
  }
  function validateScore(value, maximum) {
    if (value == null || String(value).trim() === "") return { ok: true, value: null, message: "" };
    var number = Number(value);
    var max = Number(maximum);
    if (!Number.isFinite(number)) return { ok: false, value: null, message: "請輸入數字。" };
    if (number < 0 || number > max) return { ok: false, value: null, message: "分數須介乎 0 至滿分 " + max + "。" };
    if (Math.round(number * 2) !== number * 2) return { ok: false, value: null, message: "分數須以 0.5 為步長。" };
    return { ok: true, value: number, message: "" };
  }
  function gradedCount(student, items) {
    return (items || []).filter(function (item) { return student.scores && student.scores[item.code] != null; }).length;
  }
  function totalScore(student, items) {
    return (items || []).reduce(function (sum, item) {
      var value = student.scores && student.scores[item.code];
      return value == null || value === "" ? sum : sum + Number(value);
    }, 0);
  }
  function queue(students, items, mode) {
    var sorted = (students || []).filter(function (student) { return Boolean(student && student.file); }).slice().sort(compareStudents);
    var result = [];
    if (mode === "student") {
      sorted.forEach(function (student) { (items || []).forEach(function (item) { result.push({ student: student, item: item }); }); });
    } else {
      (items || []).forEach(function (item) { sorted.forEach(function (student) { result.push({ student: student, item: item }); }); });
    }
    return result;
  }
  function shiftedPercent(value, adjustment) {
    return Math.max(0, Math.min(100, Number(value) + Number(adjustment || 0)));
  }
  function adjustedBoundary(question, pageNumber, setup, adjustment) {
    var start = question.start.page === pageNumber ? question.start.percent : setup.crop.topPercent;
    var end = question.end.page === pageNumber ? question.end.percent : 100 - setup.crop.bottomPercent;
    return { start: shiftedPercent(start, adjustment), end: shiftedPercent(end, adjustment) };
  }
  function cropBoundary(question, pageNumber, setup, adjustment) {
    var bounds = adjustedBoundary(question, pageNumber, setup, adjustment);
    return { top: Math.max(0, bounds.start - 3), bottom: Math.min(100, bounds.end + 3) };
  }
  function validateAdjustment(delta) {
    var value = Number(delta);
    if (!Number.isInteger(value) || value < -100 || value > 100) return { ok: false, message: "位移須為 -100 至 100 的整數百分比。" };
    return { ok: true, value: value };
  }
  function setStudentPageAdjustment(student, pageNumber, delta) {
    var checked = validateAdjustment(delta);
    if (!checked.ok) return checked;
    student.pageAdjustments = student.pageAdjustments || {};
    student.pageAdjustments[String(pageNumber)] = checked.value;
    return checked;
  }
  function applyPageAdjustment(students, pageNumber, delta) {
    var checked = validateAdjustment(delta);
    if (!checked.ok) return checked;
    (students || []).forEach(function (student) {
      student.pageAdjustments = student.pageAdjustments || {};
      student.pageAdjustments[String(pageNumber)] = checked.value;
    });
    return checked;
  }
  function tsvRows(students, items) {
    var ordered = (students || []).slice().sort(compareStudents);
    return ordered.map(function (student) {
      var scores = (items || []).map(function (item) { return student.scores && student.scores[item.code] != null ? student.scores[item.code] : ""; });
      var total = totalScore(student, items);
      return [student.className || "", student.studentId || ""].concat(scores, [total]);
    });
  }
  function serializeTsv(students, items) {
    return tsvRows(students, items).map(function (row) {
      return row.map(function (value) { return ChoiceModel.safeCsvValue(value); }).join("\t");
    }).join("\r\n");
  }
  function xlsxRows(students, items) {
    var ordered = (students || []).slice().sort(compareStudents);
    var header = ["班別", "學號", "姓名"].concat((items || []).map(function (item) { return item.code; }), ["總分"]);
    var paperMaximum = (items || []).reduce(function (sum, item) {
      var maximum = Number(item.max);
      return Number.isFinite(maximum) ? sum + maximum : sum;
    }, 0);
    var maximum = ["滿分", "", ""].concat((items || []).map(function (item) { return item.max; }), [paperMaximum]);
    var rows = [header, maximum];
    ordered.forEach(function (student) {
      rows.push([student.className || "", student.studentId || "", ""].concat((items || []).map(function (item) {
        return student.scores && student.scores[item.code] != null ? Number(student.scores[item.code]) : "";
      }), [totalScore(student, items)]));
    });
    return rows;
  }
  function serializeProgress(setup, gradeMode, students, items, entryOrder, pdfMode) {
    var scores = {};
    (students || []).forEach(function (student) {
      var key = identityKey(student);
      scores[key] = {};
      (items || []).forEach(function (item) {
        if (student.scores && student.scores[item.code] != null) scores[key][item.code] = Number(student.scores[item.code]);
      });
    });
    return JSON.stringify({ format: FORMAT, version: VERSION, setup: clone(setup), gradeMode: gradeMode === "subpart" ? "subpart" : "question",
      entryOrder: entryOrder === "student" ? "student" : "question", pdfMode: pdfMode === "combined" ? "combined" : "individual",
      students: (students || []).map(function (student) {
        return { className: String(student.className || ""), studentId: String(student.studentId || ""), fileName: String(student.fileName || ""),
          pageCount: Number(student.pageCount) || 0, pageStart: Number(student.pageStart) || 1, pageEnd: Number(student.pageEnd) || Number(student.pageCount) || 0,
          pageAdjustments: clone(student.pageAdjustments || {}) };
      }), scores: scores }, null, 2) + "\n";
  }
  function validateProgress(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, errors: ["進度 JSON 必須是物件。"] };
    if (value.format !== FORMAT) return { ok: false, errors: ["進度格式標識不支援。"] };
    if (value.version !== VERSION) return { ok: false, errors: ["進度版本不支援。"] };
    if (!value.setup || !Array.isArray(value.students) || !value.scores || typeof value.scores !== "object" ||
        ["question", "subpart"].indexOf(value.gradeMode) < 0 || ["question", "student"].indexOf(value.entryOrder) < 0 ||
        ["individual", "combined"].indexOf(value.pdfMode) < 0) return { ok: false, errors: ["進度 JSON 欄位不完整。"] };
    var setup = PaperModel.validateConfig(value.setup);
    if (!setup.ok) return { ok: false, errors: setup.errors };
    var errors = [];
    value.students.forEach(function (student, index) {
      if (!student || typeof student !== "object" || !Number.isInteger(Number(student.pageCount)) || Number(student.pageCount) < 0 ||
          !Number.isInteger(Number(student.pageStart)) || !Number.isInteger(Number(student.pageEnd)) || !student.pageAdjustments || typeof student.pageAdjustments !== "object") {
        errors.push("第 " + (index + 1) + " 名學生資料不正確。");
      }
    });
    if (errors.length) return { ok: false, errors: errors };
    return { ok: true, value: clone(value), warnings: [] };
  }
  function restoreScores(progress, student) {
    var source = progress.scores[identityKey(student)] || {};
    student.scores = {};
    Object.keys(source).forEach(function (code) {
      var item = progress.setup.questions.length ? code : "";
      var value = Number(source[code]);
      if (item && Number.isFinite(value) && value >= 0) student.scores[code] = value;
    });
    return student;
  }

  return { FORMAT: FORMAT, VERSION: VERSION, parseIdentity: parseIdentity, compareStudents: compareStudents,
    identityKey: identityKey, checkDuplicates: checkDuplicates, splitCombined: splitCombined, buildItems: buildItems,
    validateScore: validateScore, gradedCount: gradedCount, totalScore: totalScore, queue: queue,
    adjustedBoundary: adjustedBoundary, cropBoundary: cropBoundary, setStudentPageAdjustment: setStudentPageAdjustment, applyPageAdjustment: applyPageAdjustment,
    tsvRows: tsvRows, serializeTsv: serializeTsv, xlsxRows: xlsxRows, serializeProgress: serializeProgress,
    validateProgress: validateProgress, restoreScores: restoreScores };
});
