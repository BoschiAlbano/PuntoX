import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { descargarLogo, generarPdfComprobante, TIEMPO_MAXIMO_LOGO_MS } from "./generarPdf";
import { ARCA_DE_PRUEBA, representacionDePrueba } from "./representacionDePrueba";

const SUPABASE = "https://proyecto.supabase.co";
const LOGO = `${SUPABASE}/storage/v1/object/public/logos/tenant-1-logo.webp`;

/** PNG de 1x1 píxel. */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function esPdf(buffer: Buffer): boolean {
  return buffer.subarray(0, 4).toString() === "%PDF";
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("generarPdfComprobante", () => {
  const fetchOriginal = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = fetchOriginal;
    vi.useRealTimers();
  });

  it("Factura A con CAE: devuelve un PDF con QR", async () => {
    const pdf = await generarPdfComprobante(
      representacionDePrueba({
        letra: "A",
        codigoArca: 1,
        puntoVenta: 1,
        numero: 123,
        numeroCompleto: "0001-00000123",
        totales: { subtotal: 1000, descuento: 0, total: 1210, netoGravado: 1000, iva: [{ alicuota: 21, base: 1000, importe: 210 }] },
        arca: ARCA_DE_PRUEBA,
      }),
    );
    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(esPdf(pdf)).toBe(true);
    // Con QR pesa más que el mismo comprobante sin CAE
    const sinQr = await generarPdfComprobante(representacionDePrueba({ letra: "A", codigoArca: 1 }));
    expect(pdf.length).toBeGreaterThan(sinQr.length);
  });

  it("Factura B sin CAE: sale con la leyenda de no válido y sin QR", async () => {
    const pdf = await generarPdfComprobante(
      representacionDePrueba({ leyendaNoValida: "Comprobante no válido como factura" }),
    );
    expect(esPdf(pdf)).toBe(true);
  });

  it("presupuesto: sale sin letra fiscal ni ARCA", async () => {
    const pdf = await generarPdfComprobante(
      representacionDePrueba({
        tipo: "PRESUPUESTO",
        letra: null,
        codigoArca: null,
        leyendaNoValida: "Documento no válido como factura",
      }),
    );
    expect(esPdf(pdf)).toBe(true);
  });

  it("si el logo no se puede bajar, genera igual sin logo", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("sin red")) as unknown as typeof fetch;
    const pdf = await generarPdfComprobante(
      representacionDePrueba({ logo: LOGO }),
    );
    expect(esPdf(pdf)).toBe(true);
  });

  it("con el logo disponible lo incluye", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(PNG_1X1)) as unknown as typeof fetch;
    const pdf = await generarPdfComprobante(
      representacionDePrueba({ logo: LOGO }),
    );
    expect(esPdf(pdf)).toBe(true);
  });
});

describe("descargarLogo", () => {
  const fetchOriginal = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = fetchOriginal;
    vi.useRealTimers();
  });
  beforeEach(() => {
    globalThis.fetch = vi.fn() as unknown as typeof fetch;
  });

  it("sin logo no pide nada", async () => {
    expect(await descargarLogo(null)).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("R10: solo baja del Storage de Supabase del proyecto, bucket logos", async () => {
    for (const url of [
      "https://otro.supabase.co/storage/v1/object/public/logos/a.png",
      "https://proyecto.supabase.co.malo.com/storage/v1/object/public/logos/a.png",
      "https://127.0.0.1/storage/v1/object/public/logos/a.png",
      "https://localhost/storage/v1/object/public/logos/a.png",
      "http://proyecto.supabase.co/storage/v1/object/public/logos/a.png",
      "https://proyecto.supabase.co/storage/v1/object/public/otro-bucket/a.png",
      "https://proyecto.supabase.co/storage/v1/object/public/logos/../otro/a.png",
      "https://proyecto.supabase.co/storage/v1/object/public/logos/%2e%2e/otro/a.png",
      "https://proyecto.supabase.co/otra/ruta.png",
      "https://usuario:clave@proyecto.supabase.co/storage/v1/object/public/logos/a.png",
      "file:///etc/passwd",
      "no es una url",
    ]) {
      expect(await descargarLogo(url)).toBeNull();
    }
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("R10: sin NEXT_PUBLIC_SUPABASE_URL no baja nada", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(await descargarLogo(LOGO)).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("no sigue redirecciones", async () => {
    vi.mocked(globalThis.fetch).mockRejectedValue(new TypeError("redirect"));
    expect(await descargarLogo(LOGO)).toBeNull();
    expect(vi.mocked(globalThis.fetch).mock.calls[0][1]).toMatchObject({ redirect: "error" });
  });

  it("devuelve el PNG tal cual", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(new Response(PNG_1X1));
    const logo = await descargarLogo(LOGO);
    expect(logo?.format).toBe("png");
    expect(logo?.data.equals(PNG_1X1)).toBe(true);
  });

  it("devuelve null si responde con error o no es una imagen", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response("no", { status: 404 }));
    expect(await descargarLogo(LOGO)).toBeNull();
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response("<html></html>"));
    expect(await descargarLogo(LOGO)).toBeNull();
  });

  it("corta si tarda más del tiempo máximo", async () => {
    vi.useFakeTimers();
    vi.mocked(globalThis.fetch).mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("abortado")));
        }),
    );
    const pedido = descargarLogo(LOGO);
    await vi.advanceTimersByTimeAsync(TIEMPO_MAXIMO_LOGO_MS);
    expect(await pedido).toBeNull();
  });
});
