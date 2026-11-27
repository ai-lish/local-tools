(function (root) {
  "use strict";
  var doc = root.document;
  if (!doc || !root.PdfMarkingPaper1Model) return;

  var Model = root.PdfMarkingPaper1Model;
  var pdfDocument = null;
  var sourceName = "";
  var currentPageCount = 0;
  var state = emptyConfig(0);
  var selectedQuestion = -1;
  var boundaryMode = "";
  var renderToken = 0;
  var dirty = false;
  var pendingPdf = null;
  var pendingAction = null;
  var elements = {};

  function emptyConfig(pageCount) {
    return { format: Model.FORMAT, version: Model.VERSION, sourcePageCount: Math.max(1, Number(pageCount) || 1),
      expectedTotal: null, crop: { topPercent: 0, bottomPercent: 0 }, sections: [], questions: [] };
  }

  function byId(id) { return doc.getElementById(id); }
  function text(node, value) { if (node) node.textContent = String(value == null ? "" : value); }
  function setStatus(value) { text(elements.status, value); }
  function setExportStatus(value) { text(elements.exportStatus, value); }
  function button(label, className, action, index) {
    var element = doc.createElement("button");
    element.type = "button";
    element.className = className || "button compact";
    element.textContent = label;
    if (action) element.dataset.action = action;
    if (index != null) element.dataset.index = String(index);
    return element;
  }
  function field(label, value, fieldName, index, type, min, max, step) {
    var wrap = doc.createElement("label");
    wrap.className = "field paper1-field";
    var caption = doc.createElement("span"); caption.textContent = label; wrap.appendChild(caption);
    var input = doc.createElement("input");
    input.type = type || "text";
    input.value = value == null ? "" : String(value);
    if ((fieldName === "startPercent" || fieldName === "endPercent") && Number.isFinite(Number(value))) {
      input.value = Number(value).toFixed(1);
    }
    input.dataset.field = fieldName;
    input.dataset.index = String(index);
    if (type === "number") {
      input.min = String(min == null ? 0 : min);
      if (max != null) input.max = String(max);
      input.step = String(step || 1);
      input.inputMode = "decimal";
    }
    wrap.appendChild(input);
    return wrap;
  }
  function chip(label, kind) {
    var node = doc.createElement("span"); node.className = "chip" + (kind ? " " + kind : ""); node.textContent = label; return node;
  }
  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var anchor = doc.createElement("a"); anchor.href = url; anchor.download = filename;
    doc.body.appendChild(anchor); anchor.click(); anchor.remove();
    root.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function sanitizeFilenamePart(value) {
    return String(value || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\s+/g, "_").replace(/^_+|_+$/g, "") || "paper1";
  }
  function roundValue(input) {
    if (input.value.trim() === "") return null;
    var value = Number(input.value);
    return Number.isFinite(value) ? value : null;
  }
  function validation() {
    return Model.validateConfig(state, currentPageCount || undefined);
  }
  function pageOutOfRange(question) {
    return currentPageCount > 0 && (Number(question.start.page) > currentPageCount || Number(question.end.page) > currentPageCount);
  }
  function invalidOrder(question) {
    return Number(question.start.page) > Number(question.end.page) ||
      Number(question.start.page) === Number(question.end.page) && Number(question.start.percent) >= Number(question.end.percent);
  }

  function renderTabs() {
    var nav = byId("paper1-tool-tabs");
    var home = byId("pdf-marking-home");
    var workspace = byId("paper1-workspace");
    var choice = byId("paper1-choice-tab");
    var paper1 = byId("paper1-tab");
    if (!nav || !home || !workspace) return;
    paper1.hidden = false;
    var homeVisible = !home.hidden;
    var paperVisible = !workspace.hidden;
    nav.hidden = !(homeVisible || paperVisible);
    choice.classList.toggle("active", homeVisible);
    choice.setAttribute("aria-selected", homeVisible ? "true" : "false");
    paper1.classList.toggle("active", paperVisible);
    paper1.setAttribute("aria-selected", paperVisible ? "true" : "false");
  }

  function setHomeView(showPaper1) {
    byId("pdf-marking-home").hidden = Boolean(showPaper1);
    byId("paper1-workspace").hidden = !showPaper1;
    if (!showPaper1 && root.PdfMarkingPaper1Marks) root.PdfMarkingPaper1Marks.releaseForHostView();
    renderTabs();
    if (showPaper1) {
      renderAll();
      if (root.PdfMarkingPaper1Marks) root.PdfMarkingPaper1Marks.resumeForHostView();
    }
  }

  function syncPdfUi() {
    var hasPdf = Boolean(pdfDocument);
    elements.addQuestion.disabled = !hasPdf;
    elements.reparse.disabled = !hasPdf;
    elements.setStart.disabled = selectedQuestion < 0 || !hasPdf;
    elements.setEnd.disabled = selectedQuestion < 0 || !hasPdf;
    var hasQuestions = state.questions.length > 0;
    var result = validation();
    var mismatchPending = state.questions.some(function (question) { return question.scoreMismatch && !question.scoreReviewed; });
    elements.exportZip.disabled = !hasPdf || !hasQuestions || !result.ok || mismatchPending;
    elements.copyMarkSheet.disabled = !hasQuestions;
    elements.exportXlsx.disabled = !hasQuestions;
    var nextToMarks = byId("paper1-next-to-marks");
    if (nextToMarks) nextToMarks.disabled = !result.ok || mismatchPending || !hasQuestions;
  }

  function summarize() {
    var container = elements.summary;
    container.replaceChildren();
    var summary = Model.sectionSummaries(state);
    summary.forEach(function (entry) {
      var label = entry.name + " " + entry.actual + (entry.expected == null ? "" : " / " + entry.expected);
      container.appendChild(chip(label, entry.matches === false ? "warn" : ""));
    });
    if (state.questions.length) {
      var whole = Model.wholePaperSummary(state);
      container.appendChild(chip("全卷 " + whole.actual + (whole.expected == null ? "" : " / " + whole.expected), whole.matches === false ? "warn" : ""));
    }
    if (summary.length && currentPageCount) container.appendChild(chip("PDF " + currentPageCount + " 頁"));
  }

  function partStatus(question) {
    if (pageOutOfRange(question)) return "位置超出頁數";
    return Model.questionStatus(question);
  }

  function renderQuestionList() {
    var container = elements.questionList;
    container.replaceChildren();
    text(elements.questionCount, state.questions.length + " 題");
    state.questions.forEach(function (question, index) {
      var card = doc.createElement("article");
      card.className = "paper1-question-card" + (selectedQuestion === index ? " selected" : "");
      card.dataset.question = String(index);
      var heading = doc.createElement("div"); heading.className = "paper1-question-heading";
      var title = doc.createElement("button"); title.type = "button"; title.className = "paper1-question-select";
      title.textContent = "Q" + question.number + (question.section ? " · " + question.section : "");
      title.dataset.action = "select-question"; title.dataset.index = String(index);
      heading.appendChild(title);
      heading.appendChild(chip(partStatus(question), question.scoreMismatch && !question.scoreReviewed || pageOutOfRange(question) ? "warn" : ""));
      heading.appendChild(button("刪除題目", "button compact danger-button", "delete-question", index));
      card.appendChild(heading);

      var fields = doc.createElement("div"); fields.className = "paper1-question-fields";
      fields.appendChild(field("分部", question.section, "section", index));
      fields.appendChild(field("題號", question.number, "number", index, "number", 1, 999, 1));
      fields.appendChild(field(question.subparts.length ? "大題印刷分數" : "分數", question.mainScore, "mainScore", index, "number", 0, 999, 0.5));
      fields.appendChild(field("起始頁", question.start.page, "startPage", index, "number", 1, currentPageCount || state.sourcePageCount, 1));
      fields.appendChild(field("起點 (%)", question.start.percent, "startPercent", index, "number", 0, 100, 0.1));
      fields.appendChild(field("結束頁", question.end.page, "endPage", index, "number", 1, currentPageCount || state.sourcePageCount, 1));
      fields.appendChild(field("終點 (%)", question.end.percent, "endPercent", index, "number", 0, 100, 0.1));
      card.appendChild(fields);

      if (question.scoreMismatch && !question.scoreReviewed) {
        var mismatch = doc.createElement("div"); mismatch.className = "paper1-mismatch"; mismatch.setAttribute("role", "alert");
        mismatch.appendChild(doc.createTextNode("大題 " + question.mainScore + " 分；分題合計 " + question.subpartScore + " 分。"));
        mismatch.appendChild(button("採用分題合計", "button compact", "accept-part-total", index));
        card.appendChild(mismatch);
      }

      var partHeading = doc.createElement("div"); partHeading.className = "paper1-parts-heading";
      var partTitle = doc.createElement("strong"); partTitle.textContent = "分題"; partHeading.appendChild(partTitle);
      if (question.subparts.length) partHeading.appendChild(chip("合計 " + (question.subpartScore == null ? "待補" : question.subpartScore)));
      partHeading.appendChild(button("新增分題", "button compact", "add-part", index));
      card.appendChild(partHeading);
      var parts = doc.createElement("div"); parts.className = "paper1-parts-list";
      question.subparts.forEach(function (part, partIndex) {
        var partRow = doc.createElement("div"); partRow.className = "paper1-part-row";
        partRow.appendChild(field("分題標籤", part.label, "partLabel", index, "text", null, null, null));
        partRow.lastChild.querySelector("input").dataset.partIndex = String(partIndex);
        partRow.appendChild(field("分數", part.score, "partScore", index, "number", 0, 999, 0.5));
        partRow.lastChild.querySelector("input").dataset.partIndex = String(partIndex);
        partRow.appendChild(button("拆分", "button compact", "split-part", index));
        partRow.lastChild.dataset.partIndex = String(partIndex);
        if (partIndex < question.subparts.length - 1) {
          partRow.appendChild(button("與下一分題合併", "button compact", "merge-part", index));
          partRow.lastChild.dataset.partIndex = String(partIndex);
        }
        partRow.appendChild(button("移除", "button compact", "delete-part", index));
        partRow.lastChild.dataset.partIndex = String(partIndex);
        parts.appendChild(partRow);
      });
      if (!question.subparts.length) {
        var none = doc.createElement("p"); none.className = "muted small"; none.textContent = "沒有分題；需要時可新增。"; parts.appendChild(none);
      }
      card.appendChild(parts);
      container.appendChild(card);
    });
  }

  function renderAll() {
    if (!elements.questionList) return;
    summarize();
    renderQuestionList();
    syncPdfUi();
    renderPreviews();
  }

  async function pageCanvas(pageNumber, scale) {
    var page = await pdfDocument.getPage(pageNumber);
    var viewport = page.getViewport({ scale: scale });
    var canvas = doc.createElement("canvas");
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    var context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport: viewport, intent: "display" }).promise;
    return { canvas: canvas, viewport: viewport };
  }

  async function renderPreviews() {
    var token = ++renderToken;
    elements.pagePreviews.replaceChildren();
    elements.cropPreview.replaceChildren();
    var question = state.questions[selectedQuestion];
    var current = Boolean(pdfDocument && question && !pageOutOfRange(question) && !invalidOrder(question));
    elements.setStart.disabled = !current;
    elements.setEnd.disabled = !current;
    text(elements.previewPageChip, question ? "第 " + question.start.page + "–" + question.end.page + " 頁" : "未選取");
    if (!current) {
      if (question && pdfDocument) {
        var warning = doc.createElement("p"); warning.className = "paper1-empty-message";
        warning.textContent = pageOutOfRange(question) ? "此題界線超出目前 PDF 頁數，請先修改起點或終點頁碼。" : "起點須早於終點，請先修正題目界線。";
        elements.pagePreviews.appendChild(warning);
      }
      text(elements.boundaryHint, "選取題目後可預覽及調整界線。");
      return;
    }

    var first = Math.max(1, Math.min(currentPageCount, Number(question.start.page) || 1));
    var last = Math.max(first, Math.min(currentPageCount, Number(question.end.page) || first));
    var pageNumbers = [];
    for (var number = first; number <= last && pageNumbers.length < 16; number += 1) pageNumbers.push(number);
    for (var p = 0; p < pageNumbers.length; p += 1) {
      var pageNumber = pageNumbers[p];
      var rendered = await pageCanvas(pageNumber, 0.62);
      if (token !== renderToken) return;
      var figure = doc.createElement("figure"); figure.className = "paper1-page-preview";
      var caption = doc.createElement("figcaption"); caption.textContent = "第 " + pageNumber + " 頁 · 點擊設定"; figure.appendChild(caption);
      rendered.canvas.dataset.pageNumber = String(pageNumber);
      rendered.canvas.className = "paper1-source-page";
      rendered.canvas.setAttribute("role", "img"); rendered.canvas.setAttribute("aria-label", "合成來源 PDF 第 " + pageNumber + " 頁預覽");
      figure.appendChild(rendered.canvas); elements.pagePreviews.appendChild(figure);
    }
    if (last - first >= 16) {
      var more = doc.createElement("p"); more.className = "muted small"; more.textContent = "預覽最多顯示 16 頁；可用頁碼欄調整其他位置。"; elements.pagePreviews.appendChild(more);
    }
    text(elements.boundaryHint, boundaryMode ? (boundaryMode === "start" ? "點擊頁面設定起點。" : "點擊頁面設定終點。") : "先選起點或終點，再點擊頁面位置。");
    await renderQuestionCrop(question, token);
  }

  async function renderQuestionCrop(question, token) {
    var scale = 1.35;
    var crops = [];
    for (var pageNumber = Number(question.start.page); pageNumber <= Number(question.end.page); pageNumber += 1) {
      var rendered = await pageCanvas(pageNumber, scale);
      if (token !== renderToken) return;
      var top = pageNumber === Number(question.start.page) ? Number(question.start.percent) : Number(state.crop.topPercent || 0);
      var bottom = pageNumber === Number(question.end.page) ? Number(question.end.percent) : 100 - Number(state.crop.bottomPercent || 0);
      var y = Math.max(0, Math.min(rendered.canvas.height, Math.round(rendered.canvas.height * top / 100)));
      var endY = Math.max(0, Math.min(rendered.canvas.height, Math.round(rendered.canvas.height * bottom / 100)));
      if (endY <= y) continue;
      crops.push({ canvas: rendered.canvas, y: y, height: endY - y });
    }
    if (!crops.length) {
      text(elements.exportStatus, "此題沒有可預覽的正高度片段；請調整題目界線。");
      return;
    }
    var output = doc.createElement("canvas");
    output.width = Math.max.apply(Math, crops.map(function (crop) { return crop.canvas.width; }));
    output.height = crops.reduce(function (sum, crop) { return sum + crop.height; }, 0);
    var context = output.getContext("2d", { alpha: false }); context.fillStyle = "#fff"; context.fillRect(0, 0, output.width, output.height);
    var destY = 0;
    crops.forEach(function (crop) { context.drawImage(crop.canvas, 0, crop.y, crop.canvas.width, crop.height, 0, destY, crop.canvas.width, crop.height); destY += crop.height; });
    if (token !== renderToken) return;
    output.className = "paper1-question-crop";
    output.setAttribute("aria-label", "Q" + question.number + " 題目截圖預覽");
    elements.cropPreview.appendChild(output);
    text(elements.exportStatus, "");
  }

  async function extractText(document) {
    var pages = [];
    for (var pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      var page = await document.getPage(pageNumber);
      var viewport = page.getViewport({ scale: 1 });
      var content = await page.getTextContent({ includeMarkedContent: false });
      var items = [];
      (content.items || []).forEach(function (item) {
        if (!item.str || !item.str.trim() || !item.transform) return;
        var transform = root.pdfjsLib.Util.transform(viewport.transform, item.transform);
        var fontHeight = Math.hypot(transform[2], transform[3]) || 1;
        items.push({ str: item.str, x: transform[4], y: transform[5] - fontHeight,
          width: Math.max(0, Number(item.width) || 0), height: fontHeight });
      });
      pages.push({ pageNumber: pageNumber, width: viewport.width, height: viewport.height, items: items });
      text(elements.status, "正在讀取文字層：" + pageNumber + " / " + document.numPages + " 頁");
    }
    return pages;
  }

  function parseExtractedText(pages, resetTopForNewPdf) {
    var previousTop = resetTopForNewPdf ? 0 : Number(elements.cropTop.value) || 0;
    var suggestedTop = Model.detectRepeatedPageHeaderTopPercent(pages);
    var autoTopApplied = previousTop === 0 && suggestedTop != null;
    var top = autoTopApplied ? suggestedTop : previousTop;
    if (resetTopForNewPdf || autoTopApplied) elements.cropTop.value = top.toFixed(1);
    var bottom = Number(elements.cropBottom.value) || 0;
    var parsed = Model.parseQuestionTextPages(pages, { topCropPercent: top, bottomCropPercent: bottom });
    parsed.crop.topPercent = top;
    parsed.crop.bottomPercent = bottom;
    return { config: parsed, autoTopApplied: autoTopApplied };
  }

  async function openPdf(file, keepExisting) {
    if (!file) return;
    if (!root.pdfjsLib || !root.LT_PDF_WORKER_SRC) {
      setStatus(root.LT_OFFLINE ? "套件不完整：請先把 zip 完整解壓，再開啟 START-HERE.html" : "PDF.js 未載入，請重新整理頁面。");
      return;
    }
    try {
      setStatus("正在本機開啟 PDF…");
      var bytes = new Uint8Array(await file.arrayBuffer());
      var task = root.pdfjsLib.getDocument({ data: bytes, isEvalSupported: false });
      var loaded = await task.promise;
      pdfDocument = loaded;
      sourceName = file.name;
      currentPageCount = loaded.numPages;
      elements.addQuestion.disabled = false;
      elements.reparse.disabled = false;
      if (!keepExisting) {
        var pages = await extractText(loaded);
        var parsed = parseExtractedText(pages, true);
        state = parsed.config;
        state.crop.topPercent = Number(elements.cropTop.value) || 0;
        state.crop.bottomPercent = Number(elements.cropBottom.value) || 0;
        selectedQuestion = state.questions.length ? 0 : -1;
        dirty = false;
        if (!state.hasText) {
          state = emptyConfig(loaded.numPages);
          state.crop.topPercent = Number(elements.cropTop.value) || 0;
          state.crop.bottomPercent = Number(elements.cropBottom.value) || 0;
          text(elements.noText, "此 PDF 沒有文字層，請人手加入題目"); elements.noText.hidden = false;
          setStatus("此 PDF 沒有文字層，請人手加入題目");
        } else {
          elements.noText.hidden = true;
          var note = "已在本機讀取 " + loaded.numPages + " 頁，找到 " + state.questions.length + " 題。";
          if (parsed.autoTopApplied) note += " 已按重複頁首預設頁首略去 " + state.crop.topPercent.toFixed(1) + "%；可自行修改。";
          if (state.sequenceGaps.length) note += " 題號序列有缺口，未自動跳號，請核對。";
          setStatus(note);
        }
      } else {
        state.sourcePageCount = loaded.numPages;
        setStatus("已載入新 PDF；保留現有題目設定，請核對頁數及界線。");
        elements.noText.hidden = true;
      }
      dirty = false;
      renderAll();
    } catch (error) {
      setStatus("PDF 無法讀取：" + (error && error.message ? error.message : "檔案格式不正確。"));
    }
  }

  function buildCurrentConfig() {
    state.crop.topPercent = Number(elements.cropTop.value) || 0;
    state.crop.bottomPercent = Number(elements.cropBottom.value) || 0;
    return state;
  }

  function updateField(input) {
    var index = Number(input.dataset.index);
    var question = state.questions[index];
    if (!question) return;
    var value = input.type === "number" ? roundValue(input) : input.value;
    switch (input.dataset.field) {
      case "section": question.section = String(value || ""); question.manual = true; break;
      case "number": question.number = value == null ? question.number : Math.trunc(value); question.manual = true; break;
      case "mainScore": Model.setQuestionScore(question, value); break;
      case "startPage": question.start.page = value == null ? question.start.page : Math.trunc(value); question.manual = true; break;
      case "startPercent": question.start.percent = value == null ? question.start.percent : value; question.manual = true; break;
      case "endPage": question.end.page = value == null ? question.end.page : Math.trunc(value); question.manual = true; break;
      case "endPercent": question.end.percent = value == null ? question.end.percent : value; question.manual = true; break;
      case "partLabel":
        if (question.subparts[Number(input.dataset.partIndex)]) question.subparts[Number(input.dataset.partIndex)].label = String(value || "");
        question.manual = true; Model.refreshQuestionScore(question); break;
      case "partScore": Model.setSubpartScore(question, Number(input.dataset.partIndex), value); break;
    }
    dirty = true;
    renderAll();
  }

  function nextPartLabel(parts) {
    return String.fromCharCode(97 + Math.min(25, parts.length));
  }

  function handleQuestionAction(target) {
    var index = Number(target.dataset.index);
    var action = target.dataset.action;
    var question = state.questions[index];
    if (action === "select-question") { selectedQuestion = index; boundaryMode = ""; renderAll(); return; }
    if (action === "add-question") {
      var added = Model.createQuestion(state.questions, currentPageCount, "");
      added.start = { page: 1, percent: Number(state.crop.topPercent) || 0 };
      added.end = { page: currentPageCount, percent: 100 - (Number(state.crop.bottomPercent) || 0) };
      selectedQuestion = state.questions.length - 1; dirty = true; renderAll(); return;
    }
    if (!question) return;
    var partIndex = Number(target.dataset.partIndex);
    if (action === "delete-question") { state.questions.splice(index, 1); selectedQuestion = Math.min(index, state.questions.length - 1); }
    else if (action === "add-part") { question.subparts.push({ label: nextPartLabel(question.subparts), score: null }); question.manual = true; Model.refreshQuestionScore(question); selectedQuestion = index; }
    else if (action === "delete-part") { question.subparts.splice(partIndex, 1); question.manual = true; Model.refreshQuestionScore(question); }
    else if (action === "split-part") { Model.splitSubpart(question, partIndex); }
    else if (action === "merge-part") { Model.mergeSubparts(question, partIndex, partIndex + 1); }
    else if (action === "accept-part-total") { question.scoreReviewed = true; question.manual = true; }
    dirty = true; renderAll();
  }

  function setBoundary(which) {
    boundaryMode = boundaryMode === which ? "" : which;
    elements.setStart.classList.toggle("active", boundaryMode === "start");
    elements.setEnd.classList.toggle("active", boundaryMode === "end");
    renderPreviews();
  }

  function onPagePreviewClick(event) {
    var canvas = event.target.closest("canvas[data-page-number]");
    if (!canvas || !boundaryMode || selectedQuestion < 0) return;
    var rect = canvas.getBoundingClientRect();
    var percent = Math.max(0, Math.min(100, (event.clientY - rect.top) / rect.height * 100));
    var question = state.questions[selectedQuestion];
    var point = { page: Number(canvas.dataset.pageNumber), percent: percent };
    if (boundaryMode === "start") question.start = point;
    else question.end = point;
    state.sourcePageCount = currentPageCount;
    question.manual = true;
    dirty = true; boundaryMode = "";
    elements.setStart.classList.remove("active"); elements.setEnd.classList.remove("active");
    renderAll();
  }

  function exportSettings() {
    try {
      var json = Model.serializeConfig(buildCurrentConfig());
      downloadBlob(new Blob([json], { type: "application/json;charset=utf-8" }), "paper1-settings.json");
      setStatus("設定 JSON 已下載；檔案不含 PDF 或檔案路徑。");
    } catch (error) { setStatus("設定未能匯出：" + error.message); }
  }

  async function importSettings(file) {
    if (!file) return;
    try {
      var imported = Model.importConfig(await file.text());
      if (!imported.ok) { setStatus("設定無效：" + imported.errors.join(" ")); return; }
      state = imported.config;
      selectedQuestion = state.questions.length ? 0 : -1;
      dirty = false;
      elements.cropTop.value = state.crop.topPercent;
      elements.cropBottom.value = state.crop.bottomPercent;
      elements.noText.hidden = true;
      var message = "已匯入設定：" + state.questions.length + " 題、來源 PDF " + state.sourcePageCount + " 頁。";
      if (currentPageCount && currentPageCount !== state.sourcePageCount) message += " 目前 PDF 有 " + currentPageCount + " 頁，請核對並修正越界題目。";
      setStatus(message);
      renderAll();
    } catch (error) { setStatus("設定 JSON 無法讀取：" + error.message); }
    elements.importFile.value = "";
  }

  function csvCell(value) {
    var textValue = String(value == null ? "" : value).replace(/[\t\r\n]/g, " ");
    if (/^[=+\-@]/.test(textValue)) textValue = "'" + textValue;
    return '"' + textValue.replace(/"/g, '""') + '"';
  }

  function downloadXlsx() {
    var rows = Model.markSheetRows(state.questions, elements.markSheetMode.value);
    var headers = ["班別", "學號", "姓名"].concat(rows.map(function (row) { return row[0]; })).concat(["總分"]);
    var totalFullMark = rows.every(function (row) { return row[2] !== "" && Number.isFinite(Number(row[2])); })
      ? rows.reduce(function (sum, row) { return sum + Number(row[2]); }, 0) : "";
    var fullMarks = ["滿分", "", ""].concat(rows.map(function (row) { return row[2]; })).concat([totalFullMark]);
    var numericColumns = [];
    for (var index = 3; index < headers.length - 1; index += 1) numericColumns.push(index);
    if (totalFullMark !== "") numericColumns.push(headers.length - 1);
    root.PdfMarkingModel.buildXlsx([headers, fullMarks], numericColumns, "blob").then(function (blob) {
      downloadBlob(blob, "paper1-mark-sheet.xlsx");
      setExportStatus("Excel 分紙已下載；學生總分欄沒有公式，可在 Excel 自行加入。");
    }).catch(function (error) { setExportStatus("Excel 未能建立：" + error.message); });
  }

  async function copyMarkSheet() {
    var tsv = Model.serializeMarkSheetTsv(state.questions, elements.markSheetMode.value);
    try {
      await root.navigator.clipboard.writeText(tsv);
      setExportStatus("Mark sheet 題目表已複製。");
    } catch (_) {
      elements.copyFallback.value = tsv;
      elements.copyFallbackWrap.hidden = false;
      elements.copyFallback.focus(); elements.copyFallback.select();
      setExportStatus("瀏覽器未允許直接複製；文字已選取，可手動複製。");
    }
  }

  async function renderQuestionPng(question) {
    var scale = 2;
    var crops = [];
    for (var pageNumber = Number(question.start.page); pageNumber <= Number(question.end.page); pageNumber += 1) {
      var rendered = await pageCanvas(pageNumber, scale);
      var top = pageNumber === Number(question.start.page) ? Number(question.start.percent) : Number(state.crop.topPercent || 0);
      var bottom = pageNumber === Number(question.end.page) ? Number(question.end.percent) : 100 - Number(state.crop.bottomPercent || 0);
      var y = Math.max(0, Math.min(rendered.canvas.height, Math.round(rendered.canvas.height * top / 100)));
      var endY = Math.max(0, Math.min(rendered.canvas.height, Math.round(rendered.canvas.height * bottom / 100)));
      if (endY <= y) continue;
      crops.push({ canvas: rendered.canvas, y: y, height: endY - y });
    }
    if (!crops.length) throw new Error("Q" + question.number + " 沒有可截取的正高度片段。");
    var output = doc.createElement("canvas");
    output.width = Math.max.apply(Math, crops.map(function (crop) { return crop.canvas.width; }));
    output.height = crops.reduce(function (sum, crop) { return sum + crop.height; }, 0);
    var context = output.getContext("2d", { alpha: false }); context.fillStyle = "#fff"; context.fillRect(0, 0, output.width, output.height);
    var yOffset = 0;
    crops.forEach(function (crop) { context.drawImage(crop.canvas, 0, crop.y, crop.canvas.width, crop.height, 0, yOffset, crop.canvas.width, crop.height); yOffset += crop.height; });
    return new Promise(function (resolve, reject) {
      output.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error("Q" + question.number + " PNG 編碼失敗。")); }, "image/png");
    });
  }

  async function exportZip() {
    if (!root.JSZip) { setExportStatus("套件不完整：請先把 zip 完整解壓，再開啟 START-HERE.html"); return; }
    var checked = validation();
    if (!checked.ok) { setExportStatus("有設定錯誤，請先修正：" + checked.errors.join(" ")); return; }
    var pending = state.questions.find(function (question) { return question.scoreMismatch && !question.scoreReviewed; });
    if (pending) { setExportStatus("Q" + pending.number + " 分數不一致，請先確認分題合計。"); return; }
    try {
      elements.exportZip.disabled = true;
      setExportStatus("正在本機製作題目截圖…");
      var zip = new root.JSZip();
      for (var i = 0; i < state.questions.length; i += 1) {
        var question = state.questions[i];
        var png = await renderQuestionPng(question);
        var number = String(question.number).padStart(2, "0");
        zip.file("Q" + number + ".png", png);
        setExportStatus("正在製作題目截圖：" + (i + 1) + " / " + state.questions.length);
      }
      var manifest = [["題號", "分部", "分數", "起始頁", "結束頁"].map(csvCell).join(",")]
        .concat(state.questions.map(function (question) {
          return ["Q" + question.number, question.section, question.score == null ? "" : question.score,
            question.start.page, question.end.page].map(csvCell).join(",");
        })).join("\r\n");
      zip.file("manifest.csv", "\uFEFF" + manifest + "\r\n");
      var output = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } }, function (progress) {
        setExportStatus("正在打包：" + Math.round(progress.percent) + "%");
      });
      downloadBlob(output, "paper1-questions.zip");
      setExportStatus("題目截圖 ZIP 已下載（" + state.questions.length + " 題）。");
    } catch (error) { setExportStatus("截圖 ZIP 未能建立：" + error.message); }
    finally { syncPdfUi(); }
  }

  function bind() {
    elements.status = byId("paper1-status"); elements.exportStatus = byId("paper1-export-status");
    elements.summary = byId("paper1-summary"); elements.questionCount = byId("paper1-question-count");
    elements.questionList = byId("paper1-question-list"); elements.pagePreviews = byId("paper1-page-previews");
    elements.cropPreview = byId("paper1-question-crop-preview"); elements.previewPageChip = byId("paper1-preview-page-chip");
    elements.boundaryHint = byId("paper1-boundary-hint"); elements.setStart = byId("paper1-set-start"); elements.setEnd = byId("paper1-set-end");
    elements.file = byId("paper1-file"); elements.importFile = byId("paper1-import-file");
    elements.cropTop = byId("paper1-crop-top"); elements.cropBottom = byId("paper1-crop-bottom");
    elements.cropTop.step = "0.1"; elements.cropBottom.step = "0.1";
    elements.noText = byId("paper1-no-text-message"); elements.addQuestion = byId("paper1-add-question");
    elements.reparse = byId("paper1-reparse"); elements.exportZip = byId("paper1-export-zip");
    elements.copyMarkSheet = byId("paper1-copy-mark-sheet"); elements.exportXlsx = byId("paper1-export-xlsx");
    elements.markSheetMode = byId("paper1-mark-sheet-mode"); elements.copyFallbackWrap = byId("paper1-copy-fallback-wrap");
    elements.copyFallback = byId("paper1-copy-fallback");
    elements.replaceConfirm = byId("paper1-replace-confirm"); elements.replaceMessage = byId("paper1-replace-message");

    function requestReplace(message, action) {
      if (dirty && state.questions.length) {
        pendingAction = action;
        text(elements.replaceMessage, message);
        elements.replaceConfirm.hidden = false;
      } else action();
    }
    function reparseCurrent() {
      if (!pdfDocument) return;
      (async function () {
        try {
          var pages = await extractText(pdfDocument);
          var parsed = parseExtractedText(pages, false);
          state = parsed.config;
          selectedQuestion = state.questions.length ? 0 : -1; elements.noText.hidden = state.hasText;
          var message = state.hasText ? "已重新讀取 " + state.questions.length + " 題。" : "此 PDF 沒有文字層，請人手加入題目";
          if (state.hasText && parsed.autoTopApplied) message += " 已按重複頁首預設頁首略去 " + state.crop.topPercent.toFixed(1) + "%；可自行修改。";
          setStatus(message);
          dirty = false; renderAll();
        } catch (error) { setStatus("重新讀取失敗：" + error.message); }
      }());
    }

    byId("paper1-choice-tab").addEventListener("click", function () { setHomeView(false); });
    byId("paper1-tab").addEventListener("click", function () { setHomeView(true); });
    new MutationObserver(renderTabs).observe(byId("pdf-marking-home"), { attributes: true, attributeFilter: ["hidden"] });
    new MutationObserver(renderTabs).observe(byId("choice-wizard"), { attributes: true, attributeFilter: ["hidden"] });
    byId("choice-wizard").addEventListener("transitionend", renderTabs);
    elements.file.addEventListener("change", function () {
      var file = elements.file.files[0]; if (!file) return;
      pendingPdf = file;
      requestReplace("載入新 PDF 會取代目前未匯出的題目設定，繼續？", function () { openPdf(pendingPdf, false); pendingPdf = null; });
    });
    elements.importFile.addEventListener("change", function () { importSettings(elements.importFile.files[0]); });
    byId("paper1-export-settings").addEventListener("click", exportSettings);
    elements.addQuestion.addEventListener("click", function () { handleQuestionAction({ dataset: { action: "add-question" } }); });
    elements.reparse.addEventListener("click", function () { requestReplace("重新讀取會取代目前題目表，繼續？", reparseCurrent); });
    byId("paper1-replace-continue").addEventListener("click", function () {
      var action = pendingAction; pendingAction = null; elements.replaceConfirm.hidden = true;
      if (action) action();
    });
    byId("paper1-replace-cancel").addEventListener("click", function () {
      pendingAction = null; pendingPdf = null; elements.file.value = ""; elements.replaceConfirm.hidden = true;
      setStatus("已保留目前題目設定。");
    });
    elements.questionList.addEventListener("change", function (event) {
      if (event.target.matches("[data-field]")) updateField(event.target);
    });
    elements.questionList.addEventListener("click", function (event) {
      var target = event.target.closest("button[data-action]"); if (target) handleQuestionAction(target);
    });
    elements.pagePreviews.addEventListener("click", onPagePreviewClick);
    elements.setStart.addEventListener("click", function () { setBoundary("start"); });
    elements.setEnd.addEventListener("click", function () { setBoundary("end"); });
    [elements.cropTop, elements.cropBottom].forEach(function (input) {
      input.addEventListener("change", function () {
        var value = Number(input.value);
        if (!Number.isFinite(value)) value = 0;
        input.value = String(Math.max(0, Math.min(50, value)));
        state.crop.topPercent = Number(elements.cropTop.value); state.crop.bottomPercent = Number(elements.cropBottom.value);
        dirty = true; renderAll();
      });
    });
    elements.copyMarkSheet.addEventListener("click", copyMarkSheet);
    elements.exportXlsx.addEventListener("click", downloadXlsx);
    elements.exportZip.addEventListener("click", exportZip);
    elements.markSheetMode.addEventListener("change", renderAll);
    renderTabs(); renderAll();
  }

  root.PdfMarkingPaper1 = {
    getMarksSetup: function () {
      var result = Model.validateConfig(buildCurrentConfig(), currentPageCount || undefined);
      return result.ok ? { ok: true, config: JSON.parse(JSON.stringify(result.config)), mode: elements.markSheetMode.value,
        sourceName: sourceName, pageCount: currentPageCount || result.config.sourcePageCount } : { ok: false, errors: result.errors };
    }
  };
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", bind, { once: true }); else bind();
})(typeof window !== "undefined" ? window : globalThis);
