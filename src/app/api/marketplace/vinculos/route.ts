/**
 * /api/marketplace/vinculos — vínculos de la tienda con sus proveedores
 * (SPEC-PROV-003, D2, D6, D7, D11, R1, R2, R7, R8).
 *
 * - GET: mis vínculos, paginados (`?estado=&page=&limit=`).
 * - POST: solicitar ser cliente de un proveedor.
 * - PATCH: cancelar o cambiar la sucursal de entrega.
 *
 * Solo para tiendas. El comercio sale siempre de la sesión (R1): todo vínculo
 * se busca por `TiendaTenantId`, y uno de otra tienda responde 404. La tienda
 * solo escribe en su propio `Proveedor` local y en `VinculoComercial` (R2); al
 * proveedor solo le llega una notificación (D11).
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { seguimientosDe } from "@/lib/marketplace/seguimiento";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import { assertSucursalActivaDelTenant } from "@/lib/tenant/pertenencia";
import {
  listarVinculosQuerySchema,
  modificarVinculoSchema,
  solicitarVinculoSchema,
} from "@/lib/validations/marketplace.schema";
import { assertTiendaConCuit, nombreDeComercio } from "@/lib/vinculos/cuitTienda";
import { transicion } from "@/lib/vinculos/estados";
import { perfilPublicoProveedor } from "@/lib/vinculos/perfiles";
import { resolverProveedorLocal } from "@/lib/vinculos/proveedorLocal";

/** Pantalla del proveedor a la que lleva cada aviso. */
const URL_VINCULOS_PROVEEDOR = "/portal-proveedor/vinculos";

/** `true` si el error es una violación de un único de Prisma (P2002). */
function esViolacionUnica(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const { estado } = listarVinculosQuerySchema.parse({
      estado: req.nextUrl.searchParams.get("estado") || undefined,
    });
    const paginacion = parsePaginationParams(req);
    const TiendaTenantId = BigInt(tenantId);
    const where = { TiendaTenantId, ...(estado ? { Estado: estado } : {}) };

    const [total, filas] = await Promise.all([
      prisma.vinculoComercial.count({ where }),
      prisma.vinculoComercial.findMany({
        where,
        orderBy: [{ FechaEstado: "desc" }, { Id: "desc" }],
        skip: paginacion.skip,
        take: paginacion.limit,
        select: {
          Id: true,
          ProveedorTenantId: true,
          Estado: true,
          Origen: true,
          MotivoEstado: true,
          MensajeSolicitud: true,
          FechaSolicitud: true,
          FechaEstado: true,
          SucursalEntrega: { select: { Id: true, Nombre: true } },
        },
      }),
    ]);

    // El proveedor local de la tienda (sus propios datos) y el perfil público del otro lado
    const proveedorTenantIds = filas.map((f) => f.ProveedorTenantId);
    const [locales, verificados, perfiles, seguimientos] = await Promise.all([
      proveedorTenantIds.length === 0
        ? []
        : prisma.proveedor.findMany({
            where: {
              TenantId: TiendaTenantId,
              ProveedorTenantId: { in: proveedorTenantIds },
              EstaEliminado: false,
            },
            select: { Id: true, RazonSocial: true, ProveedorTenantId: true },
          }),
      proveedorTenantIds.length === 0
        ? []
        : prisma.perfilProveedor.findMany({
            where: { TenantId: { in: proveedorTenantIds }, EstadoVerificacion: "VERIFICADO" },
            select: { TenantId: true },
          }),
      Promise.all(
        filas.map((f) => perfilPublicoProveedor(prisma, f.ProveedorTenantId)),
      ),
      seguimientosDe(prisma, TiendaTenantId, proveedorTenantIds),
    ]);
    const localDe = new Map(
      locales.map((p) => [String(p.ProveedorTenantId), p] as const),
    );

    const esVerificado = new Set(verificados.map((p) => String(p.TenantId)));

    const data = filas.map((f, i) => {
      const local = localDe.get(String(f.ProveedorTenantId));
      return {
        id: Number(f.Id),
        estado: f.Estado,
        origen: f.Origen,
        motivoEstado: f.MotivoEstado,
        mensajeSolicitud: f.MensajeSolicitud,
        fechaSolicitud: f.FechaSolicitud,
        fechaEstado: f.FechaEstado,
        proveedor: perfiles[i],
        verificado: esVerificado.has(String(f.ProveedorTenantId)),
        seguimiento: seguimientos.get(Number(f.ProveedorTenantId)) ?? null,
        sucursalEntrega: {
          id: Number(f.SucursalEntrega.Id),
          nombre: f.SucursalEntrega.Nombre,
        },
        proveedorLocal: local
          ? { id: Number(local.Id), razonSocial: local.RazonSocial }
          : null,
      };
    });

    return NextResponse.json(createPaginationResponse(data, total, paginacion));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const body = await req.json().catch(() => null);
    const datos = solicitarVinculoSchema.parse(body);

    // D14: sin CUIT válido no se puede solicitar
    await assertTiendaConCuit(prisma, tenantId);

    if (datos.proveedorTenantId === tenantId) {
      throw createError.validation("No podés vincularte con tu propio comercio");
    }
    // Solo un comercio PROVEEDOR activo tiene perfil público (R4)
    const perfil = await perfilPublicoProveedor(prisma, datos.proveedorTenantId);
    if (!perfil) throw createError.notFound("Proveedor no encontrado");

    // R8: la sucursal de entrega es de esta tienda
    await assertSucursalActivaDelTenant(tenantId, datos.sucursalEntregaId);

    const nombreTienda = await nombreDeComercio(prisma, tenantId);
    const TiendaTenantId = BigInt(tenantId);
    const ProveedorTenantId = BigInt(datos.proveedorTenantId);
    const ahora = new Date();

    let vinculoId: bigint;
    try {
      vinculoId = await prisma.$transaction(async (tx) => {
        const existente = await tx.vinculoComercial.findUnique({
          where: {
            ProveedorTenantId_TiendaTenantId: { ProveedorTenantId, TiendaTenantId },
          },
          select: { Id: true, Estado: true },
        });
        // Solo se solicita sin vínculo o desde RECHAZADO / CANCELADO (D2, R7)
        const estado = transicion(existente?.Estado ?? null, "SOLICITAR", "TIENDA");

        const comunes = {
          Estado: estado,
          Origen: "SOLICITUD" as const,
          PersonaClienteId: null,
          SucursalEntregaId: BigInt(datos.sucursalEntregaId),
          MensajeSolicitud: datos.mensaje ?? null,
          MotivoEstado: null,
          FechaSolicitud: ahora,
          FechaEstado: ahora,
          UsuarioEstadoId: BigInt(usuarioId),
        };

        let id: bigint;
        if (!existente) {
          const creado = await tx.vinculoComercial.create({
            data: { ProveedorTenantId, TiendaTenantId, ...comunes },
            select: { Id: true },
          });
          id = creado.Id;
        } else {
          // Condicional por estado: dos solicitudes simultáneas no se pisan (PD1)
          const { count } = await tx.vinculoComercial.updateMany({
            where: { Id: existente.Id, TiendaTenantId, Estado: existente.Estado },
            data: comunes,
          });
          if (count !== 1) {
            throw createError.conflict(
              "El vínculo cambió mientras lo solicitabas: recargá y probá de nuevo",
            );
          }
          id = existente.Id;
        }

        // D7: el proveedor local queda asociado, en la casa de la tienda (R2)
        await resolverProveedorLocal(tx, {
          tiendaTenantId: TiendaTenantId,
          proveedorTenantId: ProveedorTenantId,
          eleccion: datos.proveedorLocal,
        });
        return id;
      });
    } catch (error) {
      if (esViolacionUnica(error)) {
        throw createError.conflict("Ya hay un vínculo o una solicitud con este proveedor");
      }
      throw error;
    }

    // D11: aviso al proveedor (nunca frena la operación)
    await notificarAdministradores(ProveedorTenantId, {
      tipo: "INFO",
      titulo: "Solicitud nueva",
      mensaje: `${nombreTienda} quiere ser tu cliente`,
      accionUrl: URL_VINCULOS_PROVEEDOR,
      entidadTipo: "VinculoComercial",
      entidadId: String(vinculoId),
    });

    return NextResponse.json(
      { vinculo: { id: Number(vinculoId), estado: "PENDIENTE" } },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const body = await req.json().catch(() => null);
    const datos = modificarVinculoSchema.parse(body);
    const TiendaTenantId = BigInt(tenantId);

    // R1: solo vínculos de esta tienda; uno ajeno es igual que uno inexistente
    const vinculo = await prisma.vinculoComercial.findFirst({
      where: { Id: BigInt(datos.id), TiendaTenantId },
      select: { Id: true, Estado: true, ProveedorTenantId: true },
    });
    if (!vinculo) throw createError.notFound("Vínculo no encontrado");

    const estadoNuevo = transicion(vinculo.Estado, datos.accion, "TIENDA");

    if (datos.accion === "CAMBIAR_SUCURSAL") {
      // R8: la nueva sucursal también es de esta tienda
      await assertSucursalActivaDelTenant(tenantId, datos.sucursalEntregaId);
      const { count } = await prisma.vinculoComercial.updateMany({
        where: { Id: vinculo.Id, TiendaTenantId, Estado: vinculo.Estado },
        data: { SucursalEntregaId: BigInt(datos.sucursalEntregaId) },
      });
      if (count !== 1) {
        throw createError.conflict(
          "El vínculo cambió mientras lo modificabas: recargá y probá de nuevo",
        );
      }
      return NextResponse.json({
        vinculo: {
          id: Number(vinculo.Id),
          estado: vinculo.Estado,
          sucursalEntregaId: datos.sucursalEntregaId,
        },
      });
    }

    // CANCELAR: el cliente del proveedor y su historial siguen igual (Q3)
    const motivo = datos.motivo ?? null;
    const { count } = await prisma.vinculoComercial.updateMany({
      where: { Id: vinculo.Id, TiendaTenantId, Estado: vinculo.Estado },
      data: {
        Estado: estadoNuevo,
        MotivoEstado: motivo,
        FechaEstado: new Date(),
        UsuarioEstadoId: BigInt(usuarioId),
      },
    });
    if (count !== 1) {
      throw createError.conflict(
        "El vínculo cambió mientras lo modificabas: recargá y probá de nuevo",
      );
    }

    const nombreTienda = await nombreDeComercio(prisma, tenantId);
    await notificarAdministradores(vinculo.ProveedorTenantId, {
      tipo: "INFO",
      titulo: "Vínculo cancelado",
      mensaje: `${nombreTienda} canceló el vínculo`,
      accionUrl: URL_VINCULOS_PROVEEDOR,
      entidadTipo: "VinculoComercial",
      entidadId: String(vinculo.Id),
    });

    return NextResponse.json({
      vinculo: { id: Number(vinculo.Id), estado: estadoNuevo, motivoEstado: motivo },
    });
  } catch (error) {
    return handleError(error);
  }
}
