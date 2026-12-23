/**
 * Tests unitarios de lib/services/arca.service: interpretarErrorArca y, con el
 * cliente WSFEv1 (`./wsfev1.client`) mockeado, autorizarVoucher, getVoucherInfo,
 * consultarComprobanteCrudo y getUltimoComprobanteAutorizado (SPEC-COR-001 A1, A2,
 * D6, D7 y SPEC-FISC-003 T04). El cliente en sí se prueba en wsfev1.client.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { solicitarCae, consultar, ultimoAutorizado, crearCliente } = vi.hoisted(() => {
  const solicitarCae = vi.fn();
  const consultar = vi.fn();
  const ultimoAutorizado = vi.fn();
  return {
    solicitarCae,
    consultar,
    ultimoAutorizado,
    crearCliente: vi.fn(() => ({ solicitarCae, consultar, ultimoAutorizado })),
  };
});

vi.mock("./wsfev1.client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./wsfev1.client")>()),
  crearClienteWsfe: crearCliente,
}));

import {
  interpretarErrorArca,
  autorizarVoucher,
  getVoucherInfo,
  consultarComprobanteCrudo,
  getUltimoComprobanteAutorizado,
  ArcaPrevalidacionError,
  ArcaRespuestaError,
  ArcaTransporteError,
  type ArcaConfig,
  type VoucherData,
} from "./arca.service";
import type { RespuestaSolicitudCae } from "./wsfev1.client";

describe("interpretarErrorArca", () => {
  it("traduce el error de certificado no confiable (mismatch homologación/producción)", () => {
    const crudo =
      'ns1:cms.cert.untrusted: Certificado no emitido por AC de confianza: {"exceptionName":"gov.afip.desein.dvadac.sua.view.wsaa.LoginFault","hostname":"wsaa0.afip.gov.ar"}';
    const resultado = interpretarErrorArca(crudo);
    expect(resultado).toContain("no es válido para el entorno seleccionado");
    expect(resultado).not.toContain("LoginFault");
  });

  it("devuelve el mensaje original si no reconoce el patrón", () => {
    expect(interpretarErrorArca("Error genérico de red")).toBe(
      "Error genérico de red",
    );
  });

  it("maneja mensaje undefined sin romper", () => {
    expect(interpretarErrorArca(undefined)).toBe(
      "Error desconocido al comunicarse con ARCA",
    );
  });
});

const arcaConfig: ArcaConfig = {
  cuit: 20123456786,
  cert: "cert",
  key: "key",
  production: false,
};

const voucher = {
  CantReg: 1,
  PtoVta: 3,
  CbteTipo: 6,
  Concepto: 1,
  DocTipo: 99,
  DocNro: 0,
  CbteDesde: 77,
  CbteHasta: 77,
  CbteFch: "20261203",
  ImpTotal: 1210,
  ImpTotConc: 0,
  ImpNeto: 1000,
  ImpOpEx: 0,
  ImpIVA: 210,
  ImpTrib: 0,
  MonId: "PES",
  MonCotiz: 1,
  CondicionIVAReceptorId: 5,
} as VoucherData;

/** Respuesta clasificada de `FECAESolicitar` con valores por defecto de "vacía". */
function respuestaCae(parcial: Partial<RespuestaSolicitudCae> = {}): RespuestaSolicitudCae {
  return {
    clasificacion: "INCIERTO",
    resultado: null,
    cae: "",
    caeFchVto: "",
    fchProceso: null,
    errores: [],
    observaciones: [],
    eventos: [],
    respuesta: undefined,
    ...parcial,
  };
}

function transporte(code: "TIMEOUT" | "RED" | "HTTP" | "AUTENTICACION" | "DESCONOCIDO" = "RED", mensaje = "socket hang up") {
  return new ArcaTransporteError(mensaje, { code, etapa: "WSFE", operacion: "FECAESolicitar" });
}

beforeEach(() => {
  solicitarCae.mockReset();
  consultar.mockReset();
  ultimoAutorizado.mockReset();
  crearCliente.mockClear();
});

describe("autorizarVoucher — clasificación estricta y resultado incierto (SPEC-COR-001 A1, D6; FISC-003 T04)", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => consoleError.mockRestore());

  it("crea el cliente con las credenciales del comercio y le pasa el comprobante", async () => {
    solicitarCae.mockResolvedValue(respuestaCae());

    await autorizarVoucher(arcaConfig, voucher);

    expect(crearCliente).toHaveBeenCalledWith(arcaConfig);
    expect(solicitarCae).toHaveBeenCalledWith(voucher);
  });

  it("si el transporte falla (timeout/red) relanza ArcaTransporteError con su code y no devuelve un rechazo", async () => {
    solicitarCae.mockRejectedValue(transporte("TIMEOUT", "ARCA no respondió en 25 s (FECAESolicitar)"));

    const error = await autorizarVoucher(arcaConfig, voucher).catch((e) => e);

    expect(error).toBeInstanceOf(ArcaTransporteError);
    expect(error).toMatchObject({ code: "TIMEOUT", etapa: "WSFE" });
    expect(error.message).toContain("25 s");
  });

  it("al relanzar interpreta el mensaje (certificado no confiable) y conserva la clase y el code", async () => {
    solicitarCae.mockRejectedValue(
      new ArcaTransporteError("ns1:cms.cert.untrusted: Certificado no emitido por AC de confianza", {
        code: "AUTENTICACION",
        etapa: "WSAA",
        operacion: "WSAA loginCms",
      }),
    );

    const error = await autorizarVoucher(arcaConfig, voucher).catch((e) => e);

    expect(error).toBeInstanceOf(ArcaTransporteError);
    expect(error).toMatchObject({ code: "AUTENTICACION", etapa: "WSAA" });
    expect(error.message).toContain("no es válido para el entorno seleccionado");
  });

  it("la prevalidación se distingue del transporte", async () => {
    solicitarCae.mockRejectedValue(new ArcaPrevalidacionError("ImpTotal inconsistente"));

    const error = await autorizarVoucher(arcaConfig, voucher).catch((e) => e);

    expect(error).toBeInstanceOf(ArcaPrevalidacionError);
    expect(error).not.toBeInstanceOf(ArcaTransporteError);
  });

  it("un error común se relanza como Error con el mensaje interpretado", async () => {
    solicitarCae.mockRejectedValue({});
    await expect(autorizarVoucher(arcaConfig, voucher)).rejects.toThrow(
      "Error desconocido al comunicarse con ARCA",
    );

    solicitarCae.mockRejectedValue(new Error("falló algo"));
    await expect(autorizarVoucher(arcaConfig, voucher)).rejects.toThrow("falló algo");
  });

  it("AUTORIZADO: Resultado A con CAE, vencimiento y números", async () => {
    solicitarCae.mockResolvedValue(
      respuestaCae({ clasificacion: "AUTORIZADO", resultado: "A", cae: "75123456789012", caeFchVto: "20261213" }),
    );

    const r = await autorizarVoucher(arcaConfig, voucher);

    expect(r).toMatchObject({
      Resultado: "A",
      clasificacion: "AUTORIZADO",
      CAE: "75123456789012",
      CAEFchVto: "20261213",
      CbteDesde: 77,
      CbteHasta: 77,
    });
  });

  it("expone FchProceso tal cual lo informó ARCA (sin interpretarlo) y queda undefined si no vino", async () => {
    solicitarCae.mockResolvedValue(
      respuestaCae({
        clasificacion: "AUTORIZADO",
        resultado: "A",
        cae: "75123456789012",
        caeFchVto: "20261213",
        fchProceso: "20261211233015",
      }),
    );
    expect((await autorizarVoucher(arcaConfig, voucher)).FchProceso).toBe("20261211233015");

    solicitarCae.mockResolvedValue(respuestaCae());
    expect((await autorizarVoucher(arcaConfig, voucher)).FchProceso).toBeUndefined();
  });

  it("RECHAZO_CONFIRMADO: Resultado R con errores y observaciones de ARCA (no lanza)", async () => {
    solicitarCae.mockResolvedValue(
      respuestaCae({
        clasificacion: "RECHAZO_CONFIRMADO",
        resultado: "R",
        errores: [{ Code: 10015, Msg: "Documento inválido" }],
        observaciones: [
          { Code: 10051, Msg: "Alícuota" },
          { Code: 10048, Msg: "Otra" },
        ],
      }),
    );

    const r = await autorizarVoucher(arcaConfig, voucher);

    expect(r.Resultado).toBe("R");
    expect(r.clasificacion).toBe("RECHAZO_CONFIRMADO");
    expect(r.CAE).toBe("");
    expect(r.Errores).toBe("[10015] Documento inválido");
    expect(r.Observaciones).toBe("[10051] Alícuota | [10048] Otra");
  });

  it("INCIERTO (respuesta vacía): ni A ni R, sin errores inventados", async () => {
    solicitarCae.mockResolvedValue(respuestaCae());

    const r = await autorizarVoucher(arcaConfig, voucher);

    expect(r.clasificacion).toBe("INCIERTO");
    expect(r.Resultado).toBe("");
    expect(r.Errores).toBeUndefined();
    expect(r.Observaciones).toBeUndefined();
  });

  it("INCIERTO con Resultado P conserva la P por compatibilidad; con A sin CAE nunca sale A", async () => {
    solicitarCae.mockResolvedValue(respuestaCae({ resultado: "P" }));
    expect((await autorizarVoucher(arcaConfig, voucher)).Resultado).toBe("P");

    solicitarCae.mockResolvedValue(respuestaCae({ resultado: "A" }));
    const r = await autorizarVoucher(arcaConfig, voucher);
    expect(r.Resultado).toBe("");
    expect(r.clasificacion).toBe("INCIERTO");
  });

  it("no vuelca a los logs ni el comprobante ni el error completo", async () => {
    solicitarCae.mockRejectedValue(transporte("RED", "socket hang up"));

    await autorizarVoucher(arcaConfig, voucher).catch(() => {});

    const volcado = JSON.stringify(consoleError.mock.calls);
    expect(volcado).not.toContain("cert");
    expect(volcado).not.toContain("1210");
    expect(volcado).toContain("socket hang up");
  });
});

describe("getVoucherInfo — no se pudo consultar no es lo mismo que no existe (SPEC-COR-001 A2, D7)", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => consoleError.mockRestore());

  it("si la consulta falla, relanza el error (no devuelve null)", async () => {
    consultar.mockRejectedValue(transporte("RED", "socket hang up"));

    await expect(getVoucherInfo(arcaConfig, 3, 6, 77)).rejects.toThrow("socket hang up");
  });

  it("si ARCA dice que el comprobante no existe, devuelve null", async () => {
    consultar.mockResolvedValue({ existe: false, resultGet: null, errores: [], eventos: [], respuesta: {} });

    await expect(getVoucherInfo(arcaConfig, 3, 6, 77)).resolves.toBeNull();
  });

  it("si existe, devuelve { ResultGet } crudo (PascalCase, sin recortes) y consulta con (PDV, tipo, número)", async () => {
    const resultGet = {
      ImpTotal: 1210,
      DocTipo: 99,
      DocNro: 0,
      CodAutorizacion: "7512",
      FchVto: "20261213",
      Iva: { AlicIva: [{ Id: 5, BaseImp: 1000, Importe: 210 }] },
    };
    consultar.mockResolvedValue({ existe: true, resultGet, errores: [], eventos: [], respuesta: {} });

    const info = await getVoucherInfo(arcaConfig, 3, 6, 77);

    expect(info).toEqual({ ResultGet: resultGet });
    expect(consultar).toHaveBeenCalledWith(3, 6, 77);
  });
});

describe("consultarComprobanteCrudo", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => consoleError.mockRestore());

  it("devuelve la consulta cruda completa tal cual", async () => {
    const consulta = {
      existe: true,
      resultGet: { CbteDesde: 77, CbteHasta: 77, Resultado: "A" },
      errores: [],
      eventos: [{ Code: 1, Msg: "aviso" }],
      respuesta: { ResultGet: {} },
    };
    consultar.mockResolvedValue(consulta);

    await expect(consultarComprobanteCrudo(arcaConfig, 3, 6, 77)).resolves.toBe(consulta);
  });

  it("una respuesta vacía de ARCA se relanza como ArcaRespuestaError (no como inexistente)", async () => {
    consultar.mockRejectedValue(new ArcaRespuestaError("respuesta vacía", "FECompConsultar"));

    await expect(consultarComprobanteCrudo(arcaConfig, 3, 6, 77)).rejects.toBeInstanceOf(ArcaRespuestaError);
  });
});

describe("getUltimoComprobanteAutorizado", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => consoleError.mockRestore());

  it("devuelve el número que informa ARCA, incluido 0 (serie vacía)", async () => {
    ultimoAutorizado.mockResolvedValue(76);
    await expect(getUltimoComprobanteAutorizado(arcaConfig, 3, 6)).resolves.toBe(76);
    expect(ultimoAutorizado).toHaveBeenCalledWith(3, 6);

    ultimoAutorizado.mockResolvedValue(0);
    await expect(getUltimoComprobanteAutorizado(arcaConfig, 3, 6)).resolves.toBe(0);
  });

  it("si ARCA no informa el número (sin cbteNro) lanza error: no devuelve 0", async () => {
    ultimoAutorizado.mockRejectedValue(
      new ArcaRespuestaError("ARCA no informó el último número autorizado", "FECompUltimoAutorizado"),
    );

    const error = await getUltimoComprobanteAutorizado(arcaConfig, 3, 6).catch((e) => e);

    expect(error).toBeInstanceOf(ArcaRespuestaError);
  });

  it("un error de transporte se relanza tipado, con el mensaje interpretado", async () => {
    ultimoAutorizado.mockRejectedValue(transporte("TIMEOUT", "timeout de ARCA"));

    const error = await getUltimoComprobanteAutorizado(arcaConfig, 3, 6).catch((e) => e);

    expect(error).toBeInstanceOf(ArcaTransporteError);
    expect(error).toMatchObject({ code: "TIMEOUT", message: "timeout de ARCA" });
  });
});
