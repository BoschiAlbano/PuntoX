/**
 * Tests unitarios de lib/services/arca.service: interpretarErrorArca y, para
 * SPEC-COR-001 (A1, A2, D6, D7), autorizarVoucher y getVoucherInfo con el SDK
 * `@arcasdk/core` mockeado.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { createVoucher, getVoucherInfoSdk } = vi.hoisted(() => ({
  createVoucher: vi.fn(),
  getVoucherInfoSdk: vi.fn(),
}));

vi.mock("@arcasdk/core", () => ({
  Arca: class {
    electronicBillingService = {
      createVoucher,
      getVoucherInfo: getVoucherInfoSdk,
    };
  },
}));

import {
  interpretarErrorArca,
  autorizarVoucher,
  getVoucherInfo,
  type ArcaConfig,
  type VoucherData,
} from "./arca.service";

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

describe("autorizarVoucher — resultado incierto (SPEC-COR-001 A1, D6)", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    createVoucher.mockReset();
    getVoucherInfoSdk.mockReset();
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => consoleError.mockRestore());

  it("si createVoucher lanza (timeout/red), relanza el error y no devuelve un rechazo", async () => {
    createVoucher.mockRejectedValue(new Error("ETIMEDOUT conectando a ARCA"));

    await expect(autorizarVoucher(arcaConfig, voucher)).rejects.toThrow(
      "ETIMEDOUT conectando a ARCA",
    );
  });

  it("al relanzar interpreta el mensaje (certificado no confiable)", async () => {
    createVoucher.mockRejectedValue(
      new Error("ns1:cms.cert.untrusted: Certificado no emitido por AC de confianza"),
    );

    await expect(autorizarVoucher(arcaConfig, voucher)).rejects.toThrow(
      "no es válido para el entorno seleccionado",
    );
  });

  it("si el error no trae message, usa el detalle de Errors o un mensaje genérico, siempre lanzando", async () => {
    createVoucher.mockRejectedValueOnce({ Errors: [{ Msg: "algo" }] });
    await expect(autorizarVoucher(arcaConfig, voucher)).rejects.toThrow("algo");

    createVoucher.mockRejectedValueOnce({});
    await expect(autorizarVoucher(arcaConfig, voucher)).rejects.toThrow(
      "Error desconocido al autorizar en ARCA",
    );
  });

  it("si ARCA responde con CAE, devuelve Resultado A con CAE, vencimiento y números", async () => {
    createVoucher.mockResolvedValue({ cae: "75123456789012", caeFchVto: "20261213" });

    const r = await autorizarVoucher(arcaConfig, voucher);

    expect(r).toMatchObject({
      Resultado: "A",
      CAE: "75123456789012",
      CAEFchVto: "20261213",
      CbteDesde: 77,
      CbteHasta: 77,
    });
    expect(createVoucher).toHaveBeenCalledWith(voucher);
  });

  it("si ARCA responde sin CAE y con Errors, devuelve Resultado R con los errores (no lanza)", async () => {
    createVoucher.mockResolvedValue({
      cae: "",
      response: { Errors: { Err: [{ Code: 10015, Msg: "Documento inválido" }] } },
    });

    const r = await autorizarVoucher(arcaConfig, voucher);

    expect(r.Resultado).toBe("R");
    expect(r.CAE).toBe("");
    expect(r.Errores).toBe("[10015] Documento inválido");
  });

  it("si ARCA responde sin CAE y con observaciones, las devuelve y marca R", async () => {
    createVoucher.mockResolvedValue({
      response: {
        FeDetResp: {
          FECAEDetResponse: [
            { Observaciones: { Obs: [{ Code: 10051, Msg: "Alícuota" }, { Code: 10048, Msg: "Otra" }] } },
          ],
        },
      },
    });

    const r = await autorizarVoucher(arcaConfig, voucher);

    expect(r.Resultado).toBe("R");
    expect(r.Observaciones).toBe("[10051] Alícuota | [10048] Otra");
  });

  it("una respuesta vacía (sin CAE ni detalle) es R, no una excepción", async () => {
    createVoucher.mockResolvedValue(undefined);

    const r = await autorizarVoucher(arcaConfig, voucher);

    expect(r.Resultado).toBe("R");
    expect(r.Errores).toBeUndefined();
  });
});

describe("getVoucherInfo — no se pudo consultar no es lo mismo que no existe (SPEC-COR-001 A2, D7)", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    createVoucher.mockReset();
    getVoucherInfoSdk.mockReset();
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => consoleError.mockRestore());

  it("si el SDK lanza, relanza el error (no devuelve null)", async () => {
    getVoucherInfoSdk.mockRejectedValue(new Error("socket hang up"));

    await expect(getVoucherInfo(arcaConfig, 3, 6, 77)).rejects.toThrow("socket hang up");
  });

  it("si el SDK devuelve null (el comprobante no existe), devuelve null", async () => {
    getVoucherInfoSdk.mockResolvedValue(null);

    await expect(getVoucherInfo(arcaConfig, 3, 6, 77)).resolves.toBeNull();
  });

  it("si el SDK devuelve el comprobante, lo devuelve tal cual y lo consulta con (número, PDV, tipo)", async () => {
    const info = { ResultGet: { ImpTotal: 1210, DocTipo: 99, DocNro: 0, CodAutorizacion: "7512" } };
    getVoucherInfoSdk.mockResolvedValue(info);

    await expect(getVoucherInfo(arcaConfig, 3, 6, 77)).resolves.toBe(info);
    expect(getVoucherInfoSdk).toHaveBeenCalledWith(77, 3, 6);
  });
});
