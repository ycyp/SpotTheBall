import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.collectionmania.collectbox",
  appName: "收集狂 Collection Mania",
  webDir: "../web/out",
  server: {
    androidScheme: "https"
  }
};

export default config;
