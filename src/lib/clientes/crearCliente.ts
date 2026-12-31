/**
 * Alta de un cliente (Persona + Persona_Cliente) de un comercio.
 *
 * Es la lógica de `POST /api/clientes`, extraída para que la use también la
 * aprobación de un vínculo comercial (SPEC-PROV-003, D8, PD6). Recibe los
 * datos ya validados por `createClienteSchema`.
 */
import { esConsumidorFinal } from "@/lib/clientes/consumidorFinal";
import { assertReferenciasDelTenant } from "@/lib/tenant/pertenencia";
import type { CreateClienteInput } from "@/lib/validations/cliente.schema";
import { Prisma, type PrismaClient } from "../../../prisma/generated/prisma";

export const MENSAJE_PLAZO_SIN_CTA_CTE =
  "El plazo de pago requiere la cuenta corriente activada";
export const MENSAJE_PLAZO_CONSUMIDOR_FINAL =
  "El Consumidor Final no puede tener plazo de pago";

/** Motivo por el que el alta no se pudo hacer, para quien necesite distinguirlos. */
export type CodigoClienteInvalido =
  | "PLAZO_CONSUMIDOR_FINAL"
  | "PLAZO_SIN_CTA_CTE"
  | "LOCALIDAD_INVALIDA"
  | "LOCALIDAD_NO_VALIDA"
  | "CONDICION_IVA_INVALIDA"
  | "CONDICION_IVA_NO_VALIDA"
  | "MAIL_DUPLICADO";

/**
 * Datos del alta que no se pueden aceptar. La ruta de clientes la convierte en
 * `{ error: mensaje }` con el código HTTP, como siempre; otros llamadores
 * pueden mirar el `codigo` y traducirla a su propio error.
 */
export class ClienteInvalidoError extends Error {
  readonly status = 400;
  constructor(
    readonly codigo: CodigoClienteInvalido,
    message: string,
  ) {
    super(message);
    this.name = "ClienteInvalidoError";
  }
}

/** Cliente de Prisma (valida y abre la transacción) o de una transacción (todo en ella). */
export type DbCliente = Pick<
  Prisma.TransactionClient,
  | "persona"
  | "persona_Cliente"
  | "localidad"
  | "condicionIva"
  | "listaPrecio"
  | "marca"
  | "rubro"
  | "unidadMedida"
  | "articulo"
>;

/** Cliente recién creado, con las claves que devuelve `POST /api/clientes`. */
export interface ClienteCreado {
  id: number;
  nombre: string;
  apellido: string;
  nombreCompleto: string;
  dni: string | null;
  direccion: string;
  telefono: string | null;
  mail: string | null;
  localidadId: number;
  localidad: string | null;
  departamentoId: number;
  departamento: string | null;
  provinciaId: number;
  provincia: string | null;
  condicionIvaId: number;
  condicionIva: string | null;
  activarCtaCte: boolean;
  tieneLimiteCompra: boolean;
  montoMaximoCtaCte: number;
  listaPrecioId: number | null;
  diasPlazoPago: number | null;
}

/** Lo que se lee del cliente al terminar el alta (ya dentro de la transacción). */
const SELECT_CLIENTE_COMPLETO = {
  Id: true,
  Nombre: true,
  Apellido: true,
  Dni: true,
  Direccion: true,
  Telefono: true,
  Mail: true,
  LocalidadId: true,
  Localidad: {
    select: {
      Id: true,
      Descripcion: true,
      Departamento: {
        select: {
          Id: true,
          Descripcion: true,
          Provincia: { select: { Id: true, Descripcion: true } },
        },
      },
    },
  },
  Persona_Cliente: {
    select: {
      CondicionIvaId: true,
      ActivarCtaCte: true,
      TieneLimiteCompra: true,
      MontoMaximoCtaCte: true,
      ListaPrecioId: true,
      DiasPlazoPago: true,
      CondicionIva: { select: { Descripcion: true } },
    },
  },
} satisfies Prisma.PersonaSelect;

type PersonaCompleta = Prisma.PersonaGetPayload<{
  select: typeof SELECT_CLIENTE_COMPLETO;
}>;

/** Arma la respuesta del alta a partir del cliente leído. */
function armarRespuesta(c: PersonaCompleta): ClienteCreado {
  return {
    id: Number(c.Id),
    nombre: c.Nombre,
    apellido: c.Apellido,
    nombreCompleto: `${c.Nombre} ${c.Apellido}`,
    dni: c.Dni,
    direccion: c.Direccion,
    telefono: c.Telefono,
    mail: c.Mail,
    localidadId: Number(c.LocalidadId),
    localidad: c.Localidad?.Descripcion ?? null,
    departamentoId: Number(c.Localidad?.Departamento?.Id ?? 0),
    departamento: c.Localidad?.Departamento?.Descripcion ?? null,
    provinciaId: Number(c.Localidad?.Departamento?.Provincia?.Id ?? 0),
    provincia: c.Localidad?.Departamento?.Provincia?.Descripcion ?? null,
    condicionIvaId: Number(c.Persona_Cliente?.CondicionIvaId ?? 0),
    condicionIva: c.Persona_Cliente?.CondicionIva?.Descripcion ?? null,
    activarCtaCte: c.Persona_Cliente?.ActivarCtaCte ?? false,
    tieneLimiteCompra: c.Persona_Cliente?.TieneLimiteCompra ?? false,
    montoMaximoCtaCte: c.Persona_Cliente?.MontoMaximoCtaCte
      ? Number(c.Persona_Cliente.MontoMaximoCtaCte)
      : 0,
    listaPrecioId: c.Persona_Cliente?.ListaPrecioId
      ? Number(c.Persona_Cliente.ListaPrecioId)
      : null,
    diasPlazoPago: c.Persona_Cliente?.DiasPlazoPago ?? null,
  };
}

/**
 * Crea el cliente `datos` en el comercio `tenantId` y lo devuelve como
 * `POST /api/clientes`.
 *
 * Valida antes de escribir (plazo de pago de CTA-001, lista de precios del
 * comercio, localidad, condición IVA y mail único) y lanza
 * `ClienteInvalidoError` (400) o el 400 de `assertReferenciasDelTenant`.
 *
 * `db` puede ser el cliente de Prisma o el de una transacción. Con el primero,
 * las validaciones corren afuera y la escritura de Persona + Persona_Cliente
 * en una transacción propia; con el segundo, todo corre en la transacción de
 * quien llama.
 */
export async function crearCliente(
  db: DbCliente,
  tenantId: bigint | number,
  /** Sin mail, solo el alta rápida de la calle (SPEC-CALLE-004): el formulario lo exige. */
  datos: Omit<CreateClienteInput, "Mail"> & { Mail: string | null },
): Promise<ClienteCreado> {
  // D1 / PD7: el plazo requiere cuenta corriente y no va en el Consumidor Final
  if (datos.DiasPlazoPago != null) {
    if (esConsumidorFinal(datos)) {
      throw new ClienteInvalidoError(
        "PLAZO_CONSUMIDOR_FINAL",
        MENSAJE_PLAZO_CONSUMIDOR_FINAL,
      );
    }
    if (!datos.ActivarCtaCte) {
      throw new ClienteInvalidoError(
        "PLAZO_SIN_CTA_CTE",
        MENSAJE_PLAZO_SIN_CTA_CTE,
      );
    }
  }

  // La lista de precios tiene que ser de este comercio
  await assertReferenciasDelTenant(
    tenantId,
    { listaPrecioIds: datos.ListaPrecioId ? [datos.ListaPrecioId] : [] },
    db,
  );

  // Validar localidad
  const localidadIdNumber = Number(datos.LocalidadId);
  if (!Number.isInteger(localidadIdNumber)) {
    throw new ClienteInvalidoError("LOCALIDAD_INVALIDA", "Localidad inválida");
  }
  const localidadValida = await db.localidad.findFirst({
    where: { Id: BigInt(localidadIdNumber), EstaEliminado: false },
  });
  if (!localidadValida) {
    throw new ClienteInvalidoError(
      "LOCALIDAD_NO_VALIDA",
      "Localidad no válida",
    );
  }

  // Validar condición IVA
  const condicionIvaIdNumber = Number(datos.CondicionIvaId);
  if (!Number.isInteger(condicionIvaIdNumber)) {
    throw new ClienteInvalidoError(
      "CONDICION_IVA_INVALIDA",
      "Condición IVA inválida",
    );
  }
  const condicionIvaValida = await db.condicionIva.findFirst({
    where: { Id: BigInt(condicionIvaIdNumber), EstaEliminado: false },
  });
  if (!condicionIvaValida) {
    throw new ClienteInvalidoError(
      "CONDICION_IVA_NO_VALIDA",
      "Condición IVA no válida",
    );
  }

  // Validar email único
  const mailNormalized = datos.Mail?.trim().toLowerCase() || null;
  const existingPersona = mailNormalized && (await db.persona.findFirst({
    where: {
      Mail: mailNormalized,
      TenantId: tenantId,
      EstaEliminado: false,
    },
  }));
  if (existingPersona) {
    throw new ClienteInvalidoError(
      "MAIL_DUPLICADO",
      "El correo ya está registrado",
    );
  }

  /** Persona + Persona_Cliente, y el cliente completo leído de vuelta. */
  const escribir = async (tx: DbCliente) => {
    const persona = await tx.persona.create({
      data: {
        TenantId: tenantId,
        Nombre: datos.Nombre.trim(),
        Apellido: datos.Apellido.trim(),
        Dni: datos.Dni?.trim() || null,
        Direccion: datos.Direccion.trim(),
        Telefono: datos.Telefono?.trim() || null,
        Mail: mailNormalized,
        LocalidadId: localidadIdNumber,
        EstaEliminado: false,
      },
    });

    await tx.persona_Cliente.create({
      data: {
        Id: persona.Id,
        CondicionIvaId: BigInt(condicionIvaIdNumber),
        ActivarCtaCte: datos.ActivarCtaCte ?? false,
        TieneLimiteCompra: datos.TieneLimiteCompra ?? false,
        MontoMaximoCtaCte: datos.MontoMaximoCtaCte
          ? new Prisma.Decimal(datos.MontoMaximoCtaCte)
          : new Prisma.Decimal(0),
        ListaPrecioId: datos.ListaPrecioId ? BigInt(datos.ListaPrecioId) : null,
        DiasPlazoPago: datos.ActivarCtaCte ? (datos.DiasPlazoPago ?? null) : null,
      },
    });

    return tx.persona.findUnique({
      where: { Id: persona.Id },
      select: SELECT_CLIENTE_COMPLETO,
    });
  };

  // Con el cliente de Prisma se abre la transacción; con el de una transacción, no.
  const completo =
    "$transaction" in db
      ? await (db as unknown as PrismaClient).$transaction((tx) => escribir(tx))
      : await escribir(db);

  return armarRespuesta(completo!);
}
