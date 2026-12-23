/**
 * Alta del cliente del proveedor a partir de los datos de la tienda (SPEC-PROV-003,
 * D8, D13, PD6). Corre en el tenant del PROVEEDOR (R2): crea su cliente; de la tienda
 * solo se lee su `Configuracion` (datos fiscales y de contacto, D10).
 *
 * Mapeo de la `Configuracion` de la tienda al cliente:
 * - `Nombre`   = razón social (se corta a 200 caracteres, el largo de `Persona.Nombre`).
 * - `Apellido` = `APELLIDO_COMERCIO` ("-"): la tienda es un comercio, no una persona,
 *   pero el apellido es obligatorio en el schema y en la ficha (si quedara vacío,
 *   el proveedor no podría volver a guardar el cliente).
 * - `Dni`      = CUIT de la tienda, solo dígitos (null si no es válido o es el
 *   placeholder de once ceros).
 * - `Direccion`, `Telefono` (o `Celular`) y `Mail` (`Email`) salen de la configuración;
 *   `LocalidadId` y `CondicionIvaId` también, salvo que el proveedor los complete.
 */
import { z } from "zod";

import {
  ClienteInvalidoError,
  crearCliente,
  type ClienteCreado,
  type DbCliente,
} from "@/lib/clientes/crearCliente";
import { createError } from "@/lib/errors/types";
import type { CreateClienteInput } from "@/lib/validations/cliente.schema";
import type { Prisma } from "../../../prisma/generated/prisma";
import { cuitValido, normalizarCuit } from "./invitacion";

type Id = bigint | number | string;

/** Mensaje cuando el mail de la tienda ya lo usa otro cliente del proveedor (D13). */
/** Apellido del cliente creado desde una tienda (el schema lo exige). */
export const APELLIDO_COMERCIO = "-";

export const MENSAJE_MAIL_CLIENTE_REPETIDO =
  "Ya tenés un cliente con ese mail: asociá la solicitud a ese cliente";

/** Lo que completa el proveedor al aprobar, porque la tienda no lo tiene cargado (D13). */
export interface DatosFaltantesCliente {
  mail?: string;
  localidadId?: Id;
  condicionIvaId?: Id;
}

/** Condiciones comerciales del cliente (D8, Q2): los campos de `Persona_Cliente`. */
export interface CondicionesCliente {
  listaPrecioId?: Id | null;
  activarCtaCte?: boolean;
  tieneLimiteCompra?: boolean;
  montoMaximoCtaCte?: number;
  diasPlazoPago?: number | null;
}

/** Datos de la `Configuracion` de la tienda que se usan para el cliente. */
export interface ConfiguracionTienda {
  RazonSocial: string;
  Cuit: string;
  Direccion: string;
  Telefono: string | null;
  Celular: string | null;
  Email: string | null;
  LocalidadId: bigint | null;
  CondicionIvaId: bigint | null;
}

type DbClienteDesdeTienda = DbCliente & Pick<Prisma.TransactionClient, "configuracion">;

const mailSchema = z.string().email();

/**
 * Arma la entrada de `crearCliente` con los datos de la tienda, lo que completa el
 * proveedor y las condiciones. Función pura. 400 (con `details.faltan`) si después
 * de completar sigue faltando el mail, la localidad o la condición IVA.
 */
export function armarClienteDesdeTienda(
  config: ConfiguracionTienda,
  completado: DatosFaltantesCliente = {},
  condiciones: CondicionesCliente = {},
): CreateClienteInput {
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
      "Completá el mail, la localidad y la condición IVA de la tienda",
      { faltan },
    );
  }
  if (!mailSchema.safeParse(mail).success) {
    throw createError.validation("Email inválido", { faltan: ["mail"] });
  }

  return {
    Nombre: config.RazonSocial.trim().slice(0, 200),
    Apellido: APELLIDO_COMERCIO,
    Dni: cuitValido(config.Cuit) ? normalizarCuit(config.Cuit) : null,
    Direccion: config.Direccion.trim(),
    Telefono:
      (config.Telefono?.trim() || config.Celular?.trim() || "").slice(0, 25) || null,
    Mail: mail,
    LocalidadId: Number(localidadId),
    CondicionIvaId: Number(condicionIvaId),
    ActivarCtaCte: condiciones.activarCtaCte ?? false,
    TieneLimiteCompra: condiciones.tieneLimiteCompra ?? false,
    ListaPrecioId:
      condiciones.listaPrecioId == null ? null : String(condiciones.listaPrecioId),
    MontoMaximoCtaCte: condiciones.montoMaximoCtaCte ?? 0,
    DiasPlazoPago: condiciones.diasPlazoPago ?? null,
  };
}

/**
 * Crea, en el comercio del proveedor, el cliente de la tienda `tiendaTenantId`.
 * `db` es la transacción de la aprobación (todo corre en ella).
 *
 * - Tienda inexistente: 404. Faltan mail, localidad o condición IVA: 400.
 * - Mail ya usado por otro cliente del proveedor: 409 (D13).
 * - Las reglas del alta (plazo con cuenta corriente, lista de precios del
 *   proveedor, localidad y condición IVA válidas) son las de `crearCliente`: 400.
 */
export async function crearClienteDesdeTienda(
  db: DbClienteDesdeTienda,
  params: {
    proveedorTenantId: bigint | number;
    tiendaTenantId: bigint | number;
    completado?: DatosFaltantesCliente;
    condiciones?: CondicionesCliente;
  },
): Promise<ClienteCreado> {
  const config = await db.configuracion.findFirst({
    where: {
      TenantId: BigInt(params.tiendaTenantId),
      EstaEliminado: false,
      Tenant: { Tipo: "TIENDA", EstaEliminado: false },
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
  if (!config) throw createError.notFound("Tienda no encontrada");

  const datos = armarClienteDesdeTienda(
    config,
    params.completado,
    params.condiciones,
  );

  try {
    return await crearCliente(db, params.proveedorTenantId, datos);
  } catch (error) {
    if (error instanceof ClienteInvalidoError) {
      throw error.codigo === "MAIL_DUPLICADO"
        ? createError.conflict(MENSAJE_MAIL_CLIENTE_REPETIDO)
        : createError.validation(error.message);
    }
    throw error;
  }
}
