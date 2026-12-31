(function (root) {
  "use strict";

  var stats = root.PdfMarkingItemStats;

  function byId(id) { return document.getElementById(id); }

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function questionLabel(question) {
    return (question.type === "tf" ? "是非 " : "第 ") + question.number + (question.type === "tf" ? "" : " 題");
  }

  function studentLabel(entry) {
    return [entry.classValue, entry.studentId].filter(Boolean).join(" ") || "第 " + entry.pageNumber + " 頁";
  }

  function formatScore(value) { return String(Number(value.toFixed(2))); }

  function skippedText(skipped) {
    var groups = new Map();
    skipped.forEach(function (entry) {
      if (!groups.has(entry.reason)) groups.set(entry.reason, []);
      groups.get(entry.reason).push(entry.pageNumber);
    });
    return Array.from(groups).map(function (group) {
      return group[0] + "：第 " + group[1].join("、") + " 頁";
    }).join("；");
  }

  function questionRow(question, openLists, minimum, showMinimum) {
    var row = element("li", "item-stats-row");
    var heading = element("div", "item-stats-heading");
    heading.append(element("strong", "", questionLabel(question)), element("span", "", question.rate == null
      ? "答對率 —" : "答對率 " + Math.round(question.rate * 100) + "%（" + question.correct + " / " + question.valid + "）"));
    row.append(heading);
    question.options.forEach(function (option) {
      var count = question.counts[option];
      var line = element("div", "item-stats-option" + (option === question.key ? " is-key" : ""));
      var bar = element("span", "item-stats-bar");
      var fill = element("span", "item-stats-fill");
      fill.style.width = (question.valid ? count / question.valid * 100 : 0) + "%";
      bar.append(fill);
      line.append(element("span", "item-stats-label", option + (option === question.key ? " 答案" : "")), bar,
        element("span", "item-stats-count", count + " 人"));
      row.append(line);
    });
    var others = [["多選", question.multiple], ["未作答", question.blank], ["待覆核", question.pending]]
      .filter(function (entry) { return entry[1] > 0; })
      .map(function (entry) { return entry[0] + " " + entry[1] + " 人"; });
    if (others.length) row.append(element("p", "item-stats-note", others.join("　")));
    if (question.hints.length) row.append(element("p", "item-stats-hint", "請核對標準答案：" + question.hints.join("；")));
    else if (showMinimum && question.valid < minimum) row.append(element("p", "item-stats-note", "少於 " + minimum + " 人，不作提示"));
    if (question.wrong.length) {
      var key = question.type + ":" + question.number;
      var details = element("details", "item-stats-wrong");
      details.open = openLists.has(key);
      details.addEventListener("toggle", function () {
        if (details.open) openLists.add(key); else openLists.delete(key);
      });
      details.append(element("summary", "", "答錯名單（" + question.wrong.length + "）"));
      var list = element("ul");
      question.wrong.forEach(function (entry) {
        list.append(element("li", "", studentLabel(entry) + "（第 " + entry.pageNumber + " 頁）：" + (entry.answer || "未作答")));
      });
      details.append(list);
      row.append(details);
    }
    return row;
  }

  function sheet(student, showKey) {
    var card = element("section", "wrong-sheet" + (student.wrong.length > 25 ? " is-long" : ""));
    card.append(element("h2", "", "班別 " + (student.classValue || "—") + "　學號 " + student.studentId),
      element("p", "", "分數：" + formatScore(student.earned) + " / " + formatScore(student.maximum)));
    if (!student.wrong.length) { card.append(element("p", "", "全部答對")); return card; }
    var table = element("table");
    var head = table.createTHead().insertRow();
    ["題號", "你的答案"].concat(showKey ? ["正確答案"] : [], ["改正"]).forEach(function (text) {
      head.append(element("th", "", text));
    });
    var body = table.createTBody();
    student.wrong.forEach(function (entry) {
      var row = body.insertRow();
      [questionLabel(entry), entry.answer || "未作答"].concat(showKey ? [entry.key] : [], [""]).forEach(function (text) {
        row.insertCell().textContent = text;
      });
    });
    card.append(table);
    return card;
  }

  // getContext 回傳 { visible, error, config }；資料只留在記憶體。
  function create(getContext) {
    var details = byId("item-stats-details");
    var classField = byId("item-stats-class-field");
    var classSelect = byId("item-stats-class");
    var orderSelect = byId("item-stats-order");
    var printButton = byId("item-stats-print");
    var showKey = byId("item-stats-show-key");
    var summary = byId("item-stats-summary");
    var message = byId("item-stats-print-message");
    var list = byId("item-stats-list");
    var printArea = byId("wrong-sheets-print");
    var openLists = new Set();

    function config(context) {
      return Object.assign({}, context.config, { classFilter: classSelect.value });
    }

    function renderClassOptions(classes) {
      // 選單隱藏時不可留下看不見的篩選。
      var selected = classes.length > 1 && classes.indexOf(classSelect.value) >= 0 ? classSelect.value : "";
      classSelect.replaceChildren();
      [""].concat(classes).forEach(function (value) {
        var option = element("option", "", value || "全部");
        option.value = value;
        classSelect.append(option);
      });
      classSelect.value = selected;
      classField.hidden = classes.length < 2;
    }

    function render() {
      var context = getContext();
      details.hidden = !context.visible;
      message.textContent = "";
      if (!context.visible || !details.open) return;
      list.replaceChildren();
      printButton.disabled = Boolean(context.error);
      if (context.error) {
        classField.hidden = true;
        summary.textContent = context.error;
        return;
      }
      renderClassOptions(stats.buildItemStats(Object.assign({}, context.config, { classFilter: "" })).classes);
      var result = stats.buildItemStats(config(context));
      var parts = ["計入 " + result.included + " 頁", "略過 " + result.skipped.length + " 頁" +
        (result.skipped.length ? "（" + skippedText(result.skipped) + "）" : "")];
      var tooFew = result.included < result.minimumHintPeople;
      if (tooFew) parts.push("少於 " + result.minimumHintPeople + " 人，不作提示");
      summary.textContent = parts.join("；");
      if (!result.included) return;
      stats.sortItemStats(result.questions, orderSelect.value).forEach(function (question) {
        list.append(questionRow(question, openLists, result.minimumHintPeople, !tooFew));
      });
    }

    function finishPrint() {
      document.body.classList.remove("is-printing-wrong-sheets");
      printArea.replaceChildren();
    }

    function print() {
      var context = getContext();
      if (!context.visible || context.error) { render(); return; }
      var result = stats.buildWrongSheets(config(context));
      message.textContent = result.skipped.length ? "未列印：" + skippedText(result.skipped) : "";
      if (!result.students.length) {
        message.textContent = ["沒有可列印的頁。", message.textContent].filter(Boolean).join(" ");
        return;
      }
      printArea.replaceChildren.apply(printArea, result.students.map(function (student) {
        return sheet(student, showKey.checked);
      }));
      document.body.classList.add("is-printing-wrong-sheets");
      try { root.print(); } catch (error) {
        finishPrint();
        message.textContent = "瀏覽器未能開啟列印。";
      }
    }

    details.addEventListener("toggle", render);
    classSelect.addEventListener("change", render);
    orderSelect.addEventListener("change", render);
    printButton.addEventListener("click", print);
    root.addEventListener("afterprint", finishPrint);
    return { render: render };
  }

  root.PdfMarkingItemStatsUI = { create: create };
})(window);
