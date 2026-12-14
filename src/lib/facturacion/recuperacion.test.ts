/**
 * Tests de Verificar, Recuperar y Resolver (SPEC-FISC-003 T07, §9.2 de la spec).
 *
 * Sin base: Prisma, el coordinador de series (`serieFiscal`, ya probado en su propio archivo) y
 * ARCA van mockeados. Las clases de error y `sanitizarJson` son las reales. El matching
 * canónico tiene sus propios tests en `matchingArca.test.ts`; acá se prueba el flujo:
 * qué lee, qué escribe, qué NUNCA escribe, y los permisos de cada acción.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { tomarFotoComprobante } from "@/lib/comprobantes/datosImpresion";
import {
  adquirirLease,
  consolidar,
  liberarLease,
  liberarReservaConEvidencia,
  marcarInconsistente,
  reservarNumero,
  SerieOcupadaError,
  LeasePerdidoError,
} from "@/lib/facturacion/serieFiscal";
import {
  autorizarVoucher,
  consultarComprobanteCrudo,
  getArcaConfig,
  getUltimoComprobanteAutorizado,
  type VoucherData,
} from "@/lib/services/arca.service";
import { ArcaTransporteError } from "@/lib/services/wsfev1.client";
import {
  ACCIONES_RESOLUCION,
  recuperarAutorizacion,
  resolverInconsistencia,
  verificarEnArca,
} from "./recuperacion";

vi.mock("@/DB/prisma", () => {
  const prismaMock: Record<string, any> = {
    facturaElectronica: {
      findFirst: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    facturaElectronicaIva: { deleteMany: vi.fn(), createMany: vi.fn() },
    intentoFacturaElectronica: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      aggregate: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    eventoIntentoFiscal: { create: vi.fn(), findMany: vi.fn(), update: vi.fn(), delete: vi.fn() },
    serieFiscal: { update: vi.fn(), updateMany: vi.fn() },
  };
  prismaMock.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(prismaMock));
  return { default: prismaMock };
});
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue({}),
}));
vi.mock("@/lib/facturacion/serieFiscal", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/facturacion/serieFiscal")>();
  return {
    ...real,
    adquirirLease: vi.fn(),
    consolidar: vi.fn(),
    liberarLease: vi.fn(),
    marcarInconsistente: vi.fn(),
    liberarReservaConEvidencia: vi.fn(),
    reservarNumero: vi.fn(),
  };
});
vi.mock("@/lib/services/arca.service", () => ({
  getArcaConfig: vi.fn(),
  consultarComprobanteCrudo: vi.fn(),
  getUltimoComprobanteAutorizado: vi.fn(),
  autorizarVoucher: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Datos de prueba
// ---------------------------------------------------------------------------

const TENANT = 7n;
const COMPROBANTE = 1000n;
const USUARIO = 55n;
const SERIE_ID = 10n;
const FENCE = 4n;
const INTENTO_ID = 500n;
const FE_ID = 70n;
const NUMERO = 120;

/** Payload congelado: Factura B de $1210 a Consumidor Final, número 120, PV 4. */
const PAYLOAD: VoucherData = {
  CantReg: 1,
  PtoVta: 4,
  CbteTipo: 6,
  Concepto: 1,
  DocTipo: 99,
  DocNro: 0,
  CbteDesde: NUMERO,
  CbteHasta: NUMERO,
  CbteFch: "20261211",
  ImpTotal: 1210,
  ImpTotConc: 0,
  ImpNeto: 1000,
  ImpOpEx: 0,
  ImpIVA: 210,
  ImpTrib: 0,
  MonId: "PES",
  MonCotiz: 1,
  CondicionIVAReceptorId: 5,
  Iva: [{ Id: 5, BaseImp: 1000, Importe: 210 }],
};

const intento = (extra: Record<string, unknown> = {}) => ({
  Id: INTENTO_ID,
  FacturaElectronicaId: FE_ID,
  SerieFiscalId: SERIE_ID,
  EstadoIntento: "RESULTADO_INCIERTO",
  CuitEmisor: "20123456786",
  EntornoProduccion: true,
  PuntoVenta: 4,
  CbteTipo: 6,
  CbteNumero: NUMERO,
  CbteFch: new Date("2026-12-11T00:00:00Z"),
  PayloadNormalizado: PAYLOAD,
  SerieFiscal: { LeaseExpiraEn: null },
  ...extra,
});

const fe = (extra: Record<string, unknown> = {}) => ({
  Id: FE_ID,
  Estado: "PENDIENTE",
  EstadoTecnico: "RESULTADO_INCIERTO",
  CAE: null,
  CAEFchVto: null,
  CbteNumero: NUMERO,
  ...extra,
});

/** `FECompConsultar` igual al comprobante solicitado. */
const resultGet = (extra: Record<string, unknown> = {}) => ({
  Concepto: 1,
  DocTipo: 99,
  DocNro: 0,
  CbteDesde: NUMERO,
  CbteHasta: NUMERO,
  CbteFch: "20261211",
  ImpTotal: 1210,
  ImpTotConc: 0,
  ImpNeto: 1000,
  ImpOpEx: 0,
  ImpTrib: 0,
  ImpIVA: 210,
  MonId: "PES",
  MonCotiz: 1,
  Resultado: "A",
  CodAutorizacion: "75123456789012",
  EmisionTipo: "CAE",
  FchVto: "20261221",
  FchProceso: "20261211233015",
  Iva: { AlicIva: [{ Id: 5, BaseImp: 1000, Importe: 210 }] },
  ...extra,
});

const encontrada = (rg: Record<string, unknown>) =>
  ({ existe: true, resultGet: rg, errores: [], eventos: [], respuesta: { ResultGet: rg } }) as any;

const inexistente = () =>
  ({
    existe: false,
    resultGet: null,
    errores: [{ Code: 602, Msg: "No existen datos" }],
    eventos: [],
    respuesta: { Errors: { Err: { Code: 602 } } },
  }) as any;

const transporte = (code: "TIMEOUT" | "HTTP" | "RED" = "TIMEOUT") =>
  new ArcaTransporteError("ARCA no respondió", { code, etapa: "WSFE", operacion: "FECompConsultar" });

function preparar(opciones: {
  consulta?: unknown;
  intento?: Record<string, unknown> | null;
  fe?: Record<string, unknown> | null;
  config?: Record<string, unknown> | null;
}) {
  vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(
    (opciones.fe === undefined ? fe() : opciones.fe) as any,
  );
  vi.mocked(prisma.intentoFacturaElectronica.findFirst).mockResolvedValue(
    (opciones.intento === undefined ? intento() : opciones.intento) as any,
  );
  vi.mocked(getArcaConfig).mockResolvedValue(
    (opciones.config === undefined
      ? { cuit: 20123456786, cert: "CERT-SECRETO", key: "KEY-SECRETA", production: true }
      : opciones.config) as any,
  );
  vi.mocked(consultarComprobanteCrudo).mockResolvedValue((opciones.consulta ?? encontrada(resultGet())) as any);
}

/** Ni el servicio ni el coordinador escribieron nada en la factura, el intento original o la serie. */
function estadoIntacto() {
  expect(consolidar).not.toHaveBeenCalled();
  expect(marcarInconsistente).not.toHaveBeenCalled();
  expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
  expect(reservarNumero).not.toHaveBeenCalled();
  expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
  expect(prisma.intentoFacturaElectronica.update).not.toHaveBeenCalled();
}

/** Nada se borra jamás. */
function nadaSeBorro() {
  expect(prisma.facturaElectronica.delete).not.toHaveBeenCalled();
  expect(prisma.facturaElectronica.deleteMany).not.toHaveBeenCalled();
  expect(prisma.facturaElectronicaIva.deleteMany).not.toHaveBeenCalled();
  expect(prisma.intentoFacturaElectronica.delete).not.toHaveBeenCalled();
  expect(prisma.intentoFacturaElectronica.deleteMany).not.toHaveBeenCalled();
  expect(prisma.eventoIntentoFiscal.delete).not.toHaveBeenCalled();
}

/** No se emitió ni se pidió nada nuevo a ARCA. */
function sinEmision() {
  expect(autorizarVoucher).not.toHaveBeenCalled();
  expect(reservarNumero).not.toHaveBeenCalled();
}

/** JSON.stringify que tolera BigInt (en la app lo hace el `toJSON` global de prisma). */
const texto = (valor: unknown) => JSON.stringify(valor, (_k, v) => (typeof v === "bigint" ? v.toString() : v));

const registroCreado = () =>
  vi.mocked(prisma.intentoFacturaElectronica.create).mock.calls[0][0].data as Record<string, any>;
const eventoCreado = () =>
  vi.mocked(prisma.eventoIntentoFiscal.create).mock.calls[0][0].data as Record<string, any>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(adquirirLease).mockResolvedValue({ serieId: SERIE_ID, fence: FENCE });
  vi.mocked(liberarLease).mockResolvedValue(true);
  vi.mocked(consolidar).mockImplementation((async (_db: unknown, p: any) => ({
    tardia: false,
    tipo: p.resultado.tipo,
    intentoId: p.intentoId,
    tenantId: TENANT,
    comprobanteId: COMPROBANTE,
    facturaElectronicaId: FE_ID,
    cbteNumero: NUMERO,
    estadoIntento: "AUTORIZADO",
  })) as any);
  vi.mocked(marcarInconsistente).mockImplementation((async (_db: unknown, p: any) => ({
    intentoId: p.intentoId,
    comprobanteId: COMPROBANTE,
    facturaElectronicaId: FE_ID,
  })) as any);
  vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(NUMERO - 1);
  vi.mocked(tomarFotoComprobante).mockResolvedValue({} as any);
  vi.mocked(prisma.intentoFacturaElectronica.aggregate).mockResolvedValue({ _max: { IntentoNumero: 1 } } as any);
  vi.mocked(prisma.intentoFacturaElectronica.create).mockResolvedValue({ Id: 900n } as any);
  vi.mocked(prisma.eventoIntentoFiscal.create).mockResolvedValue({ Id: 800n } as any);
  vi.mocked(prisma.intentoFacturaElectronica.findMany).mockResolvedValue([]);
  vi.mocked(prisma.eventoIntentoFiscal.findMany).mockResolvedValue([]);
});

// ===========================================================================
// verificarEnArca
// ===========================================================================

describe("verificarEnArca — sólo lectura", () => {
  it("coincide: informa AUTORIZADO_EN_ARCA_COINCIDE con el detalle campo por campo, sin consolidar ni cambiar el estado", async () => {
    preparar({});

    const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    expect(r).toMatchObject({
      estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE",
      comprobanteId: COMPROBANTE,
      intentoId: INTENTO_ID,
      facturaElectronicaId: FE_ID,
      cbteNumero: NUMERO,
      estadoVisible: "Por verificar",
      eventoId: 800n,
    });
    expect(r.detalle?.veredicto).toBe("COINCIDE");
    expect(r.detalle?.campos.find((c) => c.campo === "ImpTotal")).toMatchObject({
      enviado: 121000,
      devuelto: 121000,
      comparable: true,
      resultado: "IGUAL",
    });
    expect(r.mensaje).toContain("Recuperar");
    // la verificación no toca nada
    estadoIntacto();
    sinEmision();
    nadaSeBorro();
  });

  it("no adquiere lease ni lo libera, no llama FECAESolicitar y NO cuenta como intento de emisión", async () => {
    preparar({});

    await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    expect(adquirirLease).not.toHaveBeenCalled();
    expect(liberarLease).not.toHaveBeenCalled();
    expect(autorizarVoucher).not.toHaveBeenCalled();
    // ningún intento nuevo ni se numera: sólo un evento append-only
    expect(prisma.intentoFacturaElectronica.create).not.toHaveBeenCalled();
    expect(prisma.intentoFacturaElectronica.aggregate).not.toHaveBeenCalled();
    expect(prisma.eventoIntentoFiscal.create).toHaveBeenCalledTimes(1);
  });

  it("registra un evento de VERIFICACION sobre el intento, con el usuario y el resultado sanitizado", async () => {
    preparar({
      consulta: encontrada(resultGet({ token: "TOKEN-SECRETO", Sign: "SIGN-SECRETO" })),
    });

    await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    const evento = eventoCreado();
    expect(evento).toMatchObject({
      TenantId: TENANT,
      IntentoId: INTENTO_ID,
      Tipo: "VERIFICACION",
      Resultado: "COINCIDE",
      UsuarioId: USUARIO,
    });
    expect(evento.Evidencia.identidadCongelada).toEqual({
      cuitEmisor: "20123456786",
      entornoProduccion: true,
      puntoVenta: 4,
      cbteTipo: 6,
      cbteNumero: NUMERO,
    });
    const serializado = texto(evento);
    for (const secreto of ["TOKEN-SECRETO", "SIGN-SECRETO", "CERT-SECRETO", "KEY-SECRETA"]) {
      expect(serializado).not.toContain(secreto);
    }
  });

  it("consulta ARCA con la identidad congelada del intento (PV, tipo y número) y credenciales de ese comercio", async () => {
    preparar({});

    await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    expect(getArcaConfig).toHaveBeenCalledWith(TENANT, false);
    expect(consultarComprobanteCrudo).toHaveBeenCalledTimes(1);
    expect(vi.mocked(consultarComprobanteCrudo).mock.calls[0].slice(1)).toEqual([4, 6, NUMERO]);
  });

  it("todo lo que lee va acotado al comercio", async () => {
    preparar({});

    await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    expect(vi.mocked(prisma.facturaElectronica.findFirst).mock.calls[0][0]!.where).toEqual({
      ComprobanteId: COMPROBANTE,
      TenantId: TENANT,
    });
    expect(vi.mocked(prisma.intentoFacturaElectronica.findFirst).mock.calls[0][0]!.where).toEqual({
      TenantId: TENANT,
      ComprobanteId: COMPROBANTE,
      EstadoIntento: { in: ["SOLICITANDO", "RESULTADO_INCIERTO", "AUTORIZADO", "INCONSISTENTE"] },
    });
  });

  it("distinto en ARCA: DISTINTO_EN_ARCA con los campos que difieren, y no cambia el estado (eso es de Recuperar)", async () => {
    preparar({ consulta: encontrada(resultGet({ DocTipo: 80, DocNro: 30712345678, ImpTotal: 9999 })) });

    const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    expect(r.estadoObservado).toBe("DISTINTO_EN_ARCA");
    expect(r.detalle?.diferencias).toEqual(expect.arrayContaining(["DocTipo", "DocNro", "ImpTotal"]));
    expect(r.estadoVisible).toBe("Por verificar");
    expect(r.mensaje).toContain("distintos");
    estadoIntacto();
    expect(eventoCreado().Resultado).toBe("DISTINTO");
  });

  it("devuelto sin datos suficientes: NO_CONCLUYENTE (no se afirma ni la coincidencia ni la diferencia)", async () => {
    const rg = resultGet();
    delete (rg as Record<string, unknown>).ImpNeto;
    preparar({ consulta: encontrada(rg) });

    const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    expect(r.estadoObservado).toBe("NO_CONCLUYENTE");
    expect(r.detalle?.veredicto).toBe("AMBIGUO");
    expect(r.mensaje).toContain("ImpNeto");
    estadoIntacto();
  });

  it("no figura aunque el último autorizado sea menor: NO_FIGURA, con el último como dato de apoyo y sin liberar nada", async () => {
    preparar({ consulta: inexistente() });
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(NUMERO - 1);

    const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    expect(r).toMatchObject({ estadoObservado: "NO_FIGURA", ultimoAutorizado: NUMERO - 1, detalle: null });
    expect(r.mensaje).toContain("sigue reservado");
    expect(vi.mocked(getUltimoComprobanteAutorizado).mock.calls[0].slice(1)).toEqual([4, 6]);
    estadoIntacto();
    expect(liberarLease).not.toHaveBeenCalled();
  });

  it("si el último autorizado no se puede obtener, igual informa NO_FIGURA", async () => {
    preparar({ consulta: inexistente() });
    vi.mocked(getUltimoComprobanteAutorizado).mockRejectedValue(new Error("caído"));

    const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    expect(r).toMatchObject({ estadoObservado: "NO_FIGURA", ultimoAutorizado: null });
  });

  it.each([
    ["timeout", transporte("TIMEOUT")],
    ["HTTP 503", transporte("HTTP")],
    ["error genérico", new Error("socket hang up")],
  ])("error transitorio (%s): ERROR_CONSULTA, el estado del comprobante no cambia y se deja el evento", async (_n, error) => {
    preparar({});
    vi.mocked(consultarComprobanteCrudo).mockRejectedValue(error);

    const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

    expect(r).toMatchObject({ estadoObservado: "ERROR_CONSULTA", estadoVisible: "Por verificar", detalle: null });
    expect(r.mensaje).toContain("temporal");
    estadoIntacto();
    expect(eventoCreado().Resultado).toBe("ERROR_CONSULTA");
  });

  it("si no se puede registrar el evento igual devuelve el resultado (el estado ya observado no se pierde)", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    preparar({});
    vi.mocked(prisma.eventoIntentoFiscal.create).mockRejectedValue(new Error("base caída"));

    try {
      const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);
      expect(r.estadoObservado).toBe("AUTORIZADO_EN_ARCA_COINCIDE");
      expect(r.eventoId).toBeUndefined();
    } finally {
      consoleError.mockRestore();
    }
  });

  describe("identidad congelada (escenario de mutación de configuración)", () => {
    it("aunque el administrador cambie el punto de venta de la sucursal a 5, se consulta el PV 4 del intento", async () => {
      // Lo único que lee del comercio es el certificado: el PV de la sucursal ni se consulta
      preparar({});

      await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

      const [, pv, tipo, numero] = vi.mocked(consultarComprobanteCrudo).mock.calls[0];
      expect([pv, tipo, numero]).toEqual([4, 6, NUMERO]);
    });

    it("si el CUIT de la configuración actual ya no es el del intento, NO se consulta con esas credenciales", async () => {
      preparar({ config: { cuit: 30712345678, cert: "c", key: "k", production: true } });

      const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

      expect(r.estadoObservado).toBe("ERROR_CONSULTA");
      expect(r.mensaje).toContain("no coinciden");
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
    });

    it("si el entorno (producción/homologación) cambió tampoco se consulta", async () => {
      preparar({ config: { cuit: 20123456786, cert: "c", key: "k", production: false } });

      const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

      expect(r.estadoObservado).toBe("ERROR_CONSULTA");
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
    });

    it("sin certificados cargados o con la configuración ilegible: ERROR_CONSULTA, sin lanzar", async () => {
      preparar({ config: null });
      expect((await verificarEnArca(COMPROBANTE, TENANT, USUARIO)).estadoObservado).toBe("ERROR_CONSULTA");

      vi.mocked(getArcaConfig).mockRejectedValue(new Error("Error al desencriptar certificados AFIP"));
      const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);
      expect(r.estadoObservado).toBe("ERROR_CONSULTA");
      expect(r.mensaje).toContain("desencriptar");
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
    });
  });

  describe("estado visible según el intento", () => {
    it("SOLICITANDO con el lease vigente: Procesando; vencido: Por verificar", async () => {
      preparar({
        intento: intento({ EstadoIntento: "SOLICITANDO", SerieFiscal: { LeaseExpiraEn: new Date(Date.now() + 30_000) } }),
      });
      expect((await verificarEnArca(COMPROBANTE, TENANT, USUARIO)).estadoVisible).toBe("Procesando");

      preparar({
        intento: intento({ EstadoIntento: "SOLICITANDO", SerieFiscal: { LeaseExpiraEn: new Date(Date.now() - 1_000) } }),
      });
      expect((await verificarEnArca(COMPROBANTE, TENANT, USUARIO)).estadoVisible).toBe("Por verificar");
    });

    it("un comprobante Inconsistente también se puede verificar (para auditar)", async () => {
      preparar({
        intento: intento({ EstadoIntento: "INCONSISTENTE" }),
        fe: fe({ EstadoTecnico: "INCONSISTENTE" }),
        consulta: encontrada(resultGet({ ImpTotal: 1 })),
      });

      const r = await verificarEnArca(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({ estadoObservado: "DISTINTO_EN_ARCA", estadoVisible: "Inconsistente" });
    });
  });

  describe("sin una solicitud para verificar", () => {
    it("sin factura ni intento: 404", async () => {
      preparar({ intento: null, fe: null });
      await expect(verificarEnArca(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({ statusCode: 404 });
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
    });

    it("factura histórica sin intento (sin identidad congelada): 409 y no se usa la configuración actual para consultar", async () => {
      preparar({ intento: null, fe: fe({ EstadoTecnico: "HISTORICO_SIN_EVIDENCIA" }) });

      const error = await verificarEnArca(COMPROBANTE, TENANT, USUARIO).catch((e) => e);

      expect(error).toMatchObject({ statusCode: 409 });
      expect(error.message).toContain("identidad fiscal congelada");
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
      expect(getArcaConfig).not.toHaveBeenCalled();
    });
  });
});

// ===========================================================================
// recuperarAutorizacion
// ===========================================================================

describe("recuperarAutorizacion", () => {
  describe("Caso A — coincidencia completa con CAE", () => {
    it("toma el lease con la reserva de este intento, consolida AUTORIZADO con la fecha de ARCA y devuelve el CAE", async () => {
      preparar({});

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({
        success: true,
        accion: "CONSOLIDADO",
        estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE",
        estadoVisible: "Sí",
        cae: "75123456789012",
        caeFchVto: "20261221",
        resultado: "A",
        cbteNumero: NUMERO,
        intentoId: INTENTO_ID,
        facturaElectronicaId: FE_ID,
      });
      expect(vi.mocked(adquirirLease).mock.calls[0][3]).toEqual({ recuperarIntentoId: INTENTO_ID });
      expect(vi.mocked(adquirirLease).mock.calls[0][1]).toEqual({
        cuitEmisor: "20123456786",
        entornoProduccion: true,
        puntoVenta: 4,
        cbteTipo: 6,
      });
      const owner = vi.mocked(adquirirLease).mock.calls[0][2];
      const c = vi.mocked(consolidar).mock.calls[0][1];
      expect(c).toMatchObject({ serieId: SERIE_ID, owner, fence: FENCE, intentoId: INTENTO_ID });
      expect(c.resultado).toMatchObject({ tipo: "AUTORIZADO", cae: "75123456789012", caeFchVto: "20261221" });
      sinEmision();
      nadaSeBorro();
    });

    it("FechaAutorizacionArca sale de FchProceso interpretado en hora Argentina, sin corrimiento de día", async () => {
      preparar({}); // FchProceso 20261211233015 = 23:30:15 en Argentina

      await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      const fecha = (vi.mocked(consolidar).mock.calls[0][1].resultado as { fechaAutorizacionArca: Date })
        .fechaAutorizacionArca;
      expect(fecha.toISOString()).toBe("2026-12-12T02:30:15.000Z");
      expect(
        new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(fecha),
      ).toBe("2026-12-11");
    });

    it("retoma la foto de impresión DESPUÉS de consolidar, y si la foto falla el CAE no se revierte", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      preparar({});
      vi.mocked(tomarFotoComprobante).mockRejectedValueOnce(new Error("la base se cayó"));

      try {
        const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

        expect(r.success).toBe(true);
        expect(tomarFotoComprobante).toHaveBeenCalledWith(prisma, COMPROBANTE, TENANT);
        expect(vi.mocked(tomarFotoComprobante).mock.invocationCallOrder[0]).toBeGreaterThan(
          vi.mocked(consolidar).mock.invocationCallOrder[0],
        );
        expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      } finally {
        consoleError.mockRestore();
      }
    });

    it("registra un intento RECUPERACION y un evento sobre el intento original, con el usuario y el fence", async () => {
      preparar({});

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r.registroId).toBe(900n);
      const registro = registroCreado();
      expect(registro).toMatchObject({
        TenantId: TENANT,
        ComprobanteId: COMPROBANTE,
        FacturaElectronicaId: FE_ID,
        SerieFiscalId: SERIE_ID,
        IntentoNumero: 2,
        TipoAccion: "RECUPERACION",
        FenceTokenUsado: FENCE,
        CuitEmisor: "20123456786",
        EntornoProduccion: true,
        PuntoVenta: 4,
        CbteTipo: 6,
        CbteNumero: NUMERO,
        UsuarioId: USUARIO,
        ProcesoOrigen: "RECUPERACION",
      });
      // un estado que NO ocupa el número del intento original (el índice único parcial)
      expect(["SOLICITANDO", "RESULTADO_INCIERTO", "AUTORIZADO", "INCONSISTENTE"]).not.toContain(
        registro.EstadoIntento,
      );
      expect(registro.Evidencia).toMatchObject({ accion: "CONSOLIDADO", estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE" });
      expect(eventoCreado()).toMatchObject({
        IntentoId: INTENTO_ID,
        Tipo: "RECUPERACION",
        Resultado: "AUTORIZADO",
        FenceTokenUsado: FENCE,
        UsuarioId: USUARIO,
      });
      // el registro y el evento van en la misma TX corta, fuera de la llamada a ARCA
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it("el registro de la acción no lleva secretos (ni certificados ni token/sign de la respuesta)", async () => {
      preparar({ consulta: encontrada(resultGet({ Token: "TOKEN-SECRETO", sign: "SIGN-SECRETO" })) });

      await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      const todo = texto([registroCreado(), eventoCreado()]);
      for (const secreto of ["TOKEN-SECRETO", "SIGN-SECRETO", "CERT-SECRETO", "KEY-SECRETA"]) {
        expect(todo).not.toContain(secreto);
      }
    });

    it("el intento de la acción reintenta si dos acciones numeraron a la vez (P2002)", async () => {
      preparar({});
      vi.mocked(prisma.intentoFacturaElectronica.create)
        .mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }))
        .mockResolvedValueOnce({ Id: 901n } as any);

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r.registroId).toBe(901n);
      expect(r.success).toBe(true);
    });

    it("si no se puede registrar la acción, el CAE ya consolidado se informa igual", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      preparar({});
      vi.mocked(prisma.intentoFacturaElectronica.create).mockRejectedValue(new Error("base caída"));

      try {
        const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);
        expect(r).toMatchObject({ success: true, accion: "CONSOLIDADO" });
        expect(r.registroId).toBeUndefined();
      } finally {
        consoleError.mockRestore();
      }
    });

    it("también recupera una solicitud SOLICITANDO cuyo lease ya venció (proceso caído o pausado)", async () => {
      preparar({
        intento: intento({ EstadoIntento: "SOLICITANDO", SerieFiscal: { LeaseExpiraEn: new Date(Date.now() - 5_000) } }),
        fe: fe({ EstadoTecnico: "SOLICITANDO" }),
      });

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({ success: true, accion: "CONSOLIDADO" });
    });
  });

  describe("Caso B — comprobante distinto en ese número", () => {
    it("emisión externa distinta: INCONSISTENTE, sin asignar el CAE externo y con la reserva conservada", async () => {
      preparar({
        consulta: encontrada(
          resultGet({ DocTipo: 80, DocNro: 30712345678, ImpTotal: 10000, CodAutorizacion: "70999999999999" }),
        ),
      });

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({
        success: false,
        accion: "INCONSISTENTE",
        estadoObservado: "DISTINTO_EN_ARCA",
        estadoVisible: "Inconsistente",
      });
      // el CAE ajeno no se le asigna al comprobante: ni en `cae` ni en ninguna escritura.
      // Sólo queda como evidencia de lo que ARCA tiene en ese número (para la supervisión).
      expect(r.cae).toBeUndefined();
      expect(r.caeFchVto).toBeUndefined();
      expect(r.detalle?.autorizacion.cae).toBe("70999999999999");
      expect(consolidar).not.toHaveBeenCalled();
      expect(vi.mocked(marcarInconsistente).mock.calls[0][1].motivo).not.toContain("70999999999999");
      const owner = vi.mocked(adquirirLease).mock.calls[0][2];
      expect(vi.mocked(marcarInconsistente).mock.calls[0][1]).toMatchObject({
        serieId: SERIE_ID,
        owner,
        fence: FENCE,
        intentoId: INTENTO_ID,
      });
      expect(vi.mocked(marcarInconsistente).mock.calls[0][1].motivo).toContain("distintos");
      // ni consolida, ni libera la reserva, ni toca la factura por su cuenta
      expect(consolidar).not.toHaveBeenCalled();
      expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      sinEmision();
      nadaSeBorro();
      expect(registroCreado().Evidencia).toMatchObject({ accion: "INCONSISTENTE" });
    });

    it("ambigüedad (la respuesta no alcanza para distinguir): no consolida y deriva a supervisión como INCONSISTENTE", async () => {
      const rg = resultGet();
      delete (rg as Record<string, unknown>).DocNro;
      preparar({ consulta: encontrada(rg) });

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({
        success: false,
        accion: "INCONSISTENTE",
        estadoObservado: "NO_CONCLUYENTE",
        estadoVisible: "Inconsistente",
      });
      expect(r.cae).toBeUndefined();
      expect(r.mensaje).toContain("no alcanza para probar");
      expect(consolidar).not.toHaveBeenCalled();
      expect(marcarInconsistente).toHaveBeenCalledTimes(1);
    });

    it("sin CAE en lo que devuelve ARCA tampoco se consolida", async () => {
      preparar({ consulta: encontrada(resultGet({ CodAutorizacion: "" })) });

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r.accion).toBe("INCONSISTENTE");
      expect(consolidar).not.toHaveBeenCalled();
    });
  });

  describe("Caso C — ARCA no informa el comprobante", () => {
    it("aunque ultimo < número: sigue RESULTADO_INCIERTO, NO libera la reserva ni habilita reemitir", async () => {
      preparar({ consulta: inexistente() });
      vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(NUMERO - 1);

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({
        success: false,
        accion: "SIGUE_INCIERTO",
        estadoObservado: "NO_FIGURA",
        estadoVisible: "Por verificar",
        ultimoAutorizado: NUMERO - 1,
      });
      estadoIntacto();
      sinEmision();
      // el lease se suelta (fenced), la reserva no se toca
      expect(liberarLease).toHaveBeenCalledTimes(1);
      const owner = vi.mocked(adquirirLease).mock.calls[0][2];
      expect(vi.mocked(liberarLease).mock.calls[0][1]).toEqual({ serieId: SERIE_ID, owner, fence: FENCE });
      nadaSeBorro();
    });

    it("el último autorizado se pide con el lease ya soltado (no se retiene durante la segunda llamada a ARCA)", async () => {
      preparar({ consulta: inexistente() });

      await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(vi.mocked(liberarLease).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(getUltimoComprobanteAutorizado).mock.invocationCallOrder[0],
      );
    });

    it("deja el registro de la acción con el resultado SIGUE_INCIERTO", async () => {
      preparar({ consulta: inexistente() });

      await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(eventoCreado()).toMatchObject({ Tipo: "RECUPERACION", Resultado: "SIGUE_INCIERTO" });
      expect(registroCreado().Evidencia).toMatchObject({ ultimoAutorizado: NUMERO - 1 });
    });
  });

  describe("Caso D — error transitorio", () => {
    it.each([
      ["timeout", transporte("TIMEOUT")],
      ["HTTP 503", transporte("HTTP")],
      ["red", transporte("RED")],
      ["WSAA caído", new ArcaTransporteError("login", { code: "AUTENTICACION", etapa: "WSAA", operacion: "WSAA loginCms" })],
    ])("%s: sigue RESULTADO_INCIERTO con la reserva, jamás INCONSISTENTE", async (_n, error) => {
      preparar({});
      vi.mocked(consultarComprobanteCrudo).mockRejectedValue(error);

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({
        success: false,
        accion: "ERROR_CONSULTA",
        estadoObservado: "ERROR_CONSULTA",
        estadoVisible: "Por verificar",
      });
      estadoIntacto();
      sinEmision();
      // el lease se libera aunque haya fallado la consulta
      expect(liberarLease).toHaveBeenCalledTimes(1);
      nadaSeBorro();
    });

    it("credenciales de otro CUIT: ni siquiera toma el lease ni consulta", async () => {
      preparar({ config: { cuit: 30712345678, cert: "c", key: "k", production: true } });

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({ success: false, accion: "ERROR_CONSULTA" });
      expect(adquirirLease).not.toHaveBeenCalled();
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
      estadoIntacto();
    });
  });

  describe("serialización y estados que no se recuperan", () => {
    it("otro proceso tiene el lease: 409 reintentable, sin consultar ARCA ni registrar nada", async () => {
      preparar({});
      vi.mocked(adquirirLease).mockRejectedValue(new SerieOcupadaError());

      await expect(recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({
        statusCode: 409,
        details: { motivo: "SERIE_OCUPADA" },
      });
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
      expect(prisma.intentoFacturaElectronica.create).not.toHaveBeenCalled();
      expect(liberarLease).not.toHaveBeenCalled();
    });

    it("la solicitud sigue en curso (SOLICITANDO con el lease vigente): 409, no se toma la serie", async () => {
      preparar({
        intento: intento({ EstadoIntento: "SOLICITANDO", SerieFiscal: { LeaseExpiraEn: new Date(Date.now() + 30_000) } }),
      });

      await expect(recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({
        statusCode: 409,
        details: { motivo: "PROCESANDO" },
      });
      expect(adquirirLease).not.toHaveBeenCalled();
    });

    it("un Inconsistente no se recupera: es una resolución supervisada (409)", async () => {
      preparar({ intento: intento({ EstadoIntento: "INCONSISTENTE" }), fe: fe({ EstadoTecnico: "INCONSISTENTE" }) });

      await expect(recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({
        statusCode: 409,
        details: { motivo: "INCONSISTENTE" },
      });
      expect(adquirirLease).not.toHaveBeenCalled();
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
    });

    it("intento autorizado con la factura sin consolidar (datos desfasados): 409, a soporte", async () => {
      preparar({ intento: intento({ EstadoIntento: "AUTORIZADO" }) });

      await expect(recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({
        statusCode: 409,
        details: { motivo: "ESTADO_DESFASADO" },
      });
    });

    it("un comprobante ya autorizado es idempotente: no consulta ARCA ni toma el lease ni escribe", async () => {
      preparar({
        intento: intento({ EstadoIntento: "AUTORIZADO" }),
        fe: fe({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "75000000000001", CAEFchVto: new Date("2026-12-21T00:00:00Z") }),
      });

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({ success: true, accion: "YA_AUTORIZADO", estadoVisible: "Sí", cae: "75000000000001" });
      expect(adquirirLease).not.toHaveBeenCalled();
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
      expect(prisma.intentoFacturaElectronica.create).not.toHaveBeenCalled();
    });

    it("sin solicitud: 404; factura histórica sin intento: 409 sin consultar con la configuración actual", async () => {
      preparar({ intento: null, fe: null });
      await expect(recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({ statusCode: 404 });

      preparar({ intento: null, fe: fe({ EstadoTecnico: "HISTORICO_SIN_EVIDENCIA" }) });
      await expect(recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({ statusCode: 409 });
      expect(adquirirLease).not.toHaveBeenCalled();
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
    });

    it("se perdió el turno mientras se consultaba (la consolidación llega tarde): NO_APLICADO, sin éxito ni foto", async () => {
      preparar({});
      vi.mocked(consolidar).mockResolvedValue({
        tardia: true,
        intentoId: INTENTO_ID,
        tenantId: TENANT,
        comprobanteId: COMPROBANTE,
        eventoId: 5n,
      });

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({ success: false, accion: "NO_APLICADO" });
      expect(r.cae).toBeUndefined();
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      // la consolidación tardía no soltó nada: el lease se libera siempre (fenced, inocuo si se perdió)
      expect(liberarLease).toHaveBeenCalledTimes(1);
      expect(vi.mocked(liberarLease).mock.calls[0][1]).toMatchObject({ serieId: SERIE_ID, fence: FENCE });
    });

    it("otro Recuperar ya consolidó el intento: YA_AUTORIZADO, sin evento tardío ni foto, y el lease se libera", async () => {
      preparar({});
      vi.mocked(consolidar).mockResolvedValue({
        tardia: true,
        yaAutorizado: true,
        intentoId: INTENTO_ID,
        tenantId: TENANT,
        comprobanteId: COMPROBANTE,
        eventoId: null,
        facturaElectronicaId: FE_ID,
      });
      vi.mocked(prisma.facturaElectronica.findFirst)
        .mockResolvedValueOnce(fe() as any)
        .mockResolvedValueOnce({ CAE: "75123456789012", CAEFchVto: new Date("2026-12-21T00:00:00Z") } as any);

      const r = await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

      expect(r).toMatchObject({
        success: true,
        accion: "YA_AUTORIZADO",
        estadoVisible: "Sí",
        facturaElectronicaId: FE_ID,
        cae: "75123456789012",
      });
      // se pidió a consolidar que no escriba el evento RESPUESTA_TARDIA si ya está autorizado
      expect(vi.mocked(consolidar).mock.calls[0][1]).toMatchObject({ omitirEventoSiYaAutorizado: true });
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      expect(liberarLease).toHaveBeenCalledTimes(1);
      expect(eventoCreado().Resultado).toBe("YA_AUTORIZADO");
    });

    it("si la consolidación falla (base caída) el error sale y el lease se suelta; la reserva queda", async () => {
      preparar({});
      vi.mocked(consolidar).mockRejectedValue(new Error("base caída"));

      await expect(recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO)).rejects.toThrow("base caída");

      expect(liberarLease).toHaveBeenCalledTimes(1);
      expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
    });

    it("si marcar INCONSISTENTE pierde el turno, el error sale y no se informa una divergencia que no se guardó", async () => {
      preparar({ consulta: encontrada(resultGet({ ImpTotal: 1 })) });
      vi.mocked(marcarInconsistente).mockRejectedValue(new LeasePerdidoError());

      await expect(recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO)).rejects.toBeInstanceOf(LeasePerdidoError);
      expect(prisma.intentoFacturaElectronica.create).not.toHaveBeenCalled();
    });
  });

  describe("verificación concurrente con recuperación", () => {
    it("Verificar sólo lee; Recuperar serializa con el lease y aplica una sola transición", async () => {
      preparar({});

      const [verificacion, recuperacion] = await Promise.all([
        verificarEnArca(COMPROBANTE, TENANT, USUARIO),
        recuperarAutorizacion(COMPROBANTE, TENANT, 56n),
      ]);

      expect(verificacion.estadoObservado).toBe("AUTORIZADO_EN_ARCA_COINCIDE");
      expect(recuperacion).toMatchObject({ success: true, accion: "CONSOLIDADO" });
      // el único que toma el lease y escribe estado es Recuperar
      expect(adquirirLease).toHaveBeenCalledTimes(1);
      expect(consolidar).toHaveBeenCalledTimes(1);
      expect(marcarInconsistente).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      expect(prisma.intentoFacturaElectronica.update).not.toHaveBeenCalled();
      // Verificar dejó su evento y Recuperar el suyo, más el registro de la acción
      const tipos = vi.mocked(prisma.eventoIntentoFiscal.create).mock.calls.map((c) => c[0].data.Tipo);
      expect(tipos.sort()).toEqual(["RECUPERACION", "VERIFICACION"]);
      expect(prisma.intentoFacturaElectronica.create).toHaveBeenCalledTimes(1);
    });

    it("si mientras tanto otro recupera, Recuperar recibe 409 y Verificar sigue funcionando", async () => {
      preparar({});
      vi.mocked(adquirirLease).mockRejectedValue(new SerieOcupadaError());

      const [verificacion, recuperacion] = await Promise.allSettled([
        verificarEnArca(COMPROBANTE, TENANT, USUARIO),
        recuperarAutorizacion(COMPROBANTE, TENANT, 56n),
      ]);

      expect(verificacion.status).toBe("fulfilled");
      expect(recuperacion).toMatchObject({ status: "rejected" });
      expect(consolidar).not.toHaveBeenCalled();
    });
  });

  it("nunca hay una transacción abierta mientras se llama a ARCA", async () => {
    preparar({});
    let abiertas = 0;
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: any) => {
      abiertas++;
      try {
        return await fn(prisma);
      } finally {
        abiertas--;
      }
    }) as any);
    const durante: number[] = [];
    vi.mocked(consultarComprobanteCrudo).mockImplementation((async () => {
      durante.push(abiertas);
      return encontrada(resultGet());
    }) as any);

    await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

    expect(durante).toEqual([0]);
  });

  it("lo que lee va acotado al comercio y el usuario sólo se usa para auditar", async () => {
    preparar({});

    await recuperarAutorizacion(COMPROBANTE, TENANT, USUARIO);

    expect(vi.mocked(prisma.facturaElectronica.findFirst).mock.calls[0][0]!.where).toMatchObject({ TenantId: TENANT });
    expect(vi.mocked(prisma.intentoFacturaElectronica.findFirst).mock.calls[0][0]!.where).toMatchObject({
      TenantId: TENANT,
    });
    expect(getArcaConfig).toHaveBeenCalledWith(TENANT, false);
  });
});

// ===========================================================================
// resolverInconsistencia
// ===========================================================================

describe("resolverInconsistencia", () => {
  const inconsistente = (consulta?: unknown) =>
    preparar({
      intento: intento({ EstadoIntento: "INCONSISTENTE" }),
      fe: fe({ EstadoTecnico: "INCONSISTENTE" }),
      consulta,
    });
  const MOTIVO = "Se verificó con el contador y ARCA corrigió el comprobante";

  /** Nada se tocó: ni ARCA, ni el lease, ni la factura, ni el registro. */
  function nadaSeTocó() {
    expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
    expect(adquirirLease).not.toHaveBeenCalled();
    expect(prisma.intentoFacturaElectronica.create).not.toHaveBeenCalled();
    expect(prisma.eventoIntentoFiscal.create).not.toHaveBeenCalled();
    estadoIntacto();
    nadaSeBorro();
  }

  describe("validaciones: motivo obligatorio y acciones acotadas", () => {
    it.each([
      ["vacío", ""],
      ["sólo espacios", "          "],
      ["muy corto", "corto"],
      ["nueve caracteres", "123456789"],
    ])("motivo %s: 400 sin tocar nada", async (_n, motivo) => {
      inconsistente();

      await expect(
        resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, { motivo, accion: "DERIVAR_A_SOPORTE" }),
      ).rejects.toMatchObject({ statusCode: 400 });
      nadaSeTocó();
    });

    it("el motivo se mide recortado y acepta diez caracteres", async () => {
      inconsistente();
      const r = await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, {
        motivo: "  1234567890  ",
        accion: "DERIVAR_A_SOPORTE",
      });
      expect(r.accion).toBe("DERIVAR_A_SOPORTE");
      expect(registroCreado().Motivo).toBe("1234567890");
    });

    it("un motivo de más de 500 caracteres se rechaza (no entra en el historial)", async () => {
      inconsistente();
      await expect(
        resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, { motivo: "x".repeat(501), accion: "DERIVAR_A_SOPORTE" }),
      ).rejects.toMatchObject({ statusCode: 400 });
      nadaSeTocó();
    });

    it("las acciones permitidas son sólo las dos documentadas", () => {
      expect([...ACCIONES_RESOLUCION]).toEqual(["REVERIFICAR_Y_CONSOLIDAR", "DERIVAR_A_SOPORTE"]);
    });

    it.each([
      "INGRESAR_CAE_MANUAL",
      "ASIGNAR_CAE_MANUAL",
      "VINCULAR_CAE_AJENO",
      "LIBERAR_RESERVA",
      "LIBERAR_NUMERO",
      "MARCAR_AUTORIZADO",
      "MARCAR_RECHAZADO",
      "CORREGIR_IMPORTES",
      "CAMBIAR_RECEPTOR",
      "CAMBIAR_FECHA",
      "BORRAR_FACTURA",
      "BORRAR_INTENTOS",
      "CANCELAR_SOLICITUD",
      "",
    ])("la acción prohibida %s se rechaza (400) sin tocar nada", async (accion) => {
      inconsistente();

      await expect(
        resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, { motivo: MOTIVO, accion: accion as never }),
      ).rejects.toMatchObject({ statusCode: 400 });
      nadaSeTocó();
    });

    it("sin acción tampoco: 400", async () => {
      inconsistente();
      await expect(
        resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, { motivo: MOTIVO } as never),
      ).rejects.toMatchObject({ statusCode: 400 });
      nadaSeTocó();
    });

    it("datos extra que intenten forzar el resultado (CAE, importes, fechas, receptor) se ignoran por completo", async () => {
      inconsistente();

      const r = await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, {
        motivo: MOTIVO,
        accion: "DERIVAR_A_SOPORTE",
        cae: "75999999999999",
        caeFchVto: "20270101",
        importe: 1,
        receptor: "20111111112",
        liberarReserva: true,
      } as never);

      expect(r).toMatchObject({ success: false, resuelto: false, estadoVisible: "Inconsistente" });
      const todo = texto([registroCreado(), eventoCreado(), r]);
      expect(todo).not.toContain("75999999999999");
      expect(todo).not.toContain("20111111112");
      estadoIntacto();
    });

    it("sólo se resuelve un comprobante Inconsistente: uno incierto, procesando o autorizado da 409", async () => {
      for (const estado of ["RESULTADO_INCIERTO", "SOLICITANDO", "AUTORIZADO"]) {
        preparar({ intento: intento({ EstadoIntento: estado }) });
        await expect(
          resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, { motivo: MOTIVO, accion: "REVERIFICAR_Y_CONSOLIDAR" }),
        ).rejects.toMatchObject({ statusCode: 409, details: { motivo: "NO_ES_INCONSISTENTE" } });
      }
      nadaSeTocó();
    });

    it("sin solicitud: 404", async () => {
      preparar({ intento: null, fe: null });
      await expect(
        resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, { motivo: MOTIVO, accion: "DERIVAR_A_SOPORTE" }),
      ).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe("DERIVAR_A_SOPORTE", () => {
    it("no cambia ningún estado ni consulta ARCA: deja la derivación auditada y devuelve la exportación sanitizada", async () => {
      inconsistente();
      vi.mocked(prisma.intentoFacturaElectronica.findMany).mockResolvedValue([
        {
          Id: INTENTO_ID,
          IntentoNumero: 1,
          TipoAccion: "SOLICITUD_INICIAL",
          EstadoIntento: "INCONSISTENTE",
          FenceTokenUsado: 3n,
          CbteNumero: NUMERO,
          CbteFch: new Date("2026-12-11T00:00:00Z"),
          PayloadNormalizado: PAYLOAD,
          Resultado: null,
          CodigosError: null,
          Mensaje: "ARCA tiene otro comprobante",
          Evidencia: { informe: { veredicto: "DISTINTO" }, token: "TOKEN-SECRETO", respuestaArca: { Sign: "SIGN-SECRETO" } },
          Motivo: null,
          UsuarioId: null,
          ProcesoOrigen: "VENTA",
          CreatedAt: new Date("2026-12-11T12:00:00Z"),
        },
      ] as any);
      vi.mocked(prisma.eventoIntentoFiscal.findMany).mockResolvedValue([
        {
          Id: 3n,
          IntentoId: INTENTO_ID,
          Tipo: "VERIFICACION",
          FenceTokenUsado: null,
          Resultado: "DISTINTO",
          Mensaje: "distinto",
          Evidencia: { cert: "CERT-SECRETO" },
          UsuarioId: 9n,
          CreatedAt: new Date("2026-12-11T13:00:00Z"),
        },
      ] as any);

      const r = await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, {
        motivo: MOTIVO,
        accion: "DERIVAR_A_SOPORTE",
      });

      expect(r).toMatchObject({
        success: false,
        accion: "DERIVAR_A_SOPORTE",
        resuelto: false,
        estadoVisible: "Inconsistente",
        intentoId: INTENTO_ID,
        registroId: 900n,
      });
      // ni ARCA, ni lease, ni escrituras de estado
      expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
      expect(adquirirLease).not.toHaveBeenCalled();
      estadoIntacto();
      nadaSeBorro();
      // la derivación queda auditada: intento RESOLUCION_SUPERVISADA con motivo + evento sobre el intento
      expect(registroCreado()).toMatchObject({
        TipoAccion: "RESOLUCION_SUPERVISADA",
        Motivo: MOTIVO,
        UsuarioId: USUARIO,
        ProcesoOrigen: "RESOLUCION_SUPERVISADA",
        CbteNumero: NUMERO,
      });
      expect(registroCreado().Evidencia).toMatchObject({ accion: "DERIVAR_A_SOPORTE", motivo: MOTIVO });
      expect(eventoCreado()).toMatchObject({ IntentoId: INTENTO_ID, Tipo: "OBSERVACION", Resultado: "SOPORTE" });

      // exportación: serializable, con la trazabilidad y SIN secretos
      const exportacion = r.exportacionSoporte as Record<string, any>;
      expect(exportacion).toMatchObject({
        version: 1,
        identidadCongelada: { cuitEmisor: "20123456786", puntoVenta: 4, cbteNumero: NUMERO },
        facturaElectronica: { estadoTecnico: "INCONSISTENTE" },
      });
      expect(String(exportacion.comprobanteId)).toBe("1000");
      expect(exportacion.intentos).toHaveLength(1);
      expect(exportacion.intentos[0]).toMatchObject({ tipoAccion: "SOLICITUD_INICIAL", cbteNumero: NUMERO });
      expect(exportacion.eventos).toHaveLength(1);
      const serializado = JSON.stringify(exportacion);
      for (const secreto of ["TOKEN-SECRETO", "SIGN-SECRETO", "CERT-SECRETO", "KEY-SECRETA"]) {
        expect(serializado).not.toContain(secreto);
      }
      expect(() => JSON.parse(serializado)).not.toThrow();
    });

    it("la exportación lee sólo del comercio", async () => {
      inconsistente();

      await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, { motivo: MOTIVO, accion: "DERIVAR_A_SOPORTE" });

      expect(vi.mocked(prisma.intentoFacturaElectronica.findMany).mock.calls[0][0]!.where).toEqual({
        TenantId: TENANT,
        ComprobanteId: COMPROBANTE,
      });
      expect(vi.mocked(prisma.eventoIntentoFiscal.findMany).mock.calls[0][0]!.where).toMatchObject({ TenantId: TENANT });
    });
  });

  describe("REVERIFICAR_Y_CONSOLIDAR", () => {
    it("si AHORA coincide por completo y hay CAE: consolida, retoma la foto y queda resuelto", async () => {
      inconsistente(encontrada(resultGet()));

      const r = await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, {
        motivo: MOTIVO,
        accion: "REVERIFICAR_Y_CONSOLIDAR",
      });

      expect(r).toMatchObject({
        success: true,
        resuelto: true,
        accion: "REVERIFICAR_Y_CONSOLIDAR",
        estadoVisible: "Sí",
        cae: "75123456789012",
        estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE",
      });
      expect(vi.mocked(adquirirLease).mock.calls[0][3]).toEqual({ recuperarIntentoId: INTENTO_ID });
      expect(vi.mocked(consolidar).mock.calls[0][1].resultado).toMatchObject({ tipo: "AUTORIZADO" });
      expect(tomarFotoComprobante).toHaveBeenCalledWith(prisma, COMPROBANTE, TENANT);
      expect(registroCreado()).toMatchObject({ TipoAccion: "RESOLUCION_SUPERVISADA", Motivo: MOTIVO, UsuarioId: USUARIO });
      expect(eventoCreado()).toMatchObject({ Tipo: "OBSERVACION", Resultado: "AUTORIZADO" });
      expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
      sinEmision();
      nadaSeBorro();
    });

    it("si sigue distinto: sigue Inconsistente, no se vuelve a marcar, se suelta el lease y nada se consolida", async () => {
      inconsistente(encontrada(resultGet({ ImpTotal: 1 })));

      const r = await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, {
        motivo: MOTIVO,
        accion: "REVERIFICAR_Y_CONSOLIDAR",
      });

      expect(r).toMatchObject({
        success: false,
        resuelto: false,
        estadoVisible: "Inconsistente",
        estadoObservado: "DISTINTO_EN_ARCA",
      });
      expect(r.cae).toBeUndefined();
      estadoIntacto();
      expect(liberarLease).toHaveBeenCalledTimes(1);
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      expect(registroCreado().Motivo).toBe(MOTIVO);
    });

    it("si otra operación ya consolidó el intento: resuelto sin evento tardío y con el lease liberado", async () => {
      inconsistente();
      vi.mocked(consolidar).mockResolvedValue({
        tardia: true,
        yaAutorizado: true,
        intentoId: INTENTO_ID,
        tenantId: TENANT,
        comprobanteId: COMPROBANTE,
        eventoId: null,
        facturaElectronicaId: FE_ID,
      });

      const r = await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, {
        motivo: MOTIVO,
        accion: "REVERIFICAR_Y_CONSOLIDAR",
      });

      expect(r).toMatchObject({ success: true, resuelto: true, estadoVisible: "Sí" });
      expect(liberarLease).toHaveBeenCalledTimes(1);
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      expect(eventoCreado().Resultado).toBe("YA_AUTORIZADO");
    });

    it("si ahora no figura o hay un error de consulta: sigue Inconsistente y la reserva se conserva", async () => {
      inconsistente(inexistente());
      const noFigura = await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, {
        motivo: MOTIVO,
        accion: "REVERIFICAR_Y_CONSOLIDAR",
      });
      expect(noFigura).toMatchObject({ resuelto: false, estadoVisible: "Inconsistente", estadoObservado: "NO_FIGURA" });

      inconsistente();
      vi.mocked(consultarComprobanteCrudo).mockRejectedValue(transporte("TIMEOUT"));
      const error = await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, {
        motivo: MOTIVO,
        accion: "REVERIFICAR_Y_CONSOLIDAR",
      });
      expect(error).toMatchObject({ resuelto: false, estadoVisible: "Inconsistente", estadoObservado: "ERROR_CONSULTA" });

      estadoIntacto();
    });

    it("con otro dueño de la serie, 409 reintentable y no se registra nada", async () => {
      inconsistente();
      vi.mocked(adquirirLease).mockRejectedValue(new SerieOcupadaError());

      await expect(
        resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, { motivo: MOTIVO, accion: "REVERIFICAR_Y_CONSOLIDAR" }),
      ).rejects.toMatchObject({ statusCode: 409 });
      expect(prisma.intentoFacturaElectronica.create).not.toHaveBeenCalled();
    });
  });

  it("ninguna acción permitida libera la reserva, borra, ni emite", async () => {
    for (const accion of ACCIONES_RESOLUCION) {
      vi.clearAllMocks();
      vi.mocked(adquirirLease).mockResolvedValue({ serieId: SERIE_ID, fence: FENCE });
      vi.mocked(liberarLease).mockResolvedValue(true);
      vi.mocked(prisma.intentoFacturaElectronica.aggregate).mockResolvedValue({ _max: { IntentoNumero: 1 } } as any);
      vi.mocked(prisma.intentoFacturaElectronica.create).mockResolvedValue({ Id: 900n } as any);
      vi.mocked(prisma.eventoIntentoFiscal.create).mockResolvedValue({ Id: 800n } as any);
      vi.mocked(prisma.intentoFacturaElectronica.findMany).mockResolvedValue([]);
      vi.mocked(prisma.eventoIntentoFiscal.findMany).mockResolvedValue([]);
      inconsistente(encontrada(resultGet({ ImpTotal: 1 })));

      await resolverInconsistencia(COMPROBANTE, TENANT, USUARIO, { motivo: MOTIVO, accion });

      expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      expect(prisma.intentoFacturaElectronica.update).not.toHaveBeenCalled();
      nadaSeBorro();
      sinEmision();
    }
  });
});
