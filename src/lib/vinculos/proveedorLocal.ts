/**
 * Proveedor local de la tienda (SPEC-PROV-003, D7, D13, PD5).
 *
 * Cuando una tienda se vincula con un proveedor de PuntoX, su `Proveedor` local
 * queda asociado al comercio (`Proveedor.ProveedorTenantId`) para no partir el
 * historial de compras. Todo se escribe en el tenant de la TIENDA (R2): lo único
 * que se lee del proveedor es su `Configuracion`, y solo para armar el alta.
 */
import { z } from "zod";
import { createError } from "@/lib/errors/types";
import type { Prisma } from "../../../prisma/generated/prisma";
import { cuitValido, mismoCuit, normalizarCuit } from "./invitacion";

type Id = bigint | number | string;

/** Cliente de Prisma o de una transacción, solo lo que usa el resolvedor. */
type DbProveedorLocal = Pick<
  Prisma.TransactionClient,
  "proveedor" | "configuracion" | "localidad" | "condicionIva"
>;

/** Lo que completa la tienda al crear el proveedor local (lo que no tiene el proveedor). */
export interface DatosProveedorLocal {
  mail?: string;
  localidadId?: Id;
  condicionIvaId?: Id;
}

/** Lo que elige la tienda: un proveedor suyo existente o crear uno nuevo. */
export type EleccionProveedorLocal =
  | { proveedorId: Id }
  | { crear: DatosProveedorLocal };

export interface ResultadoProveedorLocal {
  proveedorId: number;
  /**
   * `EXISTENTE`: ya estaba asociado a ese comercio (se ignora la elección);
   * `ASOCIADO`: un proveedor de la tienda que se asoció ahora;
   * `CREADO`: proveedor nuevo con los datos de la `Configuracion` del proveedor.
   */
  origen: "EXISTENTE" | "ASOCIADO" | "CREADO";
}

const mailSchema = z.string().email();

/**
 * Deja asociado un `Proveedor` de la tienda con el comercio proveedor y lo
 * devuelve (D7, PD5):
 *
 * 1. Si la tienda ya tiene un `Proveedor` con `ProveedorTenantId = proveedorTenantId`,
 *    lo devuelve sin importar la elección (si estaba dado de baja, lo reactiva).
 * 2. `{ proveedorId }`: tiene que ser de la tienda, no estar eliminado ni asociado
 *    a otro comercio (409). Lo asocia.
 * 3. `{ crear }`: crea el `Proveedor` con razón social, CUIT, dirección, teléfono,
 *    mail, localidad y condición IVA de la `Configuracion` del proveedor, más lo que
 *    complete la tienda. Si sigue faltando el mail, la localidad o la condición IVA,
 *    400 con `details.faltan`. Mail repetido en la tienda: 409.
 *
 * Pensado para correr dentro de la transacción de la acción de la tienda.
 */
export async function resolverProveedorLocal(
  tx: DbProveedorLocal,
  params: {
    tiendaTenantId: bigint | number;
    proveedorTenantId: bigint | number;
    eleccion: EleccionProveedorLocal;
  },
): Promise<ResultadoProveedorLocal> {
  const tiendaTenantId = BigInt(params.tiendaTenantId);
  const proveedorTenantId = BigInt(params.proveedorTenantId);

  // 1. Ya asociado: se reutiliza, sin preguntar
  const asociado = await tx.proveedor.findFirst({
    where: { TenantId: tiendaTenantId, ProveedorTenantId: proveedorTenantId },
    select: { Id: true, EstaEliminado: true },
  });
  if (asociado) {
    if (asociado.EstaEliminado) {
      await tx.proveedor.updateMany({
        where: { Id: asociado.Id, TenantId: tiendaTenantId },
        data: { EstaEliminado: false },
      });
    }
    return { proveedorId: Number(asociado.Id), origen: "EXISTENTE" };
  }

  // 2. Un proveedor propio de la tienda
  if ("proveedorId" in params.eleccion) {
    return asociarProveedorExistente(
      tx,
      tiendaTenantId,
      proveedorTenantId,
      BigInt(params.eleccion.proveedorId),
    );
  }

  // 3. Uno nuevo
  return crearProveedorLocal(
    tx,
    tiendaTenantId,
    proveedorTenantId,
    params.eleccion.crear,
  );
}

async function asociarProveedorExistente(
  tx: DbProveedorLocal,
  tiendaTenantId: bigint,
  proveedorTenantId: bigint,
  proveedorId: bigint,
): Promise<ResultadoProveedorLocal> {
  const proveedor = await tx.proveedor.findFirst({
    where: { Id: proveedorId, TenantId: tiendaTenantId, EstaEliminado: false },
    select: { Id: true, ProveedorTenantId: true },
  });
  if (!proveedor) {
    throw createError.validation(
      "El proveedor elegido no existe o está inactivo en este comercio",
    );
  }
  if (proveedor.ProveedorTenantId !== null) {
    throw createError.conflict(
      "Ese proveedor ya está asociado a otro comercio de PuntoX",
    );
  }

  // Actualización condicional: si otra acción lo asoció en el medio, no pisa
  const { count } = await tx.proveedor.updateMany({
    where: {
      Id: proveedorId,
      TenantId: tiendaTenantId,
      ProveedorTenantId: null,
    },
    data: { ProveedorTenantId: proveedorTenantId },
  });
  if (count !== 1) {
    throw createError.conflict(
      "Ese proveedor ya está asociado a otro comercio de PuntoX",
    );
  }
  return { proveedorId: Number(proveedorId), origen: "ASOCIADO" };
}

async function crearProveedorLocal(
  tx: DbProveedorLocal,
  tiendaTenantId: bigint,
  proveedorTenantId: bigint,
  completado: DatosProveedorLocal,
): Promise<ResultadoProveedorLocal> {
  const config = await tx.configuracion.findFirst({
    where: {
      TenantId: proveedorTenantId,
      EstaEliminado: false,
      Tenant: { Tipo: "PROVEEDOR", EstaActivo: true, EstaEliminado: false },
    },
    orderBy: { Id: "desc" },
    select: {
      RazonSocial: true,
      Cuit: true,
      Direccion: true,
      Telefono: true,
      Celular: true,
      Email: true,
      LocalidadId: true,
      CondicionIvaId: true,
    },
  });
  if (!config) throw createError.notFound("Proveedor no encontrado");

  // El proveedor local lleva CUIT con dígito verificador (como /api/proveedores)
  if (!cuitValido(config.Cuit)) {
    throw createError.validation(
      "El proveedor todavía no cargó un CUIT válido: no se puede crear como proveedor tuyo",
    );
  }

  // Lo que el proveedor tiene cargado, y si no, lo que completa la tienda
  const mail = (completado.mail?.trim() || config.Email?.trim() || "").toLowerCase();
  const localidadId = completado.localidadId ?? config.LocalidadId;
  const condicionIvaId = completado.condicionIvaId ?? config.CondicionIvaId;

  const faltan = [
    !mail && "mail",
    localidadId == null && "localidadId",
    condicionIvaId == null && "condicionIvaId",
  ].filter((x): x is string => !!x);
  if (faltan.length > 0) {
    throw createError.validation(
      "Completá el mail, la localidad y la condición IVA del proveedor",
      { faltan },
    );
  }
  if (!mailSchema.safeParse(mail).success) {
    throw createError.validation("Email inválido", { faltan: ["mail"] });
  }

  const localidadBigInt = idComoBigInt(localidadId!, "Localidad inválida");
  const condicionBigInt = idComoBigInt(
    condicionIvaId!,
    "Condición IVA inválida",
  );

  const [localidadValida, condicionIvaValida] = await Promise.all([
    tx.localidad.findFirst({
      where: { Id: localidadBigInt, EstaEliminado: false },
      select: { Id: true },
    }),
    tx.condicionIva.findFirst({
      where: { Id: condicionBigInt, EstaEliminado: false },
      select: { Id: true },
    }),
  ]);
  if (!localidadValida) throw createError.validation("Localidad no válida");
  if (!condicionIvaValida) {
    throw createError.validation("Condición IVA no válida");
  }

  // Mail único por comercio, como en POST /api/proveedores
  const mailUsado = await tx.proveedor.findFirst({
    where: { Mail: mail, TenantId: tiendaTenantId, EstaEliminado: false },
    select: { Id: true },
  });
  if (mailUsado) {
    throw createError.conflict(
      "Ya tenés un proveedor con ese mail: elegilo de la lista en lugar de crear uno nuevo",
    );
  }

  const telefono = (config.Telefono?.trim() || config.Celular?.trim() || "").slice(0, 25);
  const creado = await tx.proveedor.create({
    data: {
      TenantId: tiendaTenantId,
      ProveedorTenantId: proveedorTenantId,
      RazonSocial: config.RazonSocial.trim(),
      CUIT: normalizarCuit(config.Cuit),
      Direccion: config.Direccion.trim(),
      Telefono: telefono || null,
      Mail: mail,
      LocalidadId: localidadBigInt,
      CondicionIvaId: condicionBigInt,
      EstaEliminado: false,
    },
    select: { Id: true },
  });
  return { proveedorId: Number(creado.Id), origen: "CREADO" };
}

/** Pasa un id que viene de la pantalla a BigInt, o 400 si no es un entero. */
function idComoBigInt(valor: Id, mensaje: string): bigint {
  const numero = Number(valor);
  if (typeof valor !== "bigint" && !Number.isInteger(numero)) {
    throw createError.validation(mensaje);
  }
  return BigInt(valor);
}

/** Un proveedor de la tienda que podría ser el del comercio (mismo CUIT). */
export interface ProveedorLocalSugerido {
  id: number;
  razonSocial: string;
  cuit: string;
  mail: string;
  /** `null` si todavía no está asociado a ningún comercio de PuntoX. */
  proveedorTenantId: number | null;
}

/**
 * Proveedores de la tienda, no eliminados, con el mismo CUIT normalizado que
 * el del proveedor (D7, R6). Solo los elegibles: sin asociar o ya asociados al
 * comercio `proveedorTenantId` (si se pasa); uno asociado a otro comercio no se
 * puede elegir.
 *
 * Un CUIT que no pasa el dígito verificador no sugiere nada (D14). Como
 * `Proveedor.CUIT` pudo guardarse con guiones, se traen los que contienen los
 * 8 dígitos del medio y se confirma el CUIT completo en JS.
 */
export async function sugerirProveedoresLocales(
  db: Pick<Prisma.TransactionClient, "proveedor">,
  tiendaTenantId: bigint | number,
  cuit: string,
  proveedorTenantId?: bigint | number,
): Promise<ProveedorLocalSugerido[]> {
  if (!cuitValido(cuit)) return [];
  const digitos = normalizarCuit(cuit);

  const asociados =
    proveedorTenantId === undefined
      ? [null]
      : [null, BigInt(proveedorTenantId)];
  const candidatos = await db.proveedor.findMany({
    where: {
      TenantId: BigInt(tiendaTenantId),
      EstaEliminado: false,
      CUIT: { contains: digitos.slice(2, 10) },
      OR: asociados.map((a) => ({ ProveedorTenantId: a })),
    },
    orderBy: { RazonSocial: "asc" },
    select: {
      Id: true,
      RazonSocial: true,
      CUIT: true,
      Mail: true,
      ProveedorTenantId: true,
    },
  });

  return candidatos
    .filter((p) => mismoCuit(p.CUIT, digitos))
    .map((p) => ({
      id: Number(p.Id),
      razonSocial: p.RazonSocial,
      cuit: normalizarCuit(p.CUIT),
      mail: p.Mail,
      proveedorTenantId:
        p.ProveedorTenantId === null ? null : Number(p.ProveedorTenantId),
    }));
}
