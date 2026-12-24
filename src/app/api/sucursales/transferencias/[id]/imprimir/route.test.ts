// @vitest-environment node
/** Hoja de transferencia (SPEC-STOCK-001, D12): alcance y contenido del PDF de verdad. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { createError } from "@/lib/errors/types";
import { detalleTransferencia, type DetalleTransferencia } from "@/lib/stock/transferenciasConsultas";
import { generarPdfTransferencia } from "@/lib/stock/pdf/generarPdfTransferencia";
import { textoDelPdf, textoPorPagina } from "@/test/pdfTexto";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { usuarioSucursal: { findMany: vi.fn() } } }));
vi.mock("@/lib/stock/transferenciasConsultas", () => ({ detalleTransferencia: vi.fn() }));

const renglon = (i: number, extra = {}) => ({
  articuloId: i, codigo: 100 + i, codigoBarra: "", descripcion: `Artículo ${i}`, tipoVenta: "UNIDAD" as const,
  enviada: 12, recibida: null, diferencia: null, disponibleOrigen: 0, stockDestino: 0, ...extra,
});
const datos = (extra: Partial<DetalleTransferencia> = {}): DetalleTransferencia => ({
  id: 50, numero: 12, estado: "ENVIADA", conDiferencias: false, diasPendiente: null,
  observacion: "Frágil", observacionRecepcion: null,
  origen: { id: 1, nombre: "Depósito", direccion: "Mitre 10" },
  destino: { id: 2, nombre: "Local Centro", direccion: null },
  creacion: { usuario: "Marta", fecha: new Date("2026-12-22T15:00:00Z") },
  // 01:00 UTC del 24 todavía es 23 en Argentina
  envio: { usuario: "Marta Ruiz", fecha: new Date("2026-12-24T01:00:00Z") },
  recepcion: null, anulacion: null,
  renglones: [renglon(1), renglon(2, { descripcion: "Queso", tipoVenta: "PESO", enviada: 4.355 })],
  ...extra,
});
const pedir = (id = "50") => GET(new NextRequest("http://localhost/x"), { params: Promise.resolve({ id }) });
const sesion = (isAdministrador: boolean) =>
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 9, sucursalId: 0, isAdministrador, isSuperAdmin: false } as never);

beforeEach(() => vi.clearAllMocks());

describe("GET imprimir", () => {
  it("el administrador ve cualquiera del comercio; responde un PDF", async () => {
    sesion(true);
    vi.mocked(detalleTransferencia).mockResolvedValue(datos());
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(detalleTransferencia).toHaveBeenCalledWith(prisma, { tenantId: 7, id: 50n, alcance: { todas: true } });
  });

  it("el empleado, solo las de sus sucursales asignadas; sin ninguna, 404", async () => {
    sesion(false);
    vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ SucursalId: 2n }] as never);
    vi.mocked(detalleTransferencia).mockRejectedValue(createError.notFound("Transferencia no encontrada"));
    expect((await pedir()).status).toBe(404);
    expect(vi.mocked(detalleTransferencia).mock.calls[0][1].alcance).toEqual({ sucursalIds: [2n] });
    vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([]);
    expect((await pedir()).status).toBe(404);
    expect(detalleTransferencia).toHaveBeenCalledTimes(1);
  });
});

describe("contenido de la hoja", () => {
  it("número, sucursales, fecha en hora argentina, renglones y firmas", async () => {
    const texto = textoDelPdf(await generarPdfTransferencia(datos()));
    for (const esperado of [
      "Transferencia N.º 12", "Origen: Depósito · Mitre 10", "Destino: Local Centro", "Fecha: 23/12/2026",
      "Observaciones: Frágil", "Código Descripción Enviado Recibido", "101 Artículo 1 12", "102 Queso 4,355 kg",
      "Entregó", "Recibió",
    ]) expect(texto).toContain(esperado);
  });

  it("con 100 renglones sigue en otra página con el encabezado repetido", async () => {
    const paginas = textoPorPagina(
      await generarPdfTransferencia(datos({ renglones: Array.from({ length: 100 }, (_, i) => renglon(i + 1)) })),
    );
    expect(paginas.length).toBeGreaterThan(1);
    for (const p of paginas.slice(0, -1)) expect(p).toContain("Código Descripción Enviado Recibido");
    expect(paginas.join(" ")).toContain("Artículo 100");
  });
});
