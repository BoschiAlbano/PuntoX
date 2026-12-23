// @vitest-environment node
/**
 * Tests del cliente WSFEv1 propio (SPEC-FISC-003 T04). Usan el `soap` real
 * contra un servidor HTTP local que simula a ARCA: nunca se llama a ARCA real.
 * El login WSAA se reemplaza con `obtenerAuth` (no hay certificados en los tests).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  ArcaPrevalidacionError,
  ArcaRespuestaError,
  ArcaTransporteError,
  aLista,
  clasificarRespuestaCae,
  crearClienteWsfe,
  limpiarMensaje,
  parsearFchProceso,
  prevalidarVoucher,
  TIMEOUT_ARCA_MS,
} from "./wsfev1.client";
import type { VoucherData } from "./arca.service";

const NS = "http://ar.gov.afip.dif.FEV1/";
const TOKEN_FALSO = "TOKEN-SECRETO-DE-PRUEBA";
const SIGN_FALSO = "SIGN-SECRETO-DE-PRUEBA";

const credenciales = {
  cuit: 20123456786,
  cert: "-----BEGIN CERTIFICATE-----\nSECRETO\n-----END CERTIFICATE-----",
  key: "-----BEGIN PRIVATE KEY-----\nSECRETO\n-----END PRIVATE KEY-----",
  production: false,
};

const voucher: VoucherData = {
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
  Iva: [{ Id: 5, BaseImp: 1000, Importe: 210 }],
};

function sobre(operacion: string, cuerpoResultado: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
<soap:Body><${operacion}Response xmlns="${NS}"><${operacion}Result>${cuerpoResultado}</${operacion}Result></${operacion}Response></soap:Body>
</soap:Envelope>`;
}

type Respuesta =
  | { tipo: "xml"; cuerpo: string; status?: number }
  | { tipo: "colgar" };

let servidor: http.Server;
let url: string;
let respuesta: Respuesta;
let pedidos: { cuerpo: string; contentType: string }[];

beforeAll(async () => {
  servidor = http.createServer((req, res) => {
    const partes: Buffer[] = [];
    req.on("data", (c) => partes.push(c));
    req.on("end", () => {
      pedidos.push({
        cuerpo: Buffer.concat(partes).toString("utf8"),
        contentType: String(req.headers["content-type"] ?? ""),
      });
      if (respuesta.tipo === "colgar") return; // nunca responde
      res.writeHead(respuesta.status ?? 200, {
        "Content-Type": "application/soap+xml; charset=utf-8",
      });
      res.end(respuesta.cuerpo);
    });
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/wsfev1/service.asmx`;
});

afterAll(async () => {
  servidor.closeAllConnections();
  await new Promise<void>((ok) => servidor.close(() => ok()));
});

beforeEach(() => {
  pedidos = [];
  respuesta = { tipo: "colgar" };
});

function cliente(timeoutMs = 5_000, endpointWsfe = url) {
  return crearClienteWsfe(credenciales, {
    timeoutMs,
    endpointWsfe,
    obtenerAuth: async () => ({
      Auth: { Token: TOKEN_FALSO, Sign: SIGN_FALSO, Cuit: credenciales.cuit },
    }),
  });
}

describe("crearClienteWsfe — timeout y errores de transporte", () => {
  it("usa 25 s por defecto", () => {
    expect(TIMEOUT_ARCA_MS).toBe(25_000);
  });

  it("un servidor que no responde vence el timeout y sale como ArcaTransporteError TIMEOUT (etapa WSFE)", async () => {
    respuesta = { tipo: "colgar" };
    const inicio = Date.now();

    const error = await cliente(300)
      .solicitarCae(voucher)
      .catch((e) => e);

    expect(error).toBeInstanceOf(ArcaTransporteError);
    expect(error).toMatchObject({ code: "TIMEOUT", etapa: "WSFE", operacion: "FECAESolicitar" });
    expect(Date.now() - inicio).toBeLessThan(3_000);
    // el pedido sí llegó al servidor: el resultado es incierto, no un rechazo
    expect(pedidos).toHaveLength(1);
  });

  it("el timeout aplica también a la consulta y al último autorizado", async () => {
    const consulta = await cliente(200).consultar(3, 6, 77).catch((e) => e);
    const ultimo = await cliente(200).ultimoAutorizado(3, 6).catch((e) => e);

    expect(consulta).toMatchObject({ code: "TIMEOUT", operacion: "FECompConsultar" });
    expect(ultimo).toMatchObject({ code: "TIMEOUT", operacion: "FECompUltimoAutorizado" });
  });

  it("una conexión rechazada es ArcaTransporteError RED", async () => {
    const libre = http.createServer();
    await new Promise<void>((ok) => libre.listen(0, "127.0.0.1", ok));
    const puerto = (libre.address() as AddressInfo).port;
    await new Promise<void>((ok) => libre.close(() => ok()));

    const error = await cliente(2_000, `http://127.0.0.1:${puerto}/x`)
      .ultimoAutorizado(3, 6)
      .catch((e) => e);

    expect(error).toBeInstanceOf(ArcaTransporteError);
    expect(error).toMatchObject({ code: "RED", etapa: "WSFE" });
  });

  it("un HTTP 500 con SOAP Fault es ArcaTransporteError HTTP con el status", async () => {
    respuesta = {
      tipo: "xml",
      status: 500,
      cuerpo: `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><soap:Fault><soap:Code><soap:Value>soap:Receiver</soap:Value></soap:Code><soap:Reason><soap:Text xml:lang="en">falla del servidor</soap:Text></soap:Reason></soap:Fault></soap:Body></soap:Envelope>`,
    };

    const error = await cliente().solicitarCae(voucher).catch((e) => e);

    expect(error).toBeInstanceOf(ArcaTransporteError);
    expect(error.code).toBe("HTTP");
    expect(error.httpStatus).toBe(500);
  });

  it("los errores no incluyen token, sign ni certificados", async () => {
    respuesta = { tipo: "xml", status: 500, cuerpo: "<html>caído</html>" };

    const error = await cliente().solicitarCae(voucher).catch((e) => e);
    const volcado = JSON.stringify(error, Object.getOwnPropertyNames(error));

    for (const secreto of [TOKEN_FALSO, SIGN_FALSO, "SECRETO", credenciales.cert, credenciales.key]) {
      expect(volcado).not.toContain(secreto);
    }
  });

  it("si el login falla, el error sale como etapa WSAA (no se envió nada a WSFE)", async () => {
    const c = crearClienteWsfe(credenciales, {
      endpointWsfe: url,
      obtenerAuth: async () => {
        throw new ArcaTransporteError("login caído", {
          code: "AUTENTICACION",
          etapa: "WSAA",
          operacion: "WSAA loginCms",
        });
      },
    });

    await expect(c.solicitarCae(voucher)).rejects.toMatchObject({ etapa: "WSAA", code: "AUTENTICACION" });
    expect(pedidos).toHaveLength(0);
  });
});

describe("crearClienteWsfe — login WSAA del SDK", () => {
  it("un certificado inválido falla al firmar el TRA: etapa WSAA, sin red y sin filtrar el certificado", async () => {
    // Sin `obtenerAuth`: usa el AuthRepository real del SDK, que firma antes de salir a la red
    const c = crearClienteWsfe(credenciales, { endpointWsfe: url, timeoutMs: 2_000 });

    const error = await c.ultimoAutorizado(3, 6).catch((e) => e);

    expect(error).toBeInstanceOf(ArcaTransporteError);
    expect(error).toMatchObject({ etapa: "WSAA", code: "AUTENTICACION" });
    expect(pedidos).toHaveLength(0);
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain("SECRETO");
  });
});

describe("crearClienteWsfe — FECompUltimoAutorizado", () => {
  it("devuelve el CbteNro, incluido 0 (serie vacía)", async () => {
    respuesta = { tipo: "xml", cuerpo: sobre("FECompUltimoAutorizado", "<PtoVta>3</PtoVta><CbteTipo>6</CbteTipo><CbteNro>76</CbteNro>") };
    await expect(cliente().ultimoAutorizado(3, 6)).resolves.toBe(76);

    respuesta = { tipo: "xml", cuerpo: sobre("FECompUltimoAutorizado", "<PtoVta>3</PtoVta><CbteTipo>6</CbteTipo><CbteNro>0</CbteNro>") };
    await expect(cliente().ultimoAutorizado(3, 6)).resolves.toBe(0);
  });

  it("envía PtoVta y CbteTipo, el Auth y SOAP 1.2", async () => {
    respuesta = { tipo: "xml", cuerpo: sobre("FECompUltimoAutorizado", "<CbteNro>1</CbteNro>") };

    await cliente().ultimoAutorizado(3, 6);

    expect(pedidos[0].contentType).toContain("application/soap+xml");
    expect(pedidos[0].cuerpo).toContain("<PtoVta>3</PtoVta>");
    expect(pedidos[0].cuerpo).toContain("<CbteTipo>6</CbteTipo>");
    expect(pedidos[0].cuerpo).toContain(`<Token>${TOKEN_FALSO}</Token>`);
  });

  it("sin CbteNro lanza ArcaRespuestaError (no devuelve 0)", async () => {
    respuesta = { tipo: "xml", cuerpo: sobre("FECompUltimoAutorizado", "<PtoVta>3</PtoVta>") };

    await expect(cliente().ultimoAutorizado(3, 6)).rejects.toBeInstanceOf(ArcaRespuestaError);
  });

  it("con Errors de ARCA lanza ArcaRespuestaError con los códigos", async () => {
    respuesta = {
      tipo: "xml",
      cuerpo: sobre(
        "FECompUltimoAutorizado",
        "<Errors><Err><Code>602</Code><Msg>Sin permisos</Msg></Err></Errors>",
      ),
    };

    const error = await cliente().ultimoAutorizado(3, 6).catch((e) => e);

    expect(error).toBeInstanceOf(ArcaRespuestaError);
    expect(error.errores).toEqual([{ Code: 602, Msg: "Sin permisos" }]);
  });
});

describe("crearClienteWsfe — FECompConsultar (respuesta cruda)", () => {
  const resultGet = `<ResultGet>
    <Concepto>1</Concepto><DocTipo>80</DocTipo><DocNro>20111111112</DocNro>
    <CbteDesde>77</CbteDesde><CbteHasta>77</CbteHasta><CbteFch>20261203</CbteFch>
    <ImpTotal>1210.00</ImpTotal><ImpTotConc>0.00</ImpTotConc><ImpNeto>1000.00</ImpNeto><ImpOpEx>0.00</ImpOpEx>
    <ImpTrib>25.50</ImpTrib><ImpIVA>210.00</ImpIVA>
    <FchServDesde>20261201</FchServDesde><FchServHasta>20261231</FchServHasta><FchVtoPago>20270110</FchVtoPago>
    <MonId>PES</MonId><MonCotiz>1.00</MonCotiz>
    <Resultado>A</Resultado><CodAutorizacion>75123456789012</CodAutorizacion><EmisionTipo>CAE</EmisionTipo>
    <FchVto>20261213</FchVto><FchProceso>20261203101500</FchProceso>
    <Observaciones><Obs><Code>10063</Code><Msg>Observación de prueba</Msg></Obs></Observaciones>
    <CbtesAsoc><CbteAsoc><Tipo>6</Tipo><PtoVta>3</PtoVta><Nro>70</Nro><Cuit>20123456786</Cuit><CbteFch>20261120</CbteFch></CbteAsoc></CbtesAsoc>
    <Tributos><Tributo><Id>99</Id><Desc>Otros</Desc><BaseImp>1000.00</BaseImp><Alic>2.55</Alic><Importe>25.50</Importe></Tributo></Tributos>
    <Iva><AlicIva><Id>5</Id><BaseImp>1000.00</BaseImp><Importe>210.00</Importe></AlicIva></Iva>
    <Opcionales><Opcional><Id>2101</Id><Valor>0720000000000000000000</Valor></Opcional></Opcionales>
    <PeriodoAsoc><FchDesde>20261101</FchDesde><FchHasta>20261130</FchHasta></PeriodoAsoc>
  </ResultGet>`;

  it("devuelve cabecera, IVA, tributos, asociados, opcionales, período, observaciones y fechas sin recortar", async () => {
    respuesta = { tipo: "xml", cuerpo: sobre("FECompConsultar", resultGet) };

    const r = await cliente().consultar(3, 6, 77);

    expect(r.existe).toBe(true);
    const g = r.resultGet!;
    expect(g).toMatchObject({
      Concepto: 1,
      DocTipo: 80,
      CbteDesde: 77,
      CbteHasta: 77,
      CbteFch: "20261203",
      ImpTotal: 1210,
      ImpNeto: 1000,
      ImpTrib: 25.5,
      ImpIVA: 210,
      FchServDesde: "20261201",
      FchServHasta: "20261231",
      FchVtoPago: "20270110",
      MonId: "PES",
      Resultado: "A",
      CodAutorizacion: "75123456789012",
      EmisionTipo: "CAE",
      FchVto: "20261213",
      FchProceso: "20261203101500",
    });
    expect(aLista(g.Iva?.AlicIva)).toEqual([{ Id: 5, BaseImp: 1000, Importe: 210 }]);
    expect(aLista(g.Tributos?.Tributo)).toEqual([
      { Id: 99, Desc: "Otros", BaseImp: 1000, Alic: 2.55, Importe: 25.5 },
    ]);
    expect(aLista(g.CbtesAsoc?.CbteAsoc)).toEqual([
      { Tipo: 6, PtoVta: 3, Nro: 70, Cuit: "20123456786", CbteFch: "20261120" },
    ]);
    expect(aLista(g.Opcionales?.Opcional)).toEqual([{ Id: "2101", Valor: "0720000000000000000000" }]);
    expect(g.PeriodoAsoc).toEqual({ FchDesde: "20261101", FchHasta: "20261130" });
    expect(aLista(g.Observaciones?.Obs)).toEqual([{ Code: 10063, Msg: "Observación de prueba" }]);
    expect(r.respuesta).toBeDefined();
  });

  it("manda CbteTipo, CbteNro y PtoVta de la consulta", async () => {
    respuesta = { tipo: "xml", cuerpo: sobre("FECompConsultar", resultGet) };

    await cliente().consultar(3, 6, 77);

    expect(pedidos[0].cuerpo).toContain("<CbteTipo>6</CbteTipo>");
    expect(pedidos[0].cuerpo).toContain("<CbteNro>77</CbteNro>");
    expect(pedidos[0].cuerpo).toContain("<PtoVta>3</PtoVta>");
  });

  it("el error 602 significa que el comprobante no existe", async () => {
    respuesta = {
      tipo: "xml",
      cuerpo: sobre(
        "FECompConsultar",
        "<Errors><Err><Code>602</Code><Msg>No existen datos en nuestros registros</Msg></Err></Errors>",
      ),
    };

    const r = await cliente().consultar(3, 6, 999);

    expect(r).toMatchObject({ existe: false, resultGet: null });
    expect(r.errores[0].Code).toBe(602);
  });

  it("una respuesta vacía NO se interpreta como inexistente: lanza ArcaRespuestaError", async () => {
    respuesta = { tipo: "xml", cuerpo: sobre("FECompConsultar", "") };

    await expect(cliente().consultar(3, 6, 77)).rejects.toBeInstanceOf(ArcaRespuestaError);
  });

  it("otro error de ARCA (no 602) tampoco es inexistente", async () => {
    respuesta = {
      tipo: "xml",
      cuerpo: sobre("FECompConsultar", "<Errors><Err><Code>600</Code><Msg>Token vencido</Msg></Err></Errors>"),
    };

    await expect(cliente().consultar(3, 6, 77)).rejects.toMatchObject({
      name: "ArcaRespuestaError",
      errores: [{ Code: 600, Msg: "Token vencido" }],
    });
  });
});

describe("crearClienteWsfe — FECAESolicitar", () => {
  const cabecera = (resultado: string) =>
    `<FeCabResp><Cuit>20123456786</Cuit><PtoVta>3</PtoVta><CbteTipo>6</CbteTipo><FchProceso>20261203101500</FchProceso><CantReg>1</CantReg><Resultado>${resultado}</Resultado></FeCabResp>`;

  it("A con CAE es AUTORIZADO", async () => {
    respuesta = {
      tipo: "xml",
      cuerpo: sobre(
        "FECAESolicitar",
        `${cabecera("A")}<FeDetResp><FECAEDetResponse><Concepto>1</Concepto><DocTipo>99</DocTipo><DocNro>0</DocNro><CbteDesde>77</CbteDesde><CbteHasta>77</CbteHasta><CbteFch>20261203</CbteFch><Resultado>A</Resultado><CAE>75123456789012</CAE><CAEFchVto>20261213</CAEFchVto></FECAEDetResponse></FeDetResp>`,
      ),
    };

    const r = await cliente().solicitarCae(voucher);

    expect(r).toMatchObject({
      clasificacion: "AUTORIZADO",
      resultado: "A",
      cae: "75123456789012",
      caeFchVto: "20261213",
      // FchProceso de la cabecera, tal cual lo informó ARCA
      fchProceso: "20261203101500",
    });
  });

  it("R explícita es RECHAZO_CONFIRMADO con las observaciones y los errores de ARCA", async () => {
    respuesta = {
      tipo: "xml",
      cuerpo: sobre(
        "FECAESolicitar",
        `${cabecera("R")}<FeDetResp><FECAEDetResponse><Concepto>1</Concepto><DocTipo>99</DocTipo><DocNro>0</DocNro><CbteDesde>77</CbteDesde><CbteHasta>77</CbteHasta><Resultado>R</Resultado><Observaciones><Obs><Code>10015</Code><Msg>Documento inválido</Msg></Obs></Observaciones></FECAEDetResponse></FeDetResp><Errors><Err><Code>10016</Code><Msg>Otro error</Msg></Err></Errors>`,
      ),
    };

    const r = await cliente().solicitarCae(voucher);

    expect(r.clasificacion).toBe("RECHAZO_CONFIRMADO");
    expect(r.cae).toBe("");
    expect(r.observaciones).toEqual([{ Code: 10015, Msg: "Documento inválido" }]);
    expect(r.errores).toEqual([{ Code: 10016, Msg: "Otro error" }]);
  });

  it("una respuesta vacía es INCIERTO (no un rechazo)", async () => {
    respuesta = { tipo: "xml", cuerpo: sobre("FECAESolicitar", "") };

    const r = await cliente().solicitarCae(voucher);

    expect(r).toMatchObject({ clasificacion: "INCIERTO", resultado: null, cae: "" });
  });

  it("Resultado P es INCIERTO", async () => {
    respuesta = {
      tipo: "xml",
      cuerpo: sobre(
        "FECAESolicitar",
        `${cabecera("P")}<FeDetResp><FECAEDetResponse><CbteDesde>77</CbteDesde><CbteHasta>77</CbteHasta><Resultado>P</Resultado></FECAEDetResponse></FeDetResp>`,
      ),
    };

    const r = await cliente().solicitarCae(voucher);

    expect(r).toMatchObject({ clasificacion: "INCIERTO", resultado: "P" });
  });

  it("manda la solicitud con cantidad, detalle e IVA", async () => {
    respuesta = { tipo: "xml", cuerpo: sobre("FECAESolicitar", "") };

    await cliente().solicitarCae(voucher);

    const cuerpo = pedidos[0].cuerpo;
    expect(cuerpo).toContain("<CantReg>1</CantReg>");
    expect(cuerpo).toContain("<CbteDesde>77</CbteDesde>");
    expect(cuerpo).toContain("<ImpTotal>1210</ImpTotal>");
    expect(cuerpo).toContain("<AlicIva>");
    expect(cuerpo).toContain("<CondicionIVAReceptorId>5</CondicionIVAReceptorId>");
  });

  it("un comprobante inválido lanza ArcaPrevalidacionError y no toca la red", async () => {
    const error = await cliente()
      .solicitarCae({ ...voucher, ImpTotal: 999 })
      .catch((e) => e);

    expect(error).toBeInstanceOf(ArcaPrevalidacionError);
    expect(error.code).toBe("PREVALIDACION");
    expect(pedidos).toHaveLength(0);
  });
});

describe("clasificarRespuestaCae", () => {
  const det = (d: Record<string, unknown>) => ({ FeDetResp: { FECAEDetResponse: [d] } });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["objeto vacío", {}],
    ["cabecera sin Resultado", { FeCabResp: {} }],
    ["detalle sin Resultado", det({ CAE: "7512" })],
    ["Resultado P", det({ Resultado: "P" })],
    ["Resultado desconocido", det({ Resultado: "X", CAE: "7512" })],
    ["A sin CAE", det({ Resultado: "A", CAE: "" })],
    ["solo Errors, sin Resultado", { Errors: { Err: { Code: 1, Msg: "x" } } }],
  ])("%s es INCIERTO", (_n, respuesta) => {
    expect(clasificarRespuestaCae(respuesta).clasificacion).toBe("INCIERTO");
  });

  it("A con CAE es AUTORIZADO y R explícita es RECHAZO_CONFIRMADO", () => {
    expect(
      clasificarRespuestaCae(det({ Resultado: "A", CAE: "7512", CAEFchVto: "20261213" })),
    ).toMatchObject({ clasificacion: "AUTORIZADO", cae: "7512", caeFchVto: "20261213" });
    expect(clasificarRespuestaCae(det({ Resultado: "R" })).clasificacion).toBe("RECHAZO_CONFIRMADO");
  });

  it("sin detalle, la R de la cabecera es rechazo confirmado; con detalle manda el detalle", () => {
    expect(
      clasificarRespuestaCae({ FeCabResp: { Resultado: "R" }, Errors: { Err: { Code: 600, Msg: "x" } } }),
    ).toMatchObject({ clasificacion: "RECHAZO_CONFIRMADO", errores: [{ Code: 600, Msg: "x" }] });
    expect(
      clasificarRespuestaCae({ FeCabResp: { Resultado: "R" }, ...det({ Resultado: "A", CAE: "7512" }) }).clasificacion,
    ).toBe("AUTORIZADO");
  });

  it("un CAE con Resultado R no se informa", () => {
    expect(clasificarRespuestaCae(det({ Resultado: "R", CAE: "7512" })).cae).toBe("");
  });

  it("expone FchProceso de la cabecera (null si no vino o vino vacío)", () => {
    expect(
      clasificarRespuestaCae({ FeCabResp: { Resultado: "A", FchProceso: "20261211233015" }, ...det({ Resultado: "A", CAE: "7512" }) }).fchProceso,
    ).toBe("20261211233015");
    expect(clasificarRespuestaCae({ FeCabResp: { Resultado: "A" } }).fchProceso).toBeNull();
    expect(clasificarRespuestaCae({ FeCabResp: { FchProceso: "  " } }).fchProceso).toBeNull();
    expect(clasificarRespuestaCae(undefined).fchProceso).toBeNull();
  });
});

describe("parsearFchProceso", () => {
  it("interpreta yyyymmddHHMMSS como hora Argentina (UTC-3) y devuelve el instante real", () => {
    expect(parsearFchProceso("20261203101500")!.toISOString()).toBe("2026-12-03T13:15:00.000Z");
  });

  it("sin corrimiento de día: 23:30 argentina sigue siendo el mismo día en Argentina (02:30 UTC del siguiente)", () => {
    const f = parsearFchProceso("20261211233015")!;
    expect(f.toISOString()).toBe("2026-12-12T02:30:15.000Z");
    // el día que ve el operador es el que informó ARCA
    expect(
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(f),
    ).toBe("2026-12-11");
  });

  it("acepta yyyymmdd (medianoche argentina)", () => {
    expect(parsearFchProceso("20261211")!.toISOString()).toBe("2026-12-11T03:00:00.000Z");
  });

  it.each([null, undefined, "", "2026-12-11", "2026121", "20261331101500", "20260231101500", "20261211256000", "abc"])(
    "%s da null",
    (valor) => {
      expect(parsearFchProceso(valor)).toBeNull();
    },
  );
});

describe("prevalidarVoucher y limpiarMensaje", () => {
  it("acepta un comprobante B consistente y rechaza los inconsistentes", () => {
    expect(() => prevalidarVoucher(voucher)).not.toThrow();
    expect(() => prevalidarVoucher({ ...voucher, CantReg: 2 })).toThrow(ArcaPrevalidacionError);
    expect(() => prevalidarVoucher({ ...voucher, Iva: undefined })).toThrow(/array Iva/);
    expect(() => prevalidarVoucher({ ...voucher, CbteTipo: 11, ImpIVA: 0, ImpNeto: 1210, Iva: [{ Id: 5, BaseImp: 1, Importe: 0 }] })).toThrow(/tipo C/);
    expect(() => prevalidarVoucher({ ...voucher, MonCotiz: 0 })).toThrow(/MonCotiz/);
  });

  it("limpiarMensaje oculta token, sign y PEM", () => {
    const m = limpiarMensaje(
      `falló <token>ABC123</token> <sign>DEF456</sign> token=XYZ sign: QQQ -----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----`,
    );
    for (const secreto of ["ABC123", "DEF456", "XYZ", "QQQ", "MIIE"]) {
      expect(m).not.toContain(secreto);
    }
  });
});
