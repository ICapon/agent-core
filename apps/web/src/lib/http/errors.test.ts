import { AxiosError } from "axios";
import { describe, expect, it } from "vitest";
import { ApiError, toApiError } from "./errors";

describe("ApiError.body / code", () => {
  it("conserva el cuerpo estructurado del backend (quota_exceeded)", () => {
    const err = new AxiosError("x", "ERR", undefined, undefined, {
      status: 429, statusText: "", headers: {}, config: {} as never,
      data: { detail: "Límite", code: "quota_exceeded", quota: "max_uploads_per_day", limit: 200, used: 200 },
    });
    const api = toApiError(err);
    expect(api).toBeInstanceOf(ApiError);
    expect(api.status).toBe(429);
    expect(api.message).toBe("Límite");
    expect(api.code).toBe("quota_exceeded");
    expect(api.body).toMatchObject({ quota: "max_uploads_per_day", limit: 200, used: 200 });
  });

  it("sin cuerpo no hay code", () => {
    expect(new ApiError(500, "x").code).toBeUndefined();
  });
});
