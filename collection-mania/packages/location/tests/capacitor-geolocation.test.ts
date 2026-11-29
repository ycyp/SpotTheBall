import { describe, expect, it, vi } from "vitest";
import {
  CapacitorGeolocationProvider,
  LocationError,
  type CapacitorGeolocationPluginLike
} from "../src/index.js";

describe("CapacitorGeolocationProvider (mocked plugin, no real device GPS)", () => {
  it("resolves valid coordinates and accuracy from mocked Capacitor Geolocation plugin", async () => {
    const plugin: CapacitorGeolocationPluginLike = {
      checkPermissions: vi.fn(async () => ({ location: "granted" })),
      getCurrentPosition: vi.fn(async () => ({
        coords: {
          latitude: 35.7056,
          longitude: 139.7519,
          accuracy: 12.5
        },
        timestamp: 1732840000000
      }))
    };

    const provider = new CapacitorGeolocationProvider({ plugin });
    const pos = await provider.getCurrentPosition({ timeoutMs: 8000 });

    expect(pos).toEqual({
      latitude: 35.7056,
      longitude: 139.7519,
      accuracy: 12.5,
      timestamp: 1732840000000
    });
    expect(plugin.getCurrentPosition).toHaveBeenCalledWith({
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 0
    });
  });

  it("requests permission when initially prompt and throws PERMISSION_DENIED if denied", async () => {
    const requestPermissions = vi.fn(async () => ({ location: "denied" }));
    const getCurrentPosition = vi.fn();
    const plugin: CapacitorGeolocationPluginLike = {
      checkPermissions: vi.fn(async () => ({ location: "prompt" })),
      requestPermissions,
      getCurrentPosition
    };

    const provider = new CapacitorGeolocationProvider({ plugin });
    await expect(provider.getCurrentPosition()).rejects.toMatchObject({
      name: "LocationError",
      code: "PERMISSION_DENIED"
    });
    expect(requestPermissions).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("maps timeout and unavailable plugin errors to LocationError with manual fallback guidance", async () => {
    const timeoutPlugin: CapacitorGeolocationPluginLike = {
      checkPermissions: vi.fn(async () => ({ location: "granted" })),
      getCurrentPosition: vi.fn(async () => {
        throw new Error("Location request timed out");
      })
    };
    const timeoutProvider = new CapacitorGeolocationProvider({
      plugin: timeoutPlugin
    });

    try {
      await timeoutProvider.getCurrentPosition();
      expect.unreachable("Expected TIMEOUT LocationError");
    } catch (error) {
      expect(error).toBeInstanceOf(LocationError);
      expect((error as LocationError).code).toBe("TIMEOUT");
      expect((error as LocationError).message).toContain("手動");
    }

    const unavailablePlugin: CapacitorGeolocationPluginLike = {
      getCurrentPosition: vi.fn(async () => {
        throw new Error("GPS signal lost");
      })
    };
    const unavailableProvider = new CapacitorGeolocationProvider({
      plugin: unavailablePlugin
    });

    await expect(
      unavailableProvider.getCurrentPosition()
    ).rejects.toMatchObject({
      name: "LocationError",
      code: "POSITION_UNAVAILABLE"
    });
  });

  it("rejects invalid coordinates and missing plugin cleanly", async () => {
    const badPlugin: CapacitorGeolocationPluginLike = {
      getCurrentPosition: vi.fn(async () => ({
        coords: { latitude: 120, longitude: 139, accuracy: 10 }
      }))
    };
    const badProvider = new CapacitorGeolocationProvider({ plugin: badPlugin });
    await expect(badProvider.getCurrentPosition()).rejects.toMatchObject({
      name: "LocationError",
      code: "INVALID_COORDINATES"
    });

    const unsupportedProvider = new CapacitorGeolocationProvider({
      plugin: null
    });
    await expect(
      unsupportedProvider.getCurrentPosition()
    ).rejects.toMatchObject({
      name: "LocationError",
      code: "UNSUPPORTED"
    });
  });
});
