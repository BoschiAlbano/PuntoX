import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { esImagenDelProveedor } from "@/lib/comunicados/imagen";
import { optimizeImageToWebp } from "@/lib/utils/imageOptimizer";
import { POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/utils/imageOptimizer", () => ({ optimizeImageToWebp: vi.fn() }));
const upload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({
    storage: {
      from: (b: string) => ({
        upload,
        getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x/${b}/${p}` } }),
      }),
    },
  }),
}));

const pedir = (archivo?: File) => {
  const body = new FormData();
  if (archivo) body.set("imagen", archivo);
  return POST(new NextRequest("http://localhost/x", { method: "POST", body }));
};
const foto = (bytes = 10, type = "image/png") => new File([new Uint8Array(bytes)], "f", { type });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
  vi.mocked(optimizeImageToWebp).mockResolvedValue({
    buffer: Buffer.from("webp"),
    contentType: "image/webp",
    extension: "webp",
  });
  upload.mockResolvedValue({ error: null });
});

it("sube el WebP a la carpeta del proveedor, con una ruta que el borrador acepta", async () => {
  const res = await pedir(foto(4 * 1024 * 1024));
  const { path, url } = await res.json();
  expect(res.status).toBe(201);
  expect(esImagenDelProveedor(path, 7n)).toBe(true);
  expect(url).toBe(`https://x/comunicados/${path}`);
  expect(upload).toHaveBeenCalledWith(path, Buffer.from("webp"), { contentType: "image/webp" });
  expect(getAuthContext).toHaveBeenCalledWith(
    expect.objectContaining({ permission: "comunicados:set", tipoComercio: "PROVEEDOR" })
  );
});

it("400 sin archivo, con otro formato, con más de 4 MB o si no es una imagen", async () => {
  expect((await pedir()).status).toBe(400);
  expect((await pedir(foto(10, "image/svg+xml"))).status).toBe(400);
  expect((await pedir(foto(4 * 1024 * 1024 + 1))).status).toBe(400);
  vi.mocked(optimizeImageToWebp).mockRejectedValue(new Error("no es imagen"));
  expect((await pedir(foto())).status).toBe(400);
  expect(upload).not.toHaveBeenCalled();
});

it("500 con un mensaje claro si falla el storage", async () => {
  const consola = vi.spyOn(console, "error").mockImplementation(() => {});
  upload.mockResolvedValue({ error: new Error("caído") });
  const res = await pedir(foto());
  expect(res.status).toBe(500);
  expect((await res.json()).error.message).toContain("No se pudo subir la imagen");
  consola.mockRestore();
});
