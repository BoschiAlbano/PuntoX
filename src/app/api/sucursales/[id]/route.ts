/**
 * =====================================================
 * API DE SUCURSAL INDIVIDUAL
 * =====================================================
 *
 * GET    /api/sucursales/[id]      - Obtener sucursal
 * PATCH  /api/sucursales/[id]      - Actualizar sucursal
 * DELETE /api/sucursales/[id]      - Eliminar sucursal
 *
 * =====================================================
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PERMISSIONS, GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { bloquearClave } from "@/lib/db/lock";
import {
  modalidadCajaSchema,
  obtenerModalidadPredeterminada,
  resolverModalidadEfectiva,
  type ModalidadCaja,
} from "@/lib/caja/configuracionModalidad";
import { assertDentroDeLimite } from "@/lib/planes/features";
import { assertSinTransferenciasEnCamino } from "@/lib/stock/transferencias";
import { avisoNombreDuplicado } from "@/lib/sucursal/nombreDuplicado";
import { MENSAJE_DEPOSITO_NO_SE_DESACTIVA } from "@/lib/proveedor/depositoEnUso";
import {
  camposLocalidad,
  localidadIdSchema,
  SELECT_LOCALIDAD,
  validarLocalidad,
} from "@/lib/sucursal/localidad";

// Schema de validación para actualizar sucursal
const actualizarSucursalSchema = z.object({
  nombre: z.string().min(1).max(250).optional(),
  direccion: z.string().max(400).nullable().optional(),
  telefono: z.string().max(25).nullable().optional(),
  esPrincipal: z.boolean().optional(),
  estaActiva: z.boolean().optional(),
  // Override de modalidad de caja: null = hereda la del comercio; ausente = no se toca
  modalidadCaja: modalidadCajaSchema.nullable().optional(),
  // Localidad de entrega: null la quita; ausente = no se toca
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

type RouteParams = { params: Promise<{ id: string }> };

/**
 * GET /api/sucursales/[id]
 * Obtiene una sucursal por ID
 */
export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.SUCURSALES,
    });

    const { id } = await params;
    const sucursalId = BigInt(id);

    const sucursal = await prisma.sucursal.findFirst({
      where: {
        Id: sucursalId,
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      include: {
        Localidad: SELECT_LOCALIDAD,
        UsuariosSucursales: {
          include: {
            Usuario: {
              select: {
                Id: true,
                Nombre: true,
                Persona_Empleado: {
                  select: {
                    Persona: {
                      select: {
                        Nombre: true,
                        Apellido: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        _count: {
          select: {
            Cajas: true,
            Comprobantes: true,
          },
        },
      },
    });

    if (!sucursal) {
      return NextResponse.json(
        { error: "Sucursal no encontrada" },
        { status: 404 },
      );
    }

    const predeterminada = await obtenerModalidadPredeterminada(prisma, tenantId);

    return NextResponse.json({
      sucursal: {
        Id: Number(sucursal.Id),
        nombre: sucursal.Nombre,
        direccion: sucursal.Direccion,
        telefono: sucursal.Telefono,
        esPrincipal: sucursal.EsPrincipal,
        estaActiva: sucursal.EstaActiva,
        ...camposModalidad(sucursal.ModalidadCaja ?? null, predeterminada),
        ...camposLocalidad(sucursal),
        fechaCreacion: sucursal.FechaCreacion,
        usuarios: sucursal.UsuariosSucursales.map((us) => ({
          id: Number(us.Usuario.Id),
          nombre: us.Usuario.Nombre,
          nombreCompleto: us.Usuario.Persona_Empleado?.Persona
            ? `${us.Usuario.Persona_Empleado.Persona.Nombre} ${us.Usuario.Persona_Empleado.Persona.Apellido}`
            : us.Usuario.Nombre,
          esDefault: us.EsDefault,
        })),
        estadisticas: {
          totalCajas: sucursal._count.Cajas,
          totalComprobantes: sucursal._count.Comprobantes,
        },
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * PATCH /api/sucursales/[id]
 * Actualiza una sucursal
 */
/** Si la sucursal es el depósito de pedidos B2B del comercio (SPEC-PROV-005 D16). */
async function esDepositoDePedidos(tenantId: bigint, sucursalId: bigint): Promise<boolean> {
  const perfil = await prisma.perfilProveedor.findFirst({
    where: { TenantId: tenantId, DepositoPedidosId: sucursalId },
    select: { TenantId: true },
  });
  return Boolean(perfil);
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.SUCURSALES,
    });

    const { id } = await params;
    const sucursalId = BigInt(id);

    // Verificar que la sucursal existe y pertenece al tenant
    const sucursalExistente = await prisma.sucursal.findFirst({
      where: {
        Id: sucursalId,
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
    });

    if (!sucursalExistente) {
      return NextResponse.json(
        { error: "Sucursal no encontrada" },
        { status: 404 },
      );
    }

    const body = await req.json();
    const data = actualizarSucursalSchema.parse(body);

    // Si cambia el nombre, verificar que no exista otra con ese nombre
    if (data.nombre && data.nombre !== sucursalExistente.Nombre) {
      const duplicado = await avisoNombreDuplicado(
        BigInt(tenantId),
        data.nombre,
        sucursalId,
      );
      if (duplicado) {
        return NextResponse.json({ error: duplicado }, { status: 400 });
      }
    }

    // El schema ya valida la modalidad (TURNO_UNICO, COMPARTIDA o POR_USUARIO)
    const modalidadNueva = data.modalidadCaja;

    // La localidad es un catálogo global: tiene que existir y no estar eliminada
    await validarLocalidad(prisma, data.localidadId);

    // Desactivar: las mismas protecciones que eliminar
    const desactivando =
      data.estaActiva === false && sucursalExistente.EstaActiva;
    if (
      desactivando &&
      (sucursalExistente.EsPrincipal || data.esPrincipal === true)
    ) {
      return NextResponse.json(
        { error: "No se puede desactivar la sucursal principal" },
        { status: 400 },
      );
    }
    if (desactivando && (await esDepositoDePedidos(BigInt(tenantId), sucursalId))) {
      throw createError.validation(MENSAJE_DEPOSITO_NO_SE_DESACTIVA);
    }

    // Reactivar vuelve a ocupar un lugar del plan
    if (data.estaActiva === true && !sucursalExistente.EstaActiva) {
      await assertDentroDeLimite(tenantId, "sucursales");
    }

    const resultado = await prisma.$transaction(async (tx) => {
      // Cambiar la modalidad o desactivar toca lo que ven las aperturas de caja:
      // locks en el orden del plan (caja-config → caja de la sucursal) y recién
      // después se relee y se controla.
      const tocaCaja =
        modalidadNueva !== undefined || data.estaActiva === false;
      if (tocaCaja) {
        await bloquearClave(tx, `caja-config:${BigInt(tenantId)}`);
        await bloquearClave(tx, `caja:${BigInt(tenantId)}:${sucursalId}`);
      }

      const actual = tocaCaja
        ? await tx.sucursal.findFirst({
            where: {
              Id: sucursalId,
              TenantId: BigInt(tenantId),
              EstaEliminado: false,
            },
          })
        : sucursalExistente;
      if (!actual) throw createError.notFound("Sucursal no encontrada");

      const predeterminada = await obtenerModalidadPredeterminada(tx, tenantId);

      if (tocaCaja) {
        const propiaActual = actual.ModalidadCaja ?? null;
        const cambiaEfectiva =
          modalidadNueva !== undefined &&
          resolverModalidadEfectiva(propiaActual, predeterminada)
            .modalidadCajaEfectiva !==
            resolverModalidadEfectiva(modalidadNueva, predeterminada)
              .modalidadCajaEfectiva;
        const desactivandoAhora =
          data.estaActiva === false && actual.EstaActiva;

        if (cambiaEfectiva || desactivandoAhora) {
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
              cambiaEfectiva
                ? "No se puede cambiar la modalidad de caja de la sucursal mientras tenga la caja abierta. Cerrala y volvé a intentar."
                : "No se puede desactivar una sucursal con la caja abierta. Cerrala y volvé a intentar.",
            );
          }
        }

        if (desactivandoAhora) {
          await assertSinTransferenciasEnCamino(tx, BigInt(tenantId), sucursalId);
        }
      }

      // Si se marca como principal, quitar el flag de las demás
      if (data.esPrincipal === true && !actual.EsPrincipal) {
        await tx.sucursal.updateMany({
          where: {
            TenantId: BigInt(tenantId),
            EsPrincipal: true,
            Id: { not: sucursalId },
          },
          data: {
            EsPrincipal: false,
          },
        });
      }

      // Actualizar sucursal
      const actualizada = await tx.sucursal.update({
        where: { Id: sucursalId, TenantId: BigInt(tenantId) },
        data: {
          ...(data.nombre && { Nombre: data.nombre }),
          ...(data.direccion !== undefined && { Direccion: data.direccion }),
          ...(data.telefono !== undefined && { Telefono: data.telefono }),
          ...(data.esPrincipal !== undefined && {
            EsPrincipal: data.esPrincipal,
          }),
          ...(data.estaActiva !== undefined && { EstaActiva: data.estaActiva }),
          ...(modalidadNueva !== undefined && { ModalidadCaja: modalidadNueva }),
          ...(data.localidadId !== undefined && {
            LocalidadId:
              data.localidadId === null ? null : BigInt(data.localidadId),
          }),
        },
        include: { Localidad: SELECT_LOCALIDAD },
      });
      return { actualizada, predeterminada };
    });

    const { actualizada: sucursalActualizada, predeterminada } = resultado;

    return NextResponse.json({
      sucursal: {
        Id: Number(sucursalActualizada.Id),
        nombre: sucursalActualizada.Nombre,
        direccion: sucursalActualizada.Direccion,
        telefono: sucursalActualizada.Telefono,
        esPrincipal: sucursalActualizada.EsPrincipal,
        estaActiva: sucursalActualizada.EstaActiva,
        ...camposModalidad(
          sucursalActualizada.ModalidadCaja ?? null,
          predeterminada,
        ),
        ...camposLocalidad(sucursalActualizada),
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Datos inválidos" },
        { status: 400 },
      );
    }
    return handleError(error);
  }
}

/**
 * DELETE /api/sucursales/[id]
 * Elimina (soft delete) una sucursal
 */
export async function DELETE(req: NextRequest, { params }: RouteParams) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.SUCURSALES,
    });

    const { id } = await params;
    const sucursalId = BigInt(id);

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
        { status: 404 },
      );
    }

    // No permitir eliminar la sucursal principal
    if (sucursal.EsPrincipal) {
      return NextResponse.json(
        { error: "No se puede eliminar la sucursal principal" },
        { status: 400 },
      );
    }
    // El depósito de pedidos no se desactiva: primero se cambia en el perfil (SPEC-PROV-005 D16)
    if (await esDepositoDePedidos(BigInt(tenantId), sucursalId)) {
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
