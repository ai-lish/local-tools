# HKDSE 出卷工具

在瀏覽器內把題目排成公開試版面或功課版，加答題橫線，並輸出 PDF。

**本 repository 不附任何試題、題圖或 Drive 連結。** 題目由使用者自行匯入資料檔；未匯入時，只可使用程式產生的「指數化簡」仿題。

## 使用方法

1. 開啟 `index.html`（網上版，或解壓離線套件後雙按開啟）。
2. 按「匯入資料檔」，選自己保管的 `出卷資料.json`。每個瀏覽器只需匯入一次。
3. 載入全卷、選題，或加入仿題。
4. 選版面、語言和卷二形式，再下載 PDF 或列印。

在共用電腦用完後，請按「清除資料」。

## 資料及私隱

- 資料檔、題單和設定只存放在該瀏覽器的本機資料庫（`local-tools-hkdse-paper-maker`），沒有任何網絡請求。
- 匯入時會核對格式，並確認每題都有題圖；不合格就不匯入，原有資料保持不變。
- 原卷掃描只接受 Google Drive 檔案連結，開啟時由 Drive 核對使用者權限。

## 資料檔格式

```text
{ tool: "hkdse-paper-data", version: 1, made: "YYYY-MM-DD",
  DB: [ { id: "P1-2024Q01", p, y, n, s, tz, te, m 或 a/pc/k, zh: {w,h,b,…}, en: {…} } ],
  SCAN: { "1-2024-zh": "Drive 檔案連結" },
  packs: { "P1-2024-zh": { "P1-2024Q01-zh": "data:image/png;base64,…" } } }
```

- 卷一每題必須有正數數值 `m`（分數）；卷二的 `a`、`te` 如有提供必須是文字。`k` 如有提供必須是文字；`pc` 可為文字或有限數值。
- 卷二 `k` 為 `s` 時，中文題圖及已提供的英文題圖須包含有限非負數值 `lh`、`xA`、`yA`、`mx`，而裁圖範圍須在圖片內；缺少或越界就拒絕整份匯入。
- 無效資料在寫入本機資料庫前拒絕；原有已匯入資料不會被清除。

## 檔案

| 檔案 | 用途 |
|---|---|
| `js/gen.js` | 指數化簡仿題：8 款題型、答案、步驟及常見錯誤 |
| `js/core.js` | 數式、繪圖及 PDF 輸出 |
| `js/layout.js` | 公開試版面、功課版及答案頁 |
| `js/app.js` | 介面；題目資料由 `PaperSource` 提供 |
| `js/data-store.js` | 匯入、核對及儲存資料檔 |

重排版面的封面不印考評局名稱及條碼。

## 測試

```bash
node tools/hkdse-paper-maker/tests/gen.test.cjs
node tools/hkdse-paper-maker/tests/data-store.test.cjs
node tools/hkdse-paper-maker/tests/layout.test.cjs
```
