# Agent 指引（Cursor × Google Antigravity）

本倉庫目前含 SpotTheBall 原型，以及收集狂 Collection Mania 的規格文件。  
**收集狂本體請開新的 monorepo 結構實作，不要把商業邏輯繼續堆在 `index.html`。**

## 必讀（依序）

1. [`docs/COLLECTION_MANIA_SPEC_v1.2.md`](docs/COLLECTION_MANIA_SPEC_v1.2.md) — 產品上級文件，尤其第 4、6、10、11、13、15 節
2. [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md)
3. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)

有衝突時：**規格 v1.2 > SCHEMA > ARCHITECTURE > 舊原型程式。**

## 分工

| 角色 | 做 | 不做 |
| --- | --- | --- |
| Cursor | 改規格與 SCHEMA／ARCHITECTURE、review diff、從 SpotTheBall 抽範本資料 | 不要同時大改 `packages/database` |
| Antigravity | 建 monorepo、Dexie Adapter、測試、Phase 1 UI、用瀏覽器跑驗收 | 不要改產品定義、不要做分享後端 |

同一時間不要兩邊改同一套 Adapter。一天一層：Domain → Database → UI。

## Phase 1 範圍（只做這些）

- 完全離線、無帳號、無雲端
- Web：IndexedDB + Dexie（**禁止** SQLite WASM 當 Phase 1 方案）
- 清單／項目 CRUD、軟刪除
- 手動 Visit（標記已造訪 = 新增 Visit）
- 照片（`kind=photo` + `storageKey`）
- 完成率（同一 Entry 多筆 Visit 只算一次）
- 官方範本匯入（結構要有授權欄位；內容未審核不得當正式上架資料）
- `.collectbox` 整份匯出／整份還原、manifest、schemaVersion、SHA-256、關聯檢查
- UI 架構預留 `zh-Hant` / `ja` / `en`，文案先繁中

## 禁止

- `CollectionEntry.status` 存 `"visited"`
- 只改一個 visited 開關、不寫 Visit
- Visit 自動把 `collected` / `excluded` 蓋掉
- Media 資料庫存裝置絕對路徑當權威來源
- 打卡半徑只放在 Place
- Phase 1 做 GPS 地圖、分享後端、影片、多裝置同步、成就
- 靜默覆蓋使用者修改過的範本欄位
- 刪 Entry 時刪掉仍被引用的照片檔

## 驗收（做完必須能演示）

規格第 15 節 Phase 1 清單。至少：

1. 無網路可新增清單、項目、手動造訪、照片
2. 兩次造訪同一項，完成率分子 +1
3. `collected` + 有 Visit，畫面兩者都在
4. 刪最後一筆 Visit，回到原本 status，collected 還在
5. 兩筆 Entry 共用一張圖，刪一筆圖還在
6. 匯出 `.collectbox` → 清空 → 匯入，資料與照片一致

## SpotTheBall 原型

`index.html`、`stadiums.js`、`teams.js` 僅供球場資料與互動參考。  
可抽成「日本／台灣職棒球場」開發用樣本，但匯入程式走 `packages/catalog`，不要在單檔 HTML 長功能。
