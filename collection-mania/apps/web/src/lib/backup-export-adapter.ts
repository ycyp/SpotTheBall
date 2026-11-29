export interface BackupFileExportInput {
  blob: Blob;
  bytes: Uint8Array;
  fileName: string;
}

export interface BackupFileExportAdapter {
  exportFile(input: BackupFileExportInput): Promise<void>;
}

export interface NativeBackupFileSaverInput {
  fileName: string;
  base64Data: string;
  bytes: Uint8Array;
}

export type NativeBackupFileSaver = (
  input: NativeBackupFileSaverInput
) => Promise<void>;

export type WebBackupFileDownloader = (blob: Blob, fileName: string) => void;

interface CapacitorGlobalLike {
  isNativePlatform?: () => boolean;
}

/**
 * Synchronous platform check using the Capacitor WebView bridge global.
 * Avoids eagerly loading Capacitor modules in pure Web / Vitest environments.
 */
export function isCapacitorNativePlatform(): boolean {
  try {
    const cap = (globalThis as { Capacitor?: CapacitorGlobalLike }).Capacitor;
    return typeof cap?.isNativePlatform === "function"
      ? Boolean(cap.isNativePlatform())
      : false;
  } catch {
    return false;
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function defaultNativeBackupFileSaver(
  input: NativeBackupFileSaverInput
): Promise<void> {
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([
    import("@capacitor/filesystem"),
    import("@capacitor/share")
  ]);

  const safeFileName = input.fileName.replace(/[/\\:*?"<>|]/g, "_");
  const path = `backups/${safeFileName}`;

  const written = await Filesystem.writeFile({
    path,
    data: input.base64Data,
    directory: Directory.Cache,
    recursive: true
  });

  const fileUri =
    written.uri ||
    (
      await Filesystem.getUri({
        path,
        directory: Directory.Cache
      })
    ).uri;

  await Share.share({
    title: safeFileName,
    text: "收集狂 Collection Mania 備份檔（.collectbox）",
    url: fileUri,
    dialogTitle: "匯出 .collectbox 備份檔"
  });
}

/**
 * Web export adapter: uses `<a download>` via `URL.createObjectURL`.
 */
export class WebBackupFileExportAdapter implements BackupFileExportAdapter {
  private readonly downloader: WebBackupFileDownloader;

  constructor(downloader: WebBackupFileDownloader = triggerBrowserDownload) {
    this.downloader = downloader;
  }

  async exportFile(input: BackupFileExportInput): Promise<void> {
    this.downloader(input.blob, input.fileName);
  }
}

/**
 * Capacitor native export adapter: writes `.collectbox` to Cache via Filesystem
 * and invokes native Share sheet (WKWebView `<a download>` is unreliable).
 */
export class CapacitorBackupFileExportAdapter
  implements BackupFileExportAdapter
{
  private readonly saver: NativeBackupFileSaver;

  constructor(saver: NativeBackupFileSaver = defaultNativeBackupFileSaver) {
    this.saver = saver;
  }

  async exportFile(input: BackupFileExportInput): Promise<void> {
    const base64Data = bytesToBase64(input.bytes);
    await this.saver({
      fileName: input.fileName,
      base64Data,
      bytes: input.bytes
    });
  }
}

export interface CreateBackupFileExportAdapterOptions {
  /** Override platform detection (defaults to `isCapacitorNativePlatform()`). */
  isNative?: boolean;
  webDownloader?: WebBackupFileDownloader;
  nativeSaver?: NativeBackupFileSaver;
}

export function createBackupFileExportAdapter(
  options: CreateBackupFileExportAdapterOptions = {}
): BackupFileExportAdapter {
  const isNative = options.isNative ?? isCapacitorNativePlatform();
  if (isNative) {
    return new CapacitorBackupFileExportAdapter(options.nativeSaver);
  }
  return new WebBackupFileExportAdapter(options.webDownloader);
}
