/**
 * Transferencias de stock entre sucursales (SPEC-STOCK-001, D1 a D8 y D14).
 *
 * El stock baja en el origen al **enviar** y sube en el destino al **recibir**; en el medio
 * la mercadería está "en camino". Cada función corre en su propia transacción o dentro de la
 * que recibe en `opciones.tx`. Las rutas solo validan y llaman; los avisos van aparte
 * (`transferenciasAvisos.ts`), después de confirmar la transacción.
 *
 * El estado se cambia primero, con una actualización condicional (R4): si otra operación ya
 * lo cambió, responde 409 y no se toca el stock.
 */
import prisma from "@/DB/prisma";
import type { EstadoTransferencia, Prisma } from "../../../prisma/generated/prisma";
import { bloquearClave, bloquearClaveCompartida, configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { milesimas, textoCantidad } from "@/lib/stock/cantidad";
import { descontarDisponible } from "@/lib/stock/disponible";
import type { DatosBorrador, DatosRecepcion } from "@/lib/validations/transferenciaStock.schema";

type Id = number | bigint;
type Tx = Prisma.TransactionClient;

/** Quién opera: todo sale de la sesión. */
export type ContextoTransferencia = {
  tenantId: Id;
  usuarioId: Id;
  /** Sucursal activa (header `x-sucursal-id`, ya validado). */
  sucursalId: Id;
};

export type OpcionesTransferencia = { tx?: Tx };

/** Lo que devuelve cada operación; alcanza para la respuesta y los avisos. */
export type ResultadoTransferencia = {
  id: number;
  numero: number;
  estado: EstadoTransferencia;
  conDiferencias: boolean;
  origen: { id: number; nombre: string };
  destino: { id: number; nombre: string };
  /** Cantidad de renglones. */
  articulos: number;
  usuarioEnvioId: number | null;
  /** Artículos que sumaron stock, y en qué sucursal (para cerrar avisos de stock bajo). */
  repuesto: { sucursalId: number; articuloIds: number[] } | null;
};

export const MENSAJE_NO_ENCONTRADA = "Transferencia no encontrada";

/** Clave del lock que ordena enviar contra desactivar una sucursal (PD5). */
export const claveTransferencias = (tenantId: Id, sucursalId: Id): string =>
  `transferencias:${BigInt(tenantId)}:${BigInt(sucursalId)}`;

function enTransaccion<T>(opciones: OpcionesTransferencia | undefined, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (opciones?.tx) return fn(opciones.tx);
  return prisma.$transaction(
    async (tx) => {
      await configurarTimeoutLocks(tx);
      return fn(tx);
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}

const SELECT_CABECERA = {
  Id: true,
  Numero: true,
  Estado: true,
  ConDiferencias: true,
  SucursalOrigenId: true,
  SucursalDestinoId: true,
  UsuarioEnvioId: true,
  SucursalOrigen: { select: { Nombre: true } },
  SucursalDestino: { select: { Nombre: true } },
} satisfies Prisma.TransferenciaStockSelect;

type Cabecera = Prisma.TransferenciaStockGetPayload<{ select: typeof SELECT_CABECERA }>;

async function leerCabecera(tx: Tx, tenantId: bigint, id: Id): Promise<Cabecera> {
  const cabecera = await tx.transferenciaStock.findFirst({
    where: { Id: BigInt(id), TenantId: tenantId },
    select: SELECT_CABECERA,
  });
  if (!cabecera) throw createError.notFound(MENSAJE_NO_ENCONTRADA);
  return cabecera;
}

function resultado(
  c: Cabecera,
  cambios: Pick<ResultadoTransferencia, "estado" | "articulos"> &
    Partial<Pick<ResultadoTransferencia, "conDiferencias" | "usuarioEnvioId" | "repuesto">>,
): ResultadoTransferencia {
  return {
    id: Number(c.Id),
    numero: c.Numero,
    origen: { id: Number(c.SucursalOrigenId), nombre: c.SucursalOrigen.Nombre },
    destino: { id: Number(c.SucursalDestinoId), nombre: c.SucursalDestino.Nombre },
    conDiferencias: c.ConDiferencias,
    usuarioEnvioId: c.UsuarioEnvioId === null ? null : Number(c.UsuarioEnvioId),
    repuesto: null,
    ...cambios,
  };
}

/** R5: crear, editar, enviar y anular van con el origen activo; recibir, con el destino. */
function exigirSucursal(ctx: ContextoTransferencia, esperada: bigint, nombre: string, accion: string): void {
  if (BigInt(ctx.sucursalId) !== esperada) {
    throw createError.forbidden(`Para ${accion} esta transferencia tenés que estar en ${nombre}`);
  }
}

const TEXTO_ESTADO: Record<EstadoTransferencia, string> = {
  BORRADOR: "todavía es un borrador",
  ENVIADA: "ya fue enviada",
  RECIBIDA: "ya fue recibida",
  ANULADA: "está anulada",
};

/**
 * Cambia el estado solo si sigue en `desde` (R4). Deja bloqueada la fila hasta el final de la
 * transacción, así que dos operaciones sobre la misma transferencia van de a una.
 */
async function cambiarEstado(
  tx: Tx,
  tenantId: bigint,
  id: bigint,
  desde: EstadoTransferencia,
  data: Prisma.TransferenciaStockUncheckedUpdateManyInput,
): Promise<void> {
  const { count } = await tx.transferenciaStock.updateMany({
    where: { Id: id, TenantId: tenantId, Estado: desde },
    data,
  });
  if (count === 1) return;
  const actual = await tx.transferenciaStock.findFirst({
    where: { Id: id, TenantId: tenantId },
    select: { Estado: true },
  });
  if (!actual) throw createError.notFound(MENSAJE_NO_ENCONTRADA);
  throw createError.conflict(`La transferencia ${TEXTO_ESTADO[actual.Estado]}`);
}

/** R1: origen y destino distintos, del comercio y activos. */
async function validarSucursales(tx: Tx, tenantId: bigint, origenId: bigint, destinoId: bigint): Promise<void> {
  if (origenId === destinoId) {
    throw createError.validation("El destino tiene que ser otra sucursal");
  }
  const sucursales = await tx.sucursal.findMany({
    where: { Id: { in: [origenId, destinoId] }, TenantId: tenantId, EstaEliminado: false },
    select: { Id: true, Nombre: true, EstaActiva: true },
  });
  if (sucursales.length !== 2) throw createError.notFound("Sucursal no encontrada");
  const inactiva = sucursales.find((s) => !s.EstaActiva);
  if (inactiva) throw createError.validation(`${inactiva.Nombre} está desactivada`);
}

type ArticuloTransferible = {
  Descripcion: string;
  EstaEliminado: boolean;
  DescuentaStock: boolean;
  EsCombo: boolean;
};

const SELECT_TRANSFERIBLE = {
  Descripcion: true,
  EstaEliminado: true,
  DescuentaStock: true,
  EsCombo: true,
} as const;

/** D4: solo artículos activos que descuentan stock y no son combos. */
function validarTransferible(a: ArticuloTransferible): void {
  if (a.EsCombo) {
    throw createError.validation(`${a.Descripcion} es un combo: transferí sus componentes`);
  }
  if (!a.DescuentaStock) {
    throw createError.validation(`${a.Descripcion} no lleva stock: no se puede transferir`);
  }
  if (a.EstaEliminado) {
    throw createError.validation(`${a.Descripcion} está desactivado: reactivalo o quitalo de la transferencia`);
  }
}

async function validarArticulos(tx: Tx, tenantId: bigint, ids: number[]): Promise<void> {
  const articulos = await tx.articulo.findMany({
    where: { Id: { in: ids.map(BigInt) }, TenantId: tenantId },
    select: SELECT_TRANSFERIBLE,
  });
  if (articulos.length !== ids.length) throw createError.notFound("Artículo no encontrado");
  articulos.forEach(validarTransferible);
}

/** Próximo número del comercio; si la transacción falla, no se consume. */
async function tomarNumero(tx: Tx, tenantId: bigint): Promise<number> {
  const filas = await tx.$queryRaw<{ UltimoNumeroTransferencia: number }[]>`
    UPDATE "Tenant"
    SET "UltimoNumeroTransferencia" = "UltimoNumeroTransferencia" + 1
    WHERE "Id" = ${tenantId}
    RETURNING "UltimoNumeroTransferencia"`;
  if (filas.length === 0) throw createError.notFound("Comercio no encontrado");
  return Number(filas[0].UltimoNumeroTransferencia);
}

/**
 * Suma stock en una sucursal, en orden de artículo y creando la fila que falte (PD7).
 * Lo recibido en 0 no crea fila.
 */
async function sumarStock(
  tx: Tx,
  tenantId: bigint,
  sucursalId: bigint,
  renglones: { articuloId: bigint; cantidad: number }[],
): Promise<number[]> {
  const conCantidad = renglones.filter((r) => milesimas(r.cantidad) > 0);
  if (conCantidad.length === 0) return [];
  const ids = conCantidad.map((r) => r.articuloId);
  const cantidades = conCantidad.map((r) => String(r.cantidad));
  await tx.$executeRaw`
    INSERT INTO "ArticuloStock" ("ArticuloId", "SucursalId", "TenantId", "Stock", "FechaActualizacion")
    SELECT r."ArticuloId", ${sucursalId}, ${tenantId}, r."Cantidad", now()
    FROM unnest(${ids}::bigint[], ${cantidades}::text[]::numeric[]) AS r("ArticuloId", "Cantidad")
    ORDER BY r."ArticuloId"
    ON CONFLICT ("ArticuloId", "SucursalId") DO UPDATE
    SET "Stock" = "ArticuloStock"."Stock" + EXCLUDED."Stock", "FechaActualizacion" = now()`;
  return ids.map(Number);
}

const filasDetalle = (tenantId: bigint, transferenciaId: bigint, renglones: DatosBorrador["renglones"]) =>
  renglones.map((r) => ({
    TenantId: tenantId,
    TransferenciaId: transferenciaId,
    ArticuloId: BigInt(r.articuloId),
    CantidadEnviada: r.cantidad,
  }));

/** Crea el borrador con la sucursal activa como origen. No toca el stock (D2). */
export function crearTransferencia(
  ctx: ContextoTransferencia,
  datos: DatosBorrador,
  opciones?: OpcionesTransferencia,
): Promise<ResultadoTransferencia> {
  const tenantId = BigInt(ctx.tenantId);
  const origenId = BigInt(ctx.sucursalId);
  const destinoId = BigInt(datos.sucursalDestinoId);
  return enTransaccion(opciones, async (tx) => {
    await validarSucursales(tx, tenantId, origenId, destinoId);
    await validarArticulos(tx, tenantId, datos.renglones.map((r) => r.articuloId));
    const numero = await tomarNumero(tx, tenantId);
    const creada = await tx.transferenciaStock.create({
      data: {
        TenantId: tenantId,
        Numero: numero,
        SucursalOrigenId: origenId,
        SucursalDestinoId: destinoId,
        Observacion: datos.observacion,
        UsuarioCreacionId: BigInt(ctx.usuarioId),
      },
      select: SELECT_CABECERA,
    });
    await tx.detalleTransferenciaStock.createMany({
      data: filasDetalle(tenantId, creada.Id, datos.renglones),
    });
    return resultado(creada, { estado: "BORRADOR", articulos: datos.renglones.length });
  });
}

/** Reemplaza destino, observación y renglones de un borrador. */
export function editarTransferencia(
  ctx: ContextoTransferencia,
  id: Id,
  datos: DatosBorrador,
  opciones?: OpcionesTransferencia,
): Promise<ResultadoTransferencia> {
  const tenantId = BigInt(ctx.tenantId);
  const destinoId = BigInt(datos.sucursalDestinoId);
  return enTransaccion(opciones, async (tx) => {
    const c = await leerCabecera(tx, tenantId, id);
    exigirSucursal(ctx, c.SucursalOrigenId, c.SucursalOrigen.Nombre, "editar");
    await cambiarEstado(tx, tenantId, c.Id, "BORRADOR", {
      SucursalDestinoId: destinoId,
      Observacion: datos.observacion,
    });
    await validarSucursales(tx, tenantId, c.SucursalOrigenId, destinoId);
    await validarArticulos(tx, tenantId, datos.renglones.map((r) => r.articuloId));
    await tx.detalleTransferenciaStock.deleteMany({
      where: { TransferenciaId: c.Id, TenantId: tenantId },
    });
    await tx.detalleTransferenciaStock.createMany({
      data: filasDetalle(tenantId, c.Id, datos.renglones),
    });
    return resultado(await leerCabecera(tx, tenantId, c.Id), {
      estado: "BORRADOR",
      articulos: datos.renglones.length,
    });
  });
}

/** "Yerba: hay 5 disponibles" (spec §6). */
const textoFaltante = (descripcion: string, disponible: number): string =>
  `${descripcion}: hay ${textoCantidad(disponible)} ${milesimas(disponible) === 1000 ? "disponible" : "disponibles"}`;

/** Envía un borrador: descuenta del origen todos los renglones o ninguno (D5). */
export function enviarTransferencia(
  ctx: ContextoTransferencia,
  id: Id,
  opciones?: OpcionesTransferencia,
): Promise<ResultadoTransferencia> {
  const tenantId = BigInt(ctx.tenantId);
  return enTransaccion(opciones, async (tx) => {
    const c = await leerCabecera(tx, tenantId, id);
    exigirSucursal(ctx, c.SucursalOrigenId, c.SucursalOrigen.Nombre, "enviar");

    // PD5: contra desactivar cualquiera de las dos sucursales
    const sucursales = [c.SucursalOrigenId, c.SucursalDestinoId].sort((a, b) => (a < b ? -1 : 1));
    for (const s of sucursales) await bloquearClaveCompartida(tx, claveTransferencias(tenantId, s));

    await cambiarEstado(tx, tenantId, c.Id, "BORRADOR", {
      Estado: "ENVIADA",
      UsuarioEnvioId: BigInt(ctx.usuarioId),
      FechaEnvio: new Date(),
    });
    // Se relee con la fila bloqueada: una edición simultánea pudo cambiar el destino
    const actual = await leerCabecera(tx, tenantId, c.Id);
    if (actual.SucursalDestinoId !== c.SucursalDestinoId) {
      throw createError.conflict("La transferencia cambió mientras se enviaba. Volvé a intentar.");
    }
    await validarSucursales(tx, tenantId, c.SucursalOrigenId, c.SucursalDestinoId);

    // SPEC-STOCK-001 D17: lock de los artículos (ascendente, antes del stock) para que una baja
    // simultánea espere a este envío, o este envío vea la baja ya confirmada
    const renglones = await tx.detalleTransferenciaStock.findMany({
      where: { TransferenciaId: c.Id, TenantId: tenantId },
      select: { ArticuloId: true },
    });
    const ids = renglones.map((r) => r.ArticuloId);
    await tx.$queryRaw`
      SELECT "Id" FROM "Articulo"
      WHERE "Id" = ANY(${ids}::bigint[]) AND "TenantId" = ${tenantId}
      ORDER BY "Id" FOR SHARE`;

    // El borrador puede tener días: los artículos se controlan otra vez (PD6), ya bloqueados
    const detalles = await tx.detalleTransferenciaStock.findMany({
      where: { TransferenciaId: c.Id, TenantId: tenantId },
      select: { ArticuloId: true, CantidadEnviada: true, Articulo: { select: SELECT_TRANSFERIBLE } },
      orderBy: { ArticuloId: "asc" },
    });
    if (detalles.length === 0) throw createError.validation("Agregá al menos un artículo");
    detalles.forEach((d) => validarTransferible(d.Articulo));

    const faltantes = await descontarDisponible(tx, {
      tenantId,
      sucursalId: c.SucursalOrigenId,
      renglones: detalles.map((d) => ({ articuloId: d.ArticuloId, cantidad: Number(d.CantidadEnviada) })),
    });
    if (faltantes.length > 0) {
      const nombres = new Map(detalles.map((d) => [Number(d.ArticuloId), d.Articulo.Descripcion]));
      throw createError.validation(
        faltantes.map((f) => textoFaltante(nombres.get(f.articuloId) ?? "", f.disponible)).join(". "),
        { faltantes },
      );
    }
    return resultado(actual, { estado: "ENVIADA", articulos: detalles.length });
  });
}

/** Recibe una enviada: suma al destino lo que llegó y marca las diferencias (D6, D7). */
export function recibirTransferencia(
  ctx: ContextoTransferencia,
  id: Id,
  datos: DatosRecepcion,
  opciones?: OpcionesTransferencia,
): Promise<ResultadoTransferencia> {
  const tenantId = BigInt(ctx.tenantId);
  return enTransaccion(opciones, async (tx) => {
    const c = await leerCabecera(tx, tenantId, id);
    exigirSucursal(ctx, c.SucursalDestinoId, c.SucursalDestino.Nombre, "recibir");
    await cambiarEstado(tx, tenantId, c.Id, "ENVIADA", {
      Estado: "RECIBIDA",
      UsuarioRecepcionId: BigInt(ctx.usuarioId),
      FechaRecepcion: new Date(),
      ObservacionRecepcion: datos.observacion,
    });

    const detalles = await tx.detalleTransferenciaStock.findMany({
      where: { TransferenciaId: c.Id, TenantId: tenantId },
      select: { ArticuloId: true, CantidadEnviada: true, Articulo: { select: { Descripcion: true } } },
      orderBy: { ArticuloId: "asc" },
    });
    const recibidas = new Map(datos.renglones.map((r) => [r.articuloId, r.cantidadRecibida]));
    if (datos.renglones.some((r) => !detalles.some((d) => Number(d.ArticuloId) === r.articuloId))) {
      throw createError.validation("Hay un artículo que no es de esta transferencia");
    }

    let conDiferencias = false;
    const renglones = detalles.map((d) => {
      const cantidad = recibidas.get(Number(d.ArticuloId));
      if (cantidad === undefined) {
        throw createError.validation(`Falta la cantidad recibida de ${d.Articulo.Descripcion}`);
      }
      const enviada = milesimas(Number(d.CantidadEnviada));
      if (milesimas(cantidad) > enviada) {
        throw createError.validation("No podés recibir más de lo enviado");
      }
      if (milesimas(cantidad) < enviada) conDiferencias = true;
      return { articuloId: d.ArticuloId, cantidad };
    });

    const ids = renglones.map((r) => r.articuloId);
    const cantidades = renglones.map((r) => String(r.cantidad));
    await tx.$executeRaw`
      UPDATE "DetalleTransferenciaStock" AS d
      SET "CantidadRecibida" = r."Cantidad"
      FROM unnest(${ids}::bigint[], ${cantidades}::text[]::numeric[]) AS r("ArticuloId", "Cantidad")
      WHERE d."TransferenciaId" = ${c.Id}
        AND d."TenantId" = ${tenantId}
        AND d."ArticuloId" = r."ArticuloId"`;
    if (conDiferencias) {
      await tx.transferenciaStock.updateMany({
        where: { Id: c.Id, TenantId: tenantId },
        data: { ConDiferencias: true },
      });
    }
    const articuloIds = await sumarStock(tx, tenantId, c.SucursalDestinoId, renglones);
    return resultado(c, {
      estado: "RECIBIDA",
      conDiferencias,
      articulos: detalles.length,
      repuesto: { sucursalId: Number(c.SucursalDestinoId), articuloIds },
    });
  });
}

/** Anula un borrador (sin tocar stock) o una enviada (devuelve todo al origen) (D8). */
export function anularTransferencia(
  ctx: ContextoTransferencia,
  id: Id,
  opciones?: OpcionesTransferencia,
): Promise<ResultadoTransferencia> {
  const tenantId = BigInt(ctx.tenantId);
  return enTransaccion(opciones, async (tx) => {
    const c = await leerCabecera(tx, tenantId, id);
    exigirSucursal(ctx, c.SucursalOrigenId, c.SucursalOrigen.Nombre, "anular");
    if (c.Estado !== "BORRADOR" && c.Estado !== "ENVIADA") {
      throw createError.conflict(`La transferencia ${TEXTO_ESTADO[c.Estado]}`);
    }
    await cambiarEstado(tx, tenantId, c.Id, c.Estado, {
      Estado: "ANULADA",
      UsuarioAnulacionId: BigInt(ctx.usuarioId),
      FechaAnulacion: new Date(),
    });
    const detalles = await tx.detalleTransferenciaStock.findMany({
      where: { TransferenciaId: c.Id, TenantId: tenantId },
      select: { ArticuloId: true, CantidadEnviada: true },
      orderBy: { ArticuloId: "asc" },
    });
    let repuesto: ResultadoTransferencia["repuesto"] = null;
    if (c.Estado === "ENVIADA") {
      const articuloIds = await sumarStock(
        tx,
        tenantId,
        c.SucursalOrigenId,
        detalles.map((d) => ({ articuloId: d.ArticuloId, cantidad: Number(d.CantidadEnviada) })),
      );
      repuesto = { sucursalId: Number(c.SucursalOrigenId), articuloIds };
    }
    return resultado(c, { estado: "ANULADA", articulos: detalles.length, repuesto });
  });
}

export const MENSAJE_SUCURSAL_EN_CAMINO =
  "Tiene transferencias en camino: recibilas o anulalas antes";

/**
 * D13: no se desactiva ni se da de baja una sucursal que es origen o destino de una
 * transferencia en camino. El lock exclusivo espera a los envíos en curso y frena a los
 * nuevos (PD5); quien la llama lo toma después de los de caja.
 */
export async function assertSinTransferenciasEnCamino(tx: Tx, tenantId: Id, sucursalId: Id): Promise<void> {
  await bloquearClave(tx, claveTransferencias(tenantId, sucursalId));
  const s = BigInt(sucursalId);
  const enCamino = await tx.transferenciaStock.count({
    where: {
      TenantId: BigInt(tenantId),
      Estado: "ENVIADA",
      OR: [{ SucursalOrigenId: s }, { SucursalDestinoId: s }],
    },
  });
  if (enCamino > 0) throw createError.validation(MENSAJE_SUCURSAL_EN_CAMINO);
}
