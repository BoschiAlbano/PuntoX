/**
 * Zona de la tienda que explora (D10, F4): la localidad de la sucursal activa o, si no hay,
 * la del comercio. Un solo lugar para las rutas de explorar proveedores, de la página del
 * proveedor y del catálogo general. La regla pura (`zonaDeLaTienda`) vive en `directorio.ts`.
 */
import type prisma from "@/DB/prisma";
import { zonaDeLaTienda } from "./directorio";

type DbZona = Pick<typeof prisma, "sucursal" | "configuracion">;

export async function leerZonaDeLaTienda(
  db: DbZona,
  { tenantId, sucursalId }: { tenantId: number | bigint; sucursalId: number | bigint },
) {
  const tienda = BigInt(tenantId);
  const [sucursal, comercio] = await Promise.all([
    Number(sucursalId) !== 0
      ? db.sucursal.findFirst({
          where: { Id: BigInt(sucursalId), TenantId: tienda, EstaEliminado: false },
          select: { LocalidadId: true },
        })
      : Promise.resolve(null),
    db.configuracion.findFirst({
      where: { TenantId: tienda, EstaEliminado: false },
      orderBy: { Id: "desc" },
      select: { LocalidadId: true },
    }),
  ]);
  return zonaDeLaTienda({
    sucursalId: Number(sucursalId),
    localidadSucursal: sucursal?.LocalidadId,
    localidadComercio: comercio?.LocalidadId,
  });
}
