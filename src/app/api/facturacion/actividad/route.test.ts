import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { GET } from "./route";

const db = vi.hoisted(() => ({
  sucursal: { findMany: vi.fn() },
  intentoFacturaElectronica: { findMany: vi.fn() },
  eventoIntentoFiscal: { findMany: vi.fn() },
}));
vi.mock("@/DB/prisma", () => ({ default: db }));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", () => ({ resolverAutorizacionFiscal: vi.fn() }));

const get = (q = "") => new NextRequest(`http://localhost/api/facturacion/actividad${q}`);
const comprobante = { Id: 1n, Numero: 10, TipoComprobante: 2, Sucursal: { Nombre: "Central" } };
const intento = (Id: bigint, TipoAccion: string, hora: string) => ({
  Id, TipoAccion, EstadoIntento: "AUTORIZADO", Mensaje: null, CreatedAt: new Date(`2026-12-10T${hora}:00Z`),
  Usuario: null, Comprobante: comprobante,
});

describe("GET /api/facturacion/actividad", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 7, isAdministrador: false, isSuperAdmin: false } as any);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ consultarComprobantes: true } as any);
    db.sucursal.findMany.mockResolvedValue([{ Id: 5n }]);
    db.intentoFacturaElectronica.findMany.mockResolvedValue([intento(2n, "RECUPERACION", "12:00"), intento(1n, "SOLICITUD_INICIAL", "10:00")]);
    db.eventoIntentoFiscal.findMany.mockResolvedValue([
      { Id: 9n, Resultado: "NO_FIGURA", Mensaje: "m", CreatedAt: new Date("2026-12-10T11:00:00Z"), Usuario: { Nombre: "ana" }, Intento: { Comprobante: comprobante } },
    ]);
  });

  it("mezcla por fecha; una verificación es una consulta y una recuperación no muestra estado de intento", async () => {
    const { data } = await (await GET(get())).json();
    expect(data.map((a: any) => [a.id, a.esConsulta, a.resultado, a.usuario])).toEqual([
      ["intento-2", false, null, null],
      ["evento-9", true, "NO_FIGURA", "ana"],
      ["intento-1", false, "AUTORIZADO", null],
    ]);
  });

  it("limita a su comercio y sucursales, sin repetir los lotes", async () => {
    await GET(get("?limit=2"));
    const intentos = db.intentoFacturaElectronica.findMany.mock.calls[0][0];
    const eventos = db.eventoIntentoFiscal.findMany.mock.calls[0][0];
    const alcance = { TenantId: 1n, AND: [{ SucursalId: { in: [5n] } }] };
    expect(intentos.where).toMatchObject({ TenantId: 1n, LoteId: null, Comprobante: { is: alcance } });
    expect(eventos.where).toMatchObject({ TenantId: 1n, LoteId: null, Tipo: "VERIFICACION", Intento: { is: { Comprobante: { is: alcance } } } });
    expect(JSON.stringify([intentos.select, eventos.select])).not.toMatch(/Payload|Evidencia|Xml/);
  });

  it("respeta el límite y pide comprobantes:get", async () => {
    expect((await (await GET(get("?limit=2"))).json()).data).toHaveLength(2);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "comprobantes:get" });
    expect((await GET(get("?limit=0"))).status).toBe(400);
  });
});
