import { describe, expect, it, vi } from "vitest";
import {
  bytesToBase64,
  createBackupFileExportAdapter,
  type NativeBackupFileSaverInput
} from "../apps/web/src/lib/backup-export-adapter.js";

describe("BackupFileExportAdapter (Web download vs Capacitor native saver)", () => {
  const sampleBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xaa, 0xbb, 0xcc]);
  const sampleBlob = new Blob([sampleBytes], { type: "application/zip" });
  const fileName = "collection-mania-2026-11-29.collectbox";

  it("web path invokes browser download trigger and never calls native saver", async () => {
    const webDownloader = vi.fn();
    const nativeSaver = vi.fn();

    const adapter = createBackupFileExportAdapter({
      isNative: false,
      webDownloader,
      nativeSaver
    });

    await adapter.exportFile({
      blob: sampleBlob,
      bytes: sampleBytes,
      fileName
    });

    expect(webDownloader).toHaveBeenCalledTimes(1);
    expect(webDownloader).toHaveBeenCalledWith(sampleBlob, fileName);
    expect(nativeSaver).not.toHaveBeenCalled();
  });

  it("native Capacitor path invokes injected fake saver with base64 payload and never calls browser download", async () => {
    const webDownloader = vi.fn();
    const received: NativeBackupFileSaverInput[] = [];
    const nativeSaver = vi.fn(async (input: NativeBackupFileSaverInput) => {
      received.push(input);
    });

    const adapter = createBackupFileExportAdapter({
      isNative: true,
      webDownloader,
      nativeSaver
    });

    await adapter.exportFile({
      blob: sampleBlob,
      bytes: sampleBytes,
      fileName
    });

    expect(nativeSaver).toHaveBeenCalledTimes(1);
    expect(webDownloader).not.toHaveBeenCalled();
    expect(received[0]?.fileName).toBe(fileName);
    expect(received[0]?.base64Data).toBe(bytesToBase64(sampleBytes));
    expect(Array.from(Buffer.from(received[0]!.base64Data, "base64"))).toEqual(
      Array.from(sampleBytes)
    );
  });
});
