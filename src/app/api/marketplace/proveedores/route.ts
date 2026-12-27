/**
 * GET /api/marketplace/proveedores — directorio de proveedores para explorar
 * (SPEC-PROV-011: R1, R6, D9, D10, F2, F4, A4).
 *
 * `?q=&categoriaId=&soloMiZona=&page=&limit=`. Solo para tiendas (un proveedor recibe 403).
 * El comercio, y la sucursal activa, salen de la sesión. Muestra solo a los proveedores que cumplen
 * R1 (`whereProveedoresDelDirectorio`, filtrado en SQL ANTES de paginar; sin caché, R5), sin los que
 * bloquearon a la tienda (F2). Orden: primero los que reparten en la zona de la tienda, después por
 * nombre (D9). Sin localidad de la tienda el filtro por zona no se aplica y se avisa (F4).
 *
 * Lo que se muestra de cada comercio se arma campo a campo (DTO cerrado, TIENDA-1): sin depósito de
 * pedidos, zonas, listas ni datos fiscales.
 */
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "../../../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import {
  condicionesDelProveedor,
  ordenarProveedores,
  whereProveedoresDelDirectorio,
} from "@/lib/marketplace/directorio";
import { seguimientosDe, type Seguimiento } from "@/lib/marketplace/seguimiento";
import { leerZonaDeLaTienda } from "@/lib/marketplace/zonaTienda";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { listarProveedoresDirectorioQuerySchema } from "@/lib/validations/directorio.schema";

const AVISO_SIN_LOCALIDAD =
  "Cargá la localidad de tu comercio o de tu sucursal para filtrar por tu zona.";

const texto = (v: string | null | undefined) => v?.trim() || null;

export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const { q, categoriaId, soloMiZona, page, limit } = listarProveedoresDirectorioQuerySchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );
    await assertDentroDelLimite(
      LIMITES_API.exploracionMarketplace,
      String(usuarioId),
      "Demasiadas consultas al Marketplace",
    );

    const tienda = BigInt(tenantId);

    // D10 y F4: localidad de la sucursal activa o, si no hay, la del comercio
    const zonaTienda = await leerZonaDeLaTienda(prisma, { tenantId, sucursalId });

    // Proveedores que cubren esa localidad (los que no tienen zonas nunca "reparten en tu zona")
    const enMiZona = new Set<string>();
    if (zonaTienda) {
      const cubren = await prisma.zonaRepartoLocalidad.findMany({
        where: { LocalidadId: BigInt(zonaTienda.localidadId), Zona: { is: { EstaEliminado: false } } },
        select: { TenantId: true },
      });
      for (const c of cubren) enMiZona.add(String(c.TenantId));
    }

    const filtros: Prisma.TenantWhereInput[] = [whereProveedoresDelDirectorio({ tiendaTenantId: tienda })];
    if (q) {
      filtros.push({
        OR: [
          { Nombre: { contains: q, mode: "insensitive" } },
          {
            Configuraciones: {
              some: {
                EstaEliminado: false,
                OR: [
                  { RazonSocial: { contains: q, mode: "insensitive" } },
                  { NombreFantasia: { contains: q, mode: "insensitive" } },
                ],
              },
            },
          },
        ],
      });
    }
    if (categoriaId) {
      // Al menos un producto PUBLICA vigente (publicación no quitada, artículo no dado de baja) cuyo
      // rubro esté vigente y habilitado en esa categoría. Solo con filtro: el listado general no cambia.
      filtros.push({
        Publicaciones: {
          some: {
            EstaEliminado: false,
            Visibilidad: "PUBLICA",
            Articulo: {
              is: {
                EstaEliminado: false,
                Rubro: {
                  is: {
                    EstaEliminado: false,
                    CategoriaMarketplace: {
                      some: { CategoriaMarketplaceId: BigInt(categoriaId), Categoria: { is: { EstaEliminado: false } } },
                    },
                  },
                },
              },
            },
          },
        },
      });
    }
    const filtraPorZona = soloMiZona === true && zonaTienda !== null;
    if (filtraPorZona) filtros.push({ Id: { in: [...enMiZona].map((id) => BigInt(id)) } });
    const where: Prisma.TenantWhereInput = { AND: filtros };

    // Primero se filtra y se ordena y recién después se pagina. `orderBy Id` fija el orden de base
    // para que los empates de nombre (el sort de `ordenarProveedores` es estable) queden siempre por Id.
    const candidatos = await prisma.tenant.findMany({
      where,
      orderBy: { Id: "asc" },
      select: {
        Id: true,
        Nombre: true,
        Configuraciones: {
          where: { EstaEliminado: false },
          orderBy: { Id: "desc" },
          take: 1,
          select: { RazonSocial: true, NombreFantasia: true },
        },
      },
    });
    const ordenados = ordenarProveedores(
      candidatos.map((t) => {
        const config = t.Configuraciones[0];
        return {
          id: Number(t.Id),
          nombre: texto(config?.NombreFantasia) ?? config?.RazonSocial ?? t.Nombre,
          repartoEnTuZona: enMiZona.has(String(t.Id)),
        };
      }),
    );

    const total = ordenados.length;
    const pagina = ordenados.slice((page - 1) * limit, page * limit);
    const ids = pagina.map((p) => BigInt(p.id));

    const [detalle, zonas, vinculos, seguimientos] =
      ids.length === 0
        ? [[], [], [], new Map<number, Seguimiento>()]
        : await Promise.all([
            prisma.tenant.findMany({
              where: { AND: [where, { Id: { in: ids } }] },
              select: {
                Id: true,
                Configuraciones: {
                  where: { EstaEliminado: false },
                  orderBy: { Id: "desc" },
                  take: 1,
                  select: { Foto: true, Localidad: { select: { Descripcion: true } } },
                },
                PerfilProveedor: {
                  select: {
                    Descripcion: true,
                    MontoMinimoPedido: true,
                    AceptaContraEntrega: true,
                    AceptaAnticipado: true,
                    DiasEntregaFueraZona: true,
                    PreciosPublicos: true,
                    EstadoVerificacion: true,
                  },
                },
              },
            }),
            prisma.zonaReparto.findMany({
              where: { TenantId: { in: ids }, EstaEliminado: false },
              select: { TenantId: true, Id: true, Nombre: true, DiasReparto: true, Localidades: { select: { LocalidadId: true } } },
            }),
            prisma.vinculoComercial.findMany({
              where: { TiendaTenantId: tienda, ProveedorTenantId: { in: ids } },
              select: { ProveedorTenantId: true, Estado: true },
            }),
            seguimientosDe(prisma, tienda, ids),
          ]);

    const detallePorId = new Map(detalle.map((d) => [Number(d.Id), d]));
    const estadoPorId = new Map(vinculos.map((v) => [Number(v.ProveedorTenantId), v.Estado]));

    const data = pagina.flatMap((p) => {
      const d = detallePorId.get(p.id);
      if (!d?.PerfilProveedor) return [];
      const perfil = d.PerfilProveedor;
      const condiciones = condicionesDelProveedor({
        perfil: {
          montoMinimoPedido: perfil.MontoMinimoPedido,
          aceptaContraEntrega: perfil.AceptaContraEntrega,
          aceptaAnticipado: perfil.AceptaAnticipado,
          diasEntregaFueraZona: perfil.DiasEntregaFueraZona,
          preciosPublicos: perfil.PreciosPublicos,
        },
        zonas: zonas
          .filter((z) => Number(z.TenantId) === p.id)
          .map((z) => ({
            id: Number(z.Id),
            nombre: z.Nombre,
            diasReparto: z.DiasReparto,
            localidadIds: z.Localidades.map((l) => Number(l.LocalidadId)),
          })),
        zonaTienda,
      });
      const config = d.Configuraciones[0];
      return [
        {
          id: p.id,
          nombre: p.nombre,
          logo: texto(config?.Foto),
          localidad: config?.Localidad?.Descripcion ?? null,
          descripcion: texto(perfil.Descripcion),
          verificado: perfil.EstadoVerificacion === "VERIFICADO",
          estadoVinculo: estadoPorId.get(p.id) ?? null,
          seguimiento: seguimientos.get(p.id) ?? null,
          montoMinimo: condiciones.montoMinimo,
          diasEntregaFueraZona: condiciones.diasEntregaFueraZona,
          repartoEnTuZona: condiciones.repartoEnTuZona,
          diasReparto: condiciones.diasReparto,
        },
      ];
    });

    return NextResponse.json({
      data,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
      zonaDisponible: zonaTienda !== null,
      aviso: soloMiZona === true && zonaTienda === null ? AVISO_SIN_LOCALIDAD : null,
    });
  } catch (error) {
    return handleError(error);
  }
}
