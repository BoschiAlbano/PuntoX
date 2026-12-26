// @vitest-environment node
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { AVISO_FOTO_NO_GUARDADA, subirFotoArticulo } from "./fotoArticulo";

const bucket = vi.hoisted(() => ({ upload: vi.fn(), getPublicUrl: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({ storage: { from: bucket.from } }),
}));

const png = async () =>
  (await sharp({ create: { width: 30, height: 20, channels: 3, background: "red" } }).png().toBuffer()).toString("base64");

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  bucket.from.mockReturnValue(bucket);
  bucket.upload.mockResolvedValue({ error: null });
  bucket.getPublicUrl.mockImplementation((n: string) => ({ data: { publicUrl: `https://x/articulos/${n}` } }));
});

describe("subirFotoArticulo", () => {
  it.each(["", "data:image/png;base64,"])("convierte a WebP y la sube a la carpeta del comercio (prefijo «%s»)", async (prefijo) => {
    const r = await subirFotoArticulo(7, prefijo + (await png()));
    const [archivo, buffer, opciones] = bucket.upload.mock.calls[0];
    expect(bucket.from).toHaveBeenCalledWith("articulos");
    expect(archivo).toMatch(/^7\/art-\d+\.webp$/);
    expect(opciones).toMatchObject({ contentType: "image/webp" });
    expect((await sharp(buffer).metadata()).format).toBe("webp");
    expect(r).toEqual({ estado: "GUARDADA", url: `https://x/articulos/${archivo}`, buffer });
  });

  it.each([undefined, null, "", "https://x/articulos/7/art-1.webp"])("sin foto nueva (%s) no sube nada", async (foto) => {
    expect(await subirFotoArticulo(7, foto)).toEqual({ estado: "SIN_CAMBIOS" });
    expect(bucket.upload).not.toHaveBeenCalled();
  });

  it("si no es una imagen o el almacenamiento falla, avisa y no lanza", async () => {
    const fallo = { estado: "FALLO", aviso: AVISO_FOTO_NO_GUARDADA };
    expect(await subirFotoArticulo(7, "bm8gZXMgdW5hIGZvdG8=")).toEqual(fallo);
    bucket.upload.mockResolvedValue({ error: { message: "bucket caído" } });
    expect(await subirFotoArticulo(7, await png())).toEqual(fallo);
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});

/**
 * Next 16 empaqueta los binarios de Linux de `sharp` solo si encuentra `sharp/lib/index.js`. Desde
 * la 0.35 se mudó a `dist/` y en Vercel fallaba toda imagen (`libvips-cpp.so: cannot open`), aunque
 * en Windows funcionara. Antes de subir la versión, probar un build en Linux (docs/guias/imagenes.md).
 */
it("la versión de sharp es una que Next sabe empaquetar para Vercel", () => {
  const entrada = createRequire(import.meta.url).resolve("sharp").replaceAll("\\", "/");
  expect(entrada).toMatch(/\/sharp\/lib\/index\.js$/);
  expect(existsSync(entrada)).toBe(true);
});
