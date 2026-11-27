(function (root) {
  "use strict";
  var doc = root.document;
  var Model = root.PdfMarkingPaper1MarksModel;
  var PaperModel = root.PdfMarkingPaper1Model;
  var ChoiceModel = root.PdfMarkingModel;
  if (!doc || !Model || !PaperModel || !ChoiceModel) return;

  var state = { step: "setup", setup: null, markSheetMode: "question", entryOrder: "question", items: [], students: [], queue: [], index: 0,
    pendingProgress: null, fullPreview: false, remainderPages: 0, busy: false, previewToken: 0, activeRenderTask: null,
    cachedPdf: null, pdfRelease: null, hasUnsavedProgress: false };
  var byId = function (id) { return doc.getElementById(id); };
  var el = {};
  function setText(node, value) { if (node) node.textContent = String(value == null ? "" : value); }
  function safe(value) { return String(value == null ? "" : value); }
  function escapeStatus(message) { setText(el.loadStatus, message); }
  function selected() { return state.queue[state.index] || null; }
  function currentStudent() { var entry = selected(); return entry && entry.student; }
  function currentItem() { var entry = selected(); return entry && entry.item; }
  function activeSetup() { return state.setup || (root.PdfMarkingPaper1 && root.PdfMarkingPaper1.getMarksSetup().config) || null; }
  function showStep(step) {
    if (state.step === "grade" && step !== "grade") releaseGradePreview();
    state.step = step;
    var stageOne = doc.querySelectorAll(".paper1-stage-one");
    stageOne.forEach(function (node) { node.hidden = step !== "setup"; });
    el.workflow.hidden = step === "setup";
    el.loadScreen.hidden = step !== "load";
    el.gradeScreen.hidden = step !== "grade";
    el.exportScreen.hidden = step !== "export";
    var title = byId("paper1-title");
    setText(title, step === "setup" ? "題目及分數設定" : step === "load" ? "載入學生答題簿" : step === "grade" ? "逐題改分" : "匯出分數");
    if (step === "load") renderRoster();
    if (step === "grade") { rebuildQueue(); renderGrade(); }
    if (step === "export") renderExport();
    root.scrollTo(0, 0);
  }
  function itemsValid(items) { return items.length > 0 && items.every(function (item) { return Number.isFinite(item.max) && item.max >= 0; }); }
  function loadStep() {
    var result = root.PdfMarkingPaper1.getMarksSetup();
    if (!result.ok) { escapeStatus("請先修正題目設定：" + result.errors.join(" ")); return; }
    var setupPageCount = Number(result.pageCount) || Number(result.config.sourcePageCount);
    if (!Number.isInteger(setupPageCount) || setupPageCount < 1) { escapeStatus("請先載入題目卷，或匯入有效的卷一設定 JSON。"); return; }
    state.setup = result.config;
    state.setup.sourcePageCount = setupPageCount;
    state.markSheetMode = result.mode;
    state.items = Model.buildItems(result.config.questions, result.mode);
    if (!itemsValid(state.items)) {
      escapeStatus("每個改分項目都須先在第一步設定滿分；按分題模式時，只有完整分題會拆成獨立項目。");
      return;
    }
    state.pendingProgress = null;
    state.students = [];
    state.remainderPages = 0;
    escapeStatus("已載入題目設定，共 " + state.items.length + " 個改分項目；每題最高分已核對。");
    renderWarnings([]);
    showStep("load");
  }
  function renderWarnings(messages) {
    el.warnings.replaceChildren();
    (messages || []).forEach(function (message) {
      var item = doc.createElement("p"); item.className = "paper1-marks-warning"; item.textContent = message; el.warnings.appendChild(item);
    });
  }
  function createStudent(file, pageCount, pageStart, pageEnd, remainder) {
    var identity = state.pendingProgress ? null : Model.parseIdentity(file && file.name);
    return { file: file || null, fileName: file ? file.name : "", pageCount: pageCount, pageStart: pageStart || 1, pageEnd: pageEnd || pageCount,
      remainder: Boolean(remainder), className: identity ? identity.className : "", studentId: identity ? identity.studentId : "",
      pageAdjustments: {}, scores: {}, status: file ? "待改分" : "待配對答題簿" };
  }
  async function countPages(file) {
    var task = root.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
    var pdf = await task.promise;
    var count = pdf.numPages;
    await pdf.destroy();
    return count;
  }
  function pairProgress(students) {
    var progress = state.pendingProgress;
    if (!progress) return students;
    var remaining = progress.students.slice();
    students.forEach(function (student) {
      var foundIndex = remaining.findIndex(function (saved) {
        return el.pdfMode.value === "combined"
          ? Number(saved.pageStart) === student.pageStart && Number(saved.pageEnd) === student.pageEnd
          : saved.fileName === student.fileName;
      });
      if (foundIndex < 0) return;
      var saved = remaining.splice(foundIndex, 1)[0];
      student.className = saved.className; student.studentId = saved.studentId; student.pageAdjustments = saved.pageAdjustments || {};
      Model.restoreScores(progress, student);
      student.status = "已配對進度";
    });
    remaining.forEach(function (saved) {
      var placeholder = { file: null, fileName: saved.fileName, pageCount: saved.pageCount, pageStart: saved.pageStart, pageEnd: saved.pageEnd,
        remainder: false, className: saved.className, studentId: saved.studentId, pageAdjustments: saved.pageAdjustments || {}, scores: {}, status: "待配對答題簿" };
      Model.restoreScores(progress, placeholder); students.push(placeholder);
    });
    return students;
  }
  async function loadSelectedFiles() {
    var files = Array.from(el.files.files || []);
    if (!files.length) { escapeStatus("請先選取答題簿 PDF。"); return; }
    if (!root.pdfjsLib || !root.LT_PDF_WORKER_SRC) { escapeStatus(root.LT_OFFLINE ? "套件不完整：請先把 zip 完整解壓，再開啟 START-HERE.html" : "PDF.js 未載入，請重新整理頁面。"); return; }
    if (el.pdfMode.value === "combined" && files.length !== 1) { escapeStatus("合併模式一次只可選一份 PDF。"); return; }
    state.busy = true; el.loadFiles.disabled = true; escapeStatus("正在本機讀取 PDF 頁數…"); renderWarnings([]);
    var students = []; var warnings = [];
    try {
      if (el.pdfMode.value === "combined") {
        var combinedCount = await countPages(files[0]);
        var split = Model.splitCombined(combinedCount, state.setup.sourcePageCount);
        state.remainderPages = split.remainderPages;
        students = split.ranges.map(function (range) { return createStudent(files[0], range.pageCount, range.pageStart, range.pageEnd, range.remainder); });
        if (split.remainderPages) warnings.push("合併 PDF 最後餘下 " + split.remainderPages + " 頁，已列為一名未完整學生；可繼續並按實際情況核對。");
        if (!students.length) warnings.push("PDF 頁數不足一名學生所需的 " + state.setup.sourcePageCount + " 頁。");
      } else {
        for (var i = 0; i < files.length; i += 1) {
          var count = await countPages(files[i]);
          students.push(createStudent(files[i], count, 1, count, false));
        }
      }
      state.students = pairProgress(students);
      state.students.sort(Model.compareStudents);
      state.queue = [];
      var unmatchedCount = state.students.filter(function (student) { return !student.file; }).length;
      if (unmatchedCount) warnings.push(unmatchedCount + " 位學生尚未配對答題簿；可先為已配對學生入分，未配對學生會略過本次入分，原有分數會保留在匯出。");
      renderWarnings(warnings);
      escapeStatus("已載入 " + state.students.length + " 名學生。請核對或補填班別及學號；頁數不同只提示，不會略去頁面。");
      renderRoster();
    } catch (error) { escapeStatus("PDF 無法讀取：" + (error && error.message || "檔案格式不正確。")); }
    finally { state.busy = false; el.loadFiles.disabled = false; renderRoster(); }
  }
  function renderRoster() {
    el.roster.replaceChildren();
    state.students.forEach(function (student, index) {
      var row = doc.createElement("article"); row.className = "paper1-marks-student-row";
      var classLabel = doc.createElement("label"); classLabel.className = "field"; classLabel.appendChild(makeCaption("班別"));
      var classInput = doc.createElement("input"); classInput.type = "text"; classInput.value = student.className; classInput.autocomplete = "off"; classInput.dataset.rosterField = "className"; classInput.dataset.index = String(index); classLabel.appendChild(classInput);
      var idLabel = doc.createElement("label"); idLabel.className = "field"; idLabel.appendChild(makeCaption("學號"));
      var idInput = doc.createElement("input"); idInput.type = "text"; idInput.inputMode = "numeric"; idInput.value = student.studentId; idInput.autocomplete = "off"; idInput.dataset.rosterField = "studentId"; idInput.dataset.index = String(index); idLabel.appendChild(idInput);
      var fileInfo = doc.createElement("div"); fileInfo.className = "field paper1-marks-file-cell";
      var caption = makeCaption("檔案／頁面"); var detail = doc.createElement("span"); detail.textContent = student.fileName + " · PDF " + student.pageCount + " 頁" + (el.pdfMode.value === "combined" ? " · 頁 " + student.pageStart + "–" + student.pageEnd : "");
      fileInfo.append(caption, detail);
      var status = doc.createElement("span"); status.className = "chip";
      row.append(classLabel, idLabel, fileInfo, status); el.roster.appendChild(row);
    });
    updateRosterValidation();
  }
  function updateRosterValidation() {
    var readyStudents = state.students.map(function (student, index) { return { student: student, index: index }; }).filter(function (entry) { return Boolean(entry.student.file); });
    var duplicateIndexes = new Set();
    Model.checkDuplicates(readyStudents.map(function (entry) { return entry.student; })).forEach(function (duplicate) {
      duplicate.indexes.forEach(function (index) { duplicateIndexes.add(readyStudents[index].index); });
    });
    var itemsReady = itemsValid(state.items);
    state.students.forEach(function (student, index) {
      var row = el.roster.children[index];
      if (!row) return;
      var status = row.querySelector(".chip");
      if (!status) return;
      var duplicate = duplicateIndexes.has(index);
      var missingIdentity = !String(student.className || "").trim() || !/^\d+$/.test(String(student.studentId || "").trim());
      var warning = duplicate || student.remainder || student.pageCount !== state.setup.sourcePageCount && el.pdfMode.value !== "combined";
      status.classList.toggle("warn", warning);
      status.textContent = duplicate ? "班別及學號重複" : !student.file ? "待配對答題簿" : missingIdentity ? "待填身份" : student.status;
      if (!duplicate && student.pageCount !== state.setup.sourcePageCount && el.pdfMode.value !== "combined") status.textContent += " · 題目卷 " + state.setup.sourcePageCount + " 頁";
      if (!duplicate && student.remainder) status.textContent += " · 餘段";
    });
    var identitiesComplete = readyStudents.length > 0 && readyStudents.every(function (entry) { return String(entry.student.className || "").trim() && /^\d+$/.test(String(entry.student.studentId || "").trim()); });
    var duplicates = duplicateIndexes.size > 0;
    var unmatchedCount = state.students.length - readyStudents.length;
    el.start.disabled = !itemsReady || !identitiesComplete || duplicates || state.busy;
    if (duplicates) setText(el.startHint, "已配對的答題簿中有重複班別及學號，修正後才可開始。");
    else if (!identitiesComplete) setText(el.startHint, "請補齊班別及數字學號後開始。");
    else if (unmatchedCount) setText(el.startHint, unmatchedCount + " 位學生待配對；他們會略過本次入分，原有分數保留於匯出。");
    else setText(el.startHint, "");
  }
  function makeCaption(value) { var node = doc.createElement("span"); node.textContent = value; return node; }
  function bindRoster() {
    el.roster.addEventListener("change", function (event) {
      var target = event.target.closest("input[data-roster-field]"); if (!target) return;
      var student = state.students[Number(target.dataset.index)]; if (!student) return;
      student[target.dataset.rosterField] = target.value.trim();
      if (target.dataset.rosterField === "className") { student.className = student.className.toUpperCase(); target.value = student.className; }
      updateRosterValidation();
    });
  }
  async function importProgress(file) {
    if (!file) return;
    try {
      var parsed = Model.validateProgress(JSON.parse(await file.text()));
      if (!parsed.ok) { escapeStatus("進度檔無法匯入：" + parsed.errors.join(" ")); return; }
      state.pendingProgress = parsed.value;
      state.setup = parsed.value.setup;
      state.markSheetMode = parsed.value.gradeMode;
      el.pdfMode.value = parsed.value.pdfMode;
      state.items = Model.buildItems(state.setup.questions, state.markSheetMode);
      state.entryOrder = parsed.value.entryOrder === "student" ? "student" : "question";
      el.order.value = state.entryOrder;
      state.students = [];
      renderRoster();
      escapeStatus("進度有效；已載入 " + state.items.length + " 個題目項目設定。請重新選取答題簿 PDF，按檔名及頁碼範圍配對。");
      renderWarnings(["進度 JSON 不含 PDF。重新選取原答題簿後才可繼續；未配對的學生及分數會保留在清單內。"]);
    } catch (_) { escapeStatus("進度 JSON 無法讀取。"); }
    finally { el.progressFile.value = ""; }
  }
  function rebuildQueue() {
    state.students.sort(Model.compareStudents);
    state.queue = Model.queue(state.students, state.items, state.entryOrder);
    if (state.index >= state.queue.length) state.index = Math.max(0, state.queue.length - 1);
  }
  function outstandingCount() {
    return state.students.reduce(function (sum, student) { return sum + state.items.filter(function (item) { return student.scores[item.code] == null; }).length; }, 0);
  }
  function cancelActiveRender() {
    var task = state.activeRenderTask;
    state.activeRenderTask = null;
    if (task && typeof task.cancel === "function") {
      try { task.cancel(); } catch (_) { /* A completed PDF.js render task needs no cancellation. */ }
    }
  }
  function releaseCachedPdf() {
    var cached = state.cachedPdf;
    state.cachedPdf = null;
    if (!cached) return state.pdfRelease || Promise.resolve();
    var release = Promise.resolve(cached.promise).then(function (pdf) {
      if (pdf && typeof pdf.destroy === "function") return pdf.destroy();
      return undefined;
    }).catch(function () { return undefined; });
    state.pdfRelease = release;
    release.then(function () { if (state.pdfRelease === release) state.pdfRelease = null; });
    return release;
  }
  function releaseGradePreview() {
    state.previewToken += 1;
    cancelActiveRender();
    if (el.answerPreview) el.answerPreview.replaceChildren();
    if (el.previewStatus) setText(el.previewStatus, "");
    return releaseCachedPdf();
  }
  async function cachedPdfFor(student, token) {
    if (state.cachedPdf && state.cachedPdf.student === student) return state.cachedPdf.promise;
    if (state.cachedPdf) await releaseCachedPdf();
    if (state.pdfRelease) await state.pdfRelease;
    if (token !== state.previewToken) return null;
    var cached = { student: student, promise: null };
    cached.promise = (async function () {
      var bytes = new Uint8Array(await student.file.arrayBuffer());
      if (state.cachedPdf !== cached) return null;
      var task = root.pdfjsLib.getDocument({ data: bytes, isEvalSupported: false });
      var pdf = await task.promise;
      if (state.cachedPdf !== cached) { await pdf.destroy(); return null; }
      return pdf;
    })();
    state.cachedPdf = cached;
    return cached.promise;
  }
  function requestAnswerPreview(entry) {
    var token = ++state.previewToken;
    cancelActiveRender();
    el.answerPreview.replaceChildren();
    setText(el.previewStatus, entry && entry.student.file ? "載入中" : "");
    renderAnswerPreview(entry, token).then(function () {
      if (token === state.previewToken) setText(el.previewStatus, "");
    }).catch(function (error) {
      if (token !== state.previewToken) return;
      el.answerPreview.replaceChildren();
      setText(el.previewStatus, "預覽失敗");
      setText(el.shiftStatus, "預覽失敗：" + (error && error.message || "PDF 無法顯示。"));
    });
  }
  function renderGrade() {
    rebuildQueue();
    var entry = selected();
    el.questionChips.replaceChildren(); el.studentChips.replaceChildren();
    state.items.forEach(function (item, itemIndex) {
      var count = state.students.filter(function (student) { return student.scores[item.code] != null; }).length;
      var chip = doc.createElement("button"); chip.type = "button"; chip.className = "paper1-marks-chip" + (entry && entry.item.code === item.code ? " is-current" : "") + (count === state.students.length ? " is-done" : "");
      chip.textContent = item.code + " " + count + "/" + state.students.length; chip.dataset.itemIndex = String(itemIndex);
      chip.addEventListener("click", function () { var target = state.queue.findIndex(function (candidate) { return candidate.item.code === item.code; }); if (target >= 0) state.index = target; renderGrade(); });
      el.questionChips.appendChild(chip);
    });
    state.students.forEach(function (student, studentIndex) {
      var count = Model.gradedCount(student, state.items);
      var chip = doc.createElement("button"); chip.type = "button"; chip.disabled = !student.file;
      chip.className = "paper1-marks-chip" + (entry && Model.identityKey(entry.student) === Model.identityKey(student) ? " is-current" : "") + (count === state.items.length ? " is-done" : "") + (!student.file ? " is-pending" : "");
      chip.textContent = student.className + student.studentId + (student.file ? " " + count + "/" + state.items.length : " · 待配對"); chip.dataset.studentIndex = String(studentIndex);
      chip.addEventListener("click", function () { var target = state.queue.findIndex(function (candidate) { return Model.identityKey(candidate.student) === Model.identityKey(student); }); if (target >= 0) state.index = target; renderGrade(); });
      el.studentChips.appendChild(chip);
    });
    setText(el.outstanding, "尚有 " + outstandingCount() + " 項未批改");
    el.finishConfirm.hidden = true;
    if (!entry) { setText(el.currentTitle, "沒有可批改項目"); el.score.disabled = true; requestAnswerPreview(null); return; }
    var student = entry.student; var item = entry.item;
    setText(el.currentTitle, student.className + student.studentId + " · " + item.code + " · 滿分 " + item.max + " · PDF 頁 " + student.pageStart + "–" + student.pageEnd);
    setText(el.currentStatus, student.scores[item.code] == null ? "未批改" : "已批改 " + student.scores[item.code]);
    el.score.max = String(item.max); el.score.value = student.scores[item.code] == null ? "" : String(student.scores[item.code]); el.score.disabled = false; el.score.classList.remove("invalid"); el.scoreError.hidden = true;
    setText(el.scoreLabel, "本題分數（滿分 " + item.max + "）");
    el.shift.value = String(Number(student.pageAdjustments[String(item.pageNumber)] || 0));
    requestAnswerPreview(entry);
  }
  async function renderAnswerPreview(entry, token) {
    if (!entry) { el.answerPreview.textContent = "沒有可批改項目。"; return; }
    var student = entry.student; var question = state.setup.questions.find(function (candidate) { return Number(candidate.number) === Number(entry.item.questionNumber); });
    if (!student || !student.file || !question) { el.answerPreview.textContent = student && !student.file ? "此學生尚未配對答題簿。" : "找不到題目界線。"; return; }
    var pdf = await cachedPdfFor(student, token);
    if (!pdf || token !== state.previewToken) return;
    var canvases = [];
    {
      var firstQuestionPage = state.fullPreview ? question.start.page : question.start.page;
      var lastQuestionPage = question.end.page;
      for (var questionPage = firstQuestionPage; questionPage <= lastQuestionPage; questionPage += 1) {
        var pdfPageNumber = Number(student.pageStart) + questionPage - 1;
        if (pdfPageNumber < student.pageStart || pdfPageNumber > student.pageEnd || pdfPageNumber > pdf.numPages) continue;
        var page = await pdf.getPage(pdfPageNumber);
        if (token !== state.previewToken) return;
        var viewport = page.getViewport({ scale: 1 });
        var scale = Math.min(1.15, 760 / viewport.width);
        viewport = page.getViewport({ scale: scale });
        var rendered = doc.createElement("canvas"); rendered.width = Math.ceil(viewport.width); rendered.height = Math.ceil(viewport.height);
        var ctx = rendered.getContext("2d", { alpha: false }); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, rendered.width, rendered.height);
        var renderTask = page.render({ canvasContext: ctx, viewport: viewport, intent: "display" });
        state.activeRenderTask = renderTask;
        try { await renderTask.promise; }
        finally { if (state.activeRenderTask === renderTask) state.activeRenderTask = null; }
        if (token !== state.previewToken) return;
        if (state.fullPreview) { canvases.push(rendered); continue; }
        var adjustment = Number(student.pageAdjustments[String(questionPage)] || 0);
        var bounds = Model.cropBoundary(question, questionPage, state.setup, adjustment);
        var top = questionPage === Number(question.start.page) ? bounds.top : Math.max(0, Number(state.setup.crop.topPercent) - 3 + adjustment);
        var bottom = questionPage === Number(question.end.page) ? bounds.bottom : Math.min(100, 100 - Number(state.setup.crop.bottomPercent) + 3 + adjustment);
        var y = Math.max(0, Math.min(rendered.height, Math.round(rendered.height * top / 100)));
        var endY = Math.max(y + 1, Math.min(rendered.height, Math.round(rendered.height * bottom / 100)));
        var crop = doc.createElement("canvas"); crop.width = rendered.width; crop.height = endY - y;
        crop.getContext("2d").drawImage(rendered, 0, y, rendered.width, crop.height, 0, 0, crop.width, crop.height);
        canvases.push(crop);
      }
      if (!canvases.length) { if (token === state.previewToken) el.answerPreview.textContent = "此學生答題簿頁數不足以顯示本題；請核對頁數。"; return; }
      var width = Math.max.apply(Math, canvases.map(function (canvas) { return canvas.width; }));
      var height = canvases.reduce(function (sum, canvas) { return sum + canvas.height; }, 0);
      var joined = doc.createElement("canvas"); joined.width = width; joined.height = height;
      joined.dataset.studentKey = Model.identityKey(student);
      var joinContext = joined.getContext("2d", { alpha: false }); joinContext.fillStyle = "#fff"; joinContext.fillRect(0, 0, width, height);
      var offset = 0; canvases.forEach(function (canvas) { joinContext.drawImage(canvas, 0, offset); offset += canvas.height; });
      if (token !== state.previewToken) return;
      el.answerPreview.replaceChildren(joined);
      setText(el.shiftStatus, "答題簿原頁 " + (student.pageStart + question.start.page - 1) + "–" + (student.pageStart + question.end.page - 1) + (state.fullPreview ? " · 整頁預覽" : " · 界線外加約 3% 預覽邊距"));
    }
  }
  function saveCurrent(direction) {
    var entry = selected(); if (!entry) return;
    var checked = Model.validateScore(el.score.value, entry.item.max);
    if (!checked.ok) { el.score.classList.add("invalid"); el.scoreError.hidden = false; setText(el.scoreError, checked.message); return; }
    el.score.classList.remove("invalid"); el.scoreError.hidden = true;
    var previousValue = entry.student.scores[entry.item.code] == null ? null : Number(entry.student.scores[entry.item.code]);
    if (previousValue !== checked.value) state.hasUnsavedProgress = true;
    if (checked.value == null) delete entry.student.scores[entry.item.code]; else entry.student.scores[entry.item.code] = checked.value;
    if (direction === "next") state.index = Math.min(state.queue.length - 1, state.index + 1);
    if (direction === "previous") state.index = Math.max(0, state.index - 1);
    renderGrade();
  }
  function startGrading() { if (el.start.disabled) return; state.entryOrder = el.order.value === "student" ? "student" : "question"; state.index = 0; showStep("grade"); el.score.focus(); }
  function finishGrading() {
    var outstanding = outstandingCount();
    if (outstanding) { setText(el.finishMessage, "仍有 " + outstanding + " 項未批改。未批改項目會在輸出留空；仍要前往匯出嗎？"); el.finishConfirm.hidden = false; return; }
    showStep("export");
  }
  function completeFinish() { showStep("export"); }
  function applyShift(delta) {
    var entry = selected(); if (!entry) return;
    var page = Number(entry.item.pageNumber);
    var current = Number(el.shift.value) || 0;
    current += delta;
    current = Math.max(-100, Math.min(100, current));
    el.shift.value = String(current);
    var result = Model.setStudentPageAdjustment(entry.student, page, current);
    setText(el.shiftStatus, result.ok ? "已套用至 " + entry.student.className + entry.student.studentId + " 的題目卷第 " + page + " 頁。" : result.message);
    requestAnswerPreview(entry);
  }
  function applyShiftToAll() {
    var entry = selected(); if (!entry) return;
    var page = Number(entry.item.pageNumber);
    var value = Number(el.shift.value);
    var result = Model.applyPageAdjustment(state.students, page, value);
    setText(el.shiftStatus, result.ok ? "已套用至所有學生的題目卷第 " + page + " 頁。" : result.message);
    requestAnswerPreview(entry);
  }
  function renderExport() {
    var outstandingStudents = state.students.filter(function (student) { return Model.gradedCount(student, state.items) < state.items.length; }).length;
    setText(el.exportSummary, state.students.length + " 名學生 · " + outstandingCount() + " 項未批改 · " + outstandingStudents + " 人有未批改項目");
    el.exportPreview.replaceChildren();
    var table = doc.createElement("table"); var body = doc.createElement("tbody"); var rows = Model.xlsxRows(state.students, state.items);
    rows.slice(0, Math.min(rows.length, 8)).forEach(function (rowValues, index) {
      var tr = doc.createElement("tr"); rowValues.forEach(function (value) { var cell = doc.createElement(index < 2 ? "th" : "td"); cell.textContent = safe(value); tr.appendChild(cell); }); body.appendChild(tr);
    });
    table.appendChild(body); el.exportPreview.appendChild(table);
  }
  async function copyTsv() {
    var tsv = Model.serializeTsv(state.students, state.items);
    try { await root.navigator.clipboard.writeText(tsv); setText(el.exportStatus, "分數 TSV 已複製；" + state.students.filter(function (student) { return Model.gradedCount(student, state.items) < state.items.length; }).length + " 名學生仍有未批改項目。"); }
    catch (_) { setText(el.exportStatus, "瀏覽器未允許剪貼簿存取；請改用下載 Excel 或進度 JSON。"); }
  }
  function download(blob, name) {
    var url = URL.createObjectURL(blob); var anchor = doc.createElement("a"); anchor.href = url; anchor.download = name; doc.body.appendChild(anchor); anchor.click(); anchor.remove();
    root.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function downloadXlsx() {
    var rows = Model.xlsxRows(state.students, state.items);
    var numericColumns = [];
    for (var column = 3; column < rows[0].length; column += 1) numericColumns.push(column);
    ChoiceModel.buildXlsx(rows, numericColumns, "blob").then(function (blob) { download(blob, "paper1-marks.xlsx"); setText(el.exportStatus, "Excel 分數表已下載。"); })
      .catch(function (error) { setText(el.exportStatus, "Excel 未能建立：" + error.message); });
  }
  function downloadProgress() {
    var json = Model.serializeProgress(state.setup, state.markSheetMode, state.students, state.items, state.entryOrder, el.pdfMode.value);
    download(new Blob([json], { type: "application/json;charset=utf-8" }), "paper1-marks-progress.json");
    state.hasUnsavedProgress = false;
    setText(el.exportStatus, "進度 JSON 已下載；檔案不含 PDF、影像或本機路徑。");
  }
  function jumpToItem(itemIndex, studentIndex) {
    var student = state.students[studentIndex]; var item = state.items[itemIndex];
    var target = state.queue.findIndex(function (entry) { return entry.item.code === item.code && Model.identityKey(entry.student) === Model.identityKey(student); });
    if (target >= 0) { state.index = target; renderGrade(); el.score.focus(); }
  }
  function bind() {
    el.workflow = byId("paper1-marks-workflow"); el.loadScreen = byId("paper1-marks-load"); el.gradeScreen = byId("paper1-marks-grade"); el.exportScreen = byId("paper1-marks-export");
    el.files = byId("paper1-marks-files"); el.pdfMode = byId("paper1-marks-pdf-mode"); el.loadFiles = byId("paper1-marks-load-files"); el.progressFile = byId("paper1-marks-progress-file");
    el.loadStatus = byId("paper1-marks-load-status"); el.warnings = byId("paper1-marks-load-warnings"); el.roster = byId("paper1-marks-roster"); el.start = byId("paper1-marks-start");
    el.startHint = doc.createElement("p"); el.startHint.className = "muted small"; el.start.parentNode.insertBefore(el.startHint, el.start);
    el.questionChips = byId("paper1-marks-question-chips"); el.studentChips = byId("paper1-marks-student-chips"); el.outstanding = byId("paper1-marks-outstanding");
    el.currentTitle = byId("paper1-marks-current-title"); el.currentStatus = byId("paper1-marks-current-status"); el.order = byId("paper1-marks-order"); el.answerPreview = byId("paper1-marks-answer-preview"); el.previewStatus = byId("paper1-marks-preview-status");
    el.shift = byId("paper1-marks-shift"); el.shiftStatus = byId("paper1-marks-shift-status"); el.score = byId("paper1-marks-score"); el.scoreLabel = byId("paper1-marks-score-label"); el.scoreError = byId("paper1-marks-score-error");
    el.finishConfirm = byId("paper1-marks-finish-confirm"); el.finishMessage = byId("paper1-marks-finish-message"); el.exportSummary = byId("paper1-marks-export-summary"); el.exportPreview = byId("paper1-marks-export-preview"); el.exportStatus = byId("paper1-marks-export-status");
    byId("paper1-next-to-marks").addEventListener("click", loadStep);
    el.loadFiles.addEventListener("click", loadSelectedFiles);
    el.progressFile.addEventListener("change", function () { importProgress(el.progressFile.files[0]); });
    el.start.addEventListener("click", startGrading); bindRoster();
    el.order.addEventListener("change", function () { state.entryOrder = el.order.value === "student" ? "student" : "question"; state.index = 0; renderGrade(); });
    el.score.addEventListener("keydown", function (event) { if (event.key === "Enter") { event.preventDefault(); saveCurrent(event.shiftKey ? "previous" : "next"); } });
    byId("paper1-marks-save-next").addEventListener("click", function () { saveCurrent("next"); });
    byId("paper1-marks-previous").addEventListener("click", function () { saveCurrent("previous"); });
    byId("paper1-marks-finish").addEventListener("click", finishGrading);
    byId("paper1-marks-finish-confirm-yes").addEventListener("click", completeFinish);
    byId("paper1-marks-finish-confirm-no").addEventListener("click", function () { el.finishConfirm.hidden = true; });
    byId("paper1-marks-shift-up").addEventListener("click", function () { applyShift(-1); });
    byId("paper1-marks-shift-down").addEventListener("click", function () { applyShift(1); });
    byId("paper1-marks-apply-shift").addEventListener("click", applyShiftToAll);
    byId("paper1-marks-full-preview").addEventListener("click", function () { state.fullPreview = !state.fullPreview; this.setAttribute("aria-pressed", String(state.fullPreview)); this.textContent = state.fullPreview ? "返回題目裁切" : "預覽整頁"; var entry = selected(); if (entry) requestAnswerPreview(entry); });
    byId("paper1-marks-copy-tsv").addEventListener("click", copyTsv); byId("paper1-marks-copy-primary").addEventListener("click", copyTsv);
    byId("paper1-marks-download-xlsx").addEventListener("click", downloadXlsx); byId("paper1-marks-download-progress").addEventListener("click", downloadProgress);
    byId("paper1-marks-back-grade").addEventListener("click", function () { showStep("grade"); });
    doc.querySelectorAll("[data-marks-back]").forEach(function (button) { button.addEventListener("click", function () { showStep(button.dataset.marksBack); }); });
    root.addEventListener("beforeunload", function (event) {
      if (!state.hasUnsavedProgress) return;
      event.preventDefault();
      event.returnValue = "";
    });
  }
  function releaseForHostView() { releaseGradePreview(); }
  function resumeForHostView() {
    if (state.step === "grade") requestAnswerPreview(selected());
  }
  root.PdfMarkingPaper1Marks = { releaseForHostView: releaseForHostView, resumeForHostView: resumeForHostView };
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", bind, { once: true }); else bind();
})(typeof window !== "undefined" ? window : globalThis);
