import { createHash, randomUUID } from "node:crypto";
import type {
  Prisma,
  PrismaClient,
  TipoAccionFiscal,
} from "../../../prisma/generated/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { AppErrorClass, ErrorCode, createError } from "@/lib/errors/types";
import type { VoucherData } from "@/lib/services/arca.service";

/**
 * Coordinador persistente de series fiscales (SPEC-FISC-003, T05).
 *
 * Una serie es `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo)` SIN `TenantId`
 * (FIS-D08): dos comercios con el mismo CUIT comparten la secuencia que controla ARCA.
 * La exclusión se logra con lease + fencing token + reserva durable, siempre en
 * transacciones CORTAS: nunca se mantiene una transacción ni un lock abierto durante
 * una llamada a ARCA, y nunca se usan locks de sesión (PgBouncer).
 *
 * Fases (§9.1 de la spec), con la llamada a ARCA FUERA de estas funciones:
 *   2. `adquirirLease`   -> lease + `FenceToken + 1` (barrera de reserva activa).
 *   3B. `reservarNumero` -> escritura fenced: intento `SOLICITANDO` + reserva durable.
 *   4. `consolidar`      -> escritura fenced: autorizado / rechazo / incierto, o evento tardío.
 *
 * Todas las horas (vencimiento del lease, etc.) salen de `now()` de la base, nunca del servidor.
 */

/** Cliente de Prisma que abre transacciones (el `prisma` global o uno mockeado). */
export type DbCoordinador = Pick<PrismaClient, "$transaction">;

/** TTL por defecto del lease (plan: 60 s, renovable antes del envío). */
export const TTL_LEASE_MS = 60_000;

/** Estados de un intento que ocupan su número en la serie (índice único parcial). */
export const ESTADOS_INTENTO_DUENO_VIVO = [
  "SOLICITANDO",
  "RESULTADO_INCIERTO",
  "AUTORIZADO",
  "INCONSISTENTE",
] as const;

// Las TX del coordinador son cortas, pero la base remota tiene 125-260 ms por consulta.
const OPCIONES_TX = { timeout: 15_000, maxWait: 10_000 } as const;

// ---------------------------------------------------------------------------
// Errores tipados (todos 409 con `details.motivo`; `handleError` los responde)
// ---------------------------------------------------------------------------

/** Base de los errores del coordinador: 409 con `details.motivo`. */
export class SerieFiscalError extends AppErrorClass {
  readonly motivo: string;

  constructor(motivo: string, mensaje: string, details: Record<string, unknown> = {}) {
    super(ErrorCode.CONFLICT, mensaje, 409, { motivo, ...details });
    this.name = "SerieFiscalError";
    this.motivo = motivo;
  }
}

/** Otra operación tiene el lease vigente de la serie. Reintentable. */
export class SerieOcupadaError extends SerieFiscalError {
  constructor() {
    super(
      "SERIE_OCUPADA",
      "Hay otra autorización en curso en esta serie fiscal; reintentá en unos segundos",
      { reintentable: true },
    );
    this.name = "SerieOcupadaError";
  }
}

/** La serie tiene una reserva durable de otro intento: no se asignan números nuevos. */
export class SerieConReservaActivaError extends SerieFiscalError {
  readonly intentoBloqueanteId: bigint;

  constructor(intentoBloqueanteId: bigint) {
    super(
      "SERIE_CON_RESERVA_ACTIVA",
      "Serie fiscal aguardando verificación de un intento previo",
      { intentoBloqueanteId: Number(intentoBloqueanteId) },
    );
    this.name = "SerieConReservaActivaError";
    this.intentoBloqueanteId = intentoBloqueanteId;
  }
}

/** El lease venció o lo tomó otro (owner/fence ya no coinciden): se aborta sin escribir. */
export class LeasePerdidoError extends SerieFiscalError {
  constructor() {
    super(
      "LEASE_PERDIDO",
      "Se perdió el turno sobre la serie fiscal; reintentá la operación",
      { reintentable: true },
    );
    this.name = "LeasePerdidoError";
  }
}

/** El número ya tiene un dueño (intento vivo o factura autorizada/pendiente histórica). */
export class NumeroOcupadoError extends SerieFiscalError {
  readonly cbteNumero: number;
  readonly causa: string;

  constructor(cbteNumero: number, causa: string) {
    super(
      "NUMERO_OCUPADO",
      `El número ${cbteNumero} de la serie fiscal ya está ocupado`,
      { cbteNumero, causa },
    );
    this.name = "NumeroOcupadoError";
    this.cbteNumero = cbteNumero;
    this.causa = causa;
  }
}

/** El comprobante ya tiene un número vivo o autorizado: nunca se le pide uno nuevo. */
export class ComprobanteConIntentoVivoError extends SerieFiscalError {
  constructor(causa: string) {
    super(
      "COMPROBANTE_CON_INTENTO_VIVO",
      "El comprobante ya tiene una solicitud fiscal en curso, por verificar o autorizada",
      { causa },
    );
    this.name = "ComprobanteConIntentoVivoError";
  }
}

/** Dos operaciones crearon a la vez el mismo intento del mismo comprobante. */
export class IntentoConcurrenteError extends SerieFiscalError {
  constructor() {
    super(
      "INTENTO_CONCURRENTE",
      "Otra operación está creando un intento fiscal para este comprobante",
      { reintentable: true },
    );
    this.name = "IntentoConcurrenteError";
  }
}

// ---------------------------------------------------------------------------
// Clave de serie y utilidades
// ---------------------------------------------------------------------------

export interface ClaveSerie {
  /** 11 dígitos, sin guiones. */
  cuitEmisor: string;
  /** true = producción, false = homologación. */
  entornoProduccion: boolean;
  puntoVenta: number;
  cbteTipo: number;
}

/**
 * Normaliza la identidad de una serie fiscal. NO lleva `TenantId` (FIS-D08).
 * El CUIT se reduce a 11 dígitos; lo demás se valida acá para que ninguna serie
 * "casi igual" se cree por error de formato.
 */
export function claveSerie(params: {
  cuitEmisor: string | number | bigint;
  entornoProduccion: boolean;
  puntoVenta: number;
  cbteTipo: number;
}): ClaveSerie {
  const cuit = String(params.cuitEmisor ?? "").replace(/\D/g, "");
  if (cuit.length !== 11) {
    throw createError.validation("El CUIT del emisor debe tener 11 dígitos");
  }
  if (typeof params.entornoProduccion !== "boolean") {
    throw createError.validation("El entorno fiscal debe ser producción u homologación");
  }
  if (!Number.isInteger(params.puntoVenta) || params.puntoVenta <= 0) {
    throw createError.validation("El punto de venta debe ser un entero positivo");
  }
  if (!Number.isInteger(params.cbteTipo) || params.cbteTipo <= 0) {
    throw createError.validation("El tipo de comprobante debe ser un entero positivo");
  }
  return {
    cuitEmisor: cuit,
    entornoProduccion: params.entornoProduccion,
    puntoVenta: params.puntoVenta,
    cbteTipo: params.cbteTipo,
  };
}

/** Identificador único de un proceso que pide el lease (cabe en `LeaseOwner`, VarChar(64)). */
export function generarOwnerLease(): string {
  return randomUUID();
}

function validarOwner(owner: string): void {
  if (typeof owner !== "string" || owner.length === 0 || owner.length > 64) {
    throw createError.validation("El owner del lease debe tener entre 1 y 64 caracteres");
  }
}

function validarTtl(ttlMs: number): void {
  if (!Number.isInteger(ttlMs) || ttlMs <= 0) {
    throw createError.validation("El TTL del lease debe ser un entero positivo en milisegundos");
  }
}

/** Abre una transacción corta con `lock_timeout` de 5 s (los locks vencidos salen 409). */
function enTx<T>(
  db: DbCoordinador,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return db.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    return fn(tx);
  }, OPCIONES_TX);
}

const CLAVE_SECRETA = /(token|sign|cert|private|clave|password|secret|authorization|^key$)/i;

/** Saca de un texto lo que parezca token, sign o PEM. */
function limpiarTexto(texto: string): string {
  return texto
    .replace(/<(token|sign)>[\s\S]*?<\/\1>/gi, "<$1>[oculto]</$1>")
    .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, "[pem oculto]");
}

function limpiarValor(valor: unknown): unknown {
  if (typeof valor === "string") return limpiarTexto(valor);
  if (Array.isArray(valor)) return valor.map(limpiarValor);
  if (valor && typeof valor === "object") {
    const salida: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (CLAVE_SECRETA.test(k)) continue;
      salida[k] = limpiarValor(v);
    }
    return salida;
  }
  return valor;
}

/**
 * Deja un valor listo para guardar como JSON de auditoría: serializable (BigInt a texto,
 * fechas a ISO) y sin secretos (claves que parecen certificado, token o sign, y PEM en textos).
 */
export function sanitizarJson(valor: unknown): Prisma.InputJsonValue {
  const texto = JSON.stringify(valor, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  if (texto === undefined) return {};
  return limpiarValor(JSON.parse(texto)) as Prisma.InputJsonValue;
}

function huella(valor: unknown): string {
  return createHash("sha256").update(JSON.stringify(valor)).digest("hex");
}

/** `YYYYMMDD`, `YYYY-MM-DD` o `Date` a una fecha (sin hora) en UTC para columnas `@db.Date`. */
function aFechaDia(valor: string | Date): Date {
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) throw createError.validation("Fecha del comprobante inválida");
    return new Date(Date.UTC(valor.getUTCFullYear(), valor.getUTCMonth(), valor.getUTCDate()));
  }
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(valor);
  if (!m) throw createError.validation("La fecha del comprobante debe ser YYYYMMDD");
  const fecha = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (fecha.getUTCMonth() !== Number(m[2]) - 1) {
    throw createError.validation("Fecha del comprobante inválida");
  }
  return fecha;
}

function fechaSql(fecha: Date | null): string | null {
  return fecha ? fecha.toISOString().slice(0, 10) : null;
}

function esViolacionUnica(error: unknown): error is { code: string; meta?: { target?: unknown } } {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { code?: unknown }).code === "P2002"
  );
}

// ---------------------------------------------------------------------------
// Fase 2: adquirir el lease
// ---------------------------------------------------------------------------

interface FilaSerie {
  Id: bigint;
  LeaseOwner: string | null;
  FenceToken: bigint;
  ReservaActivaIntentoId: bigint | null;
  LeaseVigente: boolean;
}

async function seleccionarSerieParaActualizar(
  tx: Prisma.TransactionClient,
  clave: ClaveSerie,
): Promise<FilaSerie | null> {
  const filas = await tx.$queryRaw<FilaSerie[]>`
    SELECT "Id", "LeaseOwner", "FenceToken", "ReservaActivaIntentoId",
           ("LeaseExpiraEn" IS NOT NULL AND "LeaseExpiraEn" > (now() AT TIME ZONE 'UTC')) AS "LeaseVigente"
    FROM "SerieFiscal"
    WHERE "CuitEmisor" = ${clave.cuitEmisor}
      AND "EntornoProduccion" = ${clave.entornoProduccion}
      AND "PuntoVenta" = ${clave.puntoVenta}
      AND "CbteTipo" = ${clave.cbteTipo}
    FOR UPDATE`;
  const fila = filas[0];
  if (!fila) return null;
  return {
    Id: BigInt(fila.Id),
    LeaseOwner: fila.LeaseOwner ?? null,
    FenceToken: BigInt(fila.FenceToken),
    ReservaActivaIntentoId:
      fila.ReservaActivaIntentoId == null ? null : BigInt(fila.ReservaActivaIntentoId),
    LeaseVigente: !!fila.LeaseVigente,
  };
}

export interface OpcionesAdquirirLease {
  /** Duración del lease. Por defecto 60 s. */
  ttlMs?: number;
  /**
   * Sólo para Recuperar / Resolver (T07): deja pasar la barrera de reserva activa
   * ÚNICAMENTE si la reserva es de ESTE intento (el que se está recuperando). Cualquier
   * otra reserva sigue bloqueando. Sin esta opción, una reserva activa siempre da 409.
   */
  recuperarIntentoId?: bigint | null;
}

export interface LeaseAdquirido {
  serieId: bigint;
  /** Fencing token del reclamo: toda escritura posterior lo verifica. */
  fence: bigint;
}

/**
 * Adquiere el lease de una serie fiscal en una TX corta:
 * `SELECT … FOR UPDATE` de la fila (la crea si falta, seguro ante dos creadores a la vez),
 * lease vigente de otro (409 reintentable), barrera de reserva activa y reclamo condicional
 * `LeaseOwner = owner, FenceToken = FenceToken + 1, LeaseExpiraEn = now() + ttl`.
 *
 * El lease vigente se evalúa ANTES que la reserva: una emisión en vuelo (que ya reservó su
 * número y espera a ARCA) da `SerieOcupadaError` (reintentable). La reserva activa bloquea
 * con `SerieConReservaActivaError` sólo cuando el lease YA NO está vigente (vencido o
 * liberado): el intento pudo haber salido hacia ARCA y hay que verificarlo.
 * El UPDATE del reclamo repite ambas condiciones, así que sigue siendo atómico.
 */
export async function adquirirLease(
  db: DbCoordinador,
  serie: ClaveSerie,
  owner: string,
  opciones: OpcionesAdquirirLease = {},
): Promise<LeaseAdquirido> {
  const ttlMs = opciones.ttlMs ?? TTL_LEASE_MS;
  validarOwner(owner);
  validarTtl(ttlMs);
  const clave = claveSerie(serie);
  const recuperar = opciones.recuperarIntentoId ?? null;

  return enTx(db, async (tx) => {
    let fila = await seleccionarSerieParaActualizar(tx, clave);
    if (!fila) {
      // Dos creadores a la vez: el segundo no hace nada y re-lee la fila del primero.
      await tx.$executeRaw`
        INSERT INTO "SerieFiscal" ("CuitEmisor", "EntornoProduccion", "PuntoVenta", "CbteTipo", "FenceToken", "FechaActualizacion")
        VALUES (${clave.cuitEmisor}, ${clave.entornoProduccion}, ${clave.puntoVenta}, ${clave.cbteTipo}, 0, (now() AT TIME ZONE 'UTC'))
        ON CONFLICT ("CuitEmisor", "EntornoProduccion", "PuntoVenta", "CbteTipo") DO NOTHING`;
      fila = await seleccionarSerieParaActualizar(tx, clave);
      if (!fila) throw createError.internal("No se pudo crear la serie fiscal");
    }

    // Lease vigente = hay una operación en vuelo (aunque ya haya reservado su número):
    // es una espera reintentable, no una serie "aguardando verificación".
    if (fila.LeaseVigente) throw new SerieOcupadaError();
    // Lease no vigente + reserva activa de OTRO intento: el número pudo haber salido hacia ARCA.
    if (fila.ReservaActivaIntentoId != null && fila.ReservaActivaIntentoId !== recuperar) {
      throw new SerieConReservaActivaError(fila.ReservaActivaIntentoId);
    }

    const reclamadas = await tx.$queryRaw<{ FenceToken: bigint }[]>`
      UPDATE "SerieFiscal"
      SET "LeaseOwner" = ${owner},
          "FenceToken" = "FenceToken" + 1,
          "LeaseExpiraEn" = (now() AT TIME ZONE 'UTC') + (${ttlMs}::double precision * interval '1 millisecond'),
          "FechaActualizacion" = (now() AT TIME ZONE 'UTC')
      WHERE "Id" = ${fila.Id}
        AND ("LeaseOwner" IS NULL OR "LeaseExpiraEn" IS NULL OR "LeaseExpiraEn" <= (now() AT TIME ZONE 'UTC'))
        AND ("ReservaActivaIntentoId" IS NULL OR "ReservaActivaIntentoId" = ${recuperar}::bigint)
      RETURNING "FenceToken"`;
    if (reclamadas.length === 0) throw new SerieOcupadaError();

    return { serieId: fila.Id, fence: BigInt(reclamadas[0].FenceToken) };
  });
}

/**
 * Extiende el lease del dueño vigente (por ejemplo antes del envío). Condicional:
 * `owner` y `fence` tienen que coincidir y el lease no puede haber vencido; si no,
 * `LeasePerdidoError`.
 */
export async function renovarLease(
  db: DbCoordinador,
  params: { serieId: bigint; owner: string; fence: bigint; ttlMs?: number },
): Promise<void> {
  const ttlMs = params.ttlMs ?? TTL_LEASE_MS;
  validarOwner(params.owner);
  validarTtl(ttlMs);

  await enTx(db, async (tx) => {
    const filas = await tx.$executeRaw`
      UPDATE "SerieFiscal"
      SET "LeaseExpiraEn" = (now() AT TIME ZONE 'UTC') + (${ttlMs}::double precision * interval '1 millisecond'),
          "FechaActualizacion" = (now() AT TIME ZONE 'UTC')
      WHERE "Id" = ${params.serieId}
        AND "LeaseOwner" = ${params.owner}
        AND "FenceToken" = ${params.fence}::bigint
        AND "LeaseExpiraEn" > (now() AT TIME ZONE 'UTC')`;
    if (filas === 0) throw new LeasePerdidoError();
  });
}

/**
 * Libera el lease SIN esperar al TTL: el dueño vigente (`owner` + `fence`) lo suelta porque
 * ya no lo necesita (falló algo antes de reservar un número, o terminó una consulta de
 * Recuperar / Verificar). Condicional como toda escritura de la serie: si ya lo tomó otro o
 * se liberó, no toca nada. NUNCA toca `ReservaActivaIntentoId`: soltar el lease no libera la
 * reserva de un número (F3-D05).
 *
 * Devuelve `true` si lo liberó, `false` si ya no era suyo (no es un error: no hay nada
 * que soltar).
 */
export async function liberarLease(
  db: DbCoordinador,
  params: { serieId: bigint; owner: string; fence: bigint },
): Promise<boolean> {
  validarOwner(params.owner);
  return enTx(db, async (tx) => {
    const filas = await tx.$executeRaw`
      UPDATE "SerieFiscal"
      SET "LeaseOwner" = NULL,
          "LeaseExpiraEn" = NULL,
          "FechaActualizacion" = (now() AT TIME ZONE 'UTC')
      WHERE "Id" = ${params.serieId}
        AND "LeaseOwner" = ${params.owner}
        AND "FenceToken" = ${params.fence}::bigint`;
    return filas > 0;
  });
}

// ---------------------------------------------------------------------------
// Fase 3B: reservar el número (snapshot durable previo al envío)
// ---------------------------------------------------------------------------

export interface IdentidadFiscal {
  cuitEmisor: string | number | bigint;
  entornoProduccion: boolean;
  puntoVenta: number;
  cbteTipo: number;
  /** Fecha del comprobante (`YYYYMMDD`, `YYYY-MM-DD` o `Date`); día calendario argentino. */
  cbteFch: string | Date;
}

export interface ReservarNumeroParams {
  serieId: bigint;
  owner: string;
  fence: bigint;
  comprobanteId: bigint;
  tenantId: bigint;
  /** Sucursal del comprobante: se usa sólo si hay que crear la FacturaElectronica. */
  sucursalId: bigint;
  /** Número que se va a pedir a ARCA (`FECompUltimoAutorizado + 1`). */
  numero: number;
  identidad: IdentidadFiscal;
  /** Payload exacto que se enviará a ARCA (se guarda sin secretos). */
  payloadNormalizado: VoucherData;
  tipoAccion: TipoAccionFiscal;
  usuarioId?: bigint | null;
  /** Quién lo disparó: VENTA, COBRO, NOTA_CREDITO, NOTA_DEBITO, REPROCESO, LOTE, MANUAL… */
  procesoOrigen: string;
  loteId?: bigint | null;
}

export interface NumeroReservado {
  /** `Id` interno del intento. */
  intentoId: bigint;
  /** UUID público del intento. */
  intentoUuid: string;
  intentoNumero: number;
  facturaElectronicaId: bigint;
  cbteNumero: number;
}

/**
 * TX 3B: persiste, ANTES de llamar a ARCA, el intento `SOLICITANDO` con la identidad
 * congelada y el payload, y deja la reserva durable en la serie.
 *
 * Todo cuelga de un `UPDATE` fenced (`LeaseOwner`, `FenceToken` y `LeaseExpiraEn > now()`):
 * si da 0 filas se aborta con `LeasePerdidoError` sin crear nada (el proceso zombi no
 * llega a ARCA). Verifica que el número no tenga dueño vivo en la serie, que no exista
 * una FE autorizada de ese número ni una FE `PENDIENTE` histórica (sin identidad) del
 * mismo comercio, y que el comprobante no tenga ya un número vivo o autorizado.
 *
 * Nunca borra nada. Un P2002 del índice único parcial sale como `NumeroOcupadoError`.
 */
export async function reservarNumero(
  db: DbCoordinador,
  p: ReservarNumeroParams,
): Promise<NumeroReservado> {
  validarOwner(p.owner);
  if (!Number.isInteger(p.numero) || p.numero <= 0) {
    throw createError.validation("El número de comprobante debe ser un entero positivo");
  }
  const clave = claveSerie(p.identidad);
  const cbteFch = aFechaDia(p.identidad.cbteFch);
  const payload = sanitizarJson(p.payloadNormalizado);
  const procesoOrigen = p.procesoOrigen.slice(0, 50);

  try {
    return await enTx(db, async (tx) => {
      // 1. Barrera fenced: sin owner + fence + lease vigente no se escribe nada.
      const fenced = await tx.$executeRaw`
        UPDATE "SerieFiscal"
        SET "FechaActualizacion" = (now() AT TIME ZONE 'UTC')
        WHERE "Id" = ${p.serieId}
          AND "LeaseOwner" = ${p.owner}
          AND "FenceToken" = ${p.fence}::bigint
          AND "LeaseExpiraEn" > (now() AT TIME ZONE 'UTC')`;
      if (fenced === 0) throw new LeasePerdidoError();

      // 2. La identidad pedida tiene que ser la de la serie que se tiene en lease.
      const serie = await tx.serieFiscal.findUnique({ where: { Id: p.serieId } });
      if (
        !serie ||
        serie.CuitEmisor !== clave.cuitEmisor ||
        serie.EntornoProduccion !== clave.entornoProduccion ||
        serie.PuntoVenta !== clave.puntoVenta ||
        serie.CbteTipo !== clave.cbteTipo
      ) {
        throw createError.internal("La identidad fiscal no coincide con la serie del lease");
      }
      if (serie.ReservaActivaIntentoId != null) {
        throw new SerieConReservaActivaError(serie.ReservaActivaIntentoId);
      }

      // 3. Un comprobante nunca pide un segundo número mientras tenga uno vivo.
      const vivoDelComprobante = await tx.intentoFacturaElectronica.findFirst({
        where: {
          TenantId: p.tenantId,
          ComprobanteId: p.comprobanteId,
          EstadoIntento: { in: [...ESTADOS_INTENTO_DUENO_VIVO] },
        },
        select: { Id: true },
      });
      if (vivoDelComprobante) throw new ComprobanteConIntentoVivoError("INTENTO_VIVO");

      const feExistente = await tx.facturaElectronica.findFirst({
        where: { ComprobanteId: p.comprobanteId, TenantId: p.tenantId },
      });
      if (feExistente?.Estado === "AUTORIZADO") {
        throw new ComprobanteConIntentoVivoError("FE_AUTORIZADA");
      }
      if (feExistente?.Estado === "PENDIENTE" && feExistente.CbteNumero != null) {
        throw new ComprobanteConIntentoVivoError("FE_PENDIENTE_CON_NUMERO");
      }

      // 4. El número no puede tener dueño vivo en la serie (la base también lo impide).
      const dueno = await tx.intentoFacturaElectronica.findFirst({
        where: {
          CuitEmisor: clave.cuitEmisor,
          EntornoProduccion: clave.entornoProduccion,
          PuntoVenta: clave.puntoVenta,
          CbteTipo: clave.cbteTipo,
          CbteNumero: p.numero,
          EstadoIntento: { in: [...ESTADOS_INTENTO_DUENO_VIVO] },
        },
        select: { Id: true },
      });
      if (dueno) throw new NumeroOcupadoError(p.numero, "INTENTO_VIVO");

      // 5. FE autorizada de ese número (con identidad real) o histórica sin identidad
      //    (autorizada o PENDIENTE) del mismo comercio: se protege hasta verificarla.
      const feOcupante = await tx.facturaElectronica.findFirst({
        where: {
          OR: [
            {
              CuitEmisor: clave.cuitEmisor,
              EntornoProduccion: clave.entornoProduccion,
              PuntoVenta: clave.puntoVenta,
              CbteTipo: clave.cbteTipo,
              CbteNumero: p.numero,
              Estado: "AUTORIZADO",
            },
            {
              TenantId: p.tenantId,
              PuntoVenta: clave.puntoVenta,
              CbteTipo: clave.cbteTipo,
              CbteNumero: p.numero,
              CuitEmisor: null,
              Estado: { in: ["AUTORIZADO", "PENDIENTE"] },
            },
          ],
        },
        select: { Id: true, Estado: true },
      });
      if (feOcupante) {
        throw new NumeroOcupadoError(
          p.numero,
          feOcupante.Estado === "AUTORIZADO" ? "FE_AUTORIZADA" : "FE_PENDIENTE_HISTORICA",
        );
      }

      // 6. Factura electrónica del comprobante (se crea si falta; nunca se borra).
      const datosFe = {
        CbteTipo: clave.cbteTipo,
        CbteNumero: p.numero,
        PuntoVenta: clave.puntoVenta,
        Concepto: p.payloadNormalizado.Concepto,
        DocTipo: p.payloadNormalizado.DocTipo,
        DocNro: String(p.payloadNormalizado.DocNro),
        ImpTotal: p.payloadNormalizado.ImpTotal,
        ImpNeto: p.payloadNormalizado.ImpNeto,
        ImpIva: p.payloadNormalizado.ImpIVA,
        ImpTrib: p.payloadNormalizado.ImpTrib ?? 0,
        ImpOpEx: p.payloadNormalizado.ImpOpEx ?? 0,
        ImpTotConc: p.payloadNormalizado.ImpTotConc ?? 0,
        MonId: p.payloadNormalizado.MonId,
        MonCotiz: p.payloadNormalizado.MonCotiz,
        CuitEmisor: clave.cuitEmisor,
        EntornoProduccion: clave.entornoProduccion,
        CbteFch: cbteFch,
        EstadoTecnico: "SOLICITANDO" as const,
        Estado: "PENDIENTE",
        RequestXml: JSON.stringify(payload),
      };
      const feCreada = !feExistente;
      const detallesIva = (p.payloadNormalizado.Iva ?? []).map((iva) => ({
        IvaAfipId: iva.Id,
        BaseImponible: iva.BaseImp,
        Importe: iva.Importe,
      }));
      const fe =
        feExistente ??
        (await tx.facturaElectronica.create({
          data: {
            ...datosFe,
            TenantId: p.tenantId,
            ComprobanteId: p.comprobanteId,
            SucursalId: p.sucursalId,
            Detalles: { create: detallesIva },
          },
        }));
      if (!feCreada) {
        // FE reutilizada (rechazo confirmado, error de prevalidación o no solicitada): el IVA
        // tiene que ser el del payload que se va a enviar ahora, no el del intento anterior.
        // Borrar los renglones de IVA de la PROPIA FE es aceptable: son derivados del payload
        // congelado (que queda completo en `IntentoFacturaElectronica.PayloadNormalizado`),
        // no evidencia. Se reescriben dentro de esta misma TX, junto con la reserva.
        await tx.facturaElectronicaIva.deleteMany({ where: { FacturaElectronicaId: fe.Id } });
        if (detallesIva.length > 0) {
          await tx.facturaElectronicaIva.createMany({
            data: detallesIva.map((d) => ({ ...d, FacturaElectronicaId: fe.Id })),
          });
        }
      }

      // 7. Intento SOLICITANDO con identidad y payload congelados.
      const maximo = await tx.intentoFacturaElectronica.aggregate({
        where: { TenantId: p.tenantId, ComprobanteId: p.comprobanteId },
        _max: { IntentoNumero: true },
      });
      const intentoNumero = (maximo._max.IntentoNumero ?? 0) + 1;

      const intento = await tx.intentoFacturaElectronica.create({
        data: {
          TenantId: p.tenantId,
          ComprobanteId: p.comprobanteId,
          FacturaElectronicaId: fe.Id,
          SerieFiscalId: p.serieId,
          IntentoNumero: intentoNumero,
          TipoAccion: p.tipoAccion,
          EstadoIntento: "SOLICITANDO",
          FenceTokenUsado: p.fence,
          CuitEmisor: clave.cuitEmisor,
          EntornoProduccion: clave.entornoProduccion,
          PuntoVenta: clave.puntoVenta,
          CbteTipo: clave.cbteTipo,
          CbteNumero: p.numero,
          CbteFch: cbteFch,
          PayloadNormalizado: payload,
          UsuarioId: p.usuarioId ?? null,
          ProcesoOrigen: procesoOrigen,
          LoteId: p.loteId ?? null,
        },
      });

      // 8. Reserva durable en la serie (condicional: sólo si no hay otra).
      const reservada = await tx.serieFiscal.updateMany({
        where: { Id: p.serieId, ReservaActivaIntentoId: null },
        data: { ReservaActivaIntentoId: intento.Id },
      });
      if (reservada.count === 0) throw new SerieConReservaActivaError(intento.Id);

      // 9. La FE apunta al intento vigente y queda en SOLICITANDO.
      await tx.facturaElectronica.update({
        where: { Id: fe.Id },
        data: feCreada
          ? { IntentoVigenteId: intento.Id }
          : {
              ...datosFe,
              IntentoVigenteId: intento.Id,
              Reprocesado: true,
              Resultado: null,
              ResponseXml: null,
              Observaciones: null,
            },
      });

      return {
        intentoId: intento.Id,
        intentoUuid: intento.IntentoId,
        intentoNumero,
        facturaElectronicaId: fe.Id,
        cbteNumero: p.numero,
      };
    });
  } catch (error) {
    if (esViolacionUnica(error)) {
      const destino = JSON.stringify(error.meta?.target ?? "");
      if (/IntentoNumero|ComprobanteId/.test(destino)) throw new IntentoConcurrenteError();
      throw new NumeroOcupadoError(p.numero, "INDICE_UNICO");
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Fase 4: consolidar
// ---------------------------------------------------------------------------

export type ResultadoConsolidacion =
  | {
      tipo: "AUTORIZADO";
      cae: string;
      /** `YYYYMMDD` (como lo devuelve ARCA) o `Date`. */
      caeFchVto: string | Date | null;
      /** `FchProceso` informado por ARCA. */
      fechaAutorizacionArca: Date | null;
      /** Respuesta de ARCA (se guarda sanitizada). */
      respuesta: unknown;
    }
  | {
      tipo: "RECHAZO_CONFIRMADO";
      errores: string | null;
      observaciones: string | null;
      respuesta: unknown;
    }
  | {
      tipo: "INCIERTO";
      motivo: string;
      codigo?: string | null;
    };

export interface ConsolidarParams {
  serieId: bigint;
  owner: string;
  fence: bigint;
  /** `Id` interno del intento. */
  intentoId: bigint;
  resultado: ResultadoConsolidacion;
  /**
   * Sólo para Recuperar / Resolver (T07): si el fence no coincide pero el intento YA figura
   * `AUTORIZADO` (otra recuperación lo consolidó antes), no se registra el evento
   * `RESPUESTA_TARDIA` (sería espurio) y se devuelve `yaAutorizado: true`.
   */
  omitirEventoSiYaAutorizado?: boolean;
}

/** El resultado se aplicó: el que consolida seguía siendo el dueño vigente. */
export interface ConsolidacionAplicada {
  tardia: false;
  tipo: ResultadoConsolidacion["tipo"];
  intentoId: bigint;
  tenantId: bigint;
  comprobanteId: bigint;
  facturaElectronicaId: bigint;
  /** Número del intento (en un rechazo ya no está en la FE). */
  cbteNumero: number | null;
  estadoIntento: "AUTORIZADO" | "RECHAZO_ARCA_CONFIRMADO" | "RESULTADO_INCIERTO";
}

/** El fence venció: sólo se registró un evento de respuesta tardía; serie e FE intactas. */
export interface ConsolidacionTardia {
  tardia: true;
  intentoId: bigint;
  tenantId: bigint;
  comprobanteId: bigint;
  /** `null` cuando no se registró evento (`yaAutorizado`). */
  eventoId: bigint | null;
  /** El intento ya estaba consolidado como `AUTORIZADO` por otra operación: no hay evento. */
  yaAutorizado?: boolean;
  /** Sólo con `yaAutorizado`: factura del intento ya consolidado. */
  facturaElectronicaId?: bigint | null;
}

function parsearFchVto(valor: string | Date | null): Date | null {
  if (valor == null || valor === "") return null;
  if (valor instanceof Date) return valor;
  return /^\d{8}$/.test(valor) ? aFechaDia(valor) : null;
}

function acotar(texto: string | null | undefined, max: number): string | null {
  if (!texto) return null;
  return texto.length > max ? texto.slice(0, max) : texto;
}

/**
 * TX 4: aplica el resultado de ARCA protegido por fencing. Todo cuelga de un `UPDATE` de la
 * serie con `Id`, `LeaseOwner`, `FenceToken` y `ReservaActivaIntentoId = intento`:
 *
 * - AUTORIZADO: intento y FE autorizados (CAE), `UltimoCbteAutorizado`, libera lease y reserva.
 * - RECHAZO_CONFIRMADO: intento rechazado, FE `RECHAZADO` con `CbteNumero = null` (el número
 *   queda en el intento), libera lease y reserva.
 * - INCIERTO: intento y FE `RESULTADO_INCIERTO`, libera el lease y CONSERVA la reserva.
 * - Fence vencido (0 filas): NO toca serie, intento ni FE; registra un `EventoIntentoFiscal`
 *   de respuesta tardía (token, resultado y huella sanitizada) y devuelve `{ tardia: true }`.
 *
 * No recalcula `DatosImpresion` (lo hace quien llama con lo que devuelve: T06).
 */
export async function consolidar(
  db: DbCoordinador,
  p: ConsolidarParams,
): Promise<ConsolidacionAplicada | ConsolidacionTardia> {
  validarOwner(p.owner);
  const r = p.resultado;
  if (r.tipo === "AUTORIZADO" && !r.cae) {
    throw createError.internal("No se puede consolidar una autorización sin CAE");
  }

  return enTx(db, async (tx) => {
    const intento = await tx.intentoFacturaElectronica.findUnique({
      where: { Id: p.intentoId },
    });
    if (!intento) throw createError.notFound("Intento fiscal no encontrado");
    if (intento.SerieFiscalId !== p.serieId) {
      throw createError.internal("El intento no pertenece a la serie del lease");
    }

    // Fenced: owner + fence + reserva de este intento. Sin condición de vencimiento: el dueño
    // que sigue siendo el mismo (nadie reclamó) puede consolidar aunque haya pasado el TTL.
    const cbteFch = fechaSql(intento.CbteFch);
    let aplicadas: number;
    if (r.tipo === "AUTORIZADO") {
      aplicadas = await tx.$executeRaw`
        UPDATE "SerieFiscal"
        SET "LeaseOwner" = NULL,
            "LeaseExpiraEn" = NULL,
            "ReservaActivaIntentoId" = NULL,
            "UltimoCbteAutorizado" = GREATEST("UltimoCbteAutorizado", ${intento.CbteNumero}::int),
            "UltimaFechaCbte" = GREATEST("UltimaFechaCbte", ${cbteFch}::date),
            "FechaActualizacion" = (now() AT TIME ZONE 'UTC')
        WHERE "Id" = ${p.serieId}
          AND "LeaseOwner" = ${p.owner}
          AND "FenceToken" = ${p.fence}::bigint
          AND "ReservaActivaIntentoId" = ${p.intentoId}::bigint`;
    } else if (r.tipo === "RECHAZO_CONFIRMADO") {
      aplicadas = await tx.$executeRaw`
        UPDATE "SerieFiscal"
        SET "LeaseOwner" = NULL,
            "LeaseExpiraEn" = NULL,
            "ReservaActivaIntentoId" = NULL,
            "FechaActualizacion" = (now() AT TIME ZONE 'UTC')
        WHERE "Id" = ${p.serieId}
          AND "LeaseOwner" = ${p.owner}
          AND "FenceToken" = ${p.fence}::bigint
          AND "ReservaActivaIntentoId" = ${p.intentoId}::bigint`;
    } else {
      // Incierto: se libera el lease pero la reserva QUEDA (el número pudo haber salido).
      aplicadas = await tx.$executeRaw`
        UPDATE "SerieFiscal"
        SET "LeaseOwner" = NULL,
            "LeaseExpiraEn" = NULL,
            "FechaActualizacion" = (now() AT TIME ZONE 'UTC')
        WHERE "Id" = ${p.serieId}
          AND "LeaseOwner" = ${p.owner}
          AND "FenceToken" = ${p.fence}::bigint
          AND "ReservaActivaIntentoId" = ${p.intentoId}::bigint`;
    }

    if (aplicadas === 0) {
      if (p.omitirEventoSiYaAutorizado) {
        // Relectura fresca: otra recuperación pudo consolidar entre la lectura inicial y el UPDATE.
        const actual = await tx.intentoFacturaElectronica.findUnique({
          where: { Id: intento.Id },
          select: { EstadoIntento: true, FacturaElectronicaId: true },
        });
        if (actual?.EstadoIntento === "AUTORIZADO") {
          return {
            tardia: true as const,
            yaAutorizado: true,
            intentoId: intento.Id,
            tenantId: intento.TenantId,
            comprobanteId: intento.ComprobanteId,
            eventoId: null,
            facturaElectronicaId: actual.FacturaElectronicaId,
          };
        }
      }
      // Respuesta tardía: sólo evidencia append-only.
      const evidencia = evidenciaTardia(r, p.fence, p.owner);
      const evento = await tx.eventoIntentoFiscal.create({
        data: {
          TenantId: intento.TenantId,
          IntentoId: intento.Id,
          Tipo: "RESPUESTA_TARDIA",
          FenceTokenUsado: p.fence,
          Resultado: r.tipo,
          Mensaje: mensajeResultado(r),
          Evidencia: evidencia,
        },
      });
      return {
        tardia: true as const,
        intentoId: intento.Id,
        tenantId: intento.TenantId,
        comprobanteId: intento.ComprobanteId,
        eventoId: evento.Id,
      };
    }

    if (intento.FacturaElectronicaId == null) {
      throw createError.internal("El intento no tiene factura electrónica asociada");
    }
    const feId = intento.FacturaElectronicaId;
    let estadoIntento: ConsolidacionAplicada["estadoIntento"];

    if (r.tipo === "AUTORIZADO") {
      const respuesta = sanitizarJson(r.respuesta ?? null);
      estadoIntento = "AUTORIZADO";
      await tx.intentoFacturaElectronica.update({
        where: { Id: intento.Id },
        data: { EstadoIntento: estadoIntento, Resultado: "A", Evidencia: { respuesta } },
      });
      await tx.facturaElectronica.update({
        where: { Id: feId },
        data: {
          Estado: "AUTORIZADO",
          EstadoTecnico: "AUTORIZADO",
          Resultado: "A",
          CAE: r.cae,
          CAEFchVto: parsearFchVto(r.caeFchVto),
          FechaAutorizacionArca: r.fechaAutorizacionArca,
          ResponseXml: JSON.stringify(respuesta),
          Observaciones: null,
        },
      });
    } else if (r.tipo === "RECHAZO_CONFIRMADO") {
      const respuesta = sanitizarJson(r.respuesta ?? null);
      estadoIntento = "RECHAZO_ARCA_CONFIRMADO";
      await tx.intentoFacturaElectronica.update({
        where: { Id: intento.Id },
        data: {
          EstadoIntento: estadoIntento,
          Resultado: "R",
          CodigosError: acotar(r.errores, 500),
          Mensaje: r.observaciones ?? r.errores ?? null,
          Evidencia: { respuesta },
        },
      });
      await tx.facturaElectronica.update({
        where: { Id: feId },
        data: {
          Estado: "RECHAZADO",
          EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO",
          Resultado: "R",
          // El número queda en el intento: un rechazo confirmado lo libera.
          CbteNumero: null,
          CAE: null,
          CAEFchVto: null,
          Observaciones: r.observaciones ?? r.errores ?? null,
          ResponseXml: JSON.stringify(respuesta),
        },
      });
    } else {
      estadoIntento = "RESULTADO_INCIERTO";
      await tx.intentoFacturaElectronica.update({
        where: { Id: intento.Id },
        data: {
          EstadoIntento: estadoIntento,
          CodigosError: acotar(r.codigo ?? null, 500),
          Mensaje: r.motivo,
        },
      });
      // Estado sigue PENDIENTE y el número se conserva en la FE.
      await tx.facturaElectronica.update({
        where: { Id: feId },
        data: { EstadoTecnico: "RESULTADO_INCIERTO", Observaciones: r.motivo },
      });
    }

    return {
      tardia: false as const,
      tipo: r.tipo,
      intentoId: intento.Id,
      tenantId: intento.TenantId,
      comprobanteId: intento.ComprobanteId,
      facturaElectronicaId: feId,
      cbteNumero: intento.CbteNumero,
      estadoIntento,
    };
  });
}

function mensajeResultado(r: ResultadoConsolidacion): string | null {
  if (r.tipo === "AUTORIZADO") return "Respuesta tardía con autorización (CAE)";
  if (r.tipo === "RECHAZO_CONFIRMADO") {
    return acotar(r.observaciones ?? r.errores ?? "Respuesta tardía con rechazo", 500);
  }
  return acotar(r.motivo, 500);
}

/** Huella sanitizada de una respuesta tardía: sin secretos, con hash para cotejar. */
function evidenciaTardia(
  r: ResultadoConsolidacion,
  fence: bigint,
  owner: string,
): Prisma.InputJsonValue {
  const base = { fenceTokenUsado: fence.toString(), owner, tipoResultado: r.tipo };
  if (r.tipo === "AUTORIZADO") {
    const respuesta = sanitizarJson(r.respuesta ?? null);
    return {
      ...base,
      cae: r.cae,
      caeFchVto: r.caeFchVto instanceof Date ? r.caeFchVto.toISOString() : r.caeFchVto,
      fechaAutorizacionArca: r.fechaAutorizacionArca?.toISOString() ?? null,
      huella: huella(respuesta),
      respuesta,
    };
  }
  if (r.tipo === "RECHAZO_CONFIRMADO") {
    const respuesta = sanitizarJson(r.respuesta ?? null);
    return {
      ...base,
      errores: r.errores,
      observaciones: r.observaciones,
      huella: huella(respuesta),
      respuesta,
    };
  }
  return { ...base, motivo: r.motivo, codigo: r.codigo ?? null };
}

// ---------------------------------------------------------------------------
// Liberar la reserva con evidencia (uso interno: sólo acciones de T07)
// ---------------------------------------------------------------------------

export interface EvidenciaLiberacion {
  /**
   * `NO_ENVIO_DEMOSTRADO`: hay prueba positiva de que la solicitud nunca salió hacia ARCA.
   * `RESOLUCION_SUPERVISADA`: decisión de `facturacion_supervision:set` con motivo y evidencia
   * verificable (FIS-D10). Nunca por la mera expiración del lease ni por "ARCA no lo ve".
   */
  tipo: "NO_ENVIO_DEMOSTRADO" | "RESOLUCION_SUPERVISADA";
  /** Motivo auditable (mínimo 10 caracteres). */
  motivo: string;
  /** Evidencia verificable (se guarda sanitizada). Obligatoria. */
  detalle: unknown;
}

export interface LiberarReservaParams {
  serieId: bigint;
  owner: string;
  fence: bigint;
  intentoId: bigint;
  evidencia: EvidenciaLiberacion;
  usuarioId?: bigint | null;
}

/**
 * USO INTERNO, sólo para las acciones de T07 (Recuperar / Resolver). La reserva de una
 * serie NO se libera por vencimiento del lease ni por una consulta que "no ve" el número
 * (F3-D05): sólo por `consolidar` con un resultado válido o por esta función, que exige
 * evidencia y motivo, y que corre fenced (el que llama tomó el lease con
 * `adquirirLease({ recuperarIntentoId })`).
 *
 * Efecto: libera lease y reserva; el intento pasa a `ERROR_PREVALIDACION` (no hubo envío:
 * nunca `RECHAZO_ARCA_CONFIRMADO`, F3-RN-03) y la FE a `NO_SOLICITADA` sin número; deja un
 * `EventoIntentoFiscal` `OBSERVACION` con el motivo y la evidencia. 0 filas = `LeasePerdidoError`.
 */
export async function liberarReservaConEvidencia(
  db: DbCoordinador,
  p: LiberarReservaParams,
): Promise<{ intentoId: bigint; comprobanteId: bigint }> {
  validarOwner(p.owner);
  const motivo = (p.evidencia?.motivo ?? "").trim();
  if (motivo.length < 10) {
    throw createError.validation("Liberar una reserva fiscal exige un motivo de al menos 10 caracteres");
  }
  if (p.evidencia.detalle == null) {
    throw createError.validation("Liberar una reserva fiscal exige evidencia verificable");
  }
  if (p.evidencia.tipo !== "NO_ENVIO_DEMOSTRADO" && p.evidencia.tipo !== "RESOLUCION_SUPERVISADA") {
    throw createError.validation("Tipo de evidencia inválido para liberar una reserva fiscal");
  }
  const detalle = sanitizarJson(p.evidencia.detalle);

  return enTx(db, async (tx) => {
    const intento = await tx.intentoFacturaElectronica.findUnique({ where: { Id: p.intentoId } });
    if (!intento) throw createError.notFound("Intento fiscal no encontrado");
    if (intento.SerieFiscalId !== p.serieId) {
      throw createError.internal("El intento no pertenece a la serie del lease");
    }

    const liberadas = await tx.$executeRaw`
      UPDATE "SerieFiscal"
      SET "LeaseOwner" = NULL,
          "LeaseExpiraEn" = NULL,
          "ReservaActivaIntentoId" = NULL,
          "FechaActualizacion" = (now() AT TIME ZONE 'UTC')
      WHERE "Id" = ${p.serieId}
        AND "LeaseOwner" = ${p.owner}
        AND "FenceToken" = ${p.fence}::bigint
        AND "ReservaActivaIntentoId" = ${p.intentoId}::bigint`;
    if (liberadas === 0) throw new LeasePerdidoError();

    await tx.intentoFacturaElectronica.update({
      where: { Id: intento.Id },
      data: {
        EstadoIntento: "ERROR_PREVALIDACION",
        Motivo: acotar(motivo, 500),
        Evidencia: { tipo: p.evidencia.tipo, detalle },
      },
    });
    if (intento.FacturaElectronicaId != null) {
      await tx.facturaElectronica.update({
        where: { Id: intento.FacturaElectronicaId },
        data: { EstadoTecnico: "NO_SOLICITADA", Estado: "PENDIENTE", CbteNumero: null },
      });
    }
    await tx.eventoIntentoFiscal.create({
      data: {
        TenantId: intento.TenantId,
        IntentoId: intento.Id,
        Tipo: "OBSERVACION",
        FenceTokenUsado: p.fence,
        Resultado: "RESERVA_LIBERADA",
        Mensaje: motivo,
        Evidencia: { tipo: p.evidencia.tipo, detalle },
        UsuarioId: p.usuarioId ?? null,
      },
    });
    return { intentoId: intento.Id, comprobanteId: intento.ComprobanteId };
  });
}

// ---------------------------------------------------------------------------
// Marcar INCONSISTENTE (uso interno: sólo Recuperar de T07)
// ---------------------------------------------------------------------------

export interface MarcarInconsistenteParams {
  serieId: bigint;
  owner: string;
  fence: bigint;
  /** Intento (`Id` interno) que quedó en conflicto con ARCA. */
  intentoId: bigint;
  /** Por qué es inconsistente (corto). */
  motivo: string;
  /** Evidencia de la comparación con ARCA (se guarda sanitizada). */
  evidencia: unknown;
}

/**
 * USO INTERNO, sólo para Recuperar (T07). Divergencia material verificada contra ARCA (otro
 * comprobante en ese número, o respuesta que no permite probar que es el nuestro): el intento
 * y la factura pasan a `INCONSISTENTE`, se libera el lease y la reserva SE CONSERVA (nadie
 * más puede tomar ese número hasta una resolución supervisada, FIS-D10).
 *
 * Fenced por `owner` + `fence` + reserva de ESE intento; 0 filas = `LeasePerdidoError` sin
 * escribir nada. No asigna ningún CAE ni toca importes, fechas o receptor de la factura.
 */
export async function marcarInconsistente(
  db: DbCoordinador,
  p: MarcarInconsistenteParams,
): Promise<{ intentoId: bigint; comprobanteId: bigint; facturaElectronicaId: bigint | null }> {
  validarOwner(p.owner);
  const motivo = acotar(p.motivo.trim(), 500);
  if (!motivo) throw createError.validation("Marcar un intento inconsistente exige un motivo");
  const evidencia = sanitizarJson(p.evidencia ?? null);

  return enTx(db, async (tx) => {
    const intento = await tx.intentoFacturaElectronica.findUnique({ where: { Id: p.intentoId } });
    if (!intento) throw createError.notFound("Intento fiscal no encontrado");
    if (intento.SerieFiscalId !== p.serieId) {
      throw createError.internal("El intento no pertenece a la serie del lease");
    }

    // Sólo se suelta el lease; "ReservaActivaIntentoId" queda como está.
    const aplicadas = await tx.$executeRaw`
      UPDATE "SerieFiscal"
      SET "LeaseOwner" = NULL,
          "LeaseExpiraEn" = NULL,
          "FechaActualizacion" = (now() AT TIME ZONE 'UTC')
      WHERE "Id" = ${p.serieId}
        AND "LeaseOwner" = ${p.owner}
        AND "FenceToken" = ${p.fence}::bigint
        AND "ReservaActivaIntentoId" = ${p.intentoId}::bigint`;
    if (aplicadas === 0) throw new LeasePerdidoError();

    await tx.intentoFacturaElectronica.update({
      where: { Id: intento.Id },
      data: { EstadoIntento: "INCONSISTENTE", Mensaje: motivo, Evidencia: evidencia },
    });
    if (intento.FacturaElectronicaId != null) {
      await tx.facturaElectronica.update({
        where: { Id: intento.FacturaElectronicaId },
        data: { EstadoTecnico: "INCONSISTENTE", Observaciones: motivo },
      });
    }
    return {
      intentoId: intento.Id,
      comprobanteId: intento.ComprobanteId,
      facturaElectronicaId: intento.FacturaElectronicaId,
    };
  });
}
