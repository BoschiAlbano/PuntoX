/**
 * Perfiles predefinidos de la preventa (SPEC-CALLE-001 D3, R2).
 *
 * Se reconocen por `Perfiles.Clave`, no por el nombre: el comercio los puede renombrar y
 * editar como cualquier perfil. Cada uno nace solo con los permisos de su módulo; el
 * Preventista no lleva `productos:get`, que muestra el costo (Q9).
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import {
  getModulePermissions,
  type PermissionModule,
} from "@/lib/constants/permissions";

export type ClavePerfilPreventa = "PREVENTISTA" | "REPARTIDOR";

export const PERFILES_PREVENTA: readonly {
  clave: ClavePerfilPreventa;
  nombre: string;
  modulo: PermissionModule;
}[] = [
  { clave: "PREVENTISTA", nombre: "Preventista", modulo: "calle_preventa" },
  { clave: "REPARTIDOR", nombre: "Repartidor", modulo: "calle_reparto" },
];

type Tx = Pick<Prisma.TransactionClient, "perfiles" | "permiso" | "perfilPermiso">;

/** "Preventista", o "Preventista (PuntoX)" si el comercio ya usa ese nombre (C5). */
export function nombreLibre(nombre: string, usados: readonly string[]): string {
  const ocupados = new Set(usados.map((n) => n.trim().toLowerCase()));
  const candidatos = [nombre, `${nombre} (PuntoX)`];
  for (let n = 2; ; n++) {
    const libre = candidatos.find((c) => !ocupados.has(c.toLowerCase()));
    if (libre) return libre;
    candidatos.push(`${nombre} (PuntoX ${n})`);
  }
}

/**
 * Crea los perfiles que falten; los que ya están no se tocan. Va DENTRO de la transacción que
 * prende el módulo, con la fila de `PerfilProveedor` ya tomada; el índice único
 * `[TenantId, Clave]` es la garantía final.
 */
export async function asegurarPerfilesPreventa(tx: Tx, tenantId: bigint): Promise<void> {
  const existentes = await tx.perfiles.findMany({
    where: { TenantId: tenantId },
    select: { Descripcion: true, Clave: true },
  });
  const nombres = existentes.map((p) => p.Descripcion);

  for (const { clave, nombre, modulo } of PERFILES_PREVENTA) {
    if (existentes.some((p) => p.Clave === clave)) continue;

    const claves = getModulePermissions(modulo) as string[];
    // El catálogo de permisos es de todos los comercios: puede que ya estén
    await tx.permiso.createMany({
      data: claves.map((Clave) => ({ Clave, EstaEliminado: false })),
      skipDuplicates: true,
    });
    const permisos = await tx.permiso.findMany({
      where: { Clave: { in: claves } },
      select: { Id: true },
    });

    const perfil = await tx.perfiles.create({
      data: {
        TenantId: tenantId,
        Descripcion: nombreLibre(nombre, nombres),
        Tipo: "EMPLEADO",
        Clave: clave,
        EstaEliminado: false,
      },
      select: { Id: true, Descripcion: true },
    });
    nombres.push(perfil.Descripcion);
    await tx.perfilPermiso.createMany({
      data: permisos.map((p) => ({ PerfilId: perfil.Id, PermisoId: p.Id, TenantId: tenantId })),
      skipDuplicates: true,
    });
  }
}
