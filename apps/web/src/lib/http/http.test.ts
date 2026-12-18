import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { describe, expect, it } from "vitest";
import { http } from "./client";
import { ApiError, toApiError } from "./errors";
import { shouldRetry } from "./query-client";

const failWith = (status: number | null, data?: unknown) => {
  http.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    if (status === null) throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config);
    const response = { data, status, statusText: "", headers: {}, config } as AxiosResponse;
    throw new AxiosError("fail", AxiosError.ERR_BAD_REQUEST, config, null, response);
  };
};

describe("ApiError / interceptor", () => {
  it("conserva el detail de string del backend y el status", async () => {
    failWith(409, { detail: "El correo ya está registrado" });
    const err = await http.get("http://localhost/x").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, message: "El correo ya está registrado" });
  });

  it("une los msg de un 422 de FastAPI", async () => {
    failWith(422, { detail: [{ msg: "campo requerido" }, { msg: "formato invalido" }] });
    const err = await http.get("http://localhost/x").catch((e) => e);
    expect(err.message).toBe("campo requerido. formato invalido");
  });

  it("sin detail usa Error <status>; sin respuesta es status 0", async () => {
    failWith(500, "<html>");
    expect(await http.get("http://localhost/x").catch((e) => e)).toMatchObject({ status: 500, message: "Error 500" });
    failWith(null);
    expect(await http.get("http://localhost/x").catch((e) => e)).toMatchObject({ status: 0, message: "No se pudo conectar con el servidor" });
  });

  it("toApiError envuelve errores genericos", () => {
    expect(toApiError(new Error("x"))).toMatchObject({ status: 0, message: "x" });
  });
});

describe("shouldRetry", () => {
  it("no reintenta 4xx; reintenta una vez red/5xx", () => {
    for (const s of [401, 403, 404, 422]) expect(shouldRetry(0, new ApiError(s, "x"))).toBe(false);
    expect(shouldRetry(0, new ApiError(500, "x"))).toBe(true);
    expect(shouldRetry(1, new ApiError(500, "x"))).toBe(false);
    expect(shouldRetry(0, new ApiError(0, "x"))).toBe(true);
  });
});
