# Collection Mania（收集狂）上架與原生建置指南

> 對應規格 `COLLECTION_MANIA_SPEC_v1.2.md`、`DATABASE_SCHEMA.md`、`ARCHITECTURE.md`  
> 本文件說明如何在本機組建 Android／iOS 原生安裝包，以及由開發者自行提交 Google Play／App Store 所需的前置步驟。  
> **本層只完成上架準備，不執行實際商店上傳，也不包含 Firebase／`google-services.json` 或分享後端。**

---

## 1. 專案與版本資訊

| 項目 | 設定值 | 位置 |
| --- | --- | --- |
| App 名稱 | `收集狂 Collection Mania` | `collection-mania/apps/mobile/capacitor.config.ts` |
| Application ID / Bundle ID | `app.collectionmania.collectbox` | `capacitor.config.ts`、`build.gradle`、`project.pbxproj` |
| Version Name / `MARKETING_VERSION` | `0.1.0` | `apps/mobile/android/app/build.gradle`、`apps/mobile/ios/App/App.xcodeproj/project.pbxproj` |
| Version Code / `CURRENT_PROJECT_VERSION` | `1` | 同上 |
| 資料庫 `schemaVersion` | `1` | `@collection-mania/core`（維持 `1`，未 bump） |

---

## 2. 儲存引擎與 Local-First 備份架構

- **Web／PWA**：維持 `Dexie + IndexedDB`（`apps/web` 靜態匯出 `output: 'export'`），first-load bundle 不含 `CapacitorSQLiteWeb`／`initWebStore`、`better-sqlite3` 或 `node:fs`。
- **iOS／Android（Capacitor Native）**：
  - 執行期依 `isCapacitorNativePlatform()` 動態載入 `@collection-mania/database/capacitor-sqlite`（`@capacitor-community/sqlite`）與 `@collection-mania/media/capacitor-blob-store`（`@capacitor/filesystem`）。
  - Android 已設定 `android:allowBackup="false"`，禁止 Google Auto Backup 將本機收藏資料庫上傳雲端；唯一權威備份格式為使用者主動匯出的 `.collectbox`。
  - 若原生 App 升級時舊版 WebView Dexie 已有資料，首次啟動會自動以 `.collectbox`（`exportCollectbox` → `importCollectboxReplace`）安全遷移至 SQLite；失敗時維持 Dexie 並提示錯誤，不清空使用者資料。

---

## 3. 前置建置與 Capacitor 同步（Windows / macOS 共用）

在 `collection-mania/` 目錄執行：

```bash
pnpm install
pnpm run build        # 編譯所有 packages/*
pnpm run cap:sync     # 1) next build 靜態輸出 apps/web/out  2) cap sync 同步至 android 與 ios
```

確認同步後的 4 個原生外掛皆已偵測：
- `@capacitor-community/sqlite`
- `@capacitor/filesystem`
- `@capacitor/geolocation`
- `@capacitor/share`

---

## 4. Android Debug APK 組建（Windows）

### 環境需求
- **JDK 21**（建議 Temurin / Android Studio 內建 JBR，設定 `JAVA_HOME`）
- **Android SDK**（透過 Android Studio 或 Android Command-Line Tools 安裝對應 `compileSdk` 與 Build-Tools，設定 `ANDROID_HOME` 或於 `apps/mobile/android/local.properties` 指定 `sdk.dir`）

### 組建步驟（PowerShell）

```powershell
cd D:\code\SpotTheBall\collection-mania
pnpm run build        # 編譯所有 packages/*
pnpm run cap:sync     # 1) next build 靜態輸出 apps/web/out  2) cap sync 同步至 android 與 ios
cd apps\mobile\android
.\gradlew.bat assembleDebug
```

組建成功後，Debug APK 位於：
`collection-mania/apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`

### Google Play 正式上架（由開發者自行執行）
1. 需具備您個人的 **Google Play Console 開發者帳號**。
2. 產生正式簽章用 Keystore（`.jks`／`.keystore`），**切勿將私鑰或密碼提交至 Git**。
3. 以 Android Studio（`Build > Generate Signed App Bundle / APK`）或 Gradle 設定 signingConfig 產出 `.aab`（Android App Bundle）。
4. 於 Google Play Console 填寫資料安全性表單（無帳號、無雲端收集、定位僅供本機打卡距離計算），並自行上傳至內部測試／正式軌道。

---

## 5. iOS 組建與 App Store 上架（需 macOS）

> Windows 無法執行 `xcodebuild` 或簽章 iOS App，以下步驟請於 macOS 環境執行。

### 環境需求
- **macOS** + **Xcode**（最新穩定版）
- **CocoaPods**（`brew install cocoapods`）與 **Node.js 20+ / pnpm**

### 建置步驟（macOS）

```bash
cd collection-mania
pnpm install
pnpm run build
pnpm run cap:sync
cd apps/mobile/ios/App
pod install
open App.xcworkspace
```

### App Store 正式上架（由開發者自行執行）
1. 需具備您個人的 **Apple Developer Program 帳號**。
2. 在 Xcode 的 `Signing & Capabilities` 選擇您的 Team，確認 Bundle Identifier（`app.collectionmania.collectbox`）、`MARKETING_VERSION`（`0.1.0`）與 `CURRENT_PROJECT_VERSION`（`1`）。
3. 確認 `Info.plist` 權限說明已齊備：
   - `NSLocationWhenInUseUsageDescription`（誠實 GPS 打卡，拒絕仍可手動補登）
   - `NSPhotoLibraryUsageDescription` / `NSPhotoLibraryAddUsageDescription`（本機挑選與儲存照片）
4. 選擇 `Product > Archive` 並透過 Xcode Organizer 上傳至 App Store Connect / TestFlight。

---

## 6. 上架前實機人工驗收清單

- [ ] 完全離線（飛航模式）可建立清單、項目、手動造訪、附加照片，且項目列表顯示縮圖、詳情顯示原圖。
- [ ] `collected` + 到訪紀錄同時顯示兩個徽章；刪光造訪紀錄後 `collected` 仍在。
- [ ] GPS 打卡：允許權限時記錄精度與距離；拒絕權限或超距時提示改用手動補登。
- [ ] 透過原生分享面板匯出 `.collectbox`，並與 Web 版互相還原／合併，確認 UUID、原圖 SHA-256 與縮圖完整一致。
- [ ] 設定頁顯示原生 SQLite 引擎與隱私原則說明。
