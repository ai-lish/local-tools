(function (root) {
  "use strict";

  var model = root.PdfMarkingModel;
  var review = root.PdfMarkingReview;
  if (typeof module !== "undefined" && module.exports) {
    model = model || require("./model.js");
    review = review || require("./review.js");
  }

  var MIN_HINT_PEOPLE = 10;
  var MIN_TOP_GROUP_PEOPLE = 15;
  var collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

  function classKey(value) { return String(value || "").trim().toUpperCase(); }

  function compareStudents(left, right) {
    return collator.compare(classKey(left.classValue), classKey(right.classValue)) ||
      collator.compare(String(left.studentId || "").trim(), String(right.studentId || "").trim()) ||
      left.pageNumber - right.pageNumber;
  }

  function pageAt(config, pageNumber) {
    return (config.pages || {})[pageNumber] || (config.pages || {})[String(pageNumber)] || null;
  }

  function isAnswerPage(config, pageNumber) {
    return (config.excludedPages || []).indexOf(pageNumber) >= 0 || model.isAnswerKeyExcluded(pageAt(config, pageNumber));
  }

  // 未能計分的原因；空字串代表分數可以按現有計分計算。
  function unscorableReason(page) {
    if (!page) return "未讀取";
    if (page.pageFailure) return "整頁定位失敗";
    if (review.hasForcedReadPending(page)) return "整頁讀取後未逐題確認";
    return "";
  }

  // 與 CSV 同一組作答及對錯判定；讀到多選但老師未核對的題目當作待覆核，不計入統計。
  function pageResponses(page, settings) {
    var responses = [];
    [["mc", settings.mcCount, settings.mcKey], ["tf", settings.tfCount, settings.tfKey]].forEach(function (group) {
      var type = group[0];
      var answers = model.choiceAnswersForSettings(page, type, group[1]);
      var byNumber = new Map();
      (page && Array.isArray(page.questions) ? page.questions : []).forEach(function (question) {
        var key = question.type + ":" + Number(question.number);
        if (!byNumber.has(key)) byNumber.set(key, question);
      });
      answers.forEach(function (answer, index) {
        var question = byNumber.get(type + ":" + (index + 1));
        var status = model.choiceAnswerStatus(answer, group[2][index], type, question ? question.status : "review");
        if (status === "多選" && question && question.status === "review" && !question.reviewed) status = "待覆核";
        responses.push({ type: type, number: index + 1, answer: String(answer || "").toUpperCase(), key: group[2][index],
          status: status });
      });
    });
    return responses;
  }

  function scorePage(page, settings) {
    return model.scoreQuestions({
      answers: model.choiceAnswersForSettings(page, "mc", settings.mcCount),
      tfAnswers: model.choiceAnswersForSettings(page, "tf", settings.tfCount)
    }, settings.mcKey, settings.tfKey, settings.mcPoints, settings.tfPoints);
  }

  function optionsFor(config, type, number) {
    var item = (config.items || []).find(function (entry) { return entry.type === type && entry.number === number; });
    var options = item && Array.isArray(item.choices) ? item.choices.map(function (choice) { return choice.option; }) : [];
    return options.length ? options : type === "tf" ? ["T", "F"] : ["A", "B", "C", "D"];
  }

  function emptyCounts(options) {
    return options.reduce(function (counts, option) { counts[option] = 0; return counts; }, {});
  }

  function mostChosenWrong(counts, key) {
    return Object.keys(counts).reduce(function (worst, option) {
      if (option === key || counts[option] <= (counts[key] || 0)) return worst;
      return !worst || counts[option] > counts[worst] ? option : worst;
    }, "");
  }

  function topThird(entries) {
    if (!entries.length) return [];
    var scores = entries.map(function (entry) { return entry.score; }).sort(function (a, b) { return b - a; });
    var cutoff = scores[Math.ceil(scores.length / 3) - 1];
    return entries.filter(function (entry) { return entry.score >= cutoff; });
  }

  function buildItemStats(config) {
    var settings = config.settings;
    var wanted = classKey(config.classFilter);
    var classes = new Map();
    var included = [];
    var skipped = [];
    for (var pageNumber = 1; pageNumber <= config.pageCount; pageNumber += 1) {
      if (isAnswerPage(config, pageNumber)) { skipped.push({ pageNumber: pageNumber, reason: "答案卷頁" }); continue; }
      var page = pageAt(config, pageNumber);
      var pageClass = classKey(page && page.classValue);
      if (pageClass) classes.set(pageClass, pageClass);
      var reason = unscorableReason(page);
      // 已選班別時，班別未知的頁不計入，但一定要交代。
      if (wanted && pageClass && pageClass !== wanted) continue;
      if (wanted && !pageClass && !reason) reason = "班別空白";
      if (reason) { skipped.push({ pageNumber: pageNumber, reason: reason }); continue; }
      included.push({ pageNumber: pageNumber, classValue: String(page.classValue || "").trim(),
        studentId: String(page.studentId || "").trim(), score: scorePage(page, settings).earned,
        responses: pageResponses(page, settings) });
    }
    var top = new Set(topThird(included));
    var questions = [];
    [["mc", settings.mcCount, settings.mcKey], ["tf", settings.tfCount, settings.tfKey]].forEach(function (group) {
      for (var number = 1; number <= group[1]; number += 1) {
        var options = optionsFor(config, group[0], number);
        questions.push({ type: group[0], number: number, key: group[2][number - 1], options: options,
          counts: emptyCounts(options), multiple: 0, blank: 0, pending: 0, valid: 0, correct: 0, rate: null,
          wrong: [], hints: [] });
      }
    });
    var topCounts = questions.map(function (question) { return emptyCounts(question.options); });
    included.forEach(function (entry) {
      entry.responses.forEach(function (response, index) {
        var question = questions[index];
        if (response.status === "待覆核") { question.pending += 1; return; }
        question.valid += 1;
        if (response.status === "多選") question.multiple += 1;
        else if (response.status === "未作答") question.blank += 1;
        else if (Object.prototype.hasOwnProperty.call(question.counts, response.answer)) {
          question.counts[response.answer] += 1;
          if (top.has(entry)) topCounts[index][response.answer] += 1;
        }
        if (response.status === "對") question.correct += 1;
        else question.wrong.push({ classValue: entry.classValue, studentId: entry.studentId,
          pageNumber: entry.pageNumber, answer: response.answer });
      });
    });
    questions.forEach(function (question, index) {
      question.rate = question.valid ? question.correct / question.valid : null;
      question.wrong.sort(compareStudents);
      if (question.valid < MIN_HINT_PEOPLE) return;
      var option = mostChosenWrong(question.counts, question.key);
      if (option) question.hints.push("選 " + option + " 的人（" + question.counts[option] + "）多於選答案 " +
        question.key + " 的人（" + question.counts[question.key] + "）");
      if (question.valid < MIN_TOP_GROUP_PEOPLE) return;
      var counts = topCounts[index];
      option = mostChosenWrong(counts, question.key);
      if (option) question.hints.push("高分三分一學生中，選 " + option + " 的人（" + counts[option] + "）多於選答案 " +
        question.key + " 的人（" + counts[question.key] + "）");
    });
    return { questions: questions, classes: Array.from(classes.values()).sort(collator.compare),
      included: included.length, skipped: skipped, minimumHintPeople: MIN_HINT_PEOPLE };
  }

  function sortItemStats(questions, order) {
    var sorted = (questions || []).slice();
    if (order !== "rate") return sorted;
    // Array.prototype.sort 是穩定排序，同一答對率保持題號次序。
    return sorted.sort(function (left, right) {
      return (left.rate == null ? 2 : left.rate) - (right.rate == null ? 2 : right.rate);
    });
  }

  function identityKey(page) {
    var id = String(page && page.studentId || "").trim();
    if (!id) return "";
    return JSON.stringify([classKey(page.classValue), id.replace(/^0+(?=.)/, "")]);
  }

  function buildWrongSheets(config) {
    var settings = config.settings;
    var wanted = classKey(config.classFilter);
    var identities = new Map();
    var students = [];
    var skipped = [];
    var pageNumber;
    for (pageNumber = 1; pageNumber <= config.pageCount; pageNumber += 1) {
      if (isAnswerPage(config, pageNumber)) continue;
      var key = identityKey(pageAt(config, pageNumber));
      if (key) identities.set(key, (identities.get(key) || 0) + 1);
    }
    for (pageNumber = 1; pageNumber <= config.pageCount; pageNumber += 1) {
      if (isAnswerPage(config, pageNumber)) continue;
      var page = pageAt(config, pageNumber);
      var pageClass = classKey(page && page.classValue);
      if (wanted && pageClass && pageClass !== wanted) continue;
      var reason = unscorableReason(page);
      if (!reason && wanted && !pageClass) reason = "班別空白";
      if (!reason) {
        if (!model.choiceIdentityConfirmed(page)) reason = "班別／學號未確認";
        else if (!identityKey(page)) reason = "沒有學號，未能識別學生";
        else if (identities.get(identityKey(page)) > 1) reason = "班別及學號重複";
        else if (model.choiceReviewSummary({ 1: page }, 1, settings.mcCount, settings.tfCount).questionsPending) reason = "有題目待覆核";
      }
      if (reason) { skipped.push({ pageNumber: pageNumber, reason: reason }); continue; }
      var score = scorePage(page, settings);
      students.push({ pageNumber: pageNumber, classValue: String(page.classValue || "").trim(),
        studentId: String(page.studentId || "").trim(), earned: score.earned, maximum: score.maximum,
        wrong: pageResponses(page, settings).filter(function (response) { return response.status !== "對"; })
          .map(function (response) {
            return { type: response.type, number: response.number, answer: response.answer, key: response.key };
          }) });
    }
    students.sort(compareStudents);
    return { students: students, skipped: skipped };
  }

  var api = { buildItemStats: buildItemStats, sortItemStats: sortItemStats, buildWrongSheets: buildWrongSheets };
  root.PdfMarkingItemStats = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
