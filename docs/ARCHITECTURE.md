# ARCHITECTURE.md

> 對應產品規格 v1.2 與 `DATABASE_SCHEMA.md`  
> Phase 1 目標：Web 離線可用的收藏核心 + `.collectbox`

---

## 1. 系統概觀

```
UI (Next.js 靜態輸出 / 之後 Capacitor WebView)
        │
        ▼
Use Cases（標記已造訪、完成率、匯入範本、備份還原）
        │
        ▼
Domain（型別、Zod、isVisited、completion、半徑解析）
        │
        ▼
Repository 介面（平台無關）
        │
        ├── DexieRepository          (Web／PWA)
        └── SqliteRepository         (iOS／Android：Capacitor SQLite；Node／Vitest：better-sqlite3)
        │
        ▼
BlobStore（storageKey → 檔案／Blob）
```

**Next.js 必須 `output: 'export'`。** 核心路徑禁止 SSR、Server Actions、API Routes。  
分享後端是 Phase 4 的獨立服務，不進這個執行時期。

---

## 2. 建議目錄（新專案）

規格第 12 節。建議倉庫名稱 `collection-mania`。可與本 SpotTheBall 倉庫分開，或在本倉新增子目錄；**不要**在 `index.html` 擴充成正式產品。

```
collection-mania/
  apps/web/
  apps/mobile/          # Phase 1 可先空殼
  packages/core/
  packages/database/
  packages/media/
  packages/backup/
  packages/catalog/
  packages/i18n/
  packages/ui/
  data/catalogs/
  docs/                 # 可 git submodule 或複製本資料夾
  tests/
```

pnpm workspace + TypeScript project references。

---

## 3. 套件責任

| 套件 | 責任 | 禁止 |
| --- | --- | --- |
| `core` | UUIDv7、EntryStatus、Visit 規則、完成率、半徑 `entry ?? 200` | import Dexie／Capacitor |
| `database` | Repository + Dexie／SQLite Adapter、migrate | UI、DOM |
| `media` | 壓縮、sha256、BlobStore、Phase 1 拒收 video | 寫死 `C:\` 路徑 |
| `backup` | zip／unzip、manifest、checksums、還原交易 | 直接碰 UI |
| `catalog` | 讀 `data/catalogs`、寫入使用者 Collection／Entry | 覆蓋 isUserModified 欄位 |
| `i18n` | UI 字串表與資料 translations 查詢 | 三語塞一個 name 欄 |
| `ui` | 清單、項目、表單 | 直接 new Dexie |

---

## 4. Domain 規則（實作時寫成純函式並單測）

檔案建議：`packages/core/src/status.ts`、`completion.ts`、`checkin.ts`。

```ts
// 標記已造訪
markVisitedManual(entry) -> { visit: Visit }  // 不改 entry.status

// 刪 Visit 後
afterVisitDeleted(entry, remainingVisits) -> entry.status 不變

isVisited(visits) -> visits.some(v => !v.deletedAt)

resolveRadius(entry, settings) ->
  entry.checkinRadiusMeters ?? settings.defaultCheckinRadiusMeters
```

測試案例（最低）：

1. 無 Visit → 不 visited  
2. 兩筆 Visit → isVisited true，完成分子 +1  
3. collected + Visit → 畫面需要的 projection 兩個旗標都 true  
4. 刪光 Visit → isVisited false，status 仍 collected／planned  
5. excluded 不進分母  

---

## 5. Repository API（最低集合）

```ts
interface Repositories {
  collections: Crud<Collection>;
  entries: Crud<CollectionEntry> & { listByCollection(id: UUID): Promise<CollectionEntry[]> };
  places: Crud<Place>;
  visits: Crud<Visit> & { listActiveByEntry(entryId: UUID): Promise<Visit[]> };
  media: Crud<Media>;
  entryMedia: { link(...): Promise<void>; countRefs(mediaId: UUID): Promise<number> };
  settings: { get(): Promise<AppSettings> };
  runTransaction<T>(fn: () => Promise<T>): Promise<T>;
}
```

寫入 Visit、更新 Entry、改封面必須可放進同一 transaction。

---

## 6. 媒體

1. 使用者選圖 → 壓縮（參數 Phase 1 暫定最長邊 1600、JPEG 0.8，可調）→ sha256  
2. `storageKey = `${media.id}.jpg``  
3. BlobStore.put(storageKey, blob)  
4. 插入 `media` 列（kind 僅允許 photo）  
5. 插入 `entry_media` 或 `visit_media`

還原：zip 內 `media/originals/{storageKey}` → BlobStore.put。  
禁止把 `originalPath: "/var/mobile/..."` 當還原依據。

**縮圖（Phase 3 後續，不 bump schema）**

- 縮圖鍵由 Adapter 從原圖 `storageKey` 衍生：`thumbnails/{storageKey}`，同樣走 `storageKeySchema`
- 不寫入 Media 表新欄、不存裝置絕對路徑
- 原圖是權威；`media.sha256` 只對原圖；縮圖可重建
- 暫定最長邊 400、JPEG 0.7
- `.collectbox` 可選 `media/thumbnails/`；`includesThumbnails` 僅在 zip 實際含縮圖時為 true
- 列表／卡片應走 `getThumbnailBlob`；詳情相簿與匯出仍走原圖
- Phase 3 Capacitor／PWA：Web／PWA 仍用 Dexie + IndexedDB；Capacitor native 用 SQLite + `CapacitorFilesystemBlobStore`；跨平台靠 `.collectbox`，禁止 sql.js／SQLite WASM

---

## 7. `.collectbox` 資料流

**匯出**

1. 讀取所選範圍（Phase 1 = 整庫，含軟刪若 manifest.includesDeleted）  
2. 寫 JSON 分檔（與 SCHEMA 表對應）  
3. 依 media.storageKey 從 BlobStore 抽原圖  
4. 算每個檔 SHA-256 → `integrity/checksums.json`  
5. 寫 `manifest.json`（formatVersion 1、schemaVersion 1）  
6. ZIP，副檔名 `.collectbox`

**匯入（Phase 1 = 整庫取代；必須保留）**

1. 解 ZIP、驗證 checksums  
2. `schemaVersion` 比對（較新則拒絕）  
3. 關聯檢查  
4. 警告將覆蓋本機  
5. 單一 transaction：清空業務表 → 插入列 → BlobStore 寫入  
6. 啟動時 reconcile（不寫 status=visited）

**合併匯入（Phase 3）**

規格 §11.2：以 UUID 比對；同一 UUID 以 `updatedAt` 較新者為準，但若兩邊皆有修改，需保留衝突版本並提示使用者，不得靜默覆蓋。

Phase 5 才有 Operation Log／共同祖先，故「兩邊皆有修改」在 Phase 3 操作化為：

- 識別鍵：列的 `id`（`app_settings` 為 `singleton`）
- `editedAfterCreate(row)` = `row.updatedAt > row.createdAt`
- canonical 相等 = 該列所有持久化欄位（含 `deletedAt`）深層相等

每個表、每個 UUID：

| 情況 | 決定 |
| --- | --- |
| 只在備份 | `insert` incoming |
| 只在本機 | `keep-local` |
| 兩邊都有且 canonical 相等 | `keep-local`（no-op） |
| 兩邊都有、內容不同、兩邊都 `editedAfterCreate` | `conflict`（同時保留 local 與 incoming payload，不寫入） |
| 兩邊都有、內容不同、其餘 | 取 `updatedAt` 較新者；`updatedAt` 相同則 `conflict` |

套用合併後仍須 `validateDatabaseSnapshot`，並 reconcile `isVisited`（只掃 Visit，不寫 `status="visited"`）。  
衝突未解決前不得套用該列。Media 同 ID 但 `sha256` 不同視為內容不同，走同一規則，禁止默默覆蓋 blob。

`importCollectboxReplace` 與合併匯入並存；UI 必須讓使用者明確選「整份還原」或「合併」。

Domain 層（`packages/core`）只輸出決定與衝突列表，不碰 Dexie／ZIP／UI。

---

## 8. UI 資訊架構（Phase 1）

| 畫面 | 內容 |
| --- | --- |
| 清單 Home | Collection 卡、完成率、新增、匯入範本、匯出備份 |
| 項目列表 | 篩選 status／isVisited、搜尋 |
| 項目詳情 | status 操作、標記已造訪、照片、備註 |
| 設定 | 語言（架構）、預設半徑顯示、備份匯入、關於／授權 |

地圖分頁 Phase 2 再做；可先隱藏。

---

## 9. 技術選型（Phase 1 凍結）

| 項目 | 選擇 |
| --- | --- |
| apps/web | Next.js App Router **靜態匯出** + React + TS |
| 樣式 | Tailwind CSS |
| 狀態 | Zustand（僅 UI，資料以 Repository 為準） |
| 驗證 | Zod（與 Domain 共用） |
| 測試 | Vitest；E2E Playwright（本機檔案匯出／匯入） |
| UUID | 選一個穩定的 UUIDv7 實作，包在 `core/id.ts` |
| ZIP | 瀏覽器端 JSZip 或同等 |

Capacitor 專案可建立但 Phase 1 不要求上架。

---

## 10. 範本匯入

`data/catalogs/<templateId>/<templateVersion>/` 放 JSON（含 source／license）。  
Use case：建立 Collection 複本 + N 筆 Entry + 可選 Place。  
`templateEntryId` 從檔案帶入，不可每次隨機。  
開發期可用 SpotTheBall `stadiums.js` 轉一包「職棒球場」樣本；授權未核可前僅本地開發。

---

## 11. 給 Antigravity 的實作順序

Phase 1／2 已在 `main`。Phase 3 從這裡接：

1. `packages/core` 合併決定純函式與測試（紅／綠）  
2. `packages/backup` `importCollectboxMerge`（先有衝突則拒絕套用；Replace 路徑不回歸）  
3. 設定頁：合併匯入 vs 整份還原；列出衝突、讓使用者逐筆選 local／incoming  
4. Schema migration runner（v1 no-op）；未新表前不 bump `schemaVersion`  
5. `packages/media` 縮圖（相對鍵、可重建、不 bump schema）— 已完成  
6. `.collectbox` 可選匯出／匯入 `media/thumbnails/` — 已完成  
7. 備份提醒：`shouldRemindBackup`（有 Entry／照片且 `lastBackupAt` 空或超過 7 天）；首頁／設定橫幅 — 已完成  
8. 列表／卡片改用 `getThumbnailBlob`（詳情與匯出仍用原圖）— 已完成  
9. PWA + Capacitor 殼（WebView 仍 Dexie）+ `.collectbox` 跨平台互還原測試 — 已完成  
10. 原生 SQLite Adapter（Node `better-sqlite3` 測契約；Web／Capacitor 暫仍 Dexie）— 已完成  
11. Capacitor native 接到 SQLite（Web 仍 Dexie；`SqliteConnection` + `@capacitor-community/sqlite` + Filesystem BlobStore；既有 Dexie 以 `.collectbox` 安全遷移）— 已完成  
12. 上架準備（dynamic import、allowBackup=false、隱私字串、App 圖示、release 文件）；真正提交商店與真機 E2E 留給使用者 — 已完成  

每一層完成後交 Cursor 對規格做 review，通過再進下一層。
