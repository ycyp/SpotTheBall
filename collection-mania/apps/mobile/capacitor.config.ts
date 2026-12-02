import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.collectionmania.collectbox",
  appName: "收集狂 Collection Mania",
  webDir: "../web/out",
  server: {
    androidScheme: "https"
  },
  plugins: {
    CapacitorSQLite: {
      iosDatabaseLocation: "Library/CapacitorDatabase",
      iosIsEncryption: false,
      iosBiometric: {
        biometricAuth: false
      },
      androidIsEncryption: false,
      androidBiometric: {
        biometricAuth: false
      }
    }
  }
};

export default config;
