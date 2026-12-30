/**
 * La visita del día (SPEC-CALLE-002 D5, D6, R4, R6, PD7): una por cliente, preventista y día en
 * hora Argentina. `CON_PEDIDO` lo pone solo el envío de un pedido, y ningún otro resultado lo pisa.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { bloquearClave, configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { tocaVisita } from "@/lib/preventa/ruta";
import { coordenadasValidas } from "@/lib/preventa/ubicacion";
import { fechaDbAString, fechaStringADb } from "@/lib/utils/rangoFechas";
import type {
  GuardarUbicacionInput,
  RegistrarVisitaInput,
  UbicacionTelefono,
} from "@/lib/validations/calle.schema";
import { clienteDeMiCartera, type ContextoCalle } from "./contexto";
import { PRECISION_MAXIMA, distanciaAlCliente, estaLejos } from "./distancia";
import { borrarFoto, subirFoto } from "./foto";

type Tx = Prisma.TransactionClient;

const conUbicacion = (c: { Latitud: unknown; Longitud: unknown }) =>
  c.Latitud === null || c.Longitud === null
    ? null
    : { latitud: Number(c.Latitud), longitud: Number(c.Longitud) };

/** Bloquea y lee la visita de hoy, con lo que hace falta de la cartera para guardarla. */
async function visitaDeHoy(tx: Tx, ctx: ContextoCalle, clienteId: bigint) {
  const fecha = hoyArgentina();
  await bloquearClave(tx, `visita:${ctx.tenantId}:${ctx.usuarioId}:${clienteId}:${fecha}`);
  const clave = {
    TenantId: ctx.tenantId,
    PersonaClienteId: clienteId,
    PreventistaUsuarioId: ctx.usuarioId,
    Fecha: fechaStringADb(fecha),
  };
  const [actual, cartera] = await Promise.all([
    tx.visita.findUnique({
      where: { TenantId_PersonaClienteId_PreventistaUsuarioId_Fecha: clave },
      select: { Id: true, Resultado: true, FotoPath: true, DistanciaMetros: true },
    }),
    tx.carteraCliente.findUniqueOrThrow({
      where: { PersonaClienteId: clienteId },
      select: {
        DiasVisita: true,
        FrecuenciaSemanas: true,
        FechaReferencia: true,
        Latitud: true,
        Longitud: true,
      },
    }),
  ]);
  const enRuta = tocaVisita(
    {
      diasVisita: cartera.DiasVisita,
      frecuenciaSemanas: cartera.FrecuenciaSemanas,
      fechaReferencia: fechaDbAString(cartera.FechaReferencia),
    },
    fecha,
  );
  return { actual, clave, nueva: { ...clave, FueraDeRuta: !enRuta }, cliente: conUbicacion(cartera) };
}

/** Columnas de ubicación; sin ubicación del teléfono, no se toca lo que hubiera (R6). */
function datosDeUbicacion(
  telefono: UbicacionTelefono | undefined,
  cliente: { latitud: number; longitud: number } | null,
) {
  const punto = telefono && coordenadasValidas(telefono.latitud, telefono.longitud);
  if (!punto) return {};
  return {
    Latitud: punto.latitud,
    Longitud: punto.longitud,
    DistanciaMetros: distanciaAlCliente({ ...punto, precision: telefono.precision }, cliente),
  };
}

/** Registra la visita de hoy o la actualiza, con su foto. */
export async function registrarVisita(
  ctx: ContextoCalle,
  input: RegistrarVisitaInput,
  foto: File | null,
) {
  const clienteId = await clienteDeMiCartera(prisma, ctx, input.clienteId);
  // Antes de la transacción: subir puede tardar y no tiene que tener nada bloqueado
  const fotoNueva = foto ? await subirFoto("visitas", ctx.tenantId, foto) : null;

  let resultado;
  try {
    resultado = await prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);
      const { actual, nueva, cliente } = await visitaDeHoy(tx, ctx, clienteId);
      if (!actual && !input.resultado) throw createError.validation("Elegí el resultado de la visita");

      const conPedido = actual?.Resultado === "CON_PEDIDO";
      const datos = {
        ...(input.resultado &&
          !conPedido && {
            Resultado: input.resultado,
            MotivoSinPedido: input.motivo ?? null,
          }),
        ...(input.notas !== undefined && { Notas: input.notas }),
        ...(fotoNueva ? { FotoPath: fotoNueva } : input.quitarFoto && { FotoPath: null }),
        ...datosDeUbicacion(input.ubicacion, cliente),
      };
      const select = { Id: true, Resultado: true, DistanciaMetros: true } as const;
      const visita = actual
        ? await tx.visita.update({ where: { Id: actual.Id }, data: datos, select })
        : await tx.visita.create({
            data: { ...nueva, ...datos, Resultado: input.resultado! },
            select,
          });
      const reemplaza = fotoNueva !== null || input.quitarFoto === true;
      return { visita, fotoVieja: reemplaza ? (actual?.FotoPath ?? null) : null };
    });
  } catch (error) {
    if (fotoNueva) await borrarFoto("visitas", fotoNueva);
    throw error;
  }
  if (resultado.fotoVieja) await borrarFoto("visitas", resultado.fotoVieja);

  const { visita } = resultado;
  return {
    id: Number(visita.Id),
    resultado: visita.Resultado,
    distanciaMetros: visita.DistanciaMetros,
    lejos: estaLejos(visita.DistanciaMetros),
  };
}

/**
 * Pasa la visita de hoy a `CON_PEDIDO`, o la crea. Va dentro de la transacción que crea el pedido;
 * las notas y la foto que hubiera quedan.
 */
export async function marcarVisitaConPedido(
  tx: Tx,
  ctx: ContextoCalle,
  p: { clienteId: bigint; pedidoId: bigint; ubicacion?: UbicacionTelefono },
): Promise<void> {
  const { actual, nueva, cliente } = await visitaDeHoy(tx, ctx, p.clienteId);
  const datos = {
    Resultado: "CON_PEDIDO" as const,
    MotivoSinPedido: null,
    PedidoId: p.pedidoId,
    ...datosDeUbicacion(p.ubicacion, cliente),
  };
  if (actual) await tx.visita.update({ where: { Id: actual.Id }, data: datos });
  else await tx.visita.create({ data: { ...nueva, ...datos } });
}

/** Motivo en `details` del 409: la pantalla pregunta antes de reemplazarla. */
export const MOTIVO_YA_TIENE_UBICACION = "YA_TIENE_UBICACION";

/** Guarda dónde queda el cliente, parado en su puerta (spec 18, D9). */
export async function guardarUbicacion(
  ctx: ContextoCalle,
  id: number,
  input: GuardarUbicacionInput,
) {
  const clienteId = await clienteDeMiCartera(prisma, ctx, id);
  if ((input.precision ?? 0) > PRECISION_MAXIMA) {
    throw createError.validation(
      "El teléfono todavía no tiene una ubicación precisa: salí a la vereda y probá de nuevo",
    );
  }
  const punto = coordenadasValidas(input.latitud, input.longitud);
  if (!punto) throw createError.validation("Ubicación inválida");
  // La condición va en la escritura: si otro la cargó recién, tampoco se pisa sin preguntar
  const { count } = await prisma.carteraCliente.updateMany({
    where: {
      PersonaClienteId: clienteId,
      TenantId: ctx.tenantId,
      PreventistaUsuarioId: ctx.usuarioId,
      ...(!input.reemplazar && { Latitud: null }),
    },
    data: { Latitud: punto.latitud, Longitud: punto.longitud },
  });
  if (count === 0) {
    throw createError.conflict("El cliente ya tiene una ubicación guardada", {
      motivo: MOTIVO_YA_TIENE_UBICACION,
    });
  }
  return punto;
}
