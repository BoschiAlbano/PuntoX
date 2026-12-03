/**
 * Tests para GET /api/publico/comprobantes/[token]/pdf (SPEC-COMP-002, R1, R3, R5).
 * Se mockean el límite, el link, la representación y el generador; el
 * handleError es el real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { aplicarLimites, respuestaLimiteExcedido, LIMITES_PUBLICO } from "@/lib/rateLimit";
import { buscarEnlacePorToken } from "@/lib/comprobantes/enlaces";
import { armarRepresentacion } from "@/lib/comprobantes/representacion";
import { generarPdfComprobante } from "@/lib/comprobantes/pdf/generarPdf";
import { createError } from "@/lib/errors/types";
import { representacionDePrueba } from "@/lib/comprobantes/pdf/representacionDePrueba";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  aplicarLimites: vi.fn(),
}));
vi.mock("@/lib/comprobantes/enlaces", () => ({ buscarEnlacePorToken: vi.fn() }));
vi.mock("@/lib/comprobantes/representacion", () => ({ armarRepresentacion: vi.fn() }));
vi.mock("@/lib/comprobantes/pdf/generarPdf", () => ({ generarPdfComprobante: vi.fn() }));

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const PDF = Buffer.from("%PDF-1.7 prueba");

const pedir = (token = TOKEN, headers: Record<string, string> = {}) =>
  GET(
    new NextRequest(`http://localhost:3000/api/publico/comprobantes/${token}/pdf`, { headers }),
    { params: Promise.resolve({ token }) },
  );

describe("GET /api/publico/comprobantes/[token]/pdf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(aplicarLimites).mockResolvedValue(null);
    vi.mocked(buscarEnlacePorToken).mockResolvedValue({
      enlaceId: 5n,
      tenantId: 2n,
      comprobanteId: 99n,
    });
    vi.mocked(armarRepresentacion).mockResolvedValue(
      representacionDePrueba({ tipo: "FACTURA", letra: "B", numeroCompleto: "0001-00000123" }),
    );
    vi.mocked(generarPdfComprobante).mockResolvedValue(PDF);
  });

  it("responde 200 con el PDF y los headers de descarga", async () => {
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="Factura-B-0001-00000123.pdf"',
    );
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Content-Length")).toBe(String(PDF.length));
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF)).toBe(true);
  });

  it("nunca usa la sesión (getAuthContext)", async () => {
    await pedir();
    expect(getAuthContext).not.toHaveBeenCalled();
  });

  it("arma la representación con el comercio y el comprobante del link (R1)", async () => {
    await pedir();
    expect(buscarEnlacePorToken).toHaveBeenCalledWith(TOKEN);
    expect(armarRepresentacion).toHaveBeenCalledWith(99n, 2n);
    expect(generarPdfComprobante).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["FACTURA", "A", "0001-00000010", "Factura-A-0001-00000010.pdf"],
    ["FACTURA", "B", "0001-00000123", "Factura-B-0001-00000123.pdf"],
    ["FACTURA", "C", "0003-00000007", "Factura-C-0003-00000007.pdf"],
    ["NOTA DE CRÉDITO", "B", "0001-00000004", "Nota-de-Credito-B-0001-00000004.pdf"],
    ["NOTA DE DÉBITO", "A", "0002-00000001", "Nota-de-Debito-A-0002-00000001.pdf"],
    ["PRESUPUESTO", null, "00000078", "Presupuesto-00000078.pdf"],
    ["REMITO", null, "00000005", "Remito-00000005.pdf"],
  ] as const)("nombre del archivo: %s %s %s", async (tipo, letra, numeroCompleto, esperado) => {
    vi.mocked(armarRepresentacion).mockResolvedValue(
      representacionDePrueba({ tipo, letra, numeroCompleto }),
    );
    const res = await pedir();
    expect(res.headers.get("Content-Disposition")).toBe(`attachment; filename="${esperado}"`);
  });

  it("el nombre del archivo no tiene tildes ni espacios", async () => {
    vi.mocked(armarRepresentacion).mockResolvedValue(
      representacionDePrueba({ tipo: "NOTA DE CRÉDITO", letra: "C", numeroCompleto: "0001-00000001" }),
    );
    const res = await pedir();
    const nombre = res.headers.get("Content-Disposition")!.match(/filename="(.+)"/)![1];
    expect(nombre).toMatch(/^[A-Za-z0-9.-]+$/);
  });

  it("404 genérico si el link no existe, está anulado o el comprobante está dado de baja (R3)", async () => {
    vi.mocked(buscarEnlacePorToken).mockResolvedValue(null);
    const res = await pedir();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Este link no está disponible" });
    expect(armarRepresentacion).not.toHaveBeenCalled();
    expect(generarPdfComprobante).not.toHaveBeenCalled();
  });

  it("404 con el mismo mensaje si la representación ya no se encuentra", async () => {
    vi.mocked(armarRepresentacion).mockRejectedValue(
      createError.notFound("Comprobante no encontrado"),
    );
    const res = await pedir();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Este link no está disponible" });
  });

  it("429 con Retry-After si se pasó el límite por IP, antes de tocar el link (R5)", async () => {
    vi.mocked(aplicarLimites).mockResolvedValue(respuestaLimiteExcedido(42));
    const res = await pedir(TOKEN, { "x-forwarded-for": "200.1.1.1, 10.0.0.1" });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(aplicarLimites).toHaveBeenCalledWith([
      { regla: LIMITES_PUBLICO.comprobante, valor: "200.1.1.1" },
    ]);
    expect(buscarEnlacePorToken).not.toHaveBeenCalled();
    expect(generarPdfComprobante).not.toHaveBeenCalled();
  });

  it("un error inesperado responde 500 genérico, sin detalles", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(generarPdfComprobante).mockRejectedValue(new Error("fallo interno secreto"));
    const res = await pedir();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secreto");
  });
});
