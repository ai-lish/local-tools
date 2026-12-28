# 公開本機工具

這個目錄提供在本機瀏覽器或電腦執行的工具。工具不會自動把輸入檔案上載到網站或
CloudSAMS server；有外部 API 的工具只會在使用者明確啟動後傳送所需內容。請先閱讀各工具的 README，再處理任何真實資料。

## 工具狀態

- `pdf-splitter`：`stable`，瀏覽器內按每 N 頁、自訂範圍或指定頁分割 PDF，支援 ZIP
  下載、解除列印限制及其他本機 PDF 操作；PDF 只在本機處理。
- `pdf-marking`：`wip`，瀏覽器內為固定版式選擇題答題紙讀圈並人手覆核，也可按默書格位點擊批改；PDF 只在本機處理。
- `slp-split-pdf`：`stable`，可用 browser HTML（slp-split-pdf/index.html）
  或 Python CLI 按頁或指定範圍分割 SLP PDF；PDF 只在本機處理。
- `hkdse-question-split`：`wip`，瀏覽器內逐題確認 HKDSE PDF 題界，卷一、卷二及 M2 可自動建議界線；M1 尚未以真卷驗收，支援跨頁拼接
  及穩定檔名圖片輸出；不連接 Drive 或 HKDSE 試算表。
- `hkdse-paper-maker`：`beta`，瀏覽器內把題目排成公開試版面或功課版，加答題橫線及輸出 PDF，並可產生指數化簡仿題。
  本工具不附試題；題目由使用者自行匯入，只存放在該瀏覽器，不會上載。
- `class-photo-rename`：`wip` skeleton，改名邏輯尚未完成，不可用於正式學生相片。
- `math-translator`：`beta`，單頁工作台、通用數學詞庫、公開試／出版社題型、教學語境示例及 EMI 分類表格；可在本地 server 模式匯入 DOCX、PDF 及可供檢視的 Google Docs，並選用 GPT-5.6 Luna、MiniMax、LocalAI 或其他 OpenAI-compatible LLM。
- `thank-teacher-cards`：`beta`，瀏覽器內整理班別名單、OCR 文章、老師修訂稿、收稿張數和感恩卡；支援本機 JSON／CSV 匯入匯出及 Word 預覽／匯出。MiniMax OCR 只在使用者按下按鈕時直接傳送所選影像。
- `fx-50fh-ii`：`beta`，非官方、多檔案瀏覽器計算機模擬器；只載入本機資源，重要結果應以真機核對。
- `bgm-auditions`：瀏覽器內試聽七首 MiniMax-Music3 AI 生成的純音樂，可逐首播放及下載；不會上載，也不會更改現有影片。
- `conduct-grade-average`：離線整理 R-ASR024 操行等級，按設定班別及人數分配班號；貼上的資料只在本機瀏覽器處理。請先閱讀 `conduct-grade-average/README.md`。

使用者需要自行安裝 Python 及各工具的 `requirements.txt` 依賴。input、output、
mapping、學生資料及相片不得提交到 Git 或公開服務。使用外部 OCR／LLM 功能前，請閱讀工具內的資料傳送說明並遵守校方規定。
