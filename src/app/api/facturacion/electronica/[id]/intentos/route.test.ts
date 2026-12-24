/**
 * Tests de GET /api/facturacion/electronica/[id]/intentos (SPEC-FISC-003 T08).
 * `comprobantes:get` + acceso a la sucursal; historial ordenado y sin secretos.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { ultimasFechasDeSerie } from "@/lib/facturacion/avisoFechaArca.db";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import prisma from "@/DB/prisma";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));
vi.mock("@/lib/facturacion/avisoFechaArca.db", () => ({ ultimasFechasDeSerie: vi.fn() }));
vi.mock("@/lib/services/facturacion.service", () => ({ isFacturacionElectronicaHabilitada: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: { findUnique: vi.fn() },
    intentoFacturaElectronica: { findMany: vi.fn() },
    decisionAutorizacionFiscal: { findFirst: vi.fn() },
  },
}));

const db = prisma as any;
const req = () =>
  new NextRequest("http://localhost/api/facturacion/electronica/1/intentos", { method: "GET" });
const ctx = { params: Promise.resolve({ id: "1" }) };
const sesion = { tenantId: 1, usuarioId: 7, sucursalId: 9, isAdministrador: false, isSuperAdmin: false };

const fecha = new Date("2026-12-10T15:00:00.000Z");
const intento = (extra: Record<string, unknown> = {}) => ({
  Id: 100n,
  IntentoNumero: 1,
  TipoAccion: "SOLICITUD_INICIAL",
  EstadoIntento: "RESULTADO_INCIERTO",
  PuntoVenta: 3,
  CbteTipo: 6,
  CbteNumero: 12,
  CbteFch: fecha,
  Resultado: null,
  CodigosError: null,
  Mensaje: "Sin respuesta",
  Evidencia: null,
  Motivo: null,
  UsuarioId: 7n,
  ProcesoOrigen: "VENTA",
  LoteId: null,
  CreatedAt: fecha,
  Eventos: [],
  ...extra,
});

describe("GET /api/facturacion/electronica/[id]/intentos", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion } as any);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ consultarComprobantes: true } as any);
    db.comprobante.findUnique.mockResolvedValue({
      Id: 1n,
      SucursalId: 5n,
      TipoComprobante: 6,
      Fecha: fecha,
      FacturaElectronica: { Id: 10n, Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO", CAE: null, CbteNumero: 12 },
    });
    db.intentoFacturaElectronica.findMany.mockResolvedValue([intento()]);
    db.decisionAutorizacionFiscal.findFirst.mockResolvedValue(null);
    vi.mocked(ultimasFechasDeSerie).mockResolvedValue(new Map());
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
  });

  it("pide comprobantes:get", async () => {
    await GET(req(), ctx);

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "comprobantes:get" });
  });

  it("devuelve intentos ordenados por número, filtrados por comercio y comprobante", async () => {
    const res = await GET(req(), ctx);
    const data = await res.json();

    expect(res.status).toBe(200);
    const arg = db.intentoFacturaElectronica.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ TenantId: 1n, ComprobanteId: 1n });
    expect(arg.orderBy).toEqual({ IntentoNumero: "asc" });
    expect(arg.select.Eventos.orderBy).toEqual([{ CreatedAt: "asc" }, { Id: "asc" }]);
    expect(data.comprobanteId).toBe(1);
    expect(data.estadoVisible).toBe("Por verificar");
    expect(data.intentos[0]).toMatchObject({
      id: 100,
      intentoNumero: 1,
      tipoAccion: "SOLICITUD_INICIAL",
      esRegistroAccion: false,
      estadoIntento: "RESULTADO_INCIERTO",
      cbteNumero: 12,
      usuarioId: 7,
    });
  });

  it("devuelve el nombre de quien actuó; null si fue un proceso", async () => {
    const evento = { Id: 1n, Tipo: "VERIFICACION", Resultado: null, Mensaje: null, Evidencia: null, UsuarioId: null, Usuario: null, CreatedAt: fecha };
    db.intentoFacturaElectronica.findMany.mockResolvedValue([
      intento({ Usuario: { Nombre: "ana" }, Eventos: [evento] }),
    ]);

    const { intentos } = await (await GET(req(), ctx)).json();

    expect(intentos[0].usuario).toBe("ana");
    expect(intentos[0].eventos[0].usuario).toBeNull();
  });

  it("no pide ni devuelve payload, XML, token, sign ni certificados (select explícito)", async () => {
    await GET(req(), ctx);

    const select = db.intentoFacturaElectronica.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty("PayloadNormalizado");
    expect(select).not.toHaveProperty("CuitEmisor");
    const claves = JSON.stringify(select);
    expect(claves).not.toMatch(/Xml|Token|Sign|Certificad|Clave/i);
  });

  it("limpia de la evidencia cualquier clave que parezca un secreto o un XML crudo", async () => {
    db.intentoFacturaElectronica.findMany.mockResolvedValue([
      intento({
        Evidencia: {
          estado: "NO_FIGURA",
          RequestXml: "<soap/>",
          responseXml: "<soap/>",
          token: "t",
          sign: "s",
          certificado: "c",
          clavePrivada: "k",
          anidado: { Token: "x", ok: 1n },
        },
        Eventos: [
          {
            Id: 5n,
            Tipo: "VERIFICACION",
            Resultado: "NO_FIGURA",
            Mensaje: "m",
            Evidencia: { rawXml: "<x/>", detalle: "ok" },
            UsuarioId: 7n,
            CreatedAt: fecha,
          },
        ],
      }),
    ]);

    const res = await GET(req(), ctx);
    const texto = await res.text();

    expect(texto).not.toMatch(/xml|token|sign|certificad|clave|<soap/i);
    const data = JSON.parse(texto);
    expect(data.intentos[0].evidencia).toEqual({ estado: "NO_FIGURA", anidado: { ok: 1 } });
    expect(data.intentos[0].eventos[0]).toMatchObject({ id: 5, tipo: "VERIFICACION", evidencia: { detalle: "ok" } });
  });

  it.each(["RECUPERACION", "RESOLUCION_SUPERVISADA"])(
    "un intento %s es un registro de acción: esRegistroAccion true y sin estado de error de prevalidación",
    async (tipo) => {
      db.intentoFacturaElectronica.findMany.mockResolvedValue([
        intento({ IntentoNumero: 2, TipoAccion: tipo, EstadoIntento: "ERROR_PREVALIDACION", Motivo: "Motivo suficiente" }),
      ]);

      const res = await GET(req(), ctx);
      const data = await res.json();

      expect(data.intentos[0]).toMatchObject({
        tipoAccion: tipo,
        esRegistroAccion: true,
        estadoIntento: null,
        motivo: "Motivo suficiente",
      });
    },
  );

  it("un ERROR_PREVALIDACION real (solicitud inicial) conserva su estado", async () => {
    db.intentoFacturaElectronica.findMany.mockResolvedValue([intento({ EstadoIntento: "ERROR_PREVALIDACION" })]);

    const res = await GET(req(), ctx);
    const data = await res.json();

    expect(data.intentos[0]).toMatchObject({ esRegistroAccion: false, estadoIntento: "ERROR_PREVALIDACION" });
  });

  it("sin intentos: lista vacía", async () => {
    db.intentoFacturaElectronica.findMany.mockResolvedValue([]);

    const res = await GET(req(), ctx);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.intentos).toEqual([]);
  });

  it("sin acceso a la sucursal del comprobante: 403 y no lee el historial", async () => {
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ consultarComprobantes: false } as any);

    const res = await GET(req(), ctx);

    expect(res.status).toBe(403);
    expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 7,
      sucursalId: 5n,
    });
    expect(db.intentoFacturaElectronica.findMany).not.toHaveBeenCalled();
  });

  it("comprobante sin sucursal: usuario común 403; SUPERADMIN pasa", async () => {
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: null, FacturaElectronica: null });

    expect((await GET(req(), ctx)).status).toBe(403);
    expect(db.intentoFacturaElectronica.findMany).not.toHaveBeenCalled();

    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, isSuperAdmin: true } as any);
    expect((await GET(req(), ctx)).status).toBe(200);
  });

  it("comprobante de otro comercio o inexistente: 404", async () => {
    db.comprobante.findUnique.mockResolvedValue(null);

    const res = await GET(req(), ctx);

    expect(res.status).toBe(404);
    expect(db.comprobante.findUnique.mock.calls[0][0].where).toEqual({ Id: 1n, TenantId: 1n });
    expect(db.intentoFacturaElectronica.findMany).not.toHaveBeenCalled();
  });

  it("id inválido: 400", async () => {
    const res = await GET(req(), { params: Promise.resolve({ id: "1; DROP" }) });

    expect(res.status).toBe(400);
    expect(db.comprobante.findUnique).not.toHaveBeenCalled();
  });

  it("sin permiso en la sesión: 403 sin leer nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await GET(req(), ctx);

    expect(res.status).toBe(403);
    expect(db.comprobante.findUnique).not.toHaveBeenCalled();
  });

  describe("decisión y fechas (SPEC-FISC-005)", () => {
    const leer = async () => (await GET(req(), ctx)).json();
    const comprobante = (FacturaElectronica: unknown, extra = {}) =>
      db.comprobante.findUnique.mockResolvedValue({
        Id: 1n, SucursalId: 5n, TipoComprobante: 6, Fecha: new Date(), FacturaElectronica, ...extra,
      });
    const AUTORIZADA = { Id: 10n, Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "74", CbteNumero: 12 };
    const recuperada = intento({
      Eventos: [{ Id: 1n, Tipo: "RECUPERACION", Resultado: "AUTORIZADO", CreatedAt: fecha, UsuarioId: 7n }],
    });

    it("postergada: quién, cuándo y la fecha original, filtrada por comercio", async () => {
      comprobante(null);
      db.intentoFacturaElectronica.findMany.mockResolvedValue([]);
      db.decisionAutorizacionFiscal.findFirst.mockResolvedValue({
        Decision: "DELEGAR", UsuarioId: 7n, Usuario: { Nombre: "ana" },
        FechaComprobante: new Date("2026-12-10T00:00:00Z"), CreatedAt: fecha,
      });
      const data = await leer();
      expect(data).toMatchObject({
        estadoVisible: "No",
        avisoFecha: null,
        decision: { decision: "DELEGAR", usuario: "ana", fechaComprobante: "2026-12-10" },
      });
      expect(db.decisionAutorizacionFiscal.findFirst.mock.calls[0][0].where).toEqual({ ComprobanteId: 1n, TenantId: 1n });
    });

    it("una falla técnica no figura como postergada", async () => {
      comprobante({ Id: 10n, Estado: "PENDIENTE", EstadoTecnico: "ERROR_PREVALIDACION", CAE: null, CbteNumero: null });
      expect(await leer()).toMatchObject({ estadoVisible: "No", decision: null });
    });

    it("avisa la fecha vencida solo en No y con ARCA", async () => {
      comprobante(null, { Fecha: new Date("2026-01-02T15:00:00Z") });
      expect((await leer()).avisoFecha).toMatch(/fecha nueva/);
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      expect((await leer()).avisoFecha).toBeNull();
    });

    it("recuperada: las dos fechas por separado; si ARCA no informó la suya, no se inventa", async () => {
      db.intentoFacturaElectronica.findMany.mockResolvedValue([recuperada]);
      const deArca = new Date("2026-12-08T13:00:00Z");
      comprobante({ ...AUTORIZADA, FechaAutorizacionArca: deArca });
      expect(await leer()).toMatchObject({
        fechaAutorizacionArca: deArca.toISOString(),
        fechaRegistroRecuperacionArca: fecha.toISOString(),
      });
      comprobante({ ...AUTORIZADA, FechaAutorizacionArca: null });
      expect(await leer()).toMatchObject({
        fechaAutorizacionArca: null,
        fechaRegistroRecuperacionArca: fecha.toISOString(),
      });
    });

    it("autorizada sin recuperación: no hay fecha de recuperación", async () => {
      comprobante({ ...AUTORIZADA, FechaAutorizacionArca: fecha });
      expect((await leer()).fechaRegistroRecuperacionArca).toBeNull();
    });
  });
});
