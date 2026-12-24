/**
 * Verificación masiva, plazo de ARCA y listado de lotes (SPEC-FISC-004 T4). Prisma y ARCA
 * simulados; los ítems viven en memoria para probar la reanudación de verdad.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/DB/prisma";
import { ultimasFechasDeSerie } from "@/lib/facturacion/avisoFechaArca.db";
import { createError } from "@/lib/errors/types";
import { autorizarComprobante } from "@/lib/services/facturacion.service";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { verificarEnArca } from "@/lib/facturacion/recuperacion";
import {
  cancelarLote,
  crearLote,
  crearLoteVerificacion,
  listarLotes,
  motivoNoVerificable,
  procesarTramo,
  seleccionarParaLote,
} from "./lotes";

vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    facturaElectronica: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    eventoIntentoFiscal: { updateMany: vi.fn() },
    loteAutorizacionFiscal: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
    loteAutorizacionFiscalItem: { findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/services/facturacion.service", () => ({ autorizarComprobante: vi.fn() }));
vi.mock("@/lib/facturacion/avisoFechaArca.db", () => ({ ultimasFechasDeSerie: vi.fn() }));
vi.mock("@/lib/facturacion/recuperacion", () => ({ verificarEnArca: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", () => ({ resolverAutorizacionFiscal: vi.fn() }));

const db = prisma as any;
const AHORA = new Date("2026-12-20T15:00:00Z");
const base = { tenantId: 1n, usuarioId: 7n };
const fe = (EstadoTecnico: string, extra = {}) => ({
  Id: 1n, Estado: "PENDIENTE", EstadoTecnico, CAE: null, CbteNumero: 7, IntentoVigente: null, ...extra,
});
const AUTORIZADA = fe("AUTORIZADO", { Estado: "AUTORIZADO", CAE: "74" });
const comp = (Id: bigint, FacturaElectronica: any = null, extra = {}) => ({
  Id, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date("2026-12-19T15:00:00Z"), FacturaElectronica, ...extra,
});

let tx: any;
let items: any[];
let lote: any;

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Solo comprobantes:get: verifica, no autoriza
  vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({
    consultarComprobantes: true, verificarArca: true, gestionarComprobantes: false,
  } as any);
  tx = {
    loteAutorizacionFiscal: { create: vi.fn().mockResolvedValue({ Id: 900n }) },
    loteAutorizacionFiscalItem: { createMany: vi.fn() },
    comprobante: { updateMany: vi.fn() },
  };
  db.$transaction.mockImplementation(async (fn: any) => fn(tx));
  vi.mocked(ultimasFechasDeSerie).mockResolvedValue(new Map());
});

const conPermisoDeAutorizar = () =>
  vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ gestionarComprobantes: true, verificarArca: true } as any);

describe("motivoNoVerificable", () => {
  it.each([
    ["autorizada", AUTORIZADA, true],
    ["incierta", fe("RESULTADO_INCIERTO"), true],
    ["inconsistente", fe("INCONSISTENTE"), true],
    ["con el turno vencido", fe("SOLICITANDO"), true],
    ["sin solicitud", null, false],
    ["rechazada", fe("RECHAZO_ARCA_CONFIRMADO", { Estado: "RECHAZADO" }), false],
    ["en curso", fe("SOLICITANDO", { IntentoVigente: { SerieFiscal: { LeaseExpiraEn: new Date("2026-12-20T15:01:00Z") } } }), false],
  ])("%s", (_n, factura, seVerifica) => {
    expect(motivoNoVerificable(comp(1n, factura) as any, AHORA) === null).toBe(seVerifica);
  });

  it("un presupuesto no se consulta", () => {
    expect(motivoNoVerificable(comp(1n, null, { TipoComprobante: 4 }) as any, AHORA)).toMatch(/No requiere/);
  });
});

describe("plazo de ARCA (PD12)", () => {
  beforeEach(conPermisoDeAutorizar);
  const vieja = { Fecha: new Date("2026-12-14T15:00:00Z") }; // 6 días
  const justo = { Fecha: new Date("2026-12-15T15:00:00Z") }; // 5 días
  const seleccionar = (extra = {}) =>
    seleccionarParaLote({ ...base, accion: "autorizar", comprobantesIds: [1n, 2n, 3n], ...extra }, AHORA);

  beforeEach(() =>
    db.comprobante.findMany.mockResolvedValue([
      comp(1n, null, vieja),
      comp(2n, null, justo),
      comp(3n, fe("RECHAZO_ARCA_CONFIRMADO", { Estado: "RECHAZADO" }), vieja),
    ]),
  );

  it("una No vieja queda afuera; la del límite y la rechazada entran", async () => {
    const r = await seleccionar();
    expect(r.elegibles.map((c) => c.Id).sort()).toEqual([2n, 3n]);
    expect(r.excluidos).toEqual([
      { comprobanteId: 1n, fueraDePlazo: true, motivo: expect.stringMatching(/fecha nueva/) },
    ]);
  });

  it("con una fecha nueva entra; con otra también vencida, no", async () => {
    expect((await seleccionar({ fecha: "2026-12-20" })).elegibles).toHaveLength(3);
    expect((await seleccionar({ fecha: "2026-12-01" })).excluidos.length).toBeGreaterThan(0);
  });

  it("anterior a la última autorizada de su serie: pide fecha nueva; la misma fecha entra", async () => {
    db.comprobante.findMany.mockResolvedValue([comp(1n), comp(2n, null, { Fecha: AHORA })]);
    vi.mocked(ultimasFechasDeSerie).mockResolvedValue(new Map([["1", "2026-12-20"], ["2", "2026-12-20"]]));
    const r = await seleccionar({ comprobantesIds: [1n, 2n] });
    expect(r.elegibles.map((c) => c.Id)).toEqual([2n]);
    expect(r.excluidos).toEqual([
      { comprobanteId: 1n, fueraDePlazo: true, motivo: expect.stringMatching(/20\/12.*fecha nueva/) },
    ]);
    // Una fecha nueva anterior a la de la serie tampoco sirve
    const otra = await seleccionar({ comprobantesIds: [1n, 2n], fecha: "2026-12-18" });
    expect(otra.elegibles).toHaveLength(0);
    expect((await seleccionar({ comprobantesIds: [1n, 2n], fecha: "2026-12-20" })).elegibles).toHaveLength(2);
  });

  it("el pre-resumen no escribe y coincide con el lote creado enseguida", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: AHORA });
    try {
      const previa = await seleccionar();
      expect(db.$transaction).not.toHaveBeenCalled();
      const creado = await crearLote({ ...base, comprobantesIds: [1n, 2n, 3n] });
      expect(creado.elegibles).toBe(previa.elegibles.length);
      expect(creado.excluidos).toEqual(previa.excluidos);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("crearLoteVerificacion", () => {
  it("alcanza con comprobantes:get y no cambia ningún comprobante", async () => {
    db.comprobante.findMany.mockResolvedValue([comp(1n, AUTORIZADA), comp(2n)]);
    const r = await crearLoteVerificacion({ ...base, comprobantesIds: [1n, 2n] });

    expect(r).toMatchObject({ tipoAccion: "VERIFICACION_MASIVA", elegibles: 1, estadoGeneral: "PENDIENTE" });
    expect(tx.loteAutorizacionFiscal.create.mock.calls[0][0].data.TipoAccion).toBe("VERIFICACION_MASIVA");
    expect(tx.comprobante.updateMany).not.toHaveBeenCalled();
  });

  it("con esos mismos permisos no se puede autorizar", async () => {
    db.comprobante.findMany.mockResolvedValue([comp(1n)]);
    const r = await crearLote({ ...base, comprobantesIds: [1n] });
    expect(r.elegibles).toBe(0);
    expect(r.excluidos[0].motivo).toMatch(/permiso/i);
  });
});

/** Un lote de verificación con sus ítems en memoria. */
function armarLote(ids: bigint[], TipoAccion = "VERIFICACION_MASIVA") {
  lote = { Id: 900n, TenantId: 1n, UsuarioIniciadorId: 7n, TipoAccion, EstadoGeneral: "PENDIENTE", LeaseOwner: null };
  items = ids.map((ComprobanteId, i) => ({ Id: BigInt(10 + i), ComprobanteId, Estado: "PENDIENTE", FechaProcesado: null, Comprobante: { SucursalId: 5n } }));
  const coincide = (i: any, w: any) =>
    (w.Id === undefined || (typeof w.Id === "bigint" ? i.Id === w.Id : w.Id.in.includes(i.Id))) &&
    (w.Estado === undefined || i.Estado === w.Estado);
  db.loteAutorizacionFiscal.findUnique.mockImplementation(async () => lote);
  db.loteAutorizacionFiscal.findFirst.mockImplementation(async () => lote);
  db.loteAutorizacionFiscal.updateMany.mockImplementation(async ({ data }: any) => (Object.assign(lote, data), { count: 1 }));
  db.loteAutorizacionFiscalItem.findFirst.mockImplementation(async ({ where }: any) => items.find((i) => coincide(i, where)) ?? null);
  db.loteAutorizacionFiscalItem.findMany.mockImplementation(async ({ where }: any) => items.filter((i) => coincide(i, where)));
  db.loteAutorizacionFiscalItem.updateMany.mockImplementation(async ({ where, data }: any) => {
    const filas = items.filter((i) => coincide(i, where));
    filas.forEach((i) => Object.assign(i, data));
    return { count: filas.length };
  });
  db.comprobante.findFirst.mockResolvedValue({ SucursalId: 5n, FacturaElectronica: { Id: 1n } });
  db.eventoIntentoFiscal.updateMany.mockResolvedValue({ count: 1 });
}
const respuesta = (estadoObservado: string) =>
  ({ estadoObservado, mensaje: `m-${estadoObservado}`, intentoId: 3n, eventoId: 77n }) as any;

describe("procesar una verificación masiva", () => {
  it("guarda qué respondió ARCA por comprobante; un error de consulta no cuenta como verificado", async () => {
    armarLote([1n, 2n, 3n, 4n]);
    vi.mocked(verificarEnArca)
      .mockResolvedValueOnce(respuesta("AUTORIZADO_EN_ARCA_COINCIDE"))
      .mockResolvedValueOnce(respuesta("NO_FIGURA"))
      .mockResolvedValueOnce(respuesta("DISTINTO_EN_ARCA"))
      .mockResolvedValueOnce(respuesta("ERROR_CONSULTA"));

    expect((await procesarTramo(900n)).estado).toBe("FINALIZADO");

    expect(items.map((i) => [i.Estado, i.ResultadoVerificacion])).toEqual([
      ["VERIFICADO", "AUTORIZADO_EN_ARCA_COINCIDE"],
      ["VERIFICADO", "NO_FIGURA"],
      ["VERIFICADO", "DISTINTO_EN_ARCA"],
      ["OMITIDO", "ERROR_CONSULTA"],
    ]);
    expect(lote).toMatchObject({ EstadoGeneral: "FINALIZADO", CantidadProcesada: 4, Autorizados: 0 });
  });

  it("distingue lo ya autorizado acá de lo que falta consolidar", async () => {
    armarLote([1n, 2n]);
    vi.mocked(verificarEnArca)
      .mockResolvedValueOnce({ ...respuesta("AUTORIZADO_EN_ARCA_COINCIDE"), estadoVisible: "Sí" })
      .mockResolvedValueOnce({ ...respuesta("AUTORIZADO_EN_ARCA_COINCIDE"), estadoVisible: "Por verificar" });
    await procesarTramo(900n);
    expect(items.map((i) => i.ResultadoVerificacion)).toEqual(["VIGENTE", "AUTORIZADO_EN_ARCA_COINCIDE"]);
    expect(items[0].Motivo).toBe("Confirmado vigente en ARCA");
  });

  it("nunca autoriza ni escribe en el comprobante o la factura; marca la consulta con su lote", async () => {
    armarLote([1n]);
    vi.mocked(verificarEnArca).mockResolvedValue(respuesta("AUTORIZADO_EN_ARCA_COINCIDE"));
    await procesarTramo(900n);

    expect(autorizarComprobante).not.toHaveBeenCalled();
    for (const m of [db.comprobante.update, db.comprobante.updateMany, db.facturaElectronica.update, db.facturaElectronica.updateMany]) {
      expect(m).not.toHaveBeenCalled();
    }
    expect(db.eventoIntentoFiscal.updateMany).toHaveBeenCalledWith({
      where: { Id: 77n, TenantId: 1n },
      data: { LoteId: 900n },
    });
  });

  it("cortada a la mitad, se retoma sin repetir lo verificado", async () => {
    armarLote([1n, 2n]);
    vi.mocked(verificarEnArca).mockResolvedValue(respuesta("NO_FIGURA"));
    let t = 0;
    const primero = await procesarTramo(900n, { presupuestoMs: 3, ahoraMs: () => t++ });
    expect(primero).toEqual({ estado: "PAUSADO", procesados: 1 });

    expect((await procesarTramo(900n)).estado).toBe("FINALIZADO");
    expect(vi.mocked(verificarEnArca).mock.calls.map((c) => c[0])).toEqual([1n, 2n]);
  });

  it("un comprobante que falla no corta a los demás; el mensaje interno no se muestra", async () => {
    armarLote([1n, 2n, 3n]);
    vi.mocked(verificarEnArca)
      .mockRejectedValueOnce(createError.conflict("Es anterior al registro de intentos"))
      .mockRejectedValueOnce(new Error("detalle interno"))
      .mockResolvedValueOnce(respuesta("NO_FIGURA"));
    await procesarTramo(900n);

    expect(items.map((i) => i.Estado)).toEqual(["OMITIDO", "OMITIDO", "VERIFICADO"]);
    expect(items[0].Motivo).toBe("Es anterior al registro de intentos");
    expect(items[1].Motivo).not.toMatch(/interno/);
  });

  it("si al iniciador le sacaron el permiso, no consulta", async () => {
    armarLote([1n]);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ verificarArca: false } as any);
    await procesarTramo(900n);
    expect(verificarEnArca).not.toHaveBeenCalled();
    expect(items[0].Estado).toBe("OMITIDO");
  });
});

describe("cancelar con comprobantes:get", () => {
  const sesion = { tenantId: 1, usuarioId: 7, isAdministrador: false, isSuperAdmin: false };
  it("frena solo lo pendiente de una verificación", async () => {
    armarLote([1n, 2n]);
    items[0].Estado = "VERIFICADO";
    items[0].FechaProcesado = AHORA;
    expect((await cancelarLote(sesion, 900n)).cancelados).toBe(1);
    expect(items.map((i) => i.Estado)).toEqual(["VERIFICADO", "CANCELADO"]);
  });
  it("no cancela uno de autorización", async () => {
    armarLote([1n], "SOLICITUD_MASIVA");
    expect((await cancelarLote(sesion, 900n)).cancelados).toBe(0);
    expect(items[0].Estado).toBe("PENDIENTE");
  });
});

describe("listarLotes", () => {
  it("cuenta el progreso solo con los comprobantes visibles y dentro del comercio", async () => {
    db.loteAutorizacionFiscal.findMany.mockResolvedValue([
      { Id: 900n, TipoAccion: "SOLICITUD_MASIVA", EstadoGeneral: "FINALIZADO", UsuarioIniciador: { Nombre: "ana" }, FechaCreacion: AHORA, FechaFinalizacion: null },
    ]);
    db.loteAutorizacionFiscal.count.mockResolvedValue(11);
    db.loteAutorizacionFiscalItem.findMany.mockResolvedValue([
      { LoteId: 900n, Estado: "AUTORIZADO", FechaProcesado: AHORA },
      { LoteId: 900n, Estado: "RECHAZADO", FechaProcesado: AHORA },
      { LoteId: 900n, Estado: "OMITIDO", FechaProcesado: null },
    ]);
    const visibles = { SucursalId: { in: [5n] } };
    const r = await listarLotes(1n, visibles, { page: 2, limit: 10 });

    expect(db.loteAutorizacionFiscal.findMany.mock.calls[0][0]).toMatchObject({
      where: { TenantId: 1n, Items: { some: { Comprobante: { is: visibles } } } },
      skip: 10,
      take: 10,
    });
    expect(db.loteAutorizacionFiscalItem.findMany.mock.calls[0][0].where.Comprobante).toEqual({ is: visibles });
    expect(r.total).toBe(11);
    expect(r.data[0]).toMatchObject({ id: 900, usuario: "ana", progreso: { total: 3, autorizados: 1, rechazados: 1, excluidos: 1 } });
  });
});
