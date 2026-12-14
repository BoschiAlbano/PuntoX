/**
 * Utilidades de prueba de SPEC-FISC-003 T14 (`fiscal.concurrent.test.ts`).
 *
 * `SimuladorArca` es un WSFEv1 simulado que se enchufa en lugar de `crearClienteWsfe`:
 * guarda lo que "ARCA" autorizó por serie `(CUIT, entorno, PV, tipo)` (SIN tenant, igual que
 * la AFIP real), numera como ella (un pedido distinto de `ultimo + 1` se rechaza con el error
 * 10016) y deja decidir, llamada por llamada, si la respuesta es normal, tardía, un timeout,
 * un error de transporte (WSAA o WSFE), un rechazo `R`, vacía, y si `FECompConsultar` ve el
 * comprobante igual, distinto o inexistente. NADA sale a la red.
 *
 * Las respuestas se arman con las MISMAS funciones del cliente real (`clasificarRespuestaCae`,
 * `prevalidarVoucher`) y con los errores tipados reales, para que el servicio vea exactamente
 * lo que vería con ARCA.
 */
import type { VoucherData } from "@/lib/services/arca.service";
import {
  ArcaPrevalidacionError,
  ArcaTransporteError,
  clasificarRespuestaCae,
  prevalidarVoucher,
  type ArcaCredenciales,
  type ArcaMensaje,
  type ArcaTransporteCode,
  type ClienteWsfe,
  type ConsultaComprobanteCruda,
  type RespuestaSolicitudCae,
  type ResultGetCrudo,
} from "@/lib/services/wsfev1.client";

// ---------------------------------------------------------------------------
// Compuerta: pausa un proceso en un punto exacto y lo libera cuando el test quiere
// ---------------------------------------------------------------------------

export interface Compuerta {
  /** Se resuelve cuando alguien llegó a `pasar()` (quedó esperando). */
  readonly alcanzada: Promise<void>;
  /** Cuántos procesos llegaron. */
  readonly llegaron: () => number;
  /** Marca "alcanzada" y espera a que el test abra la compuerta. */
  pasar(): Promise<void>;
  abrir(): void;
}

export function crearCompuerta(): Compuerta {
  let abrir!: () => void;
  const abierta = new Promise<void>((r) => {
    abrir = r;
  });
  let alcanzar!: () => void;
  const alcanzada = new Promise<void>((r) => {
    alcanzar = r;
  });
  let n = 0;
  return {
    alcanzada,
    llegaron: () => n,
    async pasar() {
      n += 1;
      alcanzar();
      await abierta;
    },
    abrir,
  };
}

export const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** Serie fiscal tal como la ve ARCA: sin comercio. */
export interface SerieArca {
  cuit: string | number;
  produccion: boolean;
  pv: number;
  tipo: number;
}

export interface EmisionArca {
  serie: SerieArca;
  numero: number;
  voucher: VoucherData;
  cae: string;
  caeFchVto: string;
  fchProceso: string;
  /** Emitida fuera de PuntoX ("Comprobantes en línea"). */
  externa: boolean;
  resultGet: ResultGetCrudo;
}

export type OperacionArca = "ultimo" | "consultar" | "solicitar";

export interface LlamadaArca {
  op: OperacionArca;
  serie: SerieArca;
  numero?: number;
  /** Cómo terminó: `ok`, `inexistente`, `timeout`, `transporte`, `rechazo`, `vacia`, `error`… */
  resultado: string;
  /** Orden global de la llamada. */
  secuencia: number;
}

export interface EsperaArca {
  /** Demora fija antes de responder. */
  demoraMs?: number;
  /** Compuerta: la respuesta queda retenida hasta que el test la abra. */
  espera?: Compuerta;
}

export type DecisionSolicitud =
  /** ARCA autoriza (si el número corresponde) y responde, con demora o retenida. */
  | ({ tipo: "autorizar" } & EsperaArca)
  /** El cliente vence por tiempo; `procesa` indica si ARCA llegó a autorizarlo igual. */
  | ({ tipo: "timeout"; procesa: boolean } & EsperaArca)
  /** Falla de transporte (red, HTTP, WSAA); `procesa` indica si ARCA lo procesó antes de caerse. */
  | ({
      tipo: "transporte";
      etapa: "WSAA" | "WSFE";
      code: ArcaTransporteCode;
      procesa?: boolean;
      httpStatus?: number;
    } & EsperaArca)
  /** Rechazo explícito `R` de ARCA. */
  | ({ tipo: "rechazo"; errores?: ArcaMensaje[] } & EsperaArca)
  /** Respuesta vacía (sin `Resultado`). */
  | ({ tipo: "vacia" } & EsperaArca)
  /** El cliente descarta el comprobante antes de enviarlo. */
  | { tipo: "prevalidacion"; mensaje: string };

export type DecisionConsulta =
  /** Devuelve el comprobante emitido (si lo hay); `mutar` lo altera antes de responder. */
  | ({ tipo: "normal"; mutar?: (rg: ResultGetCrudo) => ResultGetCrudo } & EsperaArca)
  /** Responde el error 602: no existe. */
  | ({ tipo: "inexistente" } & EsperaArca)
  | ({ tipo: "error"; error: Error } & EsperaArca);

export type DecisionUltimo =
  | ({ tipo: "normal"; valor?: number } & EsperaArca)
  | ({ tipo: "error"; error: Error } & EsperaArca);

export interface ContextoSolicitud {
  voucher: VoucherData;
  serie: SerieArca;
  /** Número de orden de esta solicitud entre todas las del simulador (desde 1). */
  n: number;
}
export interface ContextoConsulta {
  serie: SerieArca;
  numero: number;
  n: number;
}
export interface ContextoUltimo {
  serie: SerieArca;
  n: number;
}

type Interceptor<C, D> = (ctx: C) => D | undefined | Promise<D | undefined>;

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

const cuitTexto = (cuit: string | number) => String(cuit).replace(/\D/g, "").padStart(11, "0");

const claveDe = (s: SerieArca) => `${cuitTexto(s.cuit)}|${s.produccion ? 1 : 0}|${s.pv}|${s.tipo}`;

const dos = (n: number) => String(n).padStart(2, "0");

/** `yyyymmddHHMMSS` en hora Argentina, como `FeCabResp.FchProceso`. */
function fchProcesoAhora(): string {
  const d = new Date(Date.now() - 3 * 3600_000);
  return (
    `${d.getUTCFullYear()}${dos(d.getUTCMonth() + 1)}${dos(d.getUTCDate())}` +
    `${dos(d.getUTCHours())}${dos(d.getUTCMinutes())}${dos(d.getUTCSeconds())}`
  );
}

function fchVtoEn10Dias(): string {
  const d = new Date(Date.now() + 10 * 86_400_000 - 3 * 3600_000);
  return `${d.getUTCFullYear()}${dos(d.getUTCMonth() + 1)}${dos(d.getUTCDate())}`;
}

/** La respuesta de `FECompConsultar` que ARCA daría por un comprobante autorizado. */
export function resultGetDe(
  v: VoucherData,
  cae: string,
  caeFchVto: string,
  fchProceso: string,
): ResultGetCrudo {
  const rg: ResultGetCrudo = {
    Concepto: v.Concepto,
    DocTipo: v.DocTipo,
    DocNro: v.DocNro,
    CbteDesde: v.CbteDesde,
    CbteHasta: v.CbteHasta,
    CbteFch: v.CbteFch,
    ImpTotal: v.ImpTotal,
    ImpTotConc: v.ImpTotConc,
    ImpNeto: v.ImpNeto,
    ImpOpEx: v.ImpOpEx,
    ImpTrib: v.ImpTrib,
    ImpIVA: v.ImpIVA,
    MonId: v.MonId,
    MonCotiz: v.MonCotiz,
    Resultado: "A",
    CodAutorizacion: cae,
    EmisionTipo: "CAE",
    FchVto: caeFchVto,
    FchProceso: fchProceso,
  };
  if (v.FchServDesde) rg.FchServDesde = v.FchServDesde;
  if (v.FchServHasta) rg.FchServHasta = v.FchServHasta;
  if (v.FchVtoPago) rg.FchVtoPago = v.FchVtoPago;
  if (v.Iva?.length) rg.Iva = { AlicIva: v.Iva.map((i) => ({ ...i })) };
  if (v.Tributos?.length) rg.Tributos = { Tributo: v.Tributos.map((t) => ({ ...t })) };
  if (v.CbtesAsoc?.length) rg.CbtesAsoc = { CbteAsoc: v.CbtesAsoc.map((c) => ({ ...c })) };
  // `CondicionIVAReceptorId` NO se devuelve: no figura en la respuesta de FECompConsultar (manual v4.8)
  return rg;
}

const MSG_NUMERO =
  "El numero o fecha del comprobante no se corresponde con el proximo a autorizar. Consultar metodo FECompUltimoAutorizado.";

// ---------------------------------------------------------------------------
// El simulador
// ---------------------------------------------------------------------------

export class SimuladorArca {
  readonly emisiones: EmisionArca[] = [];
  readonly llamadas: LlamadaArca[] = [];
  /** Pedidos de `FECAESolicitar` que ARCA rechazó por numeración (10016): nunca debería haber ninguno. */
  readonly rechazosPorNumero: LlamadaArca[] = [];
  /** Demora aplicada a toda respuesta que no tenga la suya (para que las carreras se solapen). */
  demoraBaseMs = 0;

  private base = new Map<string, number>();
  private contadorCae = 0;
  private secuencia = 0;
  private alUltimoFn?: Interceptor<ContextoUltimo, DecisionUltimo>;
  private alConsultarFn?: Interceptor<ContextoConsulta, DecisionConsulta>;
  private alSolicitarFn?: Interceptor<ContextoSolicitud, DecisionSolicitud>;
  private solicitudes = 0;
  private consultas = 0;
  private ultimos = 0;

  /** Deja el simulador como nuevo (los interceptores también). */
  reiniciar(): void {
    this.emisiones.length = 0;
    this.llamadas.length = 0;
    this.rechazosPorNumero.length = 0;
    this.base.clear();
    this.demoraBaseMs = 0;
    this.alUltimoFn = undefined;
    this.alConsultarFn = undefined;
    this.alSolicitarFn = undefined;
    this.solicitudes = 0;
    this.consultas = 0;
    this.ultimos = 0;
    // El contador de CAE sigue: nunca se repite un CAE entre tests
  }

  alUltimo(fn: Interceptor<ContextoUltimo, DecisionUltimo> | undefined): void {
    this.alUltimoFn = fn;
  }
  alConsultar(fn: Interceptor<ContextoConsulta, DecisionConsulta> | undefined): void {
    this.alConsultarFn = fn;
  }
  alSolicitar(fn: Interceptor<ContextoSolicitud, DecisionSolicitud> | undefined): void {
    this.alSolicitarFn = fn;
  }

  /** ARCA ya tiene autorizado hasta `ultimo` en esa serie (sin comprobantes concretos). */
  sembrar(serie: SerieArca, ultimo: number): void {
    this.base.set(claveDe(serie), ultimo);
  }

  /** Último autorizado según ARCA (el mayor entre lo sembrado y lo emitido). */
  ultimoDe(serie: SerieArca): number {
    const clave = claveDe(serie);
    const emitidos = this.emisiones.filter((e) => claveDe(e.serie) === clave).map((e) => e.numero);
    return Math.max(this.base.get(clave) ?? 0, ...emitidos, 0);
  }

  emisionesDe(serie: SerieArca): EmisionArca[] {
    const clave = claveDe(serie);
    return this.emisiones.filter((e) => claveDe(e.serie) === clave);
  }

  solicitudesDe(serie?: SerieArca): LlamadaArca[] {
    return this.llamadas.filter(
      (l) => l.op === "solicitar" && (!serie || claveDe(l.serie) === claveDe(serie)),
    );
  }

  consultasDe(serie?: SerieArca): LlamadaArca[] {
    return this.llamadas.filter(
      (l) => l.op === "consultar" && (!serie || claveDe(l.serie) === claveDe(serie)),
    );
  }

  /** Alguien emitió un comprobante en ese número por fuera de PuntoX (otro payload, otro cliente). */
  emisionExterna(serie: SerieArca, voucher: VoucherData): EmisionArca {
    return this.autorizarEnArca(serie, voucher, true);
  }

  private nuevoCae(): string {
    this.contadorCae += 1;
    return String(70_000_000_000_000 + this.contadorCae);
  }

  private anotar(op: OperacionArca, serie: SerieArca, resultado: string, numero?: number): LlamadaArca {
    this.secuencia += 1;
    const llamada: LlamadaArca = { op, serie, numero, resultado, secuencia: this.secuencia };
    this.llamadas.push(llamada);
    return llamada;
  }

  private autorizarEnArca(serie: SerieArca, voucher: VoucherData, externa: boolean): EmisionArca {
    const cae = this.nuevoCae();
    const caeFchVto = fchVtoEn10Dias();
    const fchProceso = fchProcesoAhora();
    const emision: EmisionArca = {
      serie,
      numero: voucher.CbteDesde,
      voucher: JSON.parse(JSON.stringify(voucher)) as VoucherData,
      cae,
      caeFchVto,
      fchProceso,
      externa,
      resultGet: resultGetDe(voucher, cae, caeFchVto, fchProceso),
    };
    this.emisiones.push(emision);
    return emision;
  }

  private async esperar(e: EsperaArca | undefined): Promise<void> {
    const ms = e?.demoraMs ?? this.demoraBaseMs;
    if (ms > 0) await dormir(ms);
    if (e?.espera) await e.espera.pasar();
  }

  /** Cliente WSFEv1 para unas credenciales (lo devuelve el `crearClienteWsfe` mockeado). */
  clientePara(cred: ArcaCredenciales): ClienteWsfe {
    const serieDe = (pv: number, tipo: number): SerieArca => ({
      cuit: cuitTexto(cred.cuit),
      produccion: cred.production,
      pv,
      tipo,
    });

    return {
      ultimoAutorizado: async (pv, tipo) => {
        const serie = serieDe(pv, tipo);
        this.ultimos += 1;
        const decision = (await this.alUltimoFn?.({ serie, n: this.ultimos })) ?? { tipo: "normal" as const };
        if (decision.tipo === "error") {
          this.anotar("ultimo", serie, "error");
          await this.esperar(decision);
          throw decision.error;
        }
        const valor = decision.valor ?? this.ultimoDe(serie);
        this.anotar("ultimo", serie, "ok", valor);
        await this.esperar(decision);
        return valor;
      },

      consultar: async (pv, tipo, numero): Promise<ConsultaComprobanteCruda> => {
        const serie = serieDe(pv, tipo);
        this.consultas += 1;
        const decision = (await this.alConsultarFn?.({ serie, numero, n: this.consultas })) ?? {
          tipo: "normal" as const,
        };
        if (decision.tipo === "error") {
          this.anotar("consultar", serie, "error", numero);
          await this.esperar(decision);
          throw decision.error;
        }
        const emision =
          decision.tipo === "inexistente"
            ? undefined
            : this.emisionesDe(serie).find((e) => e.numero === numero);
        if (!emision) {
          this.anotar("consultar", serie, "inexistente", numero);
          await this.esperar(decision);
          const errores: ArcaMensaje[] = [
            { Code: 602, Msg: "No existen datos en nuestros registros para los parametros ingresados." },
          ];
          return {
            existe: false,
            resultGet: null,
            errores,
            eventos: [],
            respuesta: { Errors: { Err: errores } },
          };
        }
        let rg: ResultGetCrudo = JSON.parse(JSON.stringify(emision.resultGet)) as ResultGetCrudo;
        if (decision.tipo === "normal" && decision.mutar) rg = decision.mutar(rg);
        this.anotar("consultar", serie, "ok", numero);
        await this.esperar(decision);
        return { existe: true, resultGet: rg, errores: [], eventos: [], respuesta: { ResultGet: rg } };
      },

      solicitarCae: async (voucher): Promise<RespuestaSolicitudCae> => {
        // Igual que el cliente real: valida localmente antes de tocar la red
        prevalidarVoucher(voucher);
        const serie = serieDe(voucher.PtoVta, voucher.CbteTipo);
        this.solicitudes += 1;
        const decision = (await this.alSolicitarFn?.({ voucher, serie, n: this.solicitudes })) ?? {
          tipo: "autorizar" as const,
        };

        if (decision.tipo === "prevalidacion") {
          this.anotar("solicitar", serie, "prevalidacion", voucher.CbteDesde);
          throw new ArcaPrevalidacionError(decision.mensaje);
        }

        if (decision.tipo === "timeout" || decision.tipo === "transporte") {
          // ARCA puede haber procesado el pedido aunque el cliente no se entere
          const procesado = decision.procesa ? this.procesar(serie, voucher) : null;
          this.anotar(
            "solicitar",
            serie,
            `${decision.tipo}${procesado?.emision ? "+emitida" : ""}${procesado && !procesado.emision ? "+10016" : ""}`,
            voucher.CbteDesde,
          );
          if (procesado && !procesado.emision) this.registrarRechazoNumero(serie, voucher);
          await this.esperar(decision);
          if (decision.tipo === "timeout") {
            throw new ArcaTransporteError("ARCA no respondió en 25 s (FECAESolicitar)", {
              code: "TIMEOUT",
              etapa: "WSFE",
              operacion: "FECAESolicitar",
            });
          }
          throw new ArcaTransporteError(
            decision.etapa === "WSAA" ? "No se pudo iniciar sesión en WSAA" : "ARCA respondió con un error HTTP",
            {
              code: decision.code,
              etapa: decision.etapa,
              operacion: decision.etapa === "WSAA" ? "WSAA loginCms" : "FECAESolicitar",
              httpStatus: decision.httpStatus,
            },
          );
        }

        if (decision.tipo === "rechazo") {
          const errores = decision.errores ?? [{ Code: 10015, Msg: "Rechazo simulado por ARCA" }];
          this.anotar("solicitar", serie, "rechazo", voucher.CbteDesde);
          await this.esperar(decision);
          return clasificarRespuestaCae(respuestaRechazo(errores));
        }

        if (decision.tipo === "vacia") {
          this.anotar("solicitar", serie, "vacia", voucher.CbteDesde);
          await this.esperar(decision);
          return clasificarRespuestaCae({});
        }

        // autorizar: ARCA procesa al recibirlo y la respuesta puede tardar
        const procesado = this.procesar(serie, voucher);
        this.anotar("solicitar", serie, procesado.emision ? "ok" : "rechazo-10016", voucher.CbteDesde);
        if (!procesado.emision) this.registrarRechazoNumero(serie, voucher);
        await this.esperar(decision);
        if (!procesado.emision) {
          return clasificarRespuestaCae(
            respuestaRechazo([{ Code: 10016, Msg: MSG_NUMERO }]),
          );
        }
        const e = procesado.emision;
        return clasificarRespuestaCae({
          FeCabResp: { Resultado: "A", FchProceso: e.fchProceso },
          FeDetResp: {
            FECAEDetResponse: [{ Resultado: "A", CAE: e.cae, CAEFchVto: e.caeFchVto }],
          },
        });
      },
    };
  }

  private registrarRechazoNumero(serie: SerieArca, voucher: VoucherData): void {
    const llamada = [...this.llamadas]
      .reverse()
      .find(
        (l) =>
          l.op === "solicitar" && l.numero === voucher.CbteDesde && claveDe(l.serie) === claveDe(serie),
      );
    if (llamada) this.rechazosPorNumero.push(llamada);
  }

  /** ARCA recibe un pedido: lo autoriza si corresponde al próximo número; si no, error 10016. */
  private procesar(serie: SerieArca, voucher: VoucherData): { emision?: EmisionArca } {
    const esperado = this.ultimoDe(serie) + 1;
    if (voucher.CbteDesde !== esperado || voucher.CbteHasta !== voucher.CbteDesde) return {};
    return { emision: this.autorizarEnArca(serie, voucher, false) };
  }
}

function respuestaRechazo(errores: ArcaMensaje[]) {
  return {
    FeCabResp: { Resultado: "R", FchProceso: fchProcesoAhora() },
    FeDetResp: {
      FECAEDetResponse: [{ Resultado: "R", Observaciones: { Obs: errores } }],
    },
    Errors: { Err: errores },
  };
}

// ---------------------------------------------------------------------------
// Payload de ejemplo para pruebas del coordinador (sin pasar por `autorizarComprobante`)
// ---------------------------------------------------------------------------

/** `VoucherData` de una Factura B a consumidor final por $1000 con IVA 21 incluido. */
export function voucherDePrueba(params: {
  pv: number;
  tipo?: number;
  numero: number;
  cbteFch: string;
  total?: number;
}): VoucherData {
  const total = params.total ?? 1000;
  const neto = Math.round((total / 1.21) * 100) / 100;
  const iva = Math.round((total - neto) * 100) / 100;
  return {
    CantReg: 1,
    PtoVta: params.pv,
    CbteTipo: params.tipo ?? 6,
    Concepto: 1,
    DocTipo: 99,
    DocNro: 0,
    CbteDesde: params.numero,
    CbteHasta: params.numero,
    CbteFch: params.cbteFch,
    ImpTotal: total,
    ImpTotConc: 0,
    ImpNeto: neto,
    ImpOpEx: 0,
    ImpIVA: iva,
    ImpTrib: 0,
    MonId: "PES",
    MonCotiz: 1,
    CondicionIVAReceptorId: 5,
    Iva: [{ Id: 5, BaseImp: neto, Importe: iva }],
  };
}
