# 收集狂 Collection Mania｜產品規格 v1.2

> 文件用途：產品需求與技術規劃基準，作為 `DATABASE_SCHEMA.md`、`ARCHITECTURE.md` 與正式開發的上級來源  
> 產品名稱：收集狂 Collection Mania  
> 英文標語：Collect the World. Remember Every Journey.  
> 文件版本：v1.2  
> 狀態：已定稿（相對 v1.1 待決策事項已拍板）；實作細節仍可依裝置測試微調  
> 前一版：產品規格草案 v1.1  
> 用語：繁體中文（台灣）

---

## 0. 修訂摘要

### 0.1 v1.1 修訂摘要（沿用）

本產品自 v1.0 起的修訂，v1.1 重點如下：

| # | 修訂項目 | 位置 |
| --- | --- | --- |
| 1 | 明確定義「狀態」與「到訪紀錄」的一致性規則，以及完成率計算公式 | 4 |
| 2 | 所有核心實體統一加入 `id`(UUID)、`createdAt`、`updatedAt`、`deletedAt`，為同步與備份合併預留 | 6.2 |
| 3 | 補齊 `Media`、`Category`、`Tag`、`EntryMedia` 型別 | 6.2 |
| 4 | `CollectionEntry` 新增範本對應欄位 `templateEntryId`、`templateVersion` | 6.2、7 |
| 5 | 打卡半徑可依目標自訂 | 6.2、8.2 |
| 6 | 補充 Next.js + Capacitor 須採靜態輸出的限制 | 10.2 |
| 7 | 備份 `manifest.json` 加入 `schemaVersion` 與欄位定義 | 11.1 |
| 8 | 基礎 `.collectbox` 匯出／匯入提前至 Phase 1，Phase 3 負責完整化與跨平台驗證 | 13 |
| 9 | 新增資料刪除與復原規則 | 6.3 |
| 10 | 驗收標準補充狀態一致性、完成率與備份版本相容 | 15 |
| 11 | 新增「待決策事項」清單 | 17 |

### 0.2 v1.2 修訂摘要（本版）

v1.1 的產品方向與章節架構維持不變。本版將第 17 節待決策事項正式拍板，並修正資料一致性、跨平台儲存與未來擴充缺口。

| # | 修訂項目 | 位置 |
| --- | --- | --- |
| 1 | Web：IndexedDB + Dexie；iOS／Android：SQLite；以 Storage Adapter 隔離。不強求全平台同一引擎 | 10.3、17 |
| 2 | 核心實體 ID 正式採用客戶端產生的 **UUIDv7** | 6.2、17 |
| 3 | `visited` 改為由有效 Visit **衍生**，不再作為 CollectionEntry 可手動持久化、又同時被 Visit 改寫的狀態 | 4、6.2、15 |
| 4 | 手動標記已造訪必須建立 `checkinMethod=manual` 的 Visit | 4.2、5.3 |
| 5 | 打卡半徑改存於 CollectionEntry；Place 只存地點。全域預設 200 公尺、精度 50 公尺 | 6.2、8.2 |
| 6 | Media 改以 `storageKey` 識別，不再把裝置絕對路徑寫進資料庫 | 6.2、10.4、11 |
| 7 | 範本預留 `templateId`、`templateVersion`、`templateEntryId` 與授權欄位；使用者修改不被整筆覆蓋 | 6.2、7、14 |
| 8 | 翻譯改獨立資料結構；UI 預留繁中、日文、英文 | 6.2、6.4 |
| 9 | Phase 1 只做照片；`Media.kind` 仍預留 `video`、`other` | 5、10.4、13 |
| 10 | 分享後端延至 Phase 4；Phase 1～3 純 Local-First；分享服務與核心庫分離 | 9、13 |
| 11 | 軟刪除以 `deletedAt` 為準；30 天僅為無同步時的本機回收；未來同步須保留 tombstone | 6.3、11.3 |
| 12 | Phase 1 備份驗收強化：manifest、schemaVersion、SHA-256、關聯完整性、照片一併還原 | 11、13、15 |
| 13 | 第 17 節改為「尚未解決事項」，已拍板項目自待決策移除 | 17 |
| 14 | Phase 1 core review：關聯表與 AppSettings 對齊 SCHEMA（BaseEntity、singleton） | 6.2 |

---

## 1. 產品定位

「讓使用者建立自己的全球收藏清單，透過實際造訪、GPS 打卡、照片及個人紀錄，逐步完成一份屬於自己的人生收藏圖鑑。」

Collection Mania 不限收藏類型，也不限定地理位置。使用者可以收藏造訪過的球場、古城、庭園、車站、博物館，也可以管理模型、公仔、球鞋、書籍等實體收藏。

### 1.1 核心原則

- **Local-First**：本機優先，不要求登入，也不強制使用雲端。Phase 1～3 在完全離線、無帳號、無雲端的情況下必須能正常使用核心功能。
- **跨平台**：支援網頁、iPhone、Android。
- **資料自主**：照片與個人資料以使用者裝置儲存為優先。
- **可攜性**：提供完整備份、還原與跨裝置移轉。
- **隱私預設**：收藏資料預設私人，分享由使用者主動選擇。
- **收藏不限類型**：支援官方範本清單與完全自訂收藏。
- **到訪是事實，收藏是意圖**：Visit 記錄「去過」；CollectionEntry 記錄「計畫／已入手／排除」。兩者不可混成同一個可矛盾的開關。

與現有 **SpotTheBall**（球場打卡護照原型）的關係：SpotTheBall 驗證了「清單 → 場館／項目 → 打卡與照片」的使用方式。收集狂沿用此心智模型，但收藏對象不限球場。SpotTheBall 的場館資料未來可轉成官方範本，不取代本規格的通用模型。

---

## 2. 目標平台與使用方式

| 項目 | 規劃 |
| --- | --- |
| Web | 瀏覽器網頁版（IndexedDB + Dexie） |
| iOS | iPhone App（SQLite，建議 Capacitor 包裝） |
| Android | Android App（SQLite，建議 Capacitor 包裝） |
| 登入 | 不要求登入即可使用核心功能 |
| 儲存 | 本機優先；平台引擎可不同，Domain／Repository 共用 |
| 雲端 | Phase 1～3 不建雲端；Phase 4 起才有選擇性公開分享；Phase 5 才評估同步 |
| 打卡 | GPS 打卡＋手動打卡（皆寫入 Visit） |
| 分享 | 私人預設，可選擇分享；後端獨立於核心庫 |
| 備份 | 使用者可自行匯出、匯入 `.collectbox`；Phase 1 即支援完整還原 |

---

## 3. 收藏模式

### 3.1 清單型收藏（Curated Collection）

使用官方或匯入的目錄建立收藏清單，例如：

- 日本百名城
- 續日本百名城
- 日本職棒球場
- 日本三名園
- 世界遺產
- 鐵道車站
- 博物館與美術館

官方範本提供初始目標資料，使用者加入後會建立自己的獨立清單。正式公開前必須逐筆確認資料來源及授權。

### 3.2 自由型收藏（Custom / Inventory Collection）

由使用者自行建立收藏項目，例如：

- 曾經去過的車站
- 看過比賽的棒球場
- 模型、公仔
- 球鞋、書籍
- 任何有紀念價值的物品或經驗

自由型收藏不一定需要地理位置。

---

## 4. 收藏項目狀態與完成率

### 4.1 狀態定義

底層必須把「持久化狀態」與「衍生的到訪事實」分開。狀態名稱可依收藏類型調整畫面文字，資料模型保持一致。

**A. CollectionEntry 可儲存的狀態**

| 狀態 | Key | 說明 | 性質 |
| --- | --- | --- | --- |
| 尚未完成 | `not_visited` | 尚未造訪或尚未取得 | 預設，可儲存 |
| 計畫中 | `planned` | 已列入未來計畫 | 手動，可儲存 |
| 已收藏 | `collected` | 已取得或納入收藏 | 手動，可儲存 |
| 排除 | `excluded` | 不列入完成率計算 | 手動，可儲存 |

**B. 衍生狀態（不寫入 CollectionEntry.status）**

| 狀態 | Key | 說明 | 性質 |
| --- | --- | --- | --- |
| 已造訪 | `visited` | 曾經造訪 | 由有效 Visit 衍生，**不可**另存一份會與 Visit 打架的欄位 |

```
isVisited(entry) =
  存在 Visit
    其 entryId = entry.id
    且 deletedAt 為空
```

核心原則：

> 到訪事實由 Visit 記錄；收藏意圖與物品取得狀態由 CollectionEntry 記錄。

`collected` 與 `excluded` 屬於獨立的收藏意圖或取得狀態，**不應被 Visit 自動覆蓋**。

### 4.2 狀態與到訪紀錄的一致性規則（v1.2 修訂）

禁止讓 `visited` 同時當手動狀態又當到訪紀錄衍生狀態。UI 與 Repository 必須遵守下列規則，建議在同一筆交易內完成：

1. 使用者 GPS 打卡成功，建立 Visit（`checkinMethod=gps`）。**不修改** `CollectionEntry.status`。
2. 使用者手動標記已造訪，**必須**建立 `checkinMethod=manual` 的 Visit。不得只把某個 `visited` 旗標設為 true。
3. 有效 Visit 存在時，該 Entry 的畫面顯示為已造訪（可加「N 次」）。`status` 仍可以是 `not_visited`、`planned`、`collected` 或 `excluded`。
4. 刪除（含軟刪除）最後一筆有效 Visit 後，`isVisited` 變為 false，Entry **回復為原本儲存的 `status`**（`not_visited`／`planned`／`collected`／`excluded`）。不需要再發明 `previousStatus` 來記住「被自動改成 visited 之前」的值，因為 `status` 本來就不該被改成 `visited`。
5. 使用者可手動將 `status` 設為 `planned`、`collected`、`excluded`、`not_visited`。畫面沒有「只改 status、不建 Visit 的已造訪」。若產品文案仍出現「標記已造訪」，一律走規則 2。
6. `collected` 或 `excluded` 時新增 Visit：**不改變**這兩個 status。
7. 從備份還原或合併後，必須執行一致性檢查（reconcile）：掃 Visit 重算 `isVisited`；禁止寫回一個持久化的 `visited` status。

**畫面同時成立時（v1.2 必測）：**

| 條件 | 畫面 |
| --- | --- |
| 僅 `not_visited`，無 Visit | 「尚未完成」 |
| `planned`，無 Visit | 「計畫中」 |
| 有 Visit，status 為 `not_visited` 或 `planned` | 「已造訪」；多次則顯示次數 |
| `collected`，無 Visit | 「已收藏」（可同時標示尚未造訪） |
| `collected` **且** 有 Visit | **同時**顯示「已收藏」與「已造訪（N 次）」，不以其中一個覆蓋另一個 |
| `excluded` | 「已排除」；完成率不計。若曾有 Visit，歷史仍可查閱 |

狀態轉換（示意）：

```
status（持久化）:  not_visited | planned | collected | excluded
                         ▲
                         │ 使用者手動切換，Visit 不自動改寫
                         │
Visit:  GPS 或手動打卡 ──► 新增 Visit ──► isVisited = true
        刪除最後有效 Visit ──► isVisited = false，status 不變
```

### 4.3 完成率定義

```
完成率 = 計入完成的項目數 ÷ （總項目數 − excluded 項目數）
```

- 「計入完成」由該清單的 `completionStatuses` 決定。可含衍生鍵 `visited` 與持久化鍵 `collected`（及未來擴充）。
- 預設 `completionStatuses`：`["visited", "collected"]`（地點型清單可改為僅 `visited`；物品庫存型可改為僅 `collected`）。
- 判定時：`visited` 以 `isVisited` 為準，**不是**讀 `status === "visited"`。
- 同一 Entry 同時符合 `visited` 與 `collected` 時，**分子只加 1**。
- 同一目標有多筆到訪紀錄時，完成數仍只計一次。
- 已軟刪除的項目不計入分子與分母。
- `excluded` 不計入分母（亦不分到分子）。

---

## 5. 核心功能模組

v1.1 已定義的模組全部保留。時程見第 13 節：地圖／GPS 在 Phase 2，成就與分享在 Phase 4，但產品範圍不刪除。

### 5.1 收藏清單

- 建立、編輯、刪除收藏清單。
- 從官方範本建立清單。
- 匯入或匯出清單。
- 設定封面、描述、分類、標籤。
- 顯示完成數、總數與完成率。
- 支援排序、搜尋與篩選。
- 可設定 `completionStatuses`。

### 5.2 全球收藏地圖（Phase 2）

- 顯示所有具有地理位置的收藏目標。
- 依收藏清單、狀態、分類篩選。
- 點選地圖標記可查看收藏項目。
- 不具地理位置的收藏品不強制顯示於地圖。

地圖至少規劃三種檢視：

1. 全球收藏地圖
2. 單一收藏清單地圖
3. 旅行足跡地圖

### 5.3 到訪打卡

- GPS 打卡（Phase 2）。
- 手動打卡／補登（Phase 1 資料模型與手動 Visit 即需存在，否則狀態規則無法成立）。
- 同一目標可有多筆到訪紀錄。
- 記錄到訪時間、時區、方式、位置、定位精度、與目標距離、心得與評分。
- 可附加多張照片。
- 手動標記已造訪 = 建立 Visit，不是改 status。

### 5.4 收藏圖鑑

- 以圖鑑方式瀏覽收藏成果。
- 顯示封面、照片、描述、到訪紀錄。
- 支援依日期、地區、類型與狀態瀏覽。

### 5.5 成就系統（Phase 4）

- 完成特定清單。
- 累積造訪數量（以 Visit／Entry 規則計算，不回寫污染 status）。
- 探索不同國家或地區。
- 依收藏類型設計可擴充成就。

### 5.6 旅行時間軸（Phase 2）

- 依時間排序到訪紀錄。
- 顯示日期、地點、照片與心得。
- 支援地圖與時間軸互相連動。

### 5.7 分享中心（Phase 4）

- 私人、未列出、公開三種分享層級。
- 使用者可選擇分享哪些清單、目標、照片與心得。
- 分享連結可撤銷。
- 分享資料與私人本機資料分離。
- **不在 Phase 1～3 建立分享後端。** 只將使用者明確選擇公開的資料做成分享快照。

---

## 6. 核心資料模型

資料關係主軸：

**收藏清單 → 收藏目標 → 地點 → 到訪紀錄 → 照片**

收藏目標與到訪紀錄必須分開。同一座松江城可以多次造訪，但在「日本百名城」清單的完成數仍只計算一座。

收藏目標不一定有地理位置，例如公仔或書籍，因此 `placeId` 應允許為空。

### 6.1 核心資料表

| 資料表 | 用途 |
| --- | --- |
| `collections` | 收藏清單 |
| `collection_entries` | 清單內的收藏目標 |
| `places` | 地理位置資料 |
| `visits` | 到訪紀錄 |
| `media` | 照片與媒體檔案中繼資料 |
| `entry_media` | 收藏目標與媒體關聯 |
| `visit_media` | 到訪紀錄與媒體關聯 |
| `categories` | 分類 |
| `tags` | 標籤 |
| `entry_tags` | 收藏目標與標籤關聯 |
| `custom_fields` | 自訂欄位定義 |
| `field_values` | 自訂欄位值 |
| `translations` | 多語名稱與描述（v1.2 新增） |
| `achievements` | 成就紀錄 |
| `collection_shares` | 分享設定與公開快照（Phase 4 才實作寫入公開服務） |
| `sync_operations` | 同步操作紀錄（Phase 5） |

建議擴充資料表：

- `catalog_templates`：官方範本版本。
- `catalog_template_entries`：官方範本項目。
- `app_devices`：裝置識別與同步狀態。
- `backup_history`：備份紀錄。
- `app_settings`：應用程式設定（含全域打卡半徑與精度）。
- `schema_migrations`：資料庫結構版本紀錄。

### 6.2 TypeScript 型別草案（v1.2）

**通用規則：**

- 所有主鍵 `id` 一律為 **UUIDv7**，由**用戶端產生**，不使用自動遞增整數，以利離線建立與跨裝置合併。
- 所有核心實體皆具有 `createdAt`、`updatedAt`、`deletedAt?`（軟刪除；未來同步視同 tombstone 來源）。
- 時間欄位一律使用 ISO 8601 字串（UTC）；到訪紀錄另存 IANA 時區。

```ts
type UUID = string; // UUIDv7
type ISODateTime = string;

type CollectionType = "curated" | "custom" | "inventory";
type Visibility = "private" | "unlisted" | "public";

/** 僅持久化這些值。visited 不在此列舉中。 */
type EntryStatus =
  | "not_visited"
  | "planned"
  | "collected"
  | "excluded";

/** 完成率設定可引用衍生鍵 "visited"。 */
type CompletionKey = EntryStatus | "visited";

interface BaseEntity {
  id: UUID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime;
}

interface Collection extends BaseEntity {
  name: string;
  description?: string;
  collectionType: CollectionType;
  categoryId?: UUID;
  templateId?: string;
  templateVersion?: string;
  completionStatuses: CompletionKey[]; // 預設 ["visited","collected"]
  visibility: Visibility;
  coverMediaId?: UUID;
}

interface CollectionEntry extends BaseEntity {
  collectionId: UUID;
  placeId?: UUID;
  title: string;
  description?: string;
  status: EntryStatus; // 不含 visited
  attributes?: Record<string, unknown>;
  sortOrder: number;
  checkinRadiusMeters?: number; // 空值則用全域預設 200
  templateId?: string;
  templateEntryId?: string;     // 範本內永久識別碼
  templateVersion?: string;
  isUserModified?: boolean;
  userModifiedFields?: string[]; // 預留欄位層級；Phase 1 可為 []
  userModifiedAt?: ISODateTime;
}

interface Visit extends BaseEntity {
  entryId: UUID;
  visitedAt: ISODateTime;
  timezone?: string;
  checkinMethod: "gps" | "manual";
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  distanceToTarget?: number;
  notes?: string;
  rating?: number; // 1–5
}

interface Place extends BaseEntity {
  name: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  address?: string;
  timezone?: string;
  // v1.2：不再存放 checkinRadiusMeters
}

interface Media extends BaseEntity {
  kind: "photo" | "video" | "other";
  mimeType: string;
  storageKey: string;       // 應用程式內部相對鍵，非裝置絕對路徑
  sizeBytes: number;
  sha256: string;
  width?: number;
  height?: number;
  takenAt?: ISODateTime;
  exifStripped: boolean;
}

interface EntryMedia extends BaseEntity {
  entryId: UUID;
  mediaId: UUID;
  sortOrder: number;
  isCover?: boolean;
}

interface VisitMedia extends BaseEntity {
  visitId: UUID;
  mediaId: UUID;
  sortOrder: number;
}

interface Category extends BaseEntity {
  name: string;
  parentId?: UUID;
  icon?: string;
}

interface Tag extends BaseEntity {
  name: string;
  color?: string;
}

interface Translation extends BaseEntity {
  ownerType: "collection" | "entry" | "place" | "category" | "tag" | "template" | "template_entry";
  ownerId: string;
  field: "name" | "title" | "description" | "address" | "alias";
  locale: "zh-Hant" | "ja" | "en";
  text: string;
}

interface AppSettings {
  id: "singleton"; // 非 UUIDv7；全庫僅一列
  schemaVersion: number;
  defaultCheckinRadiusMeters: number; // 200
  defaultAccuracyMeters: number;      // 50
  uiLocale: "zh-Hant" | "ja" | "en";
  lastBackupAt?: ISODateTime;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}
```

自訂欄位（v1.1 已有，保留）：

- `custom_fields`：定義某清單可用的額外欄位。
- `field_values`：Entry 上的欄位值。範本更新不得覆蓋使用者已填的自訂欄位。

### 6.3 刪除與復原規則（v1.2 修訂）

- 使用者刪除項目時採**軟刪除**（設定 `deletedAt`）。
- **本機回收預設 30 天**：僅適用於「尚未啟用多裝置同步」的裝置；到期且無有效引用者可實體清除。
- **未來同步**：刪除資訊必須以 tombstone 保留（`deletedAt` + 同步操作紀錄）。有已註冊同步裝置時，不得只因滿 30 天就清除 tombstone；須確認相關裝置已收到該刪除。
- 目的：避免舊裝置把已刪資料又同步回來。
- 刪除收藏清單時，是否連帶刪除其目標、到訪紀錄與照片，需明確詢問使用者，並提供「僅移除清單、保留照片」選項。連帶刪除時，子列同樣走軟刪除，Media 仍須檢查引用。
- 刪除 CollectionEntry 時：**不得**直接刪仍被其他 Entry、Visit 或 Collection 封面引用的 Media。
- 刪除媒體檔案前，必須確認沒有其他 `deletedAt` 為空的關聯（`entry_media`、`visit_media`、`coverMediaId`）。
- 軟刪除資料仍包含於完整備份中，以利日後同步與合併；使用者可選擇「永久刪除並從備份排除」。
- 刪除最後一筆有效 Visit 後，Entry 狀態依 4.2 回復，完成率依 4.3 重算。

### 6.4 多語系（v1.2 新增）

- 第一版就預留：**繁體中文、日文、英文**。
- UI 架構須能切換 locale；Phase 1 不需要完成所有翻譯，缺字串時 fallback 繁中。
- 範本資料保留**原始語言名稱**，並以 `translations` 存其他語言。
- **不要**把所有語言硬塞在同一個欄位（例如 `name = "松江城 / Matsue Castle"` 當唯一來源），也避免把 `name_zh`、`name_ja`、`name_en` 當成唯一且無法擴充的寬表設計。

### 6.5 關聯一致性檢查清單

1. Entry.collectionId、Visit.entryId、Entry.placeId（若有）、Media 關聯皆須指向存在的列。
2. 完成率不因多次 Visit 重複計算。
3. `collected` 與 `isVisited` 可同時為真。
4. 刪除最後 Visit 後 status 正確回復。
5. 刪 Entry 不誤刪仍被引用的 Media。
6. `.collectbox` 還原後照片以 `storageKey` 對回 media/ 目錄，關聯仍成立。
7. 不同平台資料庫差異只存在 Adapter，不存在 Domain。
8. 範本新版本不覆蓋 `isUserModified === true`（或 `userModifiedFields` 已列出）的欄位。
9. 軟刪除列在有同步之前不得被當成「不存在」而從他機又插入一份未刪副本。
10. Phase 1 可完全離線運作。

---

## 7. 官方範本與使用者資料分離

官方範本與使用者收藏資料必須分離，避免範本更新破壞個人紀錄。

規則：

1. 官方範本必須版本化（`templateId` + `templateVersion`）。
2. 使用者加入範本時，建立自己的收藏清單與收藏目標資料。
3. 範本更新不得覆蓋使用者的備註、照片、到訪紀錄與自訂欄位。
4. 新增範本項目時，讓使用者選擇是否加入自己的清單。
5. 保存範本來源、授權、更新日期與版本（見 7.2）。
6. 未來可提供範本差異檢視與更新提示。
7. 使用者修改過的項目，不應被範本更新直接整筆覆蓋；未修改的欄位未來可接受範本更新。
8. Phase 1 不必做複雜的欄位級三路合併，但必須留下 `isUserModified` 與 `userModifiedFields`。

### 7.1 範本對應機制

請明確區分：

| 欄位 | 意義 |
| --- | --- |
| `templateId` | 哪一套範本 |
| `templateVersion` | 匯入或比對時的範本版本 |
| `templateEntryId` | 範本內單一項目的**永久穩定**識別碼，不因名稱或座標修正而改變 |

- 每個由範本建立的 `CollectionEntry` 必須記錄以上三者（至少 `templateEntryId` 與 `templateVersion`；`templateId` 建議同時寫在 Collection 與 Entry）。
- 範本更新時分三類處理：
  - **新增項目**：提示使用者選擇是否加入。
  - **欄位修正**（名稱、座標、地址）：若使用者未修改該欄位可建議更新；已修改則顯示差異由使用者決定。
  - **項目移除或合併**：不得自動刪除使用者項目，標示為「範本已移除」並保留所有個人紀錄。

### 7.2 授權與出處（v1.2 必填結構）

首批範本仍以日本百名城、日本職棒球場、日本三名園為目標，但**不要假設**官方名稱、描述、座標及整理後資料都能自由使用。正式公開前必須逐筆確認。

範本／範本項目預留：

- `sourceName`
- `sourceUrl`
- `license`
- `attribution`
- `retrievedAt`
- `templateId`
- `templateVersion`

座標與地址應優先採用可合法再利用的來源。App 內須能顯示 attribution。

---

## 8. GPS 打卡設計

### 8.1 基本流程

1. 使用者選擇收藏目標。
2. 選擇 GPS 打卡或手動打卡。
3. GPS 模式取得目前位置與定位精度。
4. 計算使用者與目標位置的距離。
5. 符合條件時建立 GPS 到訪紀錄；不符合時提示使用者，允許改用手動補登。
6. 使用者可補充照片、心得與評分。
7. 更新收藏進度、地圖與時間軸（畫面用 `isVisited` 與 `status`，不寫入 `status=visited`）。

### 8.2 初始參數（v1.2）

| 項目 | 值 | 存放位置 |
| --- | --- | --- |
| 全域預設打卡半徑 | 200 公尺 | `AppSettings.defaultCheckinRadiusMeters` |
| 精度要求 | 預設 50 公尺以內 | `AppSettings.defaultAccuracyMeters` |
| 地點基本資料 | 名稱、座標、地址等 | `Place` |
| 個別半徑覆寫 | 可選 | **`CollectionEntry.checkinRadiusMeters`** |

同一 Place 可被不同 CollectionEntry 共用（例如同一座球場出現在兩份清單）。半徑必須跟 Entry 走，不能只放在 Place，否則兩份清單無法各自設定打卡範圍。

```
radius = entry.checkinRadiusMeters ?? settings.defaultCheckinRadiusMeters
ok = accuracy <= settings.defaultAccuracyMeters
     && distance(device, place) <= radius
```

實際門檻仍需依球場、古城、景點等場域測試調整。

### 8.3 誠實呈現驗證能力

GPS 可能受到定位漂移、室內環境、裝置設定或偽造定位影響，因此：

- 不應宣稱 GPS 打卡絕對無法偽造。
- 清楚區分 GPS 打卡與手動申報。
- 可記錄定位精度、距離與打卡方式，作為可信度參考。
- 不應將 GPS 紀錄描述為絕對到場證明。

---

## 9. 隱私與分享

### 9.1 分享層級

| 層級 | 說明 |
| --- | --- |
| `private` | 僅自己可見，預設值 |
| `unlisted` | 持有連結者可查看 |
| `public` | 公開可瀏覽 |

### 9.2 分享控制

分享時可分別決定是否公開：

- 收藏清單
- 完成率
- 收藏目標
- 照片
- 個人心得

預設不分享精確 GPS 座標與尚未公開的計畫。

分享照片時，預設移除 EXIF 精確座標及不必要的中繼資料。

公開分享應使用獨立的公開資料投影，不可直接暴露本機資料庫。分享連結必須可以撤銷。

### 9.3 雲端同步與公開分享是兩件事

- 本機資料不應因使用者開啟分享功能而自動全部上傳。
- 私人跨裝置同步與公開分享必須分開設計。
- 使用者應能只分享指定內容，而不公開整個收藏資料庫。
- **Phase 1～3 不建立分享後端**，以免拖慢 Local-First 核心。Phase 4 才開發公開分享；服務獨立於核心收藏資料庫。

---

## 10. 技術架構建議

### 10.1 技術選型草案

| 層級 | 建議技術 |
| --- | --- |
| Web | Next.js + React + TypeScript |
| UI 樣式 | Tailwind CSS |
| Mobile | Capacitor |
| 狀態管理 | Zustand |
| 資料驗證 | Zod |
| 地圖 | MapLibre GL JS（可替換） |
| GPS | Capacitor Geolocation |
| 圖片處理 | Web Worker / Native |
| Web 儲存 | **IndexedDB + Dexie** |
| Mobile 儲存 | **SQLite** |
| 備份 | ZIP + JSON + SHA-256（`.collectbox`） |
| 單元測試 | Vitest |
| E2E 測試 | Playwright |
| 部署 | Vercel（僅 Web 靜態；分享後端 Phase 4 另開） |
| 版本管理 | GitHub |

### 10.2 架構原則

- Domain Engine 與 Repository／Storage Adapter 分離。
- 業務邏輯不直接依賴特定資料庫。
- Web 與手機盡可能共用 Domain、驗證、資料模型及核心 UI。
- Map Provider 採 Adapter 設計，未來可替換地圖服務。
- **Next.js 與 Capacitor 的限制**：Capacitor 將網頁資源打包進 App，必須使用 Next.js 靜態輸出（`output: 'export'`）。因此核心功能不得依賴 SSR、Server Actions 或 API Routes；需要伺服器的功能（分享連結、公開頁面）應獨立為可選的後端服務，不影響本機核心功能。
- Web 版與 App 版共用的程式碼以 `packages/` 為界，`apps/web` 僅負責 Web 專屬的路由與殼層。
- Domain Model、Repository API、資料驗證與商業邏輯盡可能共用；各平台實際儲存由 Adapter 處理。**不強求所有平台使用完全相同的資料庫引擎。**

### 10.3 資料庫選項（v1.2 已拍板）

| 平台 | 引擎 |
| --- | --- |
| Web | IndexedDB + Dexie |
| iOS / Android | SQLite |

**不採用** Web SQLite WASM + OPFS 作為第一階段方案。該方案雖可行，但會增加 Worker、VFS 及瀏覽器相容性複雜度；Phase 1 優先穩定性與開發效率。

跨平台契約是：同一套 Domain + 同一套 `.collectbox`，不是同一套資料庫檔案格式。

瀏覽器本機儲存仍可能受到瀏覽器政策、空間壓力或使用者清除資料影響（例如 iOS Safari 對網站資料的清除政策）；即使申請 persistent storage，也不應視為絕對保證。因此，完整備份與還原是核心功能，不是附加功能。

Web 版應在首次使用時申請 persistent storage，並在使用者累積一定資料量後主動提醒備份；iOS 使用者建議以 App 版為主要資料載體。

### 10.4 照片儲存

- Phase 1 **只實作照片**。不開發影片上傳、播放及管理。`Media.kind` 仍預留 `photo`、`video`、`other`。
- 資料庫不保存裝置絕對路徑（不再使用作為權威來源的 `originalPath`／`thumbnailPath`）。
- 使用 `storageKey` 作為應用程式內部識別媒體檔案的相對鍵。
- 實際檔案位置由各平台 Storage Adapter 管理（IndexedDB Blob、App 私有目錄等）。
- `.collectbox` 備份與還原必須依賴 `storageKey` 和媒體內容，而不是原始裝置路徑。
- 縮圖可以重建，原始檔不可只依賴縮圖。Phase 1 至少保存原圖；縮圖可同期產生，檔名／鍵值仍掛在 Adapter，不寫死系統路徑。
- 必須提供原始照片匯出與還原能力。

---

## 11. 備份與跨平台移轉

### 11.1 自訂備份格式

使用 `.collectbox` 作為跨平台匯出格式（本質為 ZIP）。Web 與原生備份格式必須相同。

```text
MyCollection.collectbox
├── manifest.json
├── collections.json
├── entries.json
├── places.json
├── visits.json
├── custom_fields.json
├── translations.json
├── media.json
├── media/
│   ├── originals/{storageKey}
│   └── thumbnails/{storageKey}    # 可選
├── templates/
└── integrity/
    └── checksums.json
```

**`manifest.json` 必要欄位：**

```json
{
  "format": "collectbox",
  "formatVersion": 1,
  "schemaVersion": 1,
  "appVersion": "0.1.0",
  "createdAt": "2026-01-01T00:00:00Z",
  "deviceId": "uuid",
  "includesOriginals": true,
  "includesThumbnails": false,
  "includesDeleted": true,
  "counts": {
    "collections": 0,
    "entries": 0,
    "places": 0,
    "visits": 0,
    "media": 0
  }
}
```

- `formatVersion`：備份容器格式版本。
- `schemaVersion`：對應資料庫結構版本；匯入時若備份版本較新，需拒絕並提示更新 App；若較舊，Phase 1 可拒絕或做有限遷移，完整遷移在 Phase 3。

### 11.2 備份要求

- 匯出完整收藏資料。
- 可選擇是否包含原始照片。
- 匯入前檢查格式與完整性。
- 以 SHA-256 檢查檔案完整性。
- Phase 1：整份還原（覆蓋前警告）。
- Phase 3：合併匯入、UUID 比對、衝突處理、Schema Migration、跨平台互還原測試。
- 提供備份日期、版本與內容摘要。
- 不得只匯出資料庫紀錄而遺漏照片原始檔。
- 匯入合併規則（Phase 3）：以 UUID 比對；同一 UUID 以 `updatedAt` 較新者為準，但若兩邊皆有修改，需保留衝突版本並提示使用者，不得靜默覆蓋。
- 還原後必須執行資料一致性檢查（Visit／Entry 衍生狀態、孤兒媒體、關聯完整性、storageKey 對應）。

Local-First 最大風險之一是資料只存在使用者裝置，因此**備份不應等到後期才加入**。

### 11.3 同步設計（Phase 5，本版只定原則）

未來同步可採：

- UUIDv7 作為跨裝置穩定識別碼。
- Operation Log 記錄資料變更。
- 裝置版本與同步游標。
- 刪除標記（tombstone）。
- 衝突版本保留。
- 端對端加密（E2EE）評估。

同步完整度可讓使用者選擇：

1. 只同步文字資料。
2. 同步文字資料與縮圖。
3. 同步文字資料與全部原始照片附件。

同步衝突不得靜默覆蓋使用者資料。有同步裝置時，tombstone 的清除不得只依本機 30 天政策。

---

## 12. 建議 GitHub 專案結構

```text
collection-mania/
├── apps/
│   ├── web/                 # Next.js 網頁版（靜態輸出）
│   └── mobile/              # Capacitor iOS / Android
├── packages/
│   ├── core/                # collections / entries / places / visits
│   ├── database/            # schema / migrations / repositories / adapters
│   ├── location/            # GPS 與距離計算
│   ├── media/               # 照片與媒體管理（storageKey）
│   ├── backup/              # collectbox 匯出與匯入
│   ├── catalog/             # 官方範本管理
│   ├── i18n/                # UI 與資料翻譯
│   ├── sync/                # 未來跨裝置同步
│   └── ui/                  # 共用 UI
├── data/
│   └── catalogs/            # 官方範本資料
├── docs/
│   ├── PRODUCT_SPEC.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE_SCHEMA.md
│   ├── GPS_CHECKIN.md
│   ├── BACKUP_FORMAT.md
│   ├── PRIVACY.md
│   └── SYNC_PROTOCOL.md
└── tests/
    ├── unit/
    ├── integration/
    └── e2e/
```

現有 SpotTheBall 單檔 `index.html` 僅作原型參考，不作為收集狂的長期程式結構。

---

## 13. 開發階段規劃

### Phase 1：核心收藏功能

- 建立收藏清單。
- 建立、編輯與刪除收藏目標（軟刪除）。
- 官方範本匯入（含授權欄位結構；內容須待授權確認才公開）。
- 收藏目標詳細資料。
- 分類、標籤與搜尋。
- 完成率計算（依 4.3；含多次 Visit 不重複計算）。
- 手動 Visit（使「已造訪」規則在無 GPS 時也能成立）。
- 本機資料庫（UUIDv7、`deletedAt`、`schema_migrations`）。
- 多照片管理（僅 photo；storageKey）。
- UI 多語架構；Phase 1 以繁中為主。
- **基礎 `.collectbox` 匯出。**
- **基礎 `.collectbox` 匯入與完整還原。**
- **manifest、schemaVersion、SHA-256 完整性檢查、基本資料關聯完整性檢查。**

### Phase 2：GPS 與地圖

- GPS 打卡。
- 手動打卡／補登（與 Phase 1 規則銜接）。
- 打卡半徑與精度。
- 多次造訪紀錄。
- Visit 與 Entry 狀態一致性。
- 全球收藏地圖、單一清單地圖。
- 旅行時間軸。

### Phase 3：備份進階功能與跨平台驗證

- 合併匯入。
- UUID 比對。
- 衝突處理。
- Schema Migration。
- 跨平台備份還原測試。
- 原始照片及縮圖管理。
- 媒體完整性檢查。
- 備份提醒機制。
- iOS、Android、PWA 跨平台實測。

### Phase 4：成就與分享

- 成就系統。
- 公開／未列出分享。
- 分享快照。
- 分享後端（獨立服務）。
- 分享內容控制與連結撤銷。

### Phase 5：同步與 AI

- 多裝置同步。
- Operation Log。
- Tombstone。
- 衝突解決。
- E2EE 評估。
- 官方範本更新流程產品化。
- AI 收藏推薦、輔助辨識及個人化。

---

## 14. 首批官方收藏範本

建議先建立：

1. 日本百名城（100 座）
2. 日本職棒球場
3. 日本三名園

後續可擴充：

- 續日本百名城
- 世界遺產
- 鐵道車站
- 博物館與美術館
- 全球運動場館
- 各國知名古城與庭園

範本資料欄位建議包含：

- `templateId`
- `templateVersion`
- 範本項目永久識別碼（`templateEntryId`）
- 正式名稱（原始語言）
- 多語名稱（走 translations，不塞同一欄）
- 別名
- 國家／地區
- GPS 座標
- 建議打卡半徑（匯入後寫入 Entry，不寫死在共用 Place 上當唯一值）
- 地址
- 官方網站
- `sourceName`、`sourceUrl`
- `license`、`attribution`
- `retrievedAt`
- 更新日期

「日本百名城」等名單可能涉及主辦單位的名稱與編號權利，範本資料來源與授權需在上線前逐一確認。

---

## 15. MVP 驗收標準

第一階段及後續核心功能至少應符合：

- 不登入也能完整使用收藏核心功能。
- 離線時仍可新增與編輯收藏資料。
- Phase 1 在完全離線、無帳號、無雲端下可完成清單、項目、手動造訪、照片與備份還原。
- 「標記已造訪」會產生 Visit；Entry **沒有**持久化的 `visited` 狀態值。
- GPS 紀錄打卡方式及定位精度（Phase 2）。
- 使用者可手動補登。
- 同一目標重複造訪，不會重複計入清單完成數。
- 刪除最後一筆到訪紀錄後，目標回到原本儲存的 status，完成率正確更新；`collected` 不被清掉。
- `collected` 與已造訪同時成立時，畫面兩者都顯示。
- 完成率依 4.3 公式計算，`excluded` 項目不計入分母。
- 刪除 Entry 不會刪掉仍被其他項目引用的照片。
- 原始照片可以獨立取回。
- 使用者可匯出全部個人資料。
- Phase 1 即可匯出與還原 `.collectbox`，含 manifest、`schemaVersion`、SHA-256；照片依 `storageKey` 還原；較新版本備份匯入舊版 App 時會明確拒絕。
- Web 與手機之間可以透過備份檔互相還原（Phase 3 完成跨平台驗證；Phase 1 至少在 Web 上閉環）。
- 收藏資料預設私人。
- 分享連結可以撤銷（Phase 4；Phase 1～3 不實作後端）。
- 同步衝突不可靜默覆蓋資料（Phase 5；Phase 1 不實作同步）。
- 官方範本更新不破壞個人到訪紀錄；使用者修改過的欄位不被整筆覆蓋。
- Web 實作使用 Dexie，不依賴 SQLite WASM 作為 Phase 1 方案。

---

## 16. 下一步建議

以本文件 v1.2 為準，進入文件化與 Phase 1，建議先建立三份 GitHub 文件：

1. `PRODUCT_SPEC.md`：即本文件（或本文件的倉庫複本）。
2. `DATABASE_SCHEMA.md`：完整 Schema（Dexie 表定義 + SQLite DDL）、索引、關聯、遷移與 tombstone。
3. `ARCHITECTURE.md`：專案架構、模組邊界、Adapter 介面、資料流與 `.collectbox` 打包流程。

接著建立可執行專案（建議 monorepo，見第 12 節），優先完成：

- Domain 狀態規則與完成率的單元測試
- Dexie Adapter（Web）
- 收藏清單管理
- 收藏目標管理
- 手動 Visit
- 照片管理（storageKey）
- 日本百名城官方範本匯入（授權未確認前可當開發用樣本，不得當成已獲授權上架）
- 基礎 `.collectbox` 匯出與匯入

現有 SpotTheBall 單頁原型可繼續當球場資料與互動參考，不要在單檔 HTML 上繼續長成收集狂。

---

## 17. 尚未解決事項

下列 **已拍板，不再列為待決策**：跨平台儲存方案、UUIDv7、visited 衍生模型、分享後端時程、多語架構、Phase 1 僅照片、打卡半徑歸屬、Media storageKey、範本三欄識別、軟刪除／tombstone 原則。

**仍待決定或待外部完成：**

1. **Phase 1 是否同時交付 iOS／Android App**，或先做 Web + Dexie，以 `.collectbox` 當跨平台契約。建議先 Web（現有原型已是 Web），原生 Adapter 跟進。
2. **Web 安裝型態**：一般網站、PWA「加入主畫面」，或一開始就走 Capacitor。不影響 Domain。
3. **照片壓縮參數**（最長邊、JPEG 品質）與預設是否剝除 EXIF。
4. **三套首批範本的實際授權審核結果**。結構已預留；未審核完成不得公開上架。
5. **主畫面完成率預設**：沿用 `["visited","collected"]`，或地點型預設只算 `visited`。規格允許清單自訂；產品預設文案需在 UI 實作時定案。
6. **SpotTheBall 品牌**：產品全面改名為收集狂，或保留為「球場」範本套件名稱。
7. **UUIDv7 函式庫選型**（須通過離線與目標瀏覽器／WebView 測試）。
8. **Category 是否跨清單共用**：v1.1 模型為可有 `parentId` 的分類；Phase 1 建議先做夠用的清單內或全域分類，不額外發明第二套分類系統。

> 本文件是產品規劃基準。Adapter 細節（Dexie 版本、SQLite 套件）應在 `ARCHITECTURE.md` 選定，並以目標裝置做持久性與備份測試。
