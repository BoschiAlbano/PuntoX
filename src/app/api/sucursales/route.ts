/**
 * =====================================================
 * API DE SUCURSALES
 * =====================================================
 *
 * Endpoints para gestión de sucursales del tenant.
 *
 * GET    /api/sucursales           - Listar sucursales del tenant
 * POST   /api/sucursales           - Crear nueva sucursal
 * DELETE /api/sucursales?Id=        - Baja lógica (no el depósito de pedidos, D16)
 *
 * =====================================================
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PERMISSIONS, GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { avisoNombreDuplicado } from "@/lib/sucursal/nombreDuplicado";
import { assertDentroDeLimite, notificarSiAlcanzoLimite } from "@/lib/planes/features";
import { handleError } from "@/lib/errors/handler";
import { assertSinTransferenciasEnCamino } from "@/lib/stock/transferencias";
import { createError } from "@/lib/errors/types";
import { bloquearClave } from "@/lib/db/lock";
import { MENSAJE_DEPOSITO_NO_SE_DESACTIVA } from "@/lib/proveedor/depositoEnUso";
import {
  camposLocalidad,
  localidadIdSchema,
  SELECT_LOCALIDAD,
  validarLocalidad,
} from "@/lib/sucursal/localidad";
import {
  modalidadCajaSchema,
  obtenerModalidadPredeterminada,
  resolverModalidadEfectiva,
  type ModalidadCaja,
} from "@/lib/caja/configuracionModalidad";
import {
  parsePaginationParams,
  createPaginationResponse,
} from "@/lib/pagination";

// Schema de validación para crear sucursal
const crearSucursalSchema = z.object({
  nombre: z.string().min(1, "El nombre es requerido").max(250),
  direccion: z.string().max(400).optional(),
  telefono: z.string().max(25).optional(),
  esPrincipal: z.boolean().optional().default(false),
  // Override de modalidad de caja: null (o ausente) = hereda la del comercio
  modalidadCaja: modalidadCajaSchema.nullable().optional(),
  // Localidad de entrega (opcional): la usan los proveedores para la fecha de entrega
  localidadId: localidadIdSchema,
});

/** Campos de modalidad que devuelven las respuestas de sucursal. */
function camposModalidad(
  propia: ModalidadCaja | null,
  predeterminada: ModalidadCaja,
) {
  const m = resolverModalidadEfectiva(propia, predeterminada);
  return {
    modalidadCajaPropia: m.modalidadCajaPropia,
    modalidadCajaEfectiva: m.modalidadCajaEfectiva,
    modalidadHeredada: m.modalidadHeredada,
  };
}

/**
 * GET /api/sucursales
 * Lista todas las sucursales del tenant
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.SUCURSALES,
    });

    // Obtener parámetros de búsqueda y paginación
    const searchParams = req.nextUrl.searchParams;
    const pagination = parsePaginationParams(req);
    const busqueda = searchParams.get("q")?.trim() || "";
    const soloActivas =
      searchParams.get("soloActivas") !== "false" &&
      searchParams.get("incluirInactivos") !== "true";
    const incluirEliminadas = searchParams.get("incluirEliminadas") === "true";

    // Construir filtro
    const where: any = {
      TenantId: BigInt(tenantId),
    };

    if (!incluirEliminadas) {
      where.EstaEliminado = false;
    }

    if (soloActivas) {
      where.EstaActiva = true;
    }

    if (busqueda) {
      where.OR = [
        { Nombre: { contains: busqueda, mode: "insensitive" } },
        { Direccion: { contains: busqueda, mode: "insensitive" } },
      ];
    }

    const total = await prisma.sucursal.count({ where });
    const predeterminada = await obtenerModalidadPredeterminada(prisma, tenantId);

    // Obtener sucursales
    const sucursales = await prisma.sucursal.findMany({
      where,
      skip: pagination.skip,
      take: pagination.limit,
      orderBy: [{ EsPrincipal: "desc" }, { Nombre: "asc" }],
      select: {
        Id: true,
        Nombre: true,
        Direccion: true,
        Telefono: true,
        EsPrincipal: true,
        EstaActiva: true,
        ModalidadCaja: true,
        LocalidadId: true,
        Localidad: SELECT_LOCALIDAD,
        FechaCreacion: true,
        _count: {
          select: {
            UsuariosSucursales: true,
          },
        },
      },
    });

    const mappedSucursales = sucursales.map((s) => ({
      Id: Number(s.Id),
      nombre: s.Nombre,
      direccion: s.Direccion,
      telefono: s.Telefono,
      esPrincipal: s.EsPrincipal,
      estaActiva: s.EstaActiva,
      ...camposModalidad(s.ModalidadCaja ?? null, predeterminada),
      ...camposLocalidad(s),
      fechaCreacion: s.FechaCreacion,
      cantidadUsuarios: s._count.UsuariosSucursales,
    }));

    const paginatedResponse = createPaginationResponse(
      mappedSucursales,
      total,
      pagination
    );

    return NextResponse.json(paginatedResponse);
  } catch (error) {
    return handleError(error);
  }
}

/**
 * POST /api/sucursales
 * Crea una nueva sucursal
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.SUCURSALES,
    });

    await assertDentroDeLimite(tenantId, "sucursales");

    const body = await req.json();
    const data = crearSucursalSchema.parse(body);

    // El schema ya valida la modalidad (TURNO_UNICO, COMPARTIDA o POR_USUARIO)
    const modalidadNueva = data.modalidadCaja ?? null;

    // La localidad es un catálogo global: tiene que existir y no estar eliminada
    await validarLocalidad(prisma, data.localidadId);

    // Verificar que no exista una sucursal con el mismo nombre
    const duplicado = await avisoNombreDuplicado(BigInt(tenantId), data.nombre);
    if (duplicado) {
      return NextResponse.json({ error: duplicado }, { status: 400 });
    }

    // Si se marca como principal, quitar el flag de las demás
    if (data.esPrincipal) {
      await prisma.sucursal.updateMany({
        where: {
          TenantId: BigInt(tenantId),
          EsPrincipal: true,
        },
        data: {
          EsPrincipal: false,
        },
      });
    }

    // Crear la sucursal y asignar al usuario creador
    const nuevaSucursal = await prisma.sucursal.create({
      data: {
        TenantId: BigInt(tenantId),
        Nombre: data.nombre,
        Direccion: data.direccion,
        Telefono: data.telefono,
        EsPrincipal: data.esPrincipal,
        EstaActiva: true,
        EstaEliminado: false,
        ModalidadCaja: modalidadNueva,
        LocalidadId:
          data.localidadId !== null && data.localidadId !== undefined
            ? BigInt(data.localidadId)
            : null,
        // Crear relación automática con el usuario creador
        UsuariosSucursales: {
          create: {
            TenantId: BigInt(tenantId),
            UsuarioId: BigInt(usuarioId),
            EsDefault: false, // Por defecto no es la principal del usuario, salvo que sea la única
          },
        },
      },
      include: { Localidad: SELECT_LOCALIDAD },
    });

    await notificarSiAlcanzoLimite(tenantId, "sucursales");

    const predeterminada = await obtenerModalidadPredeterminada(prisma, tenantId);

    return NextResponse.json(
      {
        sucursal: {
          Id: Number(nuevaSucursal.Id),
          nombre: nuevaSucursal.Nombre,
          direccion: nuevaSucursal.Direccion,
          telefono: nuevaSucursal.Telefono,
          esPrincipal: nuevaSucursal.EsPrincipal,
          estaActiva: nuevaSucursal.EstaActiva,
          ...camposModalidad(nuevaSucursal.ModalidadCaja ?? null, predeterminada),
          ...camposLocalidad(nuevaSucursal),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}

/**
 * DELETE /api/sucursales?Id=[id]
 * Elimina (soft delete) una sucursal
 */
export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.SUCURSALES,
    });

    const searchParams = req.nextUrl.searchParams;
    const sucursalIdParam = searchParams.get("Id") || searchParams.get("id");

    if (!sucursalIdParam) {
      return NextResponse.json(
        { error: "ID de sucursal requerido" },
        { status: 400 }
      );
    }

    const sucursalId = BigInt(sucursalIdParam);

    // Verificar que la sucursal existe
    const sucursal = await prisma.sucursal.findFirst({
      where: {
        Id: sucursalId,
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
    });

    if (!sucursal) {
      return NextResponse.json(
        { error: "Sucursal no encontrada" },
        { status: 404 }
      );
    }

    // No permitir eliminar la sucursal principal
    if (sucursal.EsPrincipal) {
      return NextResponse.json(
        { error: "No se puede eliminar la sucursal principal" },
        { status: 400 }
      );
    }

    // D16 (SPEC-PROV-005): la sucursal que es el depósito de pedidos del proveedor
    // no se desactiva, haya o no pedidos abiertos: primero se cambia en el perfil.
    const esDepositoDePedidos = await prisma.perfilProveedor.findFirst({
      where: { TenantId: BigInt(tenantId), DepositoPedidosId: sucursalId },
      select: { TenantId: true },
    });
    if (esDepositoDePedidos) {
      throw createError.validation(MENSAJE_DEPOSITO_NO_SE_DESACTIVA);
    }

    // Baja lógica dentro de una transacción: con los locks de configuración y de
    // la sucursal tomados, se controla que no haya una caja abierta (no se cierra
    // ni se borra ninguna). Orden: caja-config → caja de la sucursal.
    await prisma.$transaction(async (tx) => {
      await bloquearClave(tx, `caja-config:${BigInt(tenantId)}`);
      await bloquearClave(tx, `caja:${BigInt(tenantId)}:${sucursalId}`);

      const cajasAbiertas = await tx.caja.count({
        where: {
          TenantId: BigInt(tenantId),
          SucursalId: sucursalId,
          FechaCierre: null,
          UsuarioCierreId: null,
          EstaEliminado: false,
        },
      });
      if (cajasAbiertas > 0) {
        throw createError.conflict(
          "No se puede eliminar una sucursal con la caja abierta. Cerrala y volvé a intentar.",
        );
      }
      await assertSinTransferenciasEnCamino(tx, BigInt(tenantId), sucursalId);

      await tx.sucursal.update({
        where: { Id: sucursalId, TenantId: BigInt(tenantId) },
        data: {
          EstaEliminado: true,
          EstaActiva: false,
        },
      });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return handleError(error);
  }
}
