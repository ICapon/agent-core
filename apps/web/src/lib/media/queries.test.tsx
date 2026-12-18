import { act, renderHook, waitFor } from "@testing-library/react";
import axios from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryWrapper } from "@/test/query-wrapper";
import { ApiError } from "@/lib/http/errors";
import { mediaErrorMessage, useDeleteMedia, useMediaList, useUploadMedia, validateImageFile } from "./queries";

const api = { listMedia: vi.fn(), deleteMedia: vi.fn(), createMediaUpload: vi.fn(), completeMediaUpload: vi.fn() };
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ media: api }) }));
vi.mock("axios", async (orig) => ({ ...(await orig<typeof import("axios")>()), default: { post: vi.fn() } }));

beforeEach(() => vi.clearAllMocks());
const png = () => new File([new Uint8Array(10)], "a.png", { type: "image/png" });

describe("media queries", () => {
  it("lista con filtros y la organizacion", async () => {
    api.listMedia.mockResolvedValue({ data: { items: [], total: 0 } });
    const { result } = renderHook(() => useMediaList("org-1", { kind: "menu_item", limit: 10 }), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.listMedia).toHaveBeenCalledWith({ organizationId: "org-1", kind: "menu_item", restaurantId: undefined, limit: 10, offset: undefined });
  });

  it("no consulta sin organizacion", () => {
    renderHook(() => useMediaList(null), { wrapper: queryWrapper() });
    expect(api.listMedia).not.toHaveBeenCalled();
  });

  it("borra por id", async () => {
    api.deleteMedia.mockResolvedValue({});
    const { result } = renderHook(() => useDeleteMedia("org-1"), { wrapper: queryWrapper() });
    await act(() => result.current.mutateAsync("m-1"));
    expect(api.deleteMedia).toHaveBeenCalledWith({ organizationId: "org-1", mediaId: "m-1" });
  });

  it("sube en 3 pasos: presign, POST a S3 sin credenciales (file al final) y complete", async () => {
    api.createMediaUpload.mockResolvedValue({ data: { asset_id: "a-1", url: "https://s3.test/b", fields: { key: "k", Policy: "p" }, expires_in: 300 } });
    api.completeMediaUpload.mockResolvedValue({ data: { id: "a-1", status: "ready" } });
    vi.mocked(axios.post).mockResolvedValue({ status: 204 });
    const { result } = renderHook(() => useUploadMedia("org-1"), { wrapper: queryWrapper() });
    const asset = await act(() => result.current.mutateAsync({ file: png(), kind: "marketing_post" }));
    expect(asset).toMatchObject({ id: "a-1" });
    expect(api.createMediaUpload).toHaveBeenCalledWith({
      organizationId: "org-1",
      createMediaUploadDto: { kind: "marketing_post", content_type: "image/png", size_bytes: 10, filename: "a.png", restaurant_id: undefined, visibility: undefined },
    });
    const [url, form, cfg] = vi.mocked(axios.post).mock.calls[0] as [string, FormData, { withCredentials: boolean }];
    expect(url).toBe("https://s3.test/b");
    expect(cfg.withCredentials).toBe(false);
    expect([...form.keys()]).toEqual(["key", "Policy", "file"]);
    expect(api.completeMediaUpload).toHaveBeenCalledWith({ organizationId: "org-1", mediaId: "a-1" });
    await waitFor(() => expect(result.current.progress).toBe(100));
  });

  it("si S3 rechaza no llama a complete y devuelve un ApiError", async () => {
    api.createMediaUpload.mockResolvedValue({ data: { asset_id: "a-1", url: "https://s3.test/b", fields: {}, expires_in: 300 } });
    vi.mocked(axios.post).mockRejectedValue(new Error("403"));
    const { result } = renderHook(() => useUploadMedia("org-1"), { wrapper: queryWrapper() });
    await expect(act(() => result.current.mutateAsync({ file: png(), kind: "other" }))).rejects.toBeInstanceOf(ApiError);
    expect(api.completeMediaUpload).not.toHaveBeenCalled();
  });
});

describe("validacion y mensajes", () => {
  it("valida tipo, tamano y vacio", () => {
    expect(validateImageFile(png())).toBeNull();
    expect(validateImageFile(new File(["x"], "a.svg", { type: "image/svg+xml" }))).toMatch(/Formato/);
    expect(validateImageFile(new File([], "a.png", { type: "image/png" }))).toMatch(/vacío/);
    const big = new File([new Uint8Array(1)], "a.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    expect(validateImageFile(big)).toMatch(/supera/);
  });
  it("traduce estados HTTP", () => {
    expect(mediaErrorMessage(new ApiError(413, "x"))).toMatch(/grande/);
    expect(mediaErrorMessage(new ApiError(415, "x"))).toMatch(/Formato/);
    expect(mediaErrorMessage(new ApiError(403, "x"))).toMatch(/rol/);
    expect(mediaErrorMessage(new ApiError(503, "x"))).toMatch(/configurado/);
    expect(mediaErrorMessage(new ApiError(500, "x"))).toMatch(/Inténtalo/);
  });
});
