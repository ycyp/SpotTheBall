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
        ├── DexieRepository          (Web)
        └── SqliteRepository         (iOS/Android，Phase 1 可先留介面)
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

---

## 7. `.collectbox` 資料流

**匯出**

1. 讀取所選範圍（Phase 1 = 整庫，含軟刪若 manifest.includesDeleted）  
2. 寫 JSON 分檔（與 SCHEMA 表對應）  
3. 依 media.storageKey 從 BlobStore 抽原圖  
4. 算每個檔 SHA-256 → `integrity/checksums.json`  
5. 寫 `manifest.json`（formatVersion 1、schemaVersion 1）  
6. ZIP，副檔名 `.collectbox`

**匯入（Phase 1 = 整庫取代）**

1. 解 ZIP、驗證 checksums  
2. `schemaVersion` 比對（較新則拒絕）  
3. 關聯檢查  
4. 警告將覆蓋本機  
5. 單一 transaction：清空業務表 → 插入列 → BlobStore 寫入  
6. 啟動時 reconcile（不寫 status=visited）

合併匯入留給 Phase 3。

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

1. pnpm monorepo + `packages/core` 型別與測試（紅／綠）  
2. `packages/database` Dexie schema version 1  
3. `packages/media` BlobStore  
4. Use cases：CRUD、markVisitedManual、deleteVisit  
5. `packages/backup` 匯出／還原 round-trip 測試（含一張照片）  
6. `apps/web` 繁中 UI 接上 Use cases  
7. 依規格 §15 用 Playwright 或手動清單勾驗收  

完成後開 PR，交 Cursor 對規格做 review。
