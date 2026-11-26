import { catalogFileSchema, type CatalogFile } from "../schema.js";

/**
 * Dev-only baseball stadiums sample extracted from SpotTheBall `stadiums.js`.
 * License is NOT cleared for public release (`isLicenseCleared: false`).
 * Mirrors `data/catalogs/baseball-stadiums-dev/0.1.0/catalog.json` so static exports
 * can bundle it completely offline without runtime fetches.
 */
export const BASEBALL_STADIUMS_DEV_SAMPLE: CatalogFile =
  catalogFileSchema.parse({
    templateId: "baseball-stadiums-dev",
    templateVersion: "0.1.0",
    title: "台日職棒球場（開發用樣本）",
    description:
      "從 SpotTheBall 原型擷取之 NPB／CPBL 開發用樣本（授權未核可，僅供本地開發與驗收）。",
    isLicenseCleared: false,
    sourceName: "SpotTheBall Prototype (stadiums.js - Dev Sample Only)",
    license: "UNVERIFIED-DEV-ONLY",
    attribution:
      "開發用樣本資料，來源為倉庫內 SpotTheBall 原型 stadiums.js；授權與名稱權利尚未審核完成，不得作為正式上架公開資料。",
    retrievedAt: "2026-11-27T00:00:00.000Z",
    entries: [
      {
        templateEntryId: "cpbl-taipei-dome",
        title: "臺北大巨蛋",
        description: "CPBL・臺北・各隊主場賽事",
        countryCode: "TW",
        latitude: 25.0428,
        longitude: 121.5619,
        suggestedCheckinRadiusMeters: 300,
        translations: [
          { field: "title", locale: "en", text: "Taipei Dome" },
          { field: "title", locale: "ja", text: "台北ドーム" }
        ]
      },
      {
        templateEntryId: "cpbl-tianmu",
        title: "天母棒球場",
        description: "CPBL・臺北・味全龍",
        countryCode: "TW",
        latitude: 25.1144,
        longitude: 121.5336,
        suggestedCheckinRadiusMeters: 250
      },
      {
        templateEntryId: "cpbl-xinzhuang",
        title: "新莊棒球場",
        description: "CPBL・新北・富邦悍將",
        countryCode: "TW",
        latitude: 25.0411,
        longitude: 121.4478,
        suggestedCheckinRadiusMeters: 250
      },
      {
        templateEntryId: "cpbl-taoyuan",
        title: "樂天桃園棒球場",
        description: "CPBL・桃園・樂天桃猿",
        countryCode: "TW",
        latitude: 24.994,
        longitude: 121.2014,
        suggestedCheckinRadiusMeters: 250
      },
      {
        templateEntryId: "cpbl-intercontinental",
        title: "臺中洲際棒球場",
        description: "CPBL・臺中・中信兄弟",
        countryCode: "TW",
        latitude: 24.1997,
        longitude: 120.6849,
        suggestedCheckinRadiusMeters: 250
      },
      {
        templateEntryId: "cpbl-chengcing",
        title: "澄清湖棒球場",
        description: "CPBL・高雄・台鋼雄鷹",
        countryCode: "TW",
        latitude: 22.6539,
        longitude: 120.3586,
        suggestedCheckinRadiusMeters: 250
      },
      {
        templateEntryId: "npb-tokyo-dome",
        title: "東京巨蛋",
        description: "NPB・東京・讀賣巨人",
        countryCode: "JP",
        latitude: 35.7056,
        longitude: 139.7519,
        suggestedCheckinRadiusMeters: 300,
        translations: [
          { field: "title", locale: "ja", text: "東京ドーム" },
          { field: "title", locale: "en", text: "Tokyo Dome" }
        ]
      },
      {
        templateEntryId: "npb-jingu",
        title: "明治神宮球場",
        description: "NPB・東京・東京養樂多燕子",
        countryCode: "JP",
        latitude: 35.6745,
        longitude: 139.7172,
        suggestedCheckinRadiusMeters: 250,
        translations: [
          { field: "title", locale: "ja", text: "明治神宮野球場" },
          { field: "title", locale: "en", text: "Meiji Jingu Stadium" }
        ]
      },
      {
        templateEntryId: "npb-yokohama",
        title: "橫濱球場",
        description: "NPB・橫濱・橫濱 DeNA 灣星",
        countryCode: "JP",
        latitude: 35.4433,
        longitude: 139.6401,
        suggestedCheckinRadiusMeters: 250
      },
      {
        templateEntryId: "npb-nagoya-dome",
        title: "Vantelin 巨蛋名古屋",
        description: "NPB・名古屋・中日龍",
        countryCode: "JP",
        latitude: 35.1861,
        longitude: 136.9475,
        suggestedCheckinRadiusMeters: 300
      },
      {
        templateEntryId: "npb-koshien",
        title: "阪神甲子園球場",
        description: "NPB・西宮・阪神虎",
        countryCode: "JP",
        latitude: 34.7213,
        longitude: 135.3616,
        suggestedCheckinRadiusMeters: 300,
        translations: [
          { field: "title", locale: "ja", text: "阪神甲子園球場" },
          { field: "title", locale: "en", text: "Hanshin Koshien Stadium" }
        ]
      },
      {
        templateEntryId: "npb-mazda",
        title: "馬自達球場",
        description: "NPB・廣島・廣島東洋鯉魚",
        countryCode: "JP",
        latitude: 34.3916,
        longitude: 132.4844,
        suggestedCheckinRadiusMeters: 250
      },
      {
        templateEntryId: "npb-escon",
        title: "Es Con Field 北海道",
        description: "NPB・北廣島・北海道日本火腿鬥士",
        countryCode: "JP",
        latitude: 42.9894,
        longitude: 141.4506,
        suggestedCheckinRadiusMeters: 350
      },
      {
        templateEntryId: "npb-miyagi",
        title: "樂天手機公園宮城",
        description: "NPB・仙台・東北樂天金鷲",
        countryCode: "JP",
        latitude: 38.2566,
        longitude: 140.9026,
        suggestedCheckinRadiusMeters: 250
      },
      {
        templateEntryId: "npb-belluna",
        title: "Belluna Dome",
        description: "NPB・所澤・埼玉西武獅",
        countryCode: "JP",
        latitude: 35.7685,
        longitude: 139.4205,
        suggestedCheckinRadiusMeters: 300
      },
      {
        templateEntryId: "npb-zozo",
        title: "ZOZO 海洋球場",
        description: "NPB・千葉・千葉羅德海洋",
        countryCode: "JP",
        latitude: 35.6453,
        longitude: 140.0311,
        suggestedCheckinRadiusMeters: 250
      },
      {
        templateEntryId: "npb-paypay",
        title: "PayPay 巨蛋福岡",
        description: "NPB・福岡・福岡軟銀鷹",
        countryCode: "JP",
        latitude: 33.5953,
        longitude: 130.3621,
        suggestedCheckinRadiusMeters: 300
      },
      {
        templateEntryId: "npb-kyocera",
        title: "京瓷巨蛋大阪",
        description: "NPB・大阪・歐力士猛牛",
        countryCode: "JP",
        latitude: 34.6694,
        longitude: 135.4761,
        suggestedCheckinRadiusMeters: 300
      }
    ]
  });
