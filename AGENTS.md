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
- Phase 1 做 GPS 地圖（**Phase 2 已開放**）、分享後端、影片、多裝置同步、成就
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

## Phase 2 範圍（規格 v1.2 §5.2、§5.6、§8、§13）

Phase 1 已通過並在 `main`。現在做 GPS 與地圖，**不要破壞 Phase 1 規則**。

- GPS 打卡：`checkinMethod=gps` 的 Visit；不符半徑／精度時提示，可改手動補登
- 半徑：`entry.checkinRadiusMeters ?? settings.defaultCheckinRadiusMeters`（預設 200）；精度門檻 `settings.defaultAccuracyMeters`（預設 50）
- 地圖：MapLibre GL JS Adapter；全球收藏地圖、單一清單地圖；無座標的項目不強制上圖
- 旅行時間軸：依 Visit 時間排序，可與地圖連動
- Web 定位：`navigator.geolocation` Adapter（Capacitor 之後再接）；核心邏輯不得 import Capacitor
- 誠實 GPS：畫面區分 GPS／手動；記錄 accuracy、distanceToTarget；禁止寫成「絕對到場證明」

Phase 2 仍禁止：`status="visited"`、Visit 蓋掉 collected／excluded、半徑只放 Place、分享後端、成就、SQLite WASM、合併匯入、改產品定義。

Phase 2 驗收至少：

1. 有座標的項目：精度與距離都合格 → 新增 GPS Visit，status 不變
2. 太遠或精度太差 → 拒絕 GPS，可改手動 Visit
3. 同一 Place 兩筆 Entry 可用不同半徑
4. 全球地圖與清單地圖可篩選；點標記進項目詳情
5. 時間軸列出 GPS／手動 Visit；刪 Visit 後地圖／完成率更新且 collected 仍在
6. Phase 1 六項驗收不得回歸

## Phase 3 範圍（規格 v1.2 §11.2、§13）

Phase 2 已通過並在 `main`（`6ede213`）。合併匯入四層已通過並在 `main`（`19b319e`）。**不要破壞 Phase 1／2／合併規則**。

本輪先做合併匯入的 Domain 規則，再依序 backup → UI。一天一層。

- 合併匯入：以 UUID 比對；同 ID 內容相同則略過
- 僅一邊改過：取 `updatedAt` 較新者
- 兩邊都改過且內容不同：保留衝突兩份，**禁止靜默覆蓋**
- `importCollectboxReplace` 整份還原必須繼續可用（覆蓋前警告）
- 合併後 reconcile：掃 Visit 重算 `isVisited`，禁止寫回 `status="visited"`
- Schema：維持 `schemaVersion=1`；可加 migration runner（v1 no-op），未新增表前不要 bump
- 合併四層不要做、留給後續切片：縮圖管線、備份提醒 UI、Capacitor／iOS／Android、衝突持久化新表

## Phase 3 後續（縮圖 → 備份提醒 → Capacitor）

合併匯入已在 `main`（`19b319e`）。原圖＋縮圖、`.collectbox`、備份提醒、列表縮圖、PWA＋Capacitor 殼、Node SQLite Adapter、Capacitor native SQLite 已實作，**不要破壞 Phase 1／2／合併規則，也不要 bump `schemaVersion`。Web／PWA 仍用 Dexie；Capacitor iOS／Android 用 SQLite。**

已完成（維持這些約束）：

- 縮圖存在 BlobStore，鍵為相對路徑 `thumbnails/{originalStorageKey}`，走既有 `storageKeySchema`
- **禁止** Media 列存裝置絕對路徑（`thumbnailPath`／`originalPath`）
- **禁止** bump `schemaVersion`、加 `thumbnailStorageKey` 欄、加新表
- 原圖仍是權威；縮圖可缺、可重建；不可只留縮圖當原圖
- `media.sha256` 仍對原圖；刪最後一個引用時連縮圖一併清
- 暫定縮圖：最長邊 400、JPEG 0.7
- `.collectbox` 可選 `media/thumbnails/`；`includesThumbnails` 僅在實際寫入至少一張縮圖時為 true
- 備份提醒：`shouldRemindBackup`（有 Entry／照片且 `lastBackupAt` 空或超過 7 天）；無資料不提醒
- 匯出成功寫 `lastBackupAt` 後提醒消失；「稍後再說」僅本次工作階段，重整後若仍符合條件再出現
- 不 bump schema、不加「永遠不再提醒」旗標表
- 列表／卡片走 `getThumbnailBlob`；`listEntriesWithDisplay.previewMediaId` 優先 `isCover`，否則最小 `sortOrder`
- 詳情相簿與 `.collectbox` 匯出仍用原圖
- 沒有 `coverMediaId` 的清單卡維持純文字；不要自動寫封面
- 縮圖載不到就空白，禁止列表改呼叫 `getPhotoBlob`
- Web／PWA 仍用 Dexie + IndexedDB；Capacitor native 用 SQLite + `CapacitorFilesystemBlobStore`；跨平台契約是 Domain + `.collectbox`
- PWA：`manifest.webmanifest`、靜態殼 Service Worker（HTML network-first）；禁止 SW cache IndexedDB／照片／`.collectbox`；native 不註冊 SW
- `apps/mobile` Capacitor 包 `apps/web/out`；`pnpm cap:sync`；Android／iOS 專案已產生；Windows 上不要求 `xcodebuild`
- 備份匯出：Web `<a download>`；native Filesystem + Share。`packages/backup`／`packages/core` 零 Capacitor import
- `CapacitorGeolocationProvider` 實作 `LocationProvider`；`types.ts`／`web-geolocation.ts` 零 Capacitor import
- 兩個隔離 Dexie 實例雙向 `.collectbox` 還原（含照片／縮圖）；`schemaVersion` 維持 1

已完成（維持這些約束）：

- `SqliteRepositories`（`@collection-mania/database/sqlite`）對齊 `DATABASE_SCHEMA.md` §3；Node 測用 **better-sqlite3**
- **禁止** sql.js／SQLite WASM／OPFS；`schemaVersion` 維持 1
- Domain 進出；SQLite 布林 0/1、JSON 字串；拒收 `status="visited"`、Place 半徑、絕對路徑 `storageKey`
- `FileBlobStore`（`@collection-mania/media/file-blob-store`）相對鍵；僅 Node／Vitest，禁止進 WebView
- Dexie ↔ SQLite 雙向 `.collectbox` 還原（含照片／縮圖）
- `SqliteConnection` 平台無關；Node = `BetterSqlite3Connection`；native = `CapacitorSqliteConnection`（全倉僅該檔 import `@capacitor-community/sqlite`）
- `CapacitorFilesystemBlobStore`（`@collection-mania/media/capacitor-blob-store`）走 `storageKeySchema` + `Directory.Data`；禁止絕對路徑
- Web／PWA：`isCapacitorNativePlatform() === false` → Dexie + IndexedDbBlobStore，不呼叫 SQLite、不做遷移
- Capacitor native：SQLite 為空且 Dexie 已有 collection／entry／media 時，用既有 `.collectbox` export → replace 遷移；成功才切 SQLite；任何失敗維持 Dexie、不清空、顯示錯誤 toast
- `schemaVersion` 維持 1；禁止 sql.js／SQLite WASM；`better-sqlite3`／`node:fs` 不得進 `apps/web/out`

已完成（維持這些約束）：Capacitor native SQLite 接軌與 Dexie→SQLite 安全遷移（`efc00ce`）。

已完成（維持這些約束）：上架準備（dynamic import、`allowBackup=false`、隱私字串、CM 圖示、`docs/STORE_RELEASE.md`、version `0.1.0`）。Web first-load 不含 `initWebStore`／`better-sqlite3`／`node:fs`。

還剩：使用者自行安裝 JDK／Android SDK 後組 APK、真機驗收、App Store／Play 提交。不要把 Web 改成 SQLite，不要做 Phase 4。

本層不要做：App Store／Play 真正提交、真機 E2E、分享後端、成就、把 Web 改成 SQLite、Phase 4、Firebase／`google-services.json`

不要做：分享後端、成就、SQLite WASM、多裝置同步、改產品定義、衝突持久化新表、自動設 collection cover、時間軸／地圖縮圖

Phase 3 仍禁止：`status="visited"`、Visit 蓋掉 collected／excluded、半徑只放 Place、分享後端、成就、SQLite WASM、多裝置同步、改產品定義。

Phase 3 第一層（Domain）驗收至少：

1. 備份有、本機無的 UUID → insert
2. 同 UUID 且 canonical 相等 → keep-local（no-op）
3. 僅一邊 `updatedAt > createdAt` → 取較新，不標衝突
4. 兩邊都 `updatedAt > createdAt` 且內容不同 → conflict，函式不挑選贏家
5. 合併結果不得把 `entry.status` 變成 `"visited"`
6. 既有 Phase 1／2 單元測試不得回歸

## SpotTheBall 原型

`index.html`、`stadiums.js`、`teams.js` 僅供球場資料與互動參考。  
可抽成「日本／台灣職棒球場」開發用樣本，但匯入程式走 `packages/catalog`，不要在單檔 HTML 長功能。
