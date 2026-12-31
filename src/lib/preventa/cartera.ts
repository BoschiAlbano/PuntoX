/**
 * Cartera y ruta del día (SPEC-CALLE-001 D6, D7, D8, D10, R3, R4): quién visita a cada cliente,
 * qué días y en qué orden. El listado sale de los clientes, tengan o no cartera; los dados de
 * baja y el Consumidor Final no aparecen (C10).
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { bloquearClave } from "@/lib/db/lock";
import { estadoDeClientes, hoyArgentina } from "@/lib/cuentaCorriente";
import { createError } from "@/lib/errors/types";
import { fechaDbAString, fechaStringADb } from "@/lib/utils/rangoFechas";
import { consumidorFinalSchema } from "@/lib/validations/consumidorFinal.schema";
import { documentoParaBuscar } from "@/lib/validations/documento";
import {
  MAX_CLIENTES_POR_ACCION,
  type AsignarCarteraInput,
  type EditarCarteraInput,
  type FiltrosCartera,
} from "@/lib/validations/preventa.schema";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import {
  SELECT_NOMBRE_USUARIO,
  assertPreventista,
  filtroPreventista,
  nombreDeUsuario,
  preventistasDelComercio,
} from "./preventistas";
import { diaDeSemana, proximaVisita, reordenar, rutaDelDia } from "./ruta";
import { linkGoogleMaps } from "./ubicacion";

type Db = Prisma.TransactionClient;

/** Los clientes que pueden tener cartera. */
export const clientesDeCartera = (tenantId: bigint) =>
  ({
    TenantId: tenantId,
    EstaEliminado: false,
    Persona_Cliente: { isNot: null },
    NOT: {
      AND: [
        { Nombre: consumidorFinalSchema.Nombre },
        { Apellido: consumidorFinalSchema.Apellido },
      ],
    },
  }) satisfies Prisma.PersonaWhereInput;

const SELECT_CARTERA = {
  DiasVisita: true,
  FrecuenciaSemanas: true,
  FechaReferencia: true,
  OrdenRuta: true,
  Latitud: true,
  Longitud: true,
  HorarioAtencion: true,
  Observaciones: true,
  Preventista: { select: SELECT_NOMBRE_USUARIO },
  ZonaVenta: { select: { Id: true, Nombre: true } },
} satisfies Prisma.CarteraClienteSelect;

const SELECT_PERSONA = {
  Id: true,
  Nombre: true,
  Apellido: true,
  Dni: true,
  Direccion: true,
  Telefono: true,
  Localidad: { select: { Id: true, Descripcion: true } },
} satisfies Prisma.PersonaSelect;

type CarteraLeida = Prisma.CarteraClienteGetPayload<{ select: typeof SELECT_CARTERA }>;
type PersonaLeida = Prisma.PersonaGetPayload<{ select: typeof SELECT_PERSONA }>;

const datosDePersona = (p: PersonaLeida) => ({
  id: Number(p.Id),
  nombre: nombreCliente(p),
  documento: p.Dni,
  direccion: p.Direccion,
  telefono: p.Telefono,
  localidad: { id: Number(p.Localidad.Id), nombre: p.Localidad.Descripcion },
});

function datosDeCartera(p: PersonaLeida, c: CarteraLeida | null) {
  const latitud = c?.Latitud != null ? Number(c.Latitud) : null;
  const longitud = c?.Longitud != null ? Number(c.Longitud) : null;
  return {
    enCartera: c !== null,
    diasVisita: [...(c?.DiasVisita ?? [])].sort((a, b) => a - b),
    frecuenciaSemanas: c?.FrecuenciaSemanas ?? 1,
    fechaReferencia: c ? fechaDbAString(c.FechaReferencia) : null,
    ordenRuta: c?.OrdenRuta ?? null,
    latitud,
    longitud,
    linkMaps: linkGoogleMaps(
      latitud !== null && longitud !== null ? { latitud, longitud } : null,
      `${p.Direccion}, ${p.Localidad.Descripcion}`,
    ),
    horarioAtencion: c?.HorarioAtencion ?? null,
    observaciones: c?.Observaciones ?? null,
  };
}

/* ------------------------------ Listado ------------------------------ */

export function filtrosDePersona(tenantId: bigint, f: Partial<FiltrosCartera>): Prisma.PersonaWhereInput {
  const cartera: Prisma.CarteraClienteWhereInput = {
    ...(f.zonaId !== undefined && { ZonaVentaId: BigInt(f.zonaId) }),
    ...(f.preventistaId !== undefined && { PreventistaUsuarioId: BigInt(f.preventistaId) }),
    ...(f.dia !== undefined && { DiasVisita: { has: f.dia } }),
  };
  const y: Prisma.PersonaWhereInput[] = [];
  if (Object.keys(cartera).length > 0) y.push({ Persona_Cliente: { Cartera: cartera } });
  if (f.sinAsignar) {
    y.push({
      Persona_Cliente: {
        OR: [{ Cartera: null }, { Cartera: { PreventistaUsuarioId: null } }],
      },
    });
  }
  if (f.q) {
    const contiene = { contains: f.q, mode: "insensitive" as const };
    const documento = documentoParaBuscar(f.q);
    y.push({
      OR: [
        { Nombre: contiene },
        { Apellido: contiene },
        { Direccion: contiene },
        { Localidad: { Descripcion: contiene } },
        ...(documento ? [{ Dni: { contains: documento } }] : []),
      ],
    });
  }
  return {
    ...clientesDeCartera(tenantId),
    ...(f.Id !== undefined && { Id: BigInt(f.Id) }),
    ...(f.localidadId !== undefined && { LocalidadId: BigInt(f.localidadId) }),
    ...(y.length > 0 && { AND: y }),
  };
}

/** Ids de todos los que cumplen los filtros; más del tope de una acción, 400. */
export async function idsDeCartera(tenantId: bigint, f: FiltrosCartera): Promise<number[]> {
  const personas = await prisma.persona.findMany({
    where: filtrosDePersona(tenantId, f),
    select: { Id: true },
    take: MAX_CLIENTES_POR_ACCION + 1,
  });
  if (personas.length > MAX_CLIENTES_POR_ACCION) {
    throw createError.validation(
      `Son más de ${MAX_CLIENTES_POR_ACCION} clientes: usá los filtros para achicar la lista`,
    );
  }
  return personas.map((p) => Number(p.Id));
}

/** Localidades donde hay clientes activos, para el filtro. */
export async function localidadesDeCartera(tenantId: bigint) {
  const filas = await prisma.localidad.findMany({
    where: { Persona: { some: clientesDeCartera(tenantId) } },
    select: { Id: true, Descripcion: true },
    orderBy: { Descripcion: "asc" },
  });
  return filas.map((l) => ({ id: Number(l.Id), nombre: l.Descripcion }));
}

/** Una página de la cartera, con saldo y vínculo leídos en una consulta para toda la página. */
export async function listarCartera(
  tenantId: bigint,
  f: Partial<FiltrosCartera> & Pick<FiltrosCartera, "page" | "limit">,
) {
  const where = filtrosDePersona(tenantId, f);
  const [total, personas, preventistas] = await Promise.all([
    prisma.persona.count({ where }),
    prisma.persona.findMany({
      where,
      orderBy: [{ Nombre: "asc" }, { Apellido: "asc" }, { Id: "asc" }],
      skip: (f.page - 1) * f.limit,
      take: f.limit,
      select: { ...SELECT_PERSONA, Persona_Cliente: { select: { Cartera: { select: SELECT_CARTERA } } } },
    }),
    preventistasDelComercio(prisma, tenantId),
  ]);
  const ids = personas.map((p) => p.Id);
  const [estados, vinculos] = await Promise.all([
    estadoDeClientes(prisma, tenantId, ids, hoyArgentina()),
    prisma.vinculoComercial.findMany({
      where: { ProveedorTenantId: tenantId, PersonaClienteId: { in: ids } },
      select: { Id: true, Estado: true, PersonaClienteId: true },
    }),
  ]);
  const vigentes = new Set(preventistas.map((p) => p.id));
  const vinculoDe = new Map(vinculos.map((v) => [v.PersonaClienteId?.toString(), v]));

  const filas = personas.map((p) => {
    const cartera = p.Persona_Cliente?.Cartera ?? null;
    const estado = estados.get(p.Id.toString());
    const vinculo = vinculoDe.get(p.Id.toString());
    return {
      ...datosDePersona(p),
      ...datosDeCartera(p, cartera),
      zona: cartera?.ZonaVenta
        ? { id: Number(cartera.ZonaVenta.Id), nombre: cartera.ZonaVenta.Nombre }
        : null,
      preventista: cartera?.Preventista
        ? {
            id: Number(cartera.Preventista.Id),
            nombre: nombreDeUsuario(cartera.Preventista),
            vigente: vigentes.has(Number(cartera.Preventista.Id)),
          }
        : null,
      saldo: estado?.saldo ?? 0,
      vencido: estado?.vencido ?? 0,
      vinculo: vinculo ? { id: Number(vinculo.Id), estado: vinculo.Estado } : null,
    };
  });
  return { total, filas };
}

export type FilaCartera = Awaited<ReturnType<typeof listarCartera>>["filas"][number];

/* ------------------------------ Cambios ------------------------------ */

/** 400 si alguno no es un cliente activo del comercio: no se cambia ninguno (R4). */
async function assertClientes(tx: Db, tenantId: bigint, ids: bigint[]) {
  const cantidad = await tx.persona.count({
    where: { ...clientesDeCartera(tenantId), Id: { in: ids } },
  });
  if (cantidad !== ids.length) {
    throw createError.validation("Alguno de los clientes no existe o está dado de baja");
  }
}

/** La zona, si es del comercio y está activa; si no, 400. */
async function leerZonaActiva(tx: Db, tenantId: bigint, id: number) {
  const zona = await tx.zonaVenta.findFirst({
    where: { Id: BigInt(id), TenantId: tenantId, EstaEliminado: false },
    select: { DiasVisita: true, PreventistaUsuarioId: true },
  });
  if (!zona) throw createError.validation("La zona de venta elegida no existe o está desactivada");
  return zona;
}

/** Edita la cartera de un cliente; si no la tenía, la crea. */
export async function editarCartera(tenantId: bigint, input: EditarCarteraInput, hoy: string) {
  const id = BigInt(input.id);
  await prisma.$transaction(async (tx) => {
    await assertClientes(tx, tenantId, [id]);
    const actual = await tx.carteraCliente.findFirst({
      where: { PersonaClienteId: id, TenantId: tenantId },
      select: { PreventistaUsuarioId: true, ZonaVentaId: true },
    });
    const PreventistaUsuarioId = input.preventistaId === null ? null : BigInt(input.preventistaId);
    const ZonaVentaId = input.zonaVentaId === null ? null : BigInt(input.zonaVentaId);

    // Lo que ya tenía se puede conservar aunque hoy no se pueda elegir
    const cambiaPreventista = PreventistaUsuarioId !== (actual?.PreventistaUsuarioId ?? null);
    if (input.preventistaId !== null && cambiaPreventista) {
      await assertPreventista(tx, tenantId, input.preventistaId);
    }
    if (input.zonaVentaId !== null && ZonaVentaId !== (actual?.ZonaVentaId ?? null)) {
      await leerZonaActiva(tx, tenantId, input.zonaVentaId);
    }

    const datos = {
      PreventistaUsuarioId,
      ZonaVentaId,
      DiasVisita: input.diasVisita,
      FrecuenciaSemanas: input.frecuenciaSemanas,
      FechaReferencia: fechaStringADb(input.fechaReferencia ?? proximaVisita(input.diasVisita, hoy)),
      Latitud: input.latitud,
      Longitud: input.longitud,
      HorarioAtencion: input.horarioAtencion,
      Observaciones: input.observaciones,
      // El lugar en la ruta era el del preventista anterior
      ...(cambiaPreventista && { OrdenRuta: null }),
    };
    await tx.carteraCliente.upsert({
      where: { PersonaClienteId: id },
      create: { PersonaClienteId: id, TenantId: tenantId, ...datos },
      update: datos,
    });
  });
}

/**
 * Asigna a varios clientes, todo o nada (D10). Una zona completa los días y el preventista que
 * no lleguen (D7). Lo que no se elige queda como estaba.
 */
export async function asignarCartera(tenantId: bigint, input: AsignarCarteraInput, hoy: string) {
  const ids = input.ids.map(BigInt);
  return prisma.$transaction(
    async (tx) => {
      await assertClientes(tx, tenantId, ids);

      let preventistaId = input.preventistaId;
      let dias = input.diasVisita;
      if (preventistaId !== undefined) await assertPreventista(tx, tenantId, preventistaId);
      if (input.zonaVentaId !== undefined) {
        const zona = await leerZonaActiva(tx, tenantId, input.zonaVentaId);
        dias ??= [...zona.DiasVisita].sort((a, b) => a - b);
        // Solo si sigue siendo preventista: es una sugerencia, no traba la asignación
        if (preventistaId === undefined && zona.PreventistaUsuarioId !== null) {
          const vigente = await tx.usuario.count({
            where: { ...filtroPreventista(tenantId), Id: zona.PreventistaUsuarioId },
          });
          if (vigente === 1) preventistaId = Number(zona.PreventistaUsuarioId);
        }
      }

      const referencia =
        input.fechaReferencia ??
        (input.frecuenciaSemanas !== undefined ? proximaVisita(dias ?? [], hoy) : undefined);
      const datos = {
        ...(input.zonaVentaId !== undefined && { ZonaVentaId: BigInt(input.zonaVentaId) }),
        ...(preventistaId !== undefined && { PreventistaUsuarioId: BigInt(preventistaId) }),
        ...(dias !== undefined && { DiasVisita: dias }),
        ...(input.frecuenciaSemanas !== undefined && {
          FrecuenciaSemanas: input.frecuenciaSemanas,
        }),
        ...(referencia !== undefined && { FechaReferencia: fechaStringADb(referencia) }),
      };

      const deEstos = { TenantId: tenantId, PersonaClienteId: { in: ids } };
      if (preventistaId !== undefined) {
        await tx.carteraCliente.updateMany({
          where: { ...deEstos, PreventistaUsuarioId: { not: BigInt(preventistaId) } },
          data: { OrdenRuta: null },
        });
      }
      await tx.carteraCliente.updateMany({ where: deEstos, data: datos });
      await tx.carteraCliente.createMany({
        data: ids.map((PersonaClienteId) => ({
          PersonaClienteId,
          TenantId: tenantId,
          FechaReferencia: fechaStringADb(proximaVisita(dias ?? [], hoy)),
          ...datos,
        })),
        skipDuplicates: true,
      });
      return { clientes: ids.length };
    },
    { timeout: 20_000 },
  );
}

/**
 * Saca de la cartera: borra su preventista, días, ubicación y notas; el cliente no se toca. Un alta
 * de la calle sin revisar solo queda sin preventista: borrarla la daría por revisada (SPEC-CALLE-004).
 */
export async function quitarDeCartera(tenantId: bigint, idsClientes: number[]) {
  const ids = idsClientes.map(BigInt);
  return prisma.$transaction(async (tx) => {
    await assertClientes(tx, tenantId, ids);
    const deEstos = { TenantId: tenantId, PersonaClienteId: { in: ids } };
    const sinRevisar = await tx.carteraCliente.updateMany({
      where: { ...deEstos, AltaRevisada: false },
      data: { PreventistaUsuarioId: null, ZonaVentaId: null, DiasVisita: [], OrdenRuta: null },
    });
    const borradas = await tx.carteraCliente.deleteMany({ where: { ...deEstos, AltaRevisada: true } });
    return { clientes: sinRevisar.count + borradas.count };
  });
}

/* ------------------------------ Ruta ------------------------------ */

async function clientesDelPreventista(db: Db, tenantId: bigint, preventistaId: bigint) {
  const filas = await db.carteraCliente.findMany({
    where: {
      TenantId: tenantId,
      PreventistaUsuarioId: preventistaId,
      PersonaCliente: { Persona: clientesDeCartera(tenantId) },
    },
    select: {
      ...SELECT_CARTERA,
      PersonaCliente: { select: { Persona: { select: SELECT_PERSONA } } },
    },
  });
  return filas.map((c) => {
    const persona = c.PersonaCliente.Persona;
    return {
      ...datosDePersona(persona),
      ...datosDeCartera(persona, c),
      fechaReferencia: fechaDbAString(c.FechaReferencia),
      zona: c.ZonaVenta?.Nombre ?? null,
    };
  });
}

/** Los clientes que `preventistaId` visita en `fecha`, en orden (D8). */
export async function leerRuta(tenantId: bigint, preventistaId: number, fecha: string) {
  const usuario = await prisma.usuario.findFirst({
    where: { Id: BigInt(preventistaId), TenantId: tenantId },
    select: SELECT_NOMBRE_USUARIO,
  });
  if (!usuario) throw createError.notFound("Preventista no encontrado");
  const dia = diaDeSemana(fecha);
  const cartera = await clientesDelPreventista(prisma, tenantId, usuario.Id);
  const clientes = rutaDelDia(cartera, fecha).map((c) => ({
    ...c,
    // El orden es uno solo por cliente (C2): la pantalla avisa qué otros días cambia
    otrosDias: c.diasVisita.filter((d) => d !== dia),
  }));
  return {
    preventista: { id: preventistaId, nombre: nombreDeUsuario(usuario) },
    fecha,
    dia,
    clientesEnCartera: cartera.length,
    sinUbicacion: clientes.filter((c) => c.latitud === null).length,
    clientes,
  };
}

/** Guarda el orden nuevo de la ruta. 409 si la ruta ya no tiene los mismos clientes (PD8). */
export async function guardarOrden(
  tenantId: bigint,
  input: { preventistaId: number; fecha: string; ids: number[] },
) {
  return prisma.$transaction(async (tx) => {
    await bloquearClave(tx, `ruta-preventa:${tenantId}:${input.preventistaId}`);
    const cartera = await clientesDelPreventista(tx, tenantId, BigInt(input.preventistaId));
    const ruta = new Set(rutaDelDia(cartera, input.fecha).map((c) => c.id));
    if (ruta.size !== input.ids.length || !input.ids.every((id) => ruta.has(id))) {
      throw createError.conflict("La ruta cambió mientras la ordenabas: recargala y probá de nuevo");
    }
    const cambios = reordenar(cartera, input.ids);
    if (cambios.length > 0) {
      const ids = cambios.map((c) => BigInt(c.id));
      const ordenes = cambios.map((c) => c.ordenRuta);
      await tx.$executeRaw`
        UPDATE "CarteraCliente" AS c
        SET "OrdenRuta" = r."Orden", "FechaActualizacion" = now()
        FROM unnest(${ids}::bigint[], ${ordenes}::int[]) AS r("Id", "Orden")
        WHERE c."PersonaClienteId" = r."Id" AND c."TenantId" = ${tenantId}`;
    }
    return { success: true };
  });
}
