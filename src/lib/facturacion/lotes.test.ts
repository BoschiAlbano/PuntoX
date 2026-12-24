/**
 * Tests de los lotes de autorización fiscal (SPEC-FISC-003 T09, D1 opción A).
 *
 * Prisma, `autorizarComprobante` y `after()` están mockeados: nunca se toca la base ni ARCA.
 * El procesamiento por tramos corre contra una base en memoria que respeta las condiciones
 * de los `updateMany` (lease del lote, reclamo de ítems), para ejercitar de verdad la
 * exclusión mutua entre tramos concurrentes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { after } from "next/server";
import prisma from "@/DB/prisma";
import { ultimasFechasDeSerie } from "@/lib/facturacion/avisoFechaArca.db";
import { autorizarComprobante } from "@/lib/services/facturacion.service";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import {
  calcularProgreso,
  cancelarLote,
  crearLote,
  dispararContinuacion,
  ESTADOS_TECNICOS_EDITABLES,
  esLoteFrenado,
  fechaAlMediodiaArgentina,
  firmaInternaValida,
  leerLote,
  lotesFrenados,
  motivoNoElegible,
  origenInterno,
  procesarTramo,
  programarTramoLote,
  recalcularContadoresLote,
  resultadoDeItem,
  tomarLeaseLote,
  type ComprobanteParaLote,
} from "./lotes";

vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    loteAutorizacionFiscal: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    loteAutorizacionFiscalItem: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    // Si alguno de estos se llamara, el lote estaría inventando o borrando evidencia
    facturaElectronica: {
      findFirst: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      update: vi.fn(),
    },
    facturaElectronicaIva: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/services/facturacion.service", () => ({ autorizarComprobante: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));
vi.mock("@/lib/facturacion/avisoFechaArca.db", () => ({ ultimasFechasDeSerie: vi.fn() }));
// after() de Next sólo funciona dentro de un request real
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));

const db = prisma as any;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const fe = (overrides: Record<string, unknown> = {}) => ({
  Id: 100n,
  Estado: "RECHAZADO",
  EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO",
  CAE: null,
  CbteNumero: 7,
  ...overrides,
});

function comp(id: number, overrides: Record<string, unknown> = {}): ComprobanteParaLote {
  return {
    Id: BigInt(id),
    SucursalId: 5n,
    TipoComprobante: 2,
    Fecha: new Date("2026-12-02T15:00:00Z"),
    FacturaElectronica: null,
    ...overrides,
  } as ComprobanteParaLote;
}

const SESION = { tenantId: 1, usuarioId: 7, isAdministrador: false, isSuperAdmin: false };

let tx: {
  loteAutorizacionFiscal: { create: ReturnType<typeof vi.fn> };
  loteAutorizacionFiscalItem: { createMany: ReturnType<typeof vi.fn> };
  comprobante: { updateMany: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  tx = {
    loteAutorizacionFiscal: { create: vi.fn().mockResolvedValue({ Id: 900n }) },
    loteAutorizacionFiscalItem: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
    comprobante: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
  db.$transaction.mockImplementation(async (fn: (t: unknown) => unknown) => fn(tx));
  vi.mocked(ultimasFechasDeSerie).mockResolvedValue(new Map());
  vi.mocked(resolverAutorizacionFiscal).mockImplementation((async (_db: unknown, p: any) => ({
    gestionarComprobantes: p.sucursalId !== 6n,
    consultarComprobantes: p.sucursalId !== 6n,
  })) as never);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Fecha, elegibilidad y progreso (puras)
// ---------------------------------------------------------------------------

describe("fechaAlMediodiaArgentina", () => {
  it("guarda AAAA-MM-DD al mediodía de Argentina (15:00 UTC), no a las 00:00 UTC", () => {
    expect(fechaAlMediodiaArgentina("2026-12-01").toISOString()).toBe("2026-12-01T15:00:00.000Z");
  });

  it.each(["2026-12-1", "01/12/2026", "2026-02-31", "2026-13-01", ""])(
    "rechaza %j con 400",
    (valor) => {
      expect(() => fechaAlMediodiaArgentina(valor)).toThrow(/Fecha inválida/);
    },
  );
});

describe("motivoNoElegible", () => {
  it.each([
    ["sin factura electrónica (No)", null],
    ["NO_SOLICITADA", fe({ Estado: "PENDIENTE", EstadoTecnico: "NO_SOLICITADA", CbteNumero: null })],
    ["ERROR_PREVALIDACION", fe({ Estado: "PENDIENTE", EstadoTecnico: "ERROR_PREVALIDACION", CbteNumero: null })],
    ["RECHAZO_ARCA_CONFIRMADO (Rechazada)", fe()],
  ])("%s es elegible", (_nombre, factura) => {
    expect(motivoNoElegible(comp(1, { FacturaElectronica: factura }))).toBeNull();
  });

  it.each([
    ["AUTORIZADO", fe({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "7" }), /autorizado/i],
    ["Estado AUTORIZADO aunque el subestado diga otra cosa", fe({ Estado: "AUTORIZADO", EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", CAE: "7" }), /autorizado/i],
    ["PENDIENTE_PROCESAMIENTO (Pendiente)", fe({ Estado: "PENDIENTE", EstadoTecnico: "PENDIENTE_PROCESAMIENTO" }), /pendiente/i],
    ["SOLICITANDO (Procesando)", fe({ Estado: "PENDIENTE", EstadoTecnico: "SOLICITANDO" }), /autorizando/i],
    ["RESULTADO_INCIERTO (Por verificar)", fe({ Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO" }), /verificar/i],
    ["INCONSISTENTE", fe({ Estado: "PENDIENTE", EstadoTecnico: "INCONSISTENTE" }), /inconsistente/i],
    ["HISTORICO_SIN_EVIDENCIA RECHAZADO sintético", fe({ EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", CbteNumero: 25 }), /histórico sin evidencia/i],
    ["HISTORICO_SIN_EVIDENCIA PENDIENTE", fe({ Estado: "PENDIENTE", EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", CbteNumero: null }), /histórico sin evidencia/i],
    ["NO_FISCAL", fe({ EstadoTecnico: "NO_FISCAL" }), /no requiere/i],
    ["HISTORICO_OTRA_MODALIDAD", fe({ EstadoTecnico: "HISTORICO_OTRA_MODALIDAD" }), /no requiere/i],
    ["un subestado desconocido", fe({ EstadoTecnico: "OTRO" }), /desconocido/i],
    ["sin subestado", fe({ EstadoTecnico: null }), /desconocido/i],
  ])("%s se excluye con su motivo", (_nombre, factura, motivo) => {
    expect(motivoNoElegible(comp(1, { FacturaElectronica: factura }))).toMatch(motivo);
  });

  it("un tipo de comprobante que no va a ARCA se excluye", () => {
    expect(motivoNoElegible(comp(1, { TipoComprobante: 4 }))).toMatch(/no requiere/i);
  });
});

describe("calcularProgreso", () => {
  const ahora = new Date();
  it("separa excluidos al crear (OMITIDO sin FechaProcesado) de omitidos al procesar", () => {
    const progreso = calcularProgreso([
      { Estado: "AUTORIZADO", FechaProcesado: ahora },
      { Estado: "RECHAZADO", FechaProcesado: ahora },
      { Estado: "POR_VERIFICAR", FechaProcesado: ahora },
      { Estado: "OMITIDO", FechaProcesado: ahora },
      { Estado: "OMITIDO", FechaProcesado: null },
      { Estado: "CANCELADO", FechaProcesado: null },
      { Estado: "PENDIENTE", FechaProcesado: null },
      { Estado: "PROCESANDO", FechaProcesado: null },
    ]);
    expect(progreso).toEqual({
      total: 8,
      elegibles: 7,
      excluidos: 1,
      procesados: 4,
      autorizados: 1,
      rechazados: 1,
      porVerificar: 1,
      verificados: 0,
      omitidos: 2,
      cancelados: 1,
      pendientes: 2,
      porcentaje: 71,
    });
  });

  it("un lote sin elegibles está al 100%", () => {
    expect(calcularProgreso([{ Estado: "OMITIDO", FechaProcesado: null }]).porcentaje).toBe(100);
    expect(calcularProgreso([]).porcentaje).toBe(100);
  });
});

describe("esLoteFrenado", () => {
  const ahora = new Date("2026-12-13T12:00:00Z");
  const lote = (o: Record<string, unknown> = {}) => ({
    EstadoGeneral: "PROCESANDO",
    LeaseExpiraEn: new Date("2026-12-13T11:59:00Z"),
    ...o,
  });

  it("abierto, con pendientes y lease vencido: frenado", () => {
    expect(esLoteFrenado(lote(), 3, ahora)).toBe(true);
  });
  it("sin lease nunca tomado: frenado", () => {
    expect(esLoteFrenado(lote({ EstadoGeneral: "PENDIENTE", LeaseExpiraEn: null }), 3, ahora)).toBe(true);
  });
  it("con el lease vigente: no", () => {
    expect(esLoteFrenado(lote({ LeaseExpiraEn: new Date("2026-12-13T12:01:00Z") }), 3, ahora)).toBe(false);
  });
  it("sin pendientes o cerrado: no", () => {
    expect(esLoteFrenado(lote(), 0, ahora)).toBe(false);
    expect(esLoteFrenado(lote({ EstadoGeneral: "FINALIZADO" }), 3, ahora)).toBe(false);
    expect(esLoteFrenado(lote({ EstadoGeneral: "CANCELADO" }), 3, ahora)).toBe(false);
  });
});

describe("resultadoDeItem", () => {
  it("success: AUTORIZADO con el intento", () => {
    expect(
      resultadoDeItem({ success: true, estadoVisible: "Sí", intentoId: 5n } as any),
    ).toEqual({ estado: "AUTORIZADO", motivo: null, intentoId: 5n });
  });

  it("Rechazada (R explícita de ARCA): RECHAZADO con el detalle", () => {
    const r = resultadoDeItem({
      success: false,
      estadoVisible: "Rechazada",
      errores: "[10016] Número inválido",
      intentoId: 6n,
    } as any);
    expect(r.estado).toBe("RECHAZADO");
    expect(r.motivo).toContain("10016");
  });

  it("Por verificar: POR_VERIFICAR (nunca RECHAZADO)", () => {
    expect(
      resultadoDeItem({ success: false, estadoVisible: "Por verificar", errores: "timeout" } as any).estado,
    ).toBe("POR_VERIFICAR");
  });

  it("serie con reserva activa: OMITIDO con 'Serie aguardando verificación'", () => {
    const r = resultadoDeItem({
      success: false,
      estadoVisible: "No",
      motivo: "SERIE_CON_RESERVA_ACTIVA",
    } as any);
    expect(r.estado).toBe("OMITIDO");
    expect(r.motivo).toContain("Serie aguardando verificación");
  });

  it("serie ocupada: OMITIDO", () => {
    expect(
      resultadoDeItem({ success: false, estadoVisible: "No", motivo: "SERIE_OCUPADA" } as any).estado,
    ).toBe("OMITIDO");
  });

  it.each(["Procesando", "Pendiente", "Inconsistente"] as const)(
    "%s: OMITIDO (no se toca)",
    (estadoVisible) => {
      expect(resultadoDeItem({ success: false, estadoVisible } as any).estado).toBe("OMITIDO");
    },
  );

  it("falla de prevalidación (No): OMITIDO con su mensaje, no es un rechazo de ARCA", () => {
    const r = resultadoDeItem({
      success: false,
      estadoVisible: "No",
      motivo: "PREVALIDACION",
      errores: "La sucursal no tiene un Punto de Venta AFIP asignado",
    } as any);
    expect(r.estado).toBe("OMITIDO");
    expect(r.motivo).toContain("Punto de Venta");
  });

  it("acota el motivo a 500 caracteres", () => {
    const r = resultadoDeItem({ success: false, estadoVisible: "Rechazada", errores: "x".repeat(900) } as any);
    expect(r.motivo).toHaveLength(500);
  });
});

// ---------------------------------------------------------------------------
// crearLote
// ---------------------------------------------------------------------------

describe("crearLote", () => {
  // Los comprobantes de prueba son del 2/12: dentro del plazo de ARCA (SPEC-FISC-004 PD12)
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-04T15:00:00Z") }));
  afterEach(() => void vi.useRealTimers());

  const base = { tenantId: 1n, usuarioId: 7n };
  const itemsCreados = () => tx.loteAutorizacionFiscalItem.createMany.mock.calls[0][0].data;

  it("crea el lote y los ítems en UNA transacción y no toca ARCA ni la factura electrónica", async () => {
    db.comprobante.findMany.mockResolvedValue([comp(1), comp(2)]);

    const r = await crearLote({ ...base, comprobantesIds: [1n, 2n] });

    expect(r).toMatchObject({
      loteId: 900n,
      estadoGeneral: "PENDIENTE",
      tipoAccion: "SOLICITUD_MASIVA",
      totalSeleccionados: 2,
      elegibles: 2,
      excluidos: [],
      noEncontrados: [],
    });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.loteAutorizacionFiscal.create.mock.calls[0][0].data).toMatchObject({
      TenantId: 1n,
      UsuarioIniciadorId: 7n,
      TipoAccion: "SOLICITUD_MASIVA",
      EstadoGeneral: "PENDIENTE",
      TotalSeleccionados: 2,
      CantidadElegibles: 2,
      CantidadExcluidos: 0,
      Pendientes: 2,
    });
    expect(itemsCreados()).toEqual([
      { LoteId: 900n, ComprobanteId: 1n, Orden: 1, Estado: "PENDIENTE" },
      { LoteId: 900n, ComprobanteId: 2n, Orden: 2, Estado: "PENDIENTE" },
    ]);
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("busca sólo comprobantes del comercio de la sesión y no eliminados", async () => {
    db.comprobante.findMany.mockResolvedValue([]);
    await crearLote({ ...base, comprobantesIds: [1n] });
    expect(db.comprobante.findMany.mock.calls[0][0].where).toEqual({
      Id: { in: [1n] },
      TenantId: 1n,
      EstaEliminado: false,
    });
  });

  it("deduplica los ids y reporta los que no existen en el comercio sin crearles ítem", async () => {
    db.comprobante.findMany.mockResolvedValue([comp(1)]);

    const r = await crearLote({ ...base, comprobantesIds: [1n, 1n, 99n] });

    expect(r.totalSeleccionados).toBe(2);
    expect(r.noEncontrados).toEqual([99n]);
    expect(itemsCreados()).toHaveLength(1);
  });

  it("excluye estados no elegibles con su motivo y los deja como ítems OMITIDO (nunca se procesan)", async () => {
    db.comprobante.findMany.mockResolvedValue([
      comp(1),
      comp(2, { FacturaElectronica: fe({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "7" }) }),
      comp(3, { FacturaElectronica: fe({ Estado: "PENDIENTE", EstadoTecnico: "PENDIENTE_PROCESAMIENTO" }) }),
      comp(4, { FacturaElectronica: fe({ Estado: "PENDIENTE", EstadoTecnico: "SOLICITANDO" }) }),
      comp(5, { FacturaElectronica: fe({ Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO" }) }),
      comp(6, { FacturaElectronica: fe({ Estado: "PENDIENTE", EstadoTecnico: "INCONSISTENTE" }) }),
      comp(7, { FacturaElectronica: fe({ EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", CbteNumero: 25 }) }),
    ]);

    const r = await crearLote({ ...base, comprobantesIds: [1n, 2n, 3n, 4n, 5n, 6n, 7n] });

    expect(r.elegibles).toBe(1);
    expect(r.excluidos.map((e) => e.comprobanteId)).toEqual([2n, 3n, 4n, 5n, 6n, 7n]);
    const omitidos = itemsCreados().filter((i: any) => i.Estado === "OMITIDO");
    expect(omitidos).toHaveLength(6);
    for (const item of omitidos) expect(item.Motivo).toEqual(expect.any(String));
    expect(tx.loteAutorizacionFiscal.create.mock.calls[0][0].data).toMatchObject({
      CantidadElegibles: 1,
      CantidadExcluidos: 6,
      Omitidos: 6,
    });
  });

  it("valida la sucursal POR ÍTEM: sin acceso, el ítem se excluye con motivo y no se procesa", async () => {
    db.comprobante.findMany.mockResolvedValue([
      comp(1, { SucursalId: 5n }),
      comp(2, { SucursalId: 6n }), // el usuario no tiene comprobantes:set en la 6
      comp(3, { SucursalId: 5n }),
    ]);

    const r = await crearLote({ ...base, comprobantesIds: [1n, 2n, 3n] });

    expect(r.elegibles).toBe(2);
    expect(r.excluidos).toHaveLength(1);
    expect(r.excluidos[0]).toMatchObject({ comprobanteId: 2n });
    expect(r.excluidos[0].motivo).toMatch(/permiso/i);
    // una consulta por sucursal distinta, con la sesión del usuario
    expect(resolverAutorizacionFiscal).toHaveBeenCalledTimes(2);
    expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(expect.anything(), {
      tenantId: 1n,
      usuarioId: 7n,
      sucursalId: 6n,
    });
    expect(itemsCreados().find((i: any) => i.ComprobanteId === 2n)).toMatchObject({ Estado: "OMITIDO" });
  });

  it("un comprobante sin sucursal se excluye (no se procesa con la del header)", async () => {
    db.comprobante.findMany.mockResolvedValue([comp(1, { SucursalId: null })]);

    const r = await crearLote({ ...base, comprobantesIds: [1n] });

    expect(r.elegibles).toBe(0);
    expect(r.excluidos[0].motivo).toMatch(/sin sucursal/i);
    expect(resolverAutorizacionFiscal).not.toHaveBeenCalled();
  });

  it("si no hay ningún elegible el lote nace FINALIZADO", async () => {
    db.comprobante.findMany.mockResolvedValue([
      comp(1, { FacturaElectronica: fe({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "7" }) }),
    ]);

    const r = await crearLote({ ...base, comprobantesIds: [1n] });

    expect(r.estadoGeneral).toBe("FINALIZADO");
    const data = tx.loteAutorizacionFiscal.create.mock.calls[0][0].data;
    expect(data.EstadoGeneral).toBe("FINALIZADO");
    expect(data.FechaFinalizacion).toBeInstanceOf(Date);
    expect(data.Pendientes).toBe(0);
  });

  it("el tipo del lote es REPROCESO_MASIVO si algún elegible ya tenía factura electrónica", async () => {
    db.comprobante.findMany.mockResolvedValue([comp(1), comp(2, { FacturaElectronica: fe() })]);
    const r = await crearLote({ ...base, comprobantesIds: [1n, 2n] });
    expect(r.tipoAccion).toBe("REPROCESO_MASIVO");
  });

  describe("orden de procesamiento: CbteFch, Fecha, Id", () => {
    it("ordena por día del comprobante en hora Argentina, luego por Fecha y por Id (no por el orden de llegada)", async () => {
      db.comprobante.findMany.mockResolvedValue([
        comp(1, { Fecha: new Date("2026-12-03T15:00:00Z") }),
        comp(2, { Fecha: new Date("2026-12-02T18:00:00Z") }),
        comp(4, { Fecha: new Date("2026-12-02T15:00:00Z") }),
        comp(3, { Fecha: new Date("2026-12-02T15:00:00Z") }),
      ]);

      await crearLote({ ...base, comprobantesIds: [1n, 2n, 4n, 3n] });

      expect(itemsCreados().map((i: any) => [i.ComprobanteId, i.Orden])).toEqual([
        [3n, 1],
        [4n, 2],
        [2n, 3],
        [1n, 4],
      ]);
    });

    it("el día se cuenta en hora Argentina: 01:00 UTC del 3 sigue siendo el 2 en ART", async () => {
      db.comprobante.findMany.mockResolvedValue([
        comp(1, { Fecha: new Date("2026-12-03T01:00:00Z") }), // 22:00 del 2 en ART
        comp(2, { Fecha: new Date("2026-12-02T20:00:00Z") }), // 17:00 del 2 en ART
      ]);

      await crearLote({ ...base, comprobantesIds: [1n, 2n] });

      // mismo día ART: manda la Fecha (2 antes que 1)
      expect(itemsCreados().map((i: any) => i.ComprobanteId)).toEqual([2n, 1n]);
    });

    it("los excluidos van después de los elegibles", async () => {
      db.comprobante.findMany.mockResolvedValue([
        comp(1, { FacturaElectronica: fe({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "7" }) }),
        comp(2),
      ]);

      await crearLote({ ...base, comprobantesIds: [1n, 2n] });

      expect(itemsCreados().map((i: any) => [i.ComprobanteId, i.Orden])).toEqual([
        [2n, 1],
        [1n, 2],
      ]);
    });
  });

  describe("fecha y tipo uniformes", () => {
    it("la fecha se guarda al mediodía de Argentina, DENTRO de la TX y sólo a los elegibles editables", async () => {
      db.comprobante.findMany.mockResolvedValue([comp(1), comp(2, { FacturaElectronica: fe() })]);

      await crearLote({ ...base, comprobantesIds: [1n, 2n], fecha: "2026-12-01" });

      expect(tx.comprobante.updateMany).toHaveBeenCalledTimes(1);
      const arg = tx.comprobante.updateMany.mock.calls[0][0];
      expect(arg.data).toEqual({ Fecha: new Date("2026-12-01T15:00:00.000Z") });
      expect(arg.where.Id).toEqual({ in: [1n, 2n] });
      expect(arg.where.TenantId).toBe(1n);
      // condicional: sólo sin factura electrónica o en un estado editable
      expect(arg.where.OR).toEqual([
        { FacturaElectronica: { is: null } },
        { FacturaElectronica: { is: { EstadoTecnico: { in: ESTADOS_TECNICOS_EDITABLES } } } },
      ]);
      expect(ESTADOS_TECNICOS_EDITABLES).toEqual([
        "NO_SOLICITADA",
        "ERROR_PREVALIDACION",
        "RECHAZO_ARCA_CONFIRMADO",
      ]);
      // nada fuera de la TX
      expect(db.comprobante.update).not.toHaveBeenCalled();
      expect(db.comprobante.updateMany).not.toHaveBeenCalled();
    });

    it("no escribe la fecha de los excluidos (ni de un incierto)", async () => {
      db.comprobante.findMany.mockResolvedValue([
        comp(1),
        comp(2, { FacturaElectronica: fe({ Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO" }) }),
      ]);

      await crearLote({ ...base, comprobantesIds: [1n, 2n], fecha: "2026-12-01" });

      expect(tx.comprobante.updateMany.mock.calls[0][0].where.Id).toEqual({ in: [1n] });
    });

    it("la fecha del lote entra en el orden como CbteFch efectivo", async () => {
      db.comprobante.findMany.mockResolvedValue([
        comp(1, { Fecha: new Date("2026-12-03T15:00:00Z") }),
        comp(2, { Fecha: new Date("2026-12-02T15:00:00Z") }),
      ]);

      await crearLote({ ...base, comprobantesIds: [1n, 2n], fecha: "2026-12-05" });

      // mismo CbteFch efectivo: desempata la Fecha original
      expect(itemsCreados().map((i: any) => i.ComprobanteId)).toEqual([2n, 1n]);
    });

    it("rechaza una fecha imposible sin crear nada", async () => {
      await expect(
        crearLote({ ...base, comprobantesIds: [1n], fecha: "2026-02-31" }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it("el tipo sólo cambia entre facturas A/B/C y sólo en los editables", async () => {
      db.comprobante.findMany.mockResolvedValue([comp(1)]);

      await crearLote({ ...base, comprobantesIds: [1n], tipoComprobante: 1 });

      expect(tx.comprobante.updateMany).toHaveBeenCalledTimes(1);
      const arg = tx.comprobante.updateMany.mock.calls[0][0];
      expect(arg.data).toEqual({ TipoComprobante: 1 });
      expect(arg.where.TipoComprobante).toEqual({ in: [1, 2, 3] });
      expect(arg.where.OR).toHaveLength(2);
    });

    it("un tipo que no es factura A/B/C se ignora", async () => {
      db.comprobante.findMany.mockResolvedValue([comp(1)]);
      await crearLote({ ...base, comprobantesIds: [1n], tipoComprobante: 10 });
      expect(tx.comprobante.updateMany).not.toHaveBeenCalled();
    });

    it("sin fecha ni tipo no escribe en comprobantes", async () => {
      db.comprobante.findMany.mockResolvedValue([comp(1)]);
      await crearLote({ ...base, comprobantesIds: [1n] });
      expect(tx.comprobante.updateMany).not.toHaveBeenCalled();
    });
  });

  it("sin rechazos sintéticos ni borrados: nunca crea ni borra facturas electrónicas", async () => {
    db.comprobante.findMany.mockResolvedValue([
      comp(1, { FacturaElectronica: fe() }),
      comp(2, { FacturaElectronica: fe({ EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", CbteNumero: 25 }) }),
    ]);

    await crearLote({ ...base, comprobantesIds: [1n, 2n], fecha: "2026-12-01" });

    expect(db.facturaElectronica.create).not.toHaveBeenCalled();
    expect(db.facturaElectronica.delete).not.toHaveBeenCalled();
    expect(db.facturaElectronica.deleteMany).not.toHaveBeenCalled();
    expect(db.facturaElectronicaIva.deleteMany).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Base en memoria para el procesamiento por tramos
// ---------------------------------------------------------------------------

interface ItemFake {
  Id: bigint;
  LoteId: bigint;
  ComprobanteId: bigint;
  Orden: number;
  Estado: string;
  Motivo: string | null;
  IntentoId: bigint | null;
  FechaProcesado: Date | null;
}

interface LoteFake {
  Id: bigint;
  TenantId: bigint;
  UsuarioIniciadorId: bigint | null;
  EstadoGeneral: string;
  LeaseOwner: string | null;
  LeaseExpiraEn: Date | null;
  FechaFinalizacion?: Date | null;
  [campo: string]: unknown;
}

let lote: LoteFake;
let items: ItemFake[];
let comprobantes: Map<string, { SucursalId: bigint | null; FacturaElectronica: { Id: bigint } | null }>;

function coincideId(valor: bigint, filtro: unknown): boolean {
  if (filtro === undefined) return true;
  if (typeof filtro === "bigint") return valor === filtro;
  return (filtro as { in: bigint[] }).in.includes(valor);
}

function coincideEstado(valor: string, filtro: unknown): boolean {
  if (filtro === undefined) return true;
  if (typeof filtro === "string") return valor === filtro;
  return (filtro as { in: string[] }).in.includes(valor);
}

function filtrarItems(where: any): ItemFake[] {
  return items.filter(
    (i) =>
      coincideId(i.Id, where.Id) &&
      (where.LoteId === undefined || i.LoteId === where.LoteId) &&
      coincideEstado(i.Estado, where.Estado),
  );
}

function cumpleOrLease(where: any): boolean {
  if (!where.OR) return true;
  return where.OR.some((c: any) => {
    if ("LeaseOwner" in c) return lote.LeaseOwner === c.LeaseOwner;
    if ("LeaseExpiraEn" in c) {
      if (c.LeaseExpiraEn === null) return lote.LeaseExpiraEn === null;
      return lote.LeaseExpiraEn !== null && lote.LeaseExpiraEn.getTime() <= c.LeaseExpiraEn.lte.getTime();
    }
    return false;
  });
}

function armarBaseEnMemoria(ids: number[]) {
  lote = {
    Id: 900n,
    TenantId: 1n,
    UsuarioIniciadorId: 7n,
    EstadoGeneral: "PENDIENTE",
    LeaseOwner: null,
    LeaseExpiraEn: null,
  };
  items = ids.map((id, i) => ({
    Id: BigInt(1000 + i),
    LoteId: 900n,
    ComprobanteId: BigInt(id),
    Orden: i + 1,
    Estado: "PENDIENTE",
    Motivo: null,
    IntentoId: null,
    FechaProcesado: null,
  }));
  comprobantes = new Map(ids.map((id) => [String(id), { SucursalId: 5n, FacturaElectronica: null }]));

  db.loteAutorizacionFiscal.findUnique.mockImplementation(async () => lote);
  db.loteAutorizacionFiscal.updateMany.mockImplementation(async ({ where, data }: any) => {
    if (where.Id !== lote.Id) return { count: 0 };
    if (where.LeaseOwner !== undefined && lote.LeaseOwner !== where.LeaseOwner) return { count: 0 };
    if (where.EstadoGeneral && !coincideEstado(lote.EstadoGeneral, where.EstadoGeneral)) return { count: 0 };
    if (!cumpleOrLease(where)) return { count: 0 };
    Object.assign(lote, data);
    return { count: 1 };
  });
  db.loteAutorizacionFiscalItem.findFirst.mockImplementation(async ({ where }: any) =>
    filtrarItems(where).sort((a, b) => a.Orden - b.Orden)[0] ?? null,
  );
  db.loteAutorizacionFiscalItem.findMany.mockImplementation(async ({ where }: any) =>
    filtrarItems(where).map((i) => ({ ...i })),
  );
  db.loteAutorizacionFiscalItem.updateMany.mockImplementation(async ({ where, data }: any) => {
    const afectados = filtrarItems(where);
    for (const item of afectados) Object.assign(item, data);
    return { count: afectados.length };
  });
  db.comprobante.findFirst.mockImplementation(async ({ where }: any) =>
    comprobantes.get(String(where.Id)) ?? null,
  );
}

const estados = () => items.map((i) => i.Estado);

const autorizado = (intentoId = 1n) =>
  ({ success: true, estadoVisible: "Sí", cae: "7", intentoId }) as any;

/** Reloj controlable: cada lectura avanza `paso` ms. */
function reloj(paso: number, inicio = 1_800_000_000_000) {
  let t = inicio - paso;
  return () => (t += paso);
}

// ---------------------------------------------------------------------------
// tomarLeaseLote y lease de dos tramos concurrentes
// ---------------------------------------------------------------------------

describe("lease del lote", () => {
  beforeEach(() => armarBaseEnMemoria([1, 2]));

  it("lo toma si está libre y lo marca PROCESANDO con vencimiento", async () => {
    const ahora = new Date("2026-12-13T12:00:00Z");

    expect(await tomarLeaseLote(900n, "a", ahora)).toBe(true);

    expect(lote.LeaseOwner).toBe("a");
    expect(lote.EstadoGeneral).toBe("PROCESANDO");
    expect(lote.LeaseExpiraEn!.getTime()).toBeGreaterThan(ahora.getTime());
  });

  it("un segundo procesador NO lo toma mientras el lease sigue vigente", async () => {
    const ahora = new Date("2026-12-13T12:00:00Z");
    expect(await tomarLeaseLote(900n, "a", ahora)).toBe(true);

    expect(await tomarLeaseLote(900n, "b", new Date(ahora.getTime() + 30_000))).toBe(false);

    expect(lote.LeaseOwner).toBe("a");
  });

  it("lo toma otro cuando el lease venció, y los ítems PROCESANDO huérfanos vuelven a PENDIENTE", async () => {
    const ahora = new Date("2026-12-13T12:00:00Z");
    await tomarLeaseLote(900n, "a", ahora);
    items[0].Estado = "PROCESANDO";
    items[1].Estado = "AUTORIZADO";

    expect(await tomarLeaseLote(900n, "b", new Date(ahora.getTime() + 10 * 60_000))).toBe(true);

    expect(lote.LeaseOwner).toBe("b");
    expect(estados()).toEqual(["PENDIENTE", "AUTORIZADO"]);
  });

  it("no toma un lote cerrado", async () => {
    lote.EstadoGeneral = "FINALIZADO";
    expect(await tomarLeaseLote(900n, "a")).toBe(false);
  });

  it("dos tramos concurrentes: sólo uno procesa y cada comprobante se autoriza una vez", async () => {
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());

    const [a, b] = await Promise.all([procesarTramo(900n), procesarTramo(900n)]);

    expect([a.estado, b.estado].sort()).toEqual(["FINALIZADO", "LEASE_NO_TOMADO"]);
    expect(autorizarComprobante).toHaveBeenCalledTimes(2);
    expect(estados()).toEqual(["AUTORIZADO", "AUTORIZADO"]);
  });
});

// ---------------------------------------------------------------------------
// procesarTramo
// ---------------------------------------------------------------------------

describe("procesarTramo", () => {
  it("procesa los ítems en orden llamando a autorizarComprobante con tipoAccion, procesoOrigen LOTE, usuario y lote", async () => {
    armarBaseEnMemoria([30, 10, 20]);
    comprobantes.get("10")!.FacturaElectronica = { Id: 55n };
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());

    const r = await procesarTramo(900n);

    expect(r).toEqual({ estado: "FINALIZADO", procesados: 3 });
    // el orden es el del lote (Orden), no el Id
    expect(vi.mocked(autorizarComprobante).mock.calls.map((c) => c[0])).toEqual([30n, 10n, 20n]);
    expect(autorizarComprobante).toHaveBeenNthCalledWith(1, 30n, 1n, 5n, {
      tipoAccion: "SOLICITUD_INICIAL",
      procesoOrigen: "LOTE",
      usuarioId: 7n,
      loteId: 900n,
    });
    // con factura electrónica previa es un reproceso
    expect(vi.mocked(autorizarComprobante).mock.calls[1][3]).toMatchObject({ tipoAccion: "REPROCESO" });
    expect(lote.EstadoGeneral).toBe("FINALIZADO");
    expect(lote.LeaseOwner).toBeNull();
    expect(lote.Autorizados).toBe(3);
    expect(lote.Pendientes).toBe(0);
  });

  it("guarda por ítem el estado, el motivo y el intento", async () => {
    armarBaseEnMemoria([1, 2, 3]);
    vi.mocked(autorizarComprobante)
      .mockResolvedValueOnce(autorizado(11n))
      .mockResolvedValueOnce({
        success: false,
        estadoVisible: "Rechazada",
        errores: "[10016] Número inválido",
        intentoId: 12n,
      } as any)
      .mockResolvedValueOnce({
        success: false,
        estadoVisible: "No",
        motivo: "PREVALIDACION",
        errores: "Falta el CUIT del receptor",
      } as any);

    await procesarTramo(900n);

    expect(estados()).toEqual(["AUTORIZADO", "RECHAZADO", "OMITIDO"]);
    expect(items[0]).toMatchObject({ Motivo: null, IntentoId: 11n });
    expect(items[1].Motivo).toContain("10016");
    expect(items[1].IntentoId).toBe(12n);
    expect(items[2].Motivo).toContain("CUIT");
    for (const item of items) expect(item.FechaProcesado).toBeInstanceOf(Date);
    expect(lote).toMatchObject({ Autorizados: 1, Rechazados: 1, Omitidos: 1, PorVerificar: 0, Pendientes: 0 });
  });

  it("un ítem Por verificar NO frena al resto", async () => {
    armarBaseEnMemoria([1, 2, 3]);
    vi.mocked(autorizarComprobante)
      .mockResolvedValueOnce({ success: false, estadoVisible: "Por verificar", errores: "timeout", intentoId: 4n } as any)
      .mockResolvedValue(autorizado());

    const r = await procesarTramo(900n);

    expect(r.estado).toBe("FINALIZADO");
    expect(autorizarComprobante).toHaveBeenCalledTimes(3);
    expect(estados()).toEqual(["POR_VERIFICAR", "AUTORIZADO", "AUTORIZADO"]);
    expect(lote.PorVerificar).toBe(1);
  });

  it("serie bloqueada: los ítems de esa serie quedan sin procesar con 'Serie aguardando verificación' y el resto sigue", async () => {
    armarBaseEnMemoria([1, 2, 3]);
    const bloqueada = {
      success: false,
      estadoVisible: "No",
      motivo: "SERIE_CON_RESERVA_ACTIVA",
      errores: "Serie fiscal aguardando verificación de un intento previo",
    } as any;
    vi.mocked(autorizarComprobante).mockImplementation((async (id: bigint) =>
      id === 3n ? autorizado() : bloqueada) as never);

    await procesarTramo(900n);

    expect(estados()).toEqual(["OMITIDO", "OMITIDO", "AUTORIZADO"]);
    expect(items[0].Motivo).toBe("Serie aguardando verificación de un intento previo");
    expect(items[1].Motivo).toBe("Serie aguardando verificación de un intento previo");
  });

  it("serie ocupada: reintenta el mismo ítem y, si se libera, lo autoriza", async () => {
    armarBaseEnMemoria([1]);
    const esperar = vi.fn().mockResolvedValue(undefined);
    vi.mocked(autorizarComprobante)
      .mockResolvedValueOnce({ success: false, estadoVisible: "No", motivo: "SERIE_OCUPADA" } as any)
      .mockResolvedValueOnce(autorizado());

    await procesarTramo(900n, { esperar });

    expect(autorizarComprobante).toHaveBeenCalledTimes(2);
    expect(esperar).toHaveBeenCalledTimes(1);
    expect(estados()).toEqual(["AUTORIZADO"]);
  });

  it("serie ocupada de forma persistente: tras los reintentos queda OMITIDO", async () => {
    armarBaseEnMemoria([1]);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      estadoVisible: "No",
      motivo: "SERIE_OCUPADA",
    } as any);

    await procesarTramo(900n, { esperar: async () => {} });

    expect(autorizarComprobante).toHaveBeenCalledTimes(3);
    expect(estados()).toEqual(["OMITIDO"]);
    expect(items[0].Motivo).toMatch(/serie ocupada/i);
  });

  it("no reintenta un ítem que quedó Por verificar aunque el motivo sea LEASE_PERDIDO (pudo haberse enviado)", async () => {
    armarBaseEnMemoria([1]);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      estadoVisible: "Por verificar",
      motivo: "LEASE_PERDIDO",
      errores: "Se perdió el turno",
    } as any);

    await procesarTramo(900n, { esperar: async () => {} });

    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    expect(estados()).toEqual(["POR_VERIFICAR"]);
  });

  it("si el iniciador perdió el permiso sobre la sucursal, el ítem no se procesa", async () => {
    armarBaseEnMemoria([1, 2]);
    comprobantes.get("2")!.SucursalId = 6n; // sin acceso (ver mock de resolverAutorizacionFiscal)
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());

    await procesarTramo(900n);

    expect(vi.mocked(autorizarComprobante).mock.calls.map((c) => c[0])).toEqual([1n]);
    expect(estados()).toEqual(["AUTORIZADO", "OMITIDO"]);
    expect(items[1].Motivo).toMatch(/ya no tiene permiso/i);
  });

  it("si el lote perdió a su iniciador (usuario dado de baja), no procesa nada", async () => {
    armarBaseEnMemoria([1]);
    lote.UsuarioIniciadorId = null;

    await procesarTramo(900n);

    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(estados()).toEqual(["OMITIDO"]);
  });

  it("un comprobante sin sucursal o eliminado se omite con motivo", async () => {
    armarBaseEnMemoria([1, 2]);
    comprobantes.get("1")!.SucursalId = null;
    comprobantes.delete("2");

    await procesarTramo(900n);

    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(items.map((i) => i.Motivo)).toEqual(["Sin sucursal asignada", "Comprobante no encontrado"]);
  });

  it("si autorizarComprobante lanza, relee la factura electrónica y no asume que no se envió", async () => {
    armarBaseEnMemoria([1, 2, 3]);
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("boom"));
    db.facturaElectronica.findFirst
      .mockResolvedValueOnce({ Estado: "PENDIENTE", EstadoTecnico: "SOLICITANDO", CAE: null, CbteNumero: 9, IntentoVigenteId: 3n })
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("base caída"));

    const r = await procesarTramo(900n);

    expect(r.estado).toBe("FINALIZADO");
    // con reserva viva: Por verificar; sin factura: omitido (nunca se envió); sin poder leer: Por verificar
    expect(estados()).toEqual(["POR_VERIFICAR", "OMITIDO", "POR_VERIFICAR"]);
    expect(items[0].IntentoId).toBe(3n);
  });

  it("no abre ninguna transacción mientras procesa (nada abierto durante ARCA)", async () => {
    armarBaseEnMemoria([1, 2]);
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());

    await procesarTramo(900n);

    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("nunca crea ni borra facturas electrónicas ni IVA", async () => {
    armarBaseEnMemoria([1, 2]);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      estadoVisible: "Rechazada",
      errores: "x",
    } as any);

    await procesarTramo(900n);

    expect(db.facturaElectronica.create).not.toHaveBeenCalled();
    expect(db.facturaElectronica.delete).not.toHaveBeenCalled();
    expect(db.facturaElectronica.deleteMany).not.toHaveBeenCalled();
    expect(db.facturaElectronicaIva.deleteMany).not.toHaveBeenCalled();
  });

  it("un ítem reclamado por otro (zombi) se saltea sin autorizarlo dos veces", async () => {
    armarBaseEnMemoria([1, 2]);
    const reclamo = db.loteAutorizacionFiscalItem.updateMany.getMockImplementation();
    let primero = true;
    db.loteAutorizacionFiscalItem.updateMany.mockImplementation(async (args: any) => {
      // el primer reclamo del ítem 1000 lo pierde: otro procesador lo tomó antes
      if (primero && args.data.Estado === "PROCESANDO" && args.where.Id === 1000n) {
        primero = false;
        items[0].Estado = "PROCESANDO";
        return { count: 0 };
      }
      return reclamo!(args);
    });
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());

    await procesarTramo(900n);

    expect(vi.mocked(autorizarComprobante).mock.calls.map((c) => c[0])).toEqual([2n]);
  });

  it("presupuesto agotado con pendientes: suelta el lease y dispara la continuación firmada", async () => {
    armarBaseEnMemoria([1, 2, 3]);
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());
    const continuar = vi.fn().mockResolvedValue(true);

    // cada lectura del reloj avanza 10 s: con 15 s de presupuesto entran 2 ítems
    const r = await procesarTramo(900n, {
      origen: "https://app.test",
      presupuestoMs: 15_000,
      ahoraMs: reloj(10_000),
      continuar,
    });

    expect(r.estado).toBe("CONTINUA");
    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    expect(estados().filter((e) => e === "PENDIENTE").length).toBeGreaterThan(0);
    expect(lote.LeaseOwner).toBeNull();
    expect(lote.EstadoGeneral).toBe("PROCESANDO");
    expect(continuar).toHaveBeenCalledWith(900n, "https://app.test");
  });

  it("la continuación se dispara después de soltar el lease (para que el siguiente tramo pueda tomarlo)", async () => {
    armarBaseEnMemoria([1, 2]);
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());
    let leaseAlContinuar: string | null | undefined;
    const continuar = vi.fn(async () => {
      leaseAlContinuar = lote.LeaseOwner;
      return true;
    });

    await procesarTramo(900n, {
      origen: "https://app.test",
      presupuestoMs: 5_000,
      ahoraMs: reloj(10_000),
      continuar,
    });

    expect(leaseAlContinuar).toBeNull();
  });

  it("con pendientes y sin origen para continuar: queda PAUSADO sin lease (lo retoma la consulta o el cron)", async () => {
    armarBaseEnMemoria([1, 2]);
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());
    const continuar = vi.fn();

    const r = await procesarTramo(900n, {
      origen: null,
      presupuestoMs: 5_000,
      ahoraMs: reloj(10_000),
      continuar,
    });

    expect(r.estado).toBe("PAUSADO");
    expect(continuar).not.toHaveBeenCalled();
    expect(lote.LeaseOwner).toBeNull();
    expect(estados()).toEqual(["PENDIENTE", "PENDIENTE"]);
  });

  it("si la continuación falla, queda PAUSADO", async () => {
    armarBaseEnMemoria([1, 2]);
    const continuar = vi.fn().mockResolvedValue(false);

    const r = await procesarTramo(900n, {
      origen: "https://app.test",
      presupuestoMs: 5_000,
      ahoraMs: reloj(10_000),
      continuar,
    });

    expect(r.estado).toBe("PAUSADO");
  });

  it("al terminar todo no dispara continuación", async () => {
    armarBaseEnMemoria([1]);
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());
    const continuar = vi.fn();

    const r = await procesarTramo(900n, { origen: "https://app.test", continuar });

    expect(r.estado).toBe("FINALIZADO");
    expect(continuar).not.toHaveBeenCalled();
  });

  it("si pierde el lease a mitad de tramo (lo tomó otro), corta sin tocar el lote", async () => {
    armarBaseEnMemoria([1, 2]);
    vi.mocked(autorizarComprobante).mockImplementation((async () => {
      // mientras autoriza, vence el lease y lo toma otro procesador
      lote.LeaseOwner = "otro";
      return autorizado();
    }) as never);

    const r = await procesarTramo(900n);

    expect(r.estado).toBe("LEASE_PERDIDO");
    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    expect(lote.LeaseOwner).toBe("otro");
    expect(lote.EstadoGeneral).toBe("PROCESANDO");
  });

  it("si termina un ítem después de que otro tramo cerró el lote, los contadores se recalculan desde los ítems (sin tocar estado ni lease)", async () => {
    armarBaseEnMemoria([1, 2]);
    vi.mocked(autorizarComprobante).mockImplementation((async () => {
      // mientras este tramo autoriza el ítem 1, otro tramo tomó el lote, resolvió el ítem 2 y lo cerró
      // dejando el ítem 1 contado como omitido
      items[1].Estado = "AUTORIZADO";
      items[1].FechaProcesado = new Date();
      Object.assign(lote, {
        EstadoGeneral: "FINALIZADO",
        LeaseOwner: null,
        LeaseExpiraEn: null,
        Autorizados: 1,
        Omitidos: 1,
        Pendientes: 0,
        CantidadProcesada: 2,
      });
      return autorizado();
    }) as never);

    const r = await procesarTramo(900n);

    expect(r.estado).toBe("LEASE_PERDIDO");
    expect(estados()).toEqual(["AUTORIZADO", "AUTORIZADO"]);
    expect(lote).toMatchObject({
      Autorizados: 2,
      Omitidos: 0,
      Rechazados: 0,
      PorVerificar: 0,
      Pendientes: 0,
      CantidadProcesada: 2,
      EstadoGeneral: "FINALIZADO",
      LeaseOwner: null,
    });
  });

  it("recalcularContadoresLote: si un ítem cambia mientras escribe, relee y reescribe hasta converger", async () => {
    armarBaseEnMemoria([1, 2]);
    items[0].Estado = "AUTORIZADO";
    items[0].FechaProcesado = new Date();
    let cambio = false;
    db.loteAutorizacionFiscalItem.findMany.mockImplementation(async ({ where }: any) => {
      // tras la primera escritura, otro tramo termina un ítem antes de la relectura
      if (!cambio && db.loteAutorizacionFiscal.updateMany.mock.calls.length === 1) {
        cambio = true;
        items[1].Estado = "RECHAZADO";
        items[1].FechaProcesado = new Date();
      }
      return filtrarItems(where).map((i) => ({ ...i }));
    });

    const progreso = await recalcularContadoresLote(900n);

    expect(progreso).toMatchObject({ autorizados: 1, rechazados: 1, pendientes: 0 });
    expect(lote).toMatchObject({ Autorizados: 1, Rechazados: 1, Pendientes: 0, CantidadProcesada: 2 });
  });

  it("no toma un lote cerrado: LEASE_NO_TOMADO sin procesar", async () => {
    armarBaseEnMemoria([1]);
    lote.EstadoGeneral = "CANCELADO";

    expect(await procesarTramo(900n)).toEqual({ estado: "LEASE_NO_TOMADO", procesados: 0 });
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("los ítems cancelados no se procesan y el lote termina CANCELADO", async () => {
    armarBaseEnMemoria([1, 2, 3]);
    items[1].Estado = "CANCELADO";
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());

    const r = await procesarTramo(900n);

    expect(r.estado).toBe("FINALIZADO");
    expect(vi.mocked(autorizarComprobante).mock.calls.map((c) => c[0])).toEqual([1n, 3n]);
    expect(lote.EstadoGeneral).toBe("CANCELADO");
  });

  it("un error de base a mitad de tramo no lanza: queda PAUSADO", async () => {
    armarBaseEnMemoria([1]);
    db.loteAutorizacionFiscalItem.findFirst.mockRejectedValue(new Error("base caída"));

    await expect(procesarTramo(900n)).resolves.toMatchObject({ estado: "PAUSADO" });
  });
});

// ---------------------------------------------------------------------------
// Firma, origen, continuación y after()
// ---------------------------------------------------------------------------

describe("firmaInternaValida", () => {
  const req = (headers: Record<string, string>) => ({ headers: new Headers(headers) });

  it("con CRON_SECRET exige 'Bearer <secreto>'", () => {
    vi.stubEnv("CRON_SECRET", "s3cr3to");
    expect(firmaInternaValida(req({ authorization: "Bearer s3cr3to" }))).toBe(true);
    expect(firmaInternaValida(req({ authorization: "Bearer otro" }))).toBe(false);
    expect(firmaInternaValida(req({ authorization: "s3cr3to" }))).toBe(false);
    expect(firmaInternaValida(req({}))).toBe(false);
  });

  it("con CRON_SECRET no deja pasar a localhost sin firma", () => {
    vi.stubEnv("CRON_SECRET", "s3cr3to");
    expect(firmaInternaValida(req({ host: "localhost:3000" }))).toBe(false);
  });

  it("sin CRON_SECRET sólo acepta localhost en desarrollo", () => {
    vi.stubEnv("CRON_SECRET", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(firmaInternaValida(req({ host: "localhost:3000" }))).toBe(true);
    expect(firmaInternaValida(req({ host: "127.0.0.1:3000" }))).toBe(true);
    expect(firmaInternaValida(req({ host: "app.puntox.com.ar" }))).toBe(false);
  });

  it("sin CRON_SECRET fuera de desarrollo rechaza aunque el Host diga localhost", () => {
    vi.stubEnv("CRON_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(firmaInternaValida(req({ host: "localhost:3000" }))).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL", "1");
    expect(firmaInternaValida(req({ host: "localhost:3000" }))).toBe(false);
  });
});

describe("origenInterno", () => {
  const req = (host: string) =>
    ({ headers: new Headers({ host }), nextUrl: { origin: `http://${host}` } }) as any;

  it("en producción usa el dominio de producción de Vercel, no el Host del pedido", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "www.puntox.com.ar");
    expect(origenInterno(req("atacante.example"))).toBe("https://www.puntox.com.ar");
  });

  it("fuera de producción usa el dominio del deployment", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", "puntox-abc.vercel.app");
    expect(origenInterno(req("atacante.example"))).toBe("https://puntox-abc.vercel.app");
  });

  it("en desarrollo usa localhost", () => {
    vi.stubEnv("VERCEL_URL", "");
    vi.stubEnv("VERCEL_ENV", "");
    expect(origenInterno(req("localhost:3000"))).toBe("http://localhost:3000");
  });

  it("sin entorno de Vercel y con un host externo, no hay origen (nunca se manda el secreto a un Host ajeno)", () => {
    vi.stubEnv("VERCEL_URL", "");
    vi.stubEnv("VERCEL_ENV", "");
    expect(origenInterno(req("atacante.example"))).toBeNull();
  });
});

describe("dispararContinuacion", () => {
  it("llama a la ruta de continuación del lote con Bearer CRON_SECRET", async () => {
    vi.stubEnv("CRON_SECRET", "s3cr3to");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    vi.stubGlobal("fetch", fetchMock);

    expect(await dispararContinuacion(900n, "https://app.test")).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0];
    expect(url).toBe("https://app.test/api/facturacion/lotes/900/continuar");
    expect(opciones.method).toBe("POST");
    expect(opciones.headers).toEqual({ Authorization: "Bearer s3cr3to" });
  });

  it("una respuesta no 2xx o un error de red devuelve false sin lanzar", async () => {
    vi.stubEnv("CRON_SECRET", "s3cr3to");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    expect(await dispararContinuacion(900n, "https://app.test")).toBe(false);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("red caída")));
    expect(await dispararContinuacion(900n, "https://app.test")).toBe(false);
  });
});

describe("programarTramoLote", () => {
  it("agenda el tramo con after() y no procesa antes de responder", () => {
    armarBaseEnMemoria([1]);

    expect(programarTramoLote(900n, "https://app.test")).toBe(true);

    expect(after).toHaveBeenCalledTimes(1);
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("el callback de after() corre un tramo del lote", async () => {
    armarBaseEnMemoria([1]);
    vi.mocked(autorizarComprobante).mockResolvedValue(autorizado());
    let callback: (() => Promise<void>) | undefined;
    vi.mocked(after).mockImplementation(((fn: () => Promise<void>) => {
      callback = fn;
    }) as never);

    programarTramoLote(900n, null);
    await callback!();

    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    expect(estados()).toEqual(["AUTORIZADO"]);
  });

  it("fuera de un request real (after lanza) devuelve false sin romper", () => {
    vi.mocked(after).mockImplementation((() => {
      throw new Error("fuera de request");
    }) as never);
    expect(programarTramoLote(900n, null)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// leerLote, cancelarLote y lotesFrenados
// ---------------------------------------------------------------------------

describe("leerLote", () => {
  const filaItem = (id: number, sucursalId: bigint | null, estado = "AUTORIZADO") => ({
    ComprobanteId: BigInt(id),
    Orden: id,
    Estado: estado,
    Motivo: null,
    IntentoId: null,
    FechaProcesado: new Date("2026-12-13T12:00:00Z"),
    Comprobante: { Numero: id * 10, TipoComprobante: 2, SucursalId: sucursalId },
  });
  const loteFila = (o: Record<string, unknown> = {}) => ({
    Id: 900n,
    TipoAccion: "SOLICITUD_MASIVA",
    EstadoGeneral: "PROCESANDO",
    UsuarioIniciadorId: 7n,
    FechaCreacion: new Date("2026-12-13T11:00:00Z"),
    FechaFinalizacion: null,
    LeaseExpiraEn: new Date("2099-01-01T00:00:00Z"),
    ...o,
  });

  it("filtra por el comercio de la sesión", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue(null);
    expect(await leerLote(SESION, 900n)).toBeNull();
    expect(db.loteAutorizacionFiscal.findFirst.mock.calls[0][0].where).toEqual({ Id: 900n, TenantId: 1n });
  });

  it("muestra sólo los ítems de las sucursales accesibles y calcula el progreso sobre ellos", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue(loteFila());
    db.loteAutorizacionFiscalItem.findMany.mockResolvedValue([
      filaItem(1, 5n),
      filaItem(2, 6n), // sin acceso
      filaItem(3, 5n, "RECHAZADO"),
    ]);

    const r = await leerLote(SESION, 900n);

    expect(r!.items.map((i) => i.comprobanteId)).toEqual([1n, 3n]);
    expect(r!.progreso).toMatchObject({ total: 2, autorizados: 1, rechazados: 1 });
    expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(expect.anything(), {
      tenantId: 1,
      usuarioId: 7,
      sucursalId: 6n,
    });
  });

  it("sin acceso a ninguna sucursal del lote: null (404), sin revelar que existe", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue(loteFila());
    db.loteAutorizacionFiscalItem.findMany.mockResolvedValue([filaItem(1, 6n)]);

    expect(await leerLote(SESION, 900n)).toBeNull();
  });

  it("un comprobante sin sucursal sólo lo ven ADMINISTRADOR y SUPERADMIN", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue(loteFila());
    db.loteAutorizacionFiscalItem.findMany.mockResolvedValue([filaItem(1, null)]);

    expect(await leerLote(SESION, 900n)).toBeNull();
    expect((await leerLote({ ...SESION, isAdministrador: true }, 900n))!.items).toHaveLength(1);
    expect((await leerLote({ ...SESION, isSuperAdmin: true }, 900n))!.items).toHaveLength(1);
  });

  it("marca el lote como frenado si tiene pendientes y el lease venció", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue(
      loteFila({ LeaseExpiraEn: new Date("2026-12-13T11:30:00Z") }),
    );
    db.loteAutorizacionFiscalItem.findMany.mockResolvedValue([
      filaItem(1, 5n),
      { ...filaItem(2, 5n, "PENDIENTE"), FechaProcesado: null },
    ]);

    const r = await leerLote(SESION, 900n, new Date("2026-12-13T12:00:00Z"));

    expect(r!.frenado).toBe(true);
    expect(r!.progreso.pendientes).toBe(1);
  });

  it("con el lease vigente no está frenado", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue(loteFila());
    db.loteAutorizacionFiscalItem.findMany.mockResolvedValue([
      { ...filaItem(2, 5n, "PENDIENTE"), FechaProcesado: null },
    ]);

    expect((await leerLote(SESION, 900n))!.frenado).toBe(false);
  });
});

describe("cancelarLote", () => {
  const pendiente = (id: number, sucursalId: bigint | null) => ({
    Id: BigInt(id),
    Comprobante: { SucursalId: sucursalId },
  });

  it("lote inexistente en el comercio: encontrado false", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue(null);
    expect(await cancelarLote(SESION, 900n)).toEqual({ cancelados: 0, encontrado: false });
    expect(db.loteAutorizacionFiscal.findFirst.mock.calls[0][0].where).toEqual({ Id: 900n, TenantId: 1n });
  });

  it("un lote ya cerrado no cambia", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue({ Id: 900n, EstadoGeneral: "FINALIZADO" });
    expect(await cancelarLote(SESION, 900n)).toEqual({ cancelados: 0, encontrado: true });
    expect(db.loteAutorizacionFiscalItem.updateMany).not.toHaveBeenCalled();
  });

  it("cancela SÓLO ítems PENDIENTE (condicional por estado) de las sucursales que gestiona", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue({ Id: 900n, EstadoGeneral: "PROCESANDO" });
    db.loteAutorizacionFiscalItem.findMany
      .mockResolvedValueOnce([pendiente(1, 5n), pendiente(2, 6n), pendiente(3, 5n)])
      .mockResolvedValueOnce([
        { Estado: "AUTORIZADO", FechaProcesado: new Date() },
        { Estado: "PROCESANDO", FechaProcesado: null },
        { Estado: "CANCELADO", FechaProcesado: null },
      ]);
    db.loteAutorizacionFiscalItem.updateMany.mockResolvedValue({ count: 2 });
    db.loteAutorizacionFiscal.updateMany.mockResolvedValue({ count: 0 });

    const r = await cancelarLote(SESION, 900n);

    expect(r).toEqual({ cancelados: 2, encontrado: true });
    // sólo mira ítems PENDIENTE
    expect(db.loteAutorizacionFiscalItem.findMany.mock.calls[0][0].where).toEqual({
      LoteId: 900n,
      Estado: "PENDIENTE",
    });
    // y el update vuelve a exigir PENDIENTE: lo que el tramo reclamó entre medio no se cancela
    expect(db.loteAutorizacionFiscalItem.updateMany).toHaveBeenCalledWith({
      where: { Id: { in: [1n, 3n] }, Estado: "PENDIENTE" },
      data: { Estado: "CANCELADO", Motivo: "Cancelado antes de procesarse" },
    });
    // queda un ítem PROCESANDO: el lote no se cierra acá
    expect(db.loteAutorizacionFiscal.updateMany).not.toHaveBeenCalled();
  });

  it("si no queda nada en curso y no hay lease vivo, el lote queda CANCELADO", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue({ Id: 900n, EstadoGeneral: "PENDIENTE" });
    db.loteAutorizacionFiscalItem.findMany
      .mockResolvedValueOnce([pendiente(1, 5n)])
      .mockResolvedValueOnce([
        { Estado: "AUTORIZADO", FechaProcesado: new Date() },
        { Estado: "CANCELADO", FechaProcesado: null },
      ]);
    db.loteAutorizacionFiscalItem.updateMany.mockResolvedValue({ count: 1 });
    db.loteAutorizacionFiscal.updateMany.mockResolvedValue({ count: 1 });

    await cancelarLote(SESION, 900n, new Date("2026-12-13T12:00:00Z"));

    const arg = db.loteAutorizacionFiscal.updateMany.mock.calls[0][0];
    expect(arg.data).toMatchObject({ EstadoGeneral: "CANCELADO", Pendientes: 0, Autorizados: 1 });
    expect(arg.where.OR).toEqual(
      expect.arrayContaining([{ LeaseOwner: null }, { LeaseExpiraEn: null }]),
    );
  });

  it("un comprobante sin sucursal sólo lo cancela ADMINISTRADOR o SUPERADMIN", async () => {
    db.loteAutorizacionFiscal.findFirst.mockResolvedValue({ Id: 900n, EstadoGeneral: "PENDIENTE" });
    db.loteAutorizacionFiscalItem.findMany.mockResolvedValue([pendiente(1, null)]);
    db.loteAutorizacionFiscalItem.updateMany.mockResolvedValue({ count: 1 });
    db.loteAutorizacionFiscal.updateMany.mockResolvedValue({ count: 0 });

    await cancelarLote(SESION, 900n);
    expect(db.loteAutorizacionFiscalItem.updateMany).not.toHaveBeenCalled();

    await cancelarLote({ ...SESION, isAdministrador: true }, 900n);
    expect(db.loteAutorizacionFiscalItem.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe("lotesFrenados", () => {
  it("busca lotes abiertos con pendientes, sin lease vigente y sin movimiento reciente", async () => {
    db.loteAutorizacionFiscal.findMany.mockResolvedValue([{ Id: 1n }, { Id: 2n }]);
    const ahora = new Date("2026-12-13T12:00:00Z");

    expect(await lotesFrenados(ahora, 10)).toEqual([1n, 2n]);

    const arg = db.loteAutorizacionFiscal.findMany.mock.calls[0][0];
    expect(arg.where.EstadoGeneral).toEqual({ in: ["PENDIENTE", "PROCESANDO"] });
    expect(arg.where.FechaActualizacion).toEqual({ lte: new Date("2026-12-13T11:55:00Z") });
    expect(arg.where.OR).toEqual([{ LeaseExpiraEn: null }, { LeaseExpiraEn: { lte: ahora } }]);
    expect(arg.where.Items).toEqual({ some: { Estado: { in: ["PENDIENTE", "PROCESANDO"] } } });
    expect(arg.take).toBe(10);
  });
});
