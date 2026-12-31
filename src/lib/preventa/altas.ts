/** "Clientes nuevos de la calle" (SPEC-CALLE-004 D5): los que la oficina todavía no revisó. */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { clientesDeCartera } from "./cartera";
import { SELECT_NOMBRE_USUARIO, nombreDeUsuario } from "./preventistas";

export const altasSinRevisar = (tenantId: bigint) =>
  ({
    TenantId: tenantId,
    AltaRevisada: false,
    PersonaCliente: { Persona: clientesDeCartera(tenantId) },
  }) satisfies Prisma.CarteraClienteWhereInput;

export async function listarAltas(tenantId: bigint, f: { page: number; limit: number }) {
  const where = altasSinRevisar(tenantId);
  const [total, altas] = await Promise.all([
    prisma.carteraCliente.count({ where }),
    prisma.carteraCliente.findMany({
      where,
      orderBy: [{ FechaAltaDesdeCalle: "asc" }, { PersonaClienteId: "asc" }],
      skip: (f.page - 1) * f.limit,
      take: f.limit,
      select: {
        PersonaClienteId: true,
        AltaDesdeCalleUsuarioId: true,
        FechaAltaDesdeCalle: true,
        Preventista: { select: SELECT_NOMBRE_USUARIO },
        PersonaCliente: {
          select: {
            CondicionIva: { select: { Descripcion: true } },
            Persona: {
              select: {
                Nombre: true,
                Apellido: true,
                Dni: true,
                Direccion: true,
                Telefono: true,
                Localidad: { select: { Descripcion: true } },
              },
            },
          },
        },
      },
    }),
  ]);
  const ids = [...new Set(altas.flatMap((a) => a.AltaDesdeCalleUsuarioId ?? []))];
  const usuarios = ids.length
    ? await prisma.usuario.findMany({
        where: { TenantId: tenantId, Id: { in: ids } },
        select: SELECT_NOMBRE_USUARIO,
      })
    : [];
  const nombres = new Map(usuarios.map((u) => [u.Id, nombreDeUsuario(u)]));
  return {
    total,
    filas: altas.map((a) => {
      const { Persona: p, CondicionIva } = a.PersonaCliente;
      return {
        id: Number(a.PersonaClienteId),
        nombre: nombreCliente(p),
        documento: p.Dni,
        direccion: p.Direccion,
        localidad: p.Localidad.Descripcion,
        telefono: p.Telefono,
        condicionIva: CondicionIva.Descripcion,
        fecha: a.FechaAltaDesdeCalle,
        cargadoPor: (a.AltaDesdeCalleUsuarioId && nombres.get(a.AltaDesdeCalleUsuarioId)) || null,
        preventista: a.Preventista ? nombreDeUsuario(a.Preventista) : null,
      };
    }),
  };
}

export type AltaDeLaCalle = Awaited<ReturnType<typeof listarAltas>>["filas"][number];

/** La marca revisada: deja de estar limitada al contado. Repetirlo no hace nada. */
export async function marcarRevisada(tenantId: bigint, clienteId: number) {
  const { count } = await prisma.carteraCliente.updateMany({
    where: { TenantId: tenantId, PersonaClienteId: BigInt(clienteId) },
    data: { AltaRevisada: true },
  });
  if (count === 0) throw createError.notFound("Cliente no encontrado");
  return { clienteId, revisada: true };
}
