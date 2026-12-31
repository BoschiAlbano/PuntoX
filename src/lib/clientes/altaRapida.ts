/**
 * Alta rápida de un cliente en la calle (SPEC-CALLE-004 D5, R8): lo mínimo para venderle. Queda
 * para que la oficina lo revise y, hasta entonces, compra solo al contado.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { clienteParaVender, perfilDeAutoventa } from "@/lib/calle/autoventa";
import type { ContextoCalle } from "@/lib/calle/contexto";
import { unaSolaVez } from "@/lib/calle/operacion";
import {
  CONDICION_IVA_AFIP,
  condicionIvaAfipDesdeDescripcion,
  esCondicionMonotributo,
} from "@/lib/constants/afip";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { bloquearClave, configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { filtroPreventista } from "@/lib/preventa/preventistas";
import { fechaStringADb } from "@/lib/utils/rangoFechas";
import type { AltaRapidaInput } from "@/lib/validations/calle.schema";
import { APELLIDO_COMERCIO } from "@/lib/vinculos/clienteDesdeTienda";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { ClienteInvalidoError, crearCliente } from "./crearCliente";

type Tx = Prisma.TransactionClient;

/** Motivos del 409, para que la pantalla ofrezca usar el que ya está. */
export const MOTIVO_YA_EXISTE = "YA_EXISTE";
export const MOTIVO_DADO_DE_BAJA = "DADO_DE_BAJA";
export const MOTIVO_PARECIDO = "PARECIDO";

const simplificar = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** La condición de IVA elegida; Consumidor Final si no eligió ninguna. */
async function condicionIva(tx: Tx, input: AltaRapidaInput): Promise<bigint> {
  const condiciones = await tx.condicionIva.findMany({
    where: { EstaEliminado: false },
    select: { Id: true, Descripcion: true },
  });
  const elegida = condiciones.find((c) =>
    input.condicionIvaId === undefined
      ? simplificar(c.Descripcion).includes("consumidor final")
      : c.Id === BigInt(input.condicionIvaId),
  );
  if (!elegida) throw createError.validation("Elegí la condición de IVA");
  const codigo = condicionIvaAfipDesdeDescripcion(elegida.Descripcion);
  const pideCuit = codigo === CONDICION_IVA_AFIP.RESPONSABLE_INSCRIPTO || esCondicionMonotributo(codigo);
  if (pideCuit && input.documento?.length !== 11) {
    throw createError.validation(`${elegida.Descripcion} necesita el CUIT`);
  }
  return elegida.Id;
}

/** R8: el mismo CUIT o DNI no se carga dos veces, tampoco si el cliente está dado de baja. */
async function controlarDocumento(tx: Tx, ctx: ContextoCalle, documento: string) {
  const existente = await tx.persona.findFirst({
    where: { TenantId: ctx.tenantId, Dni: documento, Persona_Cliente: { isNot: null } },
    orderBy: { EstaEliminado: "asc" },
    select: { Id: true, Nombre: true, Apellido: true, EstaEliminado: true },
  });
  if (!existente) return;
  const nombre = nombreCliente(existente);
  if (existente.EstaEliminado) {
    throw createError.conflict(`${nombre} está dado de baja: pedile a la oficina que lo reactive`, {
      motivo: MOTIVO_DADO_DE_BAJA,
    });
  }
  throw createError.conflict(`Ya existe ${nombre}`, {
    motivo: MOTIVO_YA_EXISTE,
    cliente: await clienteParaVender(tx, ctx, existente.Id),
  });
}

/** Mismo nombre en la misma localidad: avisa, y se puede seguir (D5). */
async function controlarParecido(tx: Tx, ctx: ContextoCalle, input: AltaRapidaInput) {
  const enLaLocalidad = await tx.persona.findMany({
    where: {
      TenantId: ctx.tenantId,
      EstaEliminado: false,
      LocalidadId: BigInt(input.localidadId),
      Persona_Cliente: { isNot: null },
    },
    select: { Id: true, Nombre: true, Apellido: true },
  });
  const buscado = simplificar(input.nombre);
  const parecido = enLaLocalidad.find((p) => simplificar(nombreCliente(p)) === buscado);
  if (!parecido) return;
  throw createError.conflict(`Ya hay un cliente ${nombreCliente(parecido)} en esa localidad`, {
    motivo: MOTIVO_PARECIDO,
    cliente: await clienteParaVender(tx, ctx, parecido.Id),
  });
}

/** Crea el cliente una sola vez y lo devuelve listo para venderle. */
export async function altaRapida(ctx: ContextoCalle, input: AltaRapidaInput) {
  const { respuesta, repetida } = await prisma.$transaction(
    async (tx) => {
      await configurarTimeoutLocks(tx);
      return unaSolaVez(
        tx,
        ctx,
        {
          clave: input.clave,
          tipo: "ALTA_CLIENTE",
          contenido: [
            input.nombre,
            input.direccion,
            input.localidadId,
            input.telefono ?? null,
            input.documento ?? null,
            input.condicionIvaId ?? null,
          ],
        },
        async () => {
          await perfilDeAutoventa(tx, ctx);
          // Dos vendedores cargando el mismo negocio a la vez van de a uno
          await bloquearClave(tx, `alta-cliente:${ctx.tenantId}`);
          const condicionIvaId = await condicionIva(tx, input);
          if (input.documento) await controlarDocumento(tx, ctx, input.documento);
          if (!input.confirmarParecido) await controlarParecido(tx, ctx, input);

          const creado = await crearCliente(tx, ctx.tenantId, {
            Nombre: input.nombre,
            Apellido: APELLIDO_COMERCIO,
            Dni: input.documento ?? null,
            Direccion: input.direccion,
            Telefono: input.telefono ?? null,
            Mail: null,
            LocalidadId: input.localidadId,
            CondicionIvaId: Number(condicionIvaId),
            ActivarCtaCte: false,
            TieneLimiteCompra: false,
            MontoMaximoCtaCte: 0,
          }).catch((e: unknown) => {
            throw e instanceof ClienteInvalidoError ? createError.validation(e.message) : e;
          });
          const esPreventista =
            (await tx.usuario.count({
              where: { ...filtroPreventista(ctx.tenantId), Id: ctx.usuarioId },
            })) === 1;
          await tx.carteraCliente.create({
            data: {
              PersonaClienteId: BigInt(creado.id),
              TenantId: ctx.tenantId,
              PreventistaUsuarioId: esPreventista ? ctx.usuarioId : null,
              DiasVisita: [],
              FechaReferencia: fechaStringADb(hoyArgentina()),
              AltaDesdeCalleUsuarioId: ctx.usuarioId,
              FechaAltaDesdeCalle: new Date(),
              AltaRevisada: false,
            },
          });
          return (await clienteParaVender(tx, ctx, BigInt(creado.id)))!;
        },
      );
    },
    { timeout: 20_000, maxWait: 10_000 },
  );

  if (!repetida) {
    await notificarAdministradores(ctx.tenantId, {
      tipo: "INFO",
      titulo: `Cliente nuevo de la calle: ${respuesta.nombre}`,
      mensaje: "Revisá sus datos. Hasta entonces se le vende solo al contado",
      accionUrl: "/portal-proveedor/preventa/clientes-nuevos",
      entidadTipo: "CLIENTE",
      entidadId: String(respuesta.id),
    });
  }
  return { ...respuesta, repetida };
}
