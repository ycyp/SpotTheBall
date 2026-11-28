import { describe, expect, it, vi } from "vitest";
import {
  LocationError,
  WebGeolocationProvider,
  type GeolocationLike
} from "../src/index.js";

describe("WebGeolocationProvider (@collection-mania/location)", () => {
  it("resolves latitude, longitude, and accuracy with high-accuracy options", async () => {
    const getCurrentPosition = vi.fn<GeolocationLike["getCurrentPosition"]>(
      (success) => {
        success({
          coords: {
            latitude: 35.7056,
            longitude: 139.7519,
            accuracy: 12.5
          },
          timestamp: 1700000000000
        });
      }
    );

    const provider = new WebGeolocationProvider({
      geolocation: { getCurrentPosition }
    });

    const pos = await provider.getCurrentPosition({ timeoutMs: 5000 });
    expect(pos).toEqual({
      latitude: 35.7056,
      longitude: 139.7519,
      accuracy: 12.5,
      timestamp: 1700000000000
    });
    expect(getCurrentPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      {
        enableHighAccuracy: true,
        timeout: 5000,
        maximumAge: 0
      }
    );
  });

  it("maps GeolocationPositionError codes to explicit LocationError codes", async () => {
    const cases: Array<[number, LocationError["code"]]> = [
      [1, "PERMISSION_DENIED"],
      [2, "POSITION_UNAVAILABLE"],
      [3, "TIMEOUT"]
    ];

    for (const [code, expectedCode] of cases) {
      const provider = new WebGeolocationProvider({
        geolocation: {
          getCurrentPosition(_success, error) {
            error?.({ code, message: `err-${code}` });
          }
        }
      });

      await expect(provider.getCurrentPosition()).rejects.toMatchObject({
        name: "LocationError",
        code: expectedCode
      });
    }
  });

  it("rejects with UNSUPPORTED when geolocation API is unavailable", async () => {
    const provider = new WebGeolocationProvider({ geolocation: null });
    await expect(provider.getCurrentPosition()).rejects.toMatchObject({
      name: "LocationError",
      code: "UNSUPPORTED"
    });
  });

  it("rejects invalid coordinates or negative accuracy", async () => {
    const provider = new WebGeolocationProvider({
      geolocation: {
        getCurrentPosition(success) {
          success({
            coords: { latitude: 999, longitude: 139.7, accuracy: 10 }
          });
        }
      }
    });

    await expect(provider.getCurrentPosition()).rejects.toMatchObject({
      name: "LocationError",
      code: "INVALID_COORDINATES"
    });
  });
});
