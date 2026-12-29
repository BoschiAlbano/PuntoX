import { NextRequest, NextResponse } from "next/server";
import {
  baseRenovacion,
  estadoSuscripcion,
  ultimoDiaDeGracia,
} from "@/lib/suscripcion/vencimiento";
import prisma from "@/DB/prisma";
import { getSupabaseServiceClient } from "@/lib/supabase/serviceClient";
import { handleError } from "@/lib/errors/handler";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import {
  mensajePlanIncompatible,
  tipoComercioPlanSchema,
} from "@/lib/validations/planSaas.schema";

/**
 * GET /api/admin/tenants
 * Obtiene todos los tenants con información resumida
 * Filtros: q, status, plan, `tipo=TIENDA|PROVEEDOR` y `verificacion=pendientes`
 * (van en el where, antes de paginar: el total cuenta bien). Un valor inválido
 * responde 400. Cada fila marca `verificado` y `estadoVerificacion`.
 * Requiere SuperAdmin
 */
export async function GET(req: NextRequest) {
  try {
    const { isSuperAdmin } = await getAuthContext({
      req,
    });

    if (!isSuperAdmin) {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const searchParams = req.nextUrl.searchParams;
    const search = searchParams.get("q") || searchParams.get("search") || "";
    const status = searchParams.get("status") || "todos";
    const plan = searchParams.get("plan") || "todos";
    const tipoParam = searchParams.get("tipo");
    const tipo = tipoParam ? tipoComercioPlanSchema.safeParse(tipoParam) : null;
    if (tipo && !tipo.success) {
      return NextResponse.json({ error: "Tipo de comercio inválido" }, { status: 400 });
    }
    const verificacionParam = searchParams.get("verificacion");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
    const limit = Math.min(
      100,
      Math.max(1, parseInt(searchParams.get("limit") || "10")),
    );
    const skip = (page - 1) * limit;

    // Construir where clause
    const where: any = {};

    if (search) {
      where.OR = [
        { Nombre: { contains: search, mode: "insensitive" } },
        {
          Configuraciones: {
            some: {
              OR: [
                { Email: { contains: search, mode: "insensitive" } },
                { RazonSocial: { contains: search, mode: "insensitive" } },
              ],
              EstaEliminado: false,
            },
          },
        },
      ];
    }

    if (status !== "todos") {
      where.EstaActivo = status === "activo";
    }

    if (tipo?.success) {
      where.Tipo = tipo.data;
    }

    // "Pendientes de verificación": va en el where, antes de paginar (SPEC-PROV-011)
    if (verificacionParam) {
      if (verificacionParam !== "pendientes") {
        return NextResponse.json({ error: "Filtro de verificación inválido" }, { status: 400 });
      }
      where.PerfilProveedor = { is: { EstadoVerificacion: "PENDIENTE" } };
    }

    // Total count for pagination (ignoring skip/take)
    const totalTenants = await prisma.tenant.count({ where });

    // Obtener todos los tenants con su configuración más reciente
    const tenants = await prisma.tenant.findMany({
      where,
      skip,
      take: limit,
      select: {
        Id: true,
        Nombre: true,
        Dominio: true,
        EstaActivo: true,
        OnboardingCompleto: true,
        Tipo: true,
        PlanId: true,
        FechaVencimiento: true,
        Plan: {
          select: {
            Nombre: true,
          },
        },
        Configuraciones: {
          where: {
            EstaEliminado: false,
          },
          orderBy: {
            Id: "desc",
          },
          take: 1,
          select: {
            Email: true,
            RazonSocial: true,
          },
        },
        PerfilProveedor: { select: { EstadoVerificacion: true } },
        Usuarios: {
          where: {
            EstaEliminado: false,
          },
          select: {
            Id: true,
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
        _count: {
          select: {
            Usuarios: {
              where: {
                EstaEliminado: false,
              },
            },
          },
        },
      },
      orderBy: {
        Id: "desc",
      },
    });

    // Obtener perfiles de administrador para cada tenant
    const tenantIds = tenants.map((t) => t.Id);
    const perfilesAdmin = await prisma.perfiles.findMany({
      where: {
        TenantId: { in: tenantIds },
        Tipo: "ADMINISTRADOR" as any,
        EstaEliminado: false,
      },
      include: {
        PerfilUsuario: {
          where: {
            Usuario: {
              EstaEliminado: false,
            },
          },
        },
      },
    });

    // Crear mapa de tenantId -> cantidad de admins
    const adminsMap = new Map<bigint, number>();
    perfilesAdmin.forEach((perfil) => {
      const count = perfil.PerfilUsuario.length;
      adminsMap.set(
        perfil.TenantId,
        (adminsMap.get(perfil.TenantId) || 0) + count,
      );
    });

    // Formatear respuesta
    const formattedTenants = tenants.map((tenant) => {
      const adminsCount = adminsMap.get(tenant.Id) || 0;
      const status = tenant.EstaActivo
        ? "activo"
        : tenant.OnboardingCompleto
          ? "cancelado"
          : "pendiente";
      const configuracion = tenant.Configuraciones[0];
      // activa / por_vencer / en_gracia / vencida (bloqueada) / desactivada
      const suscripcion = estadoSuscripcion(tenant);

      return {
        id: Number(tenant.Id),
        name: tenant.Nombre,
        email: configuracion?.Email || "",
        razonSocial: configuracion?.RazonSocial || "",
        dominio: tenant.Dominio || "",
        tipo: tenant.Tipo,
        /** SIN_SOLICITAR | PENDIENTE | VERIFICADO | RECHAZADO; null si no es proveedor. */
        estadoVerificacion: tenant.PerfilProveedor?.EstadoVerificacion ?? null,
        verificado: tenant.PerfilProveedor?.EstadoVerificacion === "VERIFICADO",
        status: status as "activo" | "pendiente" | "cancelado",
        plan: tenant.Plan?.Nombre || "Base",
        fechaVencimiento: tenant.FechaVencimiento?.toISOString() || null,
        suscripcion,
        ultimoDiaDeGracia: tenant.FechaVencimiento
          ? ultimoDiaDeGracia(tenant.FechaVencimiento).toISOString()
          : null,
        stores: 1, // Por ahora siempre 1, se puede calcular después
        admins: adminsCount,
        totalUsers: tenant._count.Usuarios,
        onboardingCompleto: tenant.OnboardingCompleto,
        lastLogin: null, // Se puede agregar después
      };
    });

    // Filtrar por plan si es necesario
    let filteredTenants = formattedTenants;
    if (plan !== "todos") {
      filteredTenants = formattedTenants.filter((t) => t.plan === plan);
    }

    // Calcular totales
    const totals = {
      active: formattedTenants.filter((t) => t.status === "activo").length,
      pending: formattedTenants.filter((t) => !t.onboardingCompleto).length,
      canceled: formattedTenants.filter((t) => t.status === "cancelado").length,
      total: formattedTenants.length,
    };

    return NextResponse.json({
      data: filteredTenants,
      tenants: filteredTenants,
      pagination: {
        total: totalTenants,
        page,
        limit,
        totalPages: Math.ceil(totalTenants / limit),
      },
      totals,
    });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * PATCH /api/admin/tenants
 * Actualiza el estado de un tenant (activar/desactivar, renovar, cambiar plan).
 * El tipo de comercio no se cambia nunca: el body solo aporta tenantId, action
 * y planId (R1). El cambio de plan rechaza un plan de otro tipo (R4).
 * Requiere SuperAdmin
 */
export async function PATCH(req: NextRequest) {
  try {
    const { isSuperAdmin } = await getAuthContext({
      req,
    });
    if (!isSuperAdmin) {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const body = await req.json();
    const { tenantId, action, planId } = body;

    if (!tenantId || !action) {
      return NextResponse.json(
        { error: "tenantId y action son requeridos" },
        { status: 400 },
      );
    }

    const updateData: any = {};

    const currentTenant = await prisma.tenant.findUnique({
      where: { Id: BigInt(tenantId) },
      select: {
        FechaVencimiento: true,
        PlanId: true,
        Tipo: true,
        Plan: {
          select: {
            Nombre: true,
          },
        },
      },
    });

    if (!currentTenant) {
      return NextResponse.json(
        { error: "Tenant no encontrado" },
        { status: 404 },
      );
    }

    switch (action) {
      case "activate":
        updateData.EstaActivo = true;
        break;
      case "deactivate":
        updateData.EstaActivo = false;
        break;
      case "completeOnboarding":
        updateData.OnboardingCompleto = true;
        break;
      case "renovar":
        // Al día o en gracia: +30 desde el vencimiento (pagar tarde no
        // regala días). Ya bloqueado: +30 desde hoy.
        const baseDate = baseRenovacion(currentTenant.FechaVencimiento);
        baseDate.setDate(baseDate.getDate() + 30);
        updateData.FechaVencimiento = baseDate;
        updateData.EstaActivo = true;
        break;
      case "changePlan": {
        if (!planId) {
          return NextResponse.json(
            { error: "planId es requerido para cambiar el plan" },
            { status: 400 },
          );
        }

        const planIdNumber = Number(planId);
        if (!Number.isInteger(planIdNumber) || planIdNumber <= 0) {
          return NextResponse.json(
            { error: "planId inválido" },
            { status: 400 },
          );
        }

        const selectedPlan = await prisma.planSaaS.findUnique({
          where: { Id: BigInt(planIdNumber) },
          select: { Id: true, Nombre: true, TipoComercio: true },
        });

        if (!selectedPlan) {
          return NextResponse.json(
            { error: "Plan no encontrado" },
            { status: 404 },
          );
        }

        // R4: el plan tiene que ser del tipo del comercio o no tener tipo
        const planIncompatible = mensajePlanIncompatible(
          currentTenant.Tipo,
          selectedPlan.TipoComercio,
        );
        if (planIncompatible) {
          return NextResponse.json({ error: planIncompatible }, { status: 400 });
        }

        updateData.PlanId = BigInt(planIdNumber);
        if (selectedPlan.Nombre !== "Plan Ilimitado") {
          const nextDate = new Date();
          nextDate.setDate(nextDate.getDate() + 30);
          updateData.FechaVencimiento = nextDate;
        } else {
          updateData.FechaVencimiento = null;
        }
        updateData.EstaActivo = true;
        break;
      }
      default:
        return NextResponse.json(
          { error: "Acción no válida" },
          { status: 400 },
        );
    }

    const tenant = await prisma.tenant.update({
      where: { Id: BigInt(tenantId) },
      data: updateData,
      select: {
        Id: true,
        Nombre: true,
        EstaActivo: true,
        OnboardingCompleto: true,
      },
    });

    return NextResponse.json({
      success: true,
      tenant: {
        id: Number(tenant.Id),
        name: tenant.Nombre,
        status: tenant.EstaActivo ? "activo" : "cancelado",
        onboardingCompleto: tenant.OnboardingCompleto,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * DELETE /api/admin/tenants
 * Elimina físicamente un tenant y todos sus datos relacionados
 * Requiere SuperAdmin
 */
export async function DELETE(req: NextRequest) {
  try {
    const { isSuperAdmin } = await getAuthContext({
      req,
    });
    if (!isSuperAdmin) {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const tenantIdParam = searchParams.get("id");

    if (!tenantIdParam) {
      return NextResponse.json(
        { error: "ID de tenant requerido" },
        { status: 400 },
      );
    }

    const tenantIdNumber = Number(tenantIdParam);
    if (!Number.isInteger(tenantIdNumber)) {
      return NextResponse.json(
        { error: "ID de tenant inválido" },
        { status: 400 },
      );
    }

    const tenantId = BigInt(tenantIdNumber);

    // Verificar que el tenant existe
    const tenantExistente = await prisma.tenant.findUnique({
      where: { Id: tenantId },
      select: { Id: true, Nombre: true },
    });

    if (!tenantExistente) {
      return NextResponse.json(
        { error: "Tenant no encontrado" },
        { status: 404 },
      );
    }

    // Primero obtener los AuthUserId de los usuarios antes de eliminarlos
    const usuarios = await prisma.usuario.findMany({
      where: { TenantId: tenantId },
      select: { AuthUserId: true },
    });
    const authUserIds = usuarios.map((u) => u.AuthUserId);

    // Eliminar físicamente todo en una transacción
    await prisma.$transaction(async (tx) => {
      // 1. Obtener IDs de comprobantes y formas de pago para eliminar relaciones
      const comprobantes = await tx.comprobante.findMany({
        where: { TenantId: tenantId },
        select: { Id: true },
      });
      const comprobanteIds = comprobantes.map((c) => c.Id);

      const formasPago = await tx.formaPago.findMany({
        where: { TenantId: tenantId },
        select: { Id: true },
      });
      const formaPagoIds = formasPago.map((fp) => fp.Id);

      const movimientos = await tx.movimiento.findMany({
        where: { TenantId: tenantId },
        select: { Id: true },
      });
      const movimientoIds = movimientos.map((m) => m.Id);

      // 2. Eliminar detalles y relaciones de comprobantes
      await tx.detalleComprobante.deleteMany({
        where: { TenantId: tenantId },
      });

      // 3. Eliminar relaciones de formas de pago
      if (formaPagoIds.length > 0) {
        await tx.formaPago_Tarjeta.deleteMany({
          where: { Id: { in: formaPagoIds } },
        });

        await tx.formaPago_CtaCte.deleteMany({
          where: { Id: { in: formaPagoIds } },
        });

        await tx.formaPago_Cheque.deleteMany({
          where: { Id: { in: formaPagoIds } },
        });
      }

      await tx.formaPago.deleteMany({
        where: { TenantId: tenantId },
      });

      // 4. Eliminar comprobantes relacionados
      if (comprobanteIds.length > 0) {
        await tx.comprobante_NotaCredito.deleteMany({
          where: { Id: { in: comprobanteIds } },
        });

        await tx.comprobante_Remito.deleteMany({
          where: { Id: { in: comprobanteIds } },
        });

        await tx.comprobante_Presupuesto.deleteMany({
          where: { Id: { in: comprobanteIds } },
        });

        await tx.comprobante_Factura.deleteMany({
          where: { Id: { in: comprobanteIds } },
        });

        await tx.comprobante_CuentaCorriente.deleteMany({
          where: { Id: { in: comprobanteIds } },
        });

        await tx.comprobante_CtaCteProveedor.deleteMany({
          where: { Id: { in: comprobanteIds } },
        });

        await tx.comprobante_Compra.deleteMany({
          where: { Id: { in: comprobanteIds } },
        });
      }

      // 5. Eliminar movimientos relacionados
      if (movimientoIds.length > 0) {
        await tx.movimiento_CuentaCorrienteProveedor.deleteMany({
          where: { Id: { in: movimientoIds } },
        });

        await tx.movimiento_CuentaCorriente.deleteMany({
          where: { Id: { in: movimientoIds } },
        });
      }

      await tx.movimiento.deleteMany({
        where: { TenantId: tenantId },
      });

      // 6. Eliminar comprobantes
      await tx.comprobante.deleteMany({
        where: { TenantId: tenantId },
      });

      // 7. Eliminar detalles de caja
      await tx.detalleCaja.deleteMany({
        where: { TenantId: tenantId },
      });

      // 8. Eliminar gastos
      await tx.gasto.deleteMany({
        where: { TenantId: tenantId },
      });

      // 9. Eliminar cajas
      await tx.caja.deleteMany({
        where: { TenantId: tenantId },
      });

      // 10. Eliminar depósitos de cheques
      await tx.depositoCheques.deleteMany({
        where: { TenantId: tenantId },
      });

      // 11. Eliminar cheques
      await tx.cheque.deleteMany({
        where: { TenantId: tenantId },
      });

      // 12. Eliminar cuentas bancarias
      await tx.cuentaBancarias.deleteMany({
        where: { TenantId: tenantId },
      });

      // 13. Eliminar bancos
      await tx.banco.deleteMany({
        where: { TenantId: tenantId },
      });

      // 14. Eliminar bajas de artículos
      await tx.bajaArticulo.deleteMany({
        where: { TenantId: tenantId },
      });

      // 15. Eliminar artículos
      await tx.articulo.deleteMany({
        where: { TenantId: tenantId },
      });

      // 16. Eliminar precios por lista
      await tx.precioLista.deleteMany({
        where: { TenantId: tenantId },
      });

      // 17. Eliminar relaciones usuario-perfil
      await tx.perfilUsuario.deleteMany({
        where: { TenantId: tenantId },
      });

      // 18. Eliminar relaciones perfil-permiso
      await tx.perfilPermiso.deleteMany({
        where: { TenantId: tenantId },
      });

      // 19. Eliminar relaciones formulario-perfil
      await tx.formularioPerfil.deleteMany({
        where: { TenantId: tenantId },
      });

      // 20. Eliminar auditoría de empleados (DEBE ir antes de eliminar usuarios)
      await tx.auditoriaEmpleado.deleteMany({
        where: { TenantId: tenantId },
      });

      // Las visitas del preventista no dejan borrar a su usuario (SPEC-CALLE-002)
      await tx.visita.deleteMany({
        where: { TenantId: tenantId },
      });

      // 21. Eliminar usuarios de la base de datos
      await tx.usuario.deleteMany({
        where: { TenantId: tenantId },
      });

      // 22. Obtener IDs de personas para eliminar relaciones
      const personas = await tx.persona.findMany({
        where: { TenantId: tenantId },
        select: { Id: true },
      });
      const personaIds = personas.map((p) => p.Id);

      // 23. Eliminar personas (clientes y empleados)
      if (personaIds.length > 0) {
        await tx.persona_Cliente.deleteMany({
          where: { Id: { in: personaIds } },
        });

        await tx.persona_Empleado.deleteMany({
          where: { Id: { in: personaIds } },
        });
      }

      await tx.persona.deleteMany({
        where: { TenantId: tenantId },
      });

      // 24. Eliminar perfiles (PerfilPermiso se elimina en cascada)
      await tx.perfiles.deleteMany({
        where: { TenantId: tenantId },
      });

      // Nota: Permiso es catálogo global — no se elimina al borrar un tenant

      // 26. Eliminar formularios
      await tx.formularios.deleteMany({
        where: { TenantId: tenantId },
      });

      // 27. Eliminar conceptos de gastos
      await tx.conceptoGastos.deleteMany({
        where: { TenantId: tenantId },
      });

      // 28. Eliminar configuraciones
      await tx.configuracion.deleteMany({
        where: { TenantId: tenantId },
      });

      // 29. Eliminar contadores
      await tx.contador.deleteMany({
        where: { TenantId: tenantId },
      });

      // 30. Eliminar marcas
      await tx.marca.deleteMany({
        where: { TenantId: tenantId },
      });

      // 31. Eliminar motivos de baja
      await tx.motivoBajas.deleteMany({
        where: { TenantId: tenantId },
      });

      // 32. Eliminar proveedores
      await tx.proveedor.deleteMany({
        where: { TenantId: tenantId },
      });

      // 33. Eliminar rubros (PuestoTrabajo fue eliminado)
      await tx.rubro.deleteMany({
        where: { TenantId: tenantId },
      });

      // 35. Eliminar tarjetas
      await tx.tarjeta.deleteMany({
        where: { TenantId: tenantId },
      });

      // 35b. Eliminar plataformas de pago (los pagos que las usan ya se borraron)
      await tx.plataformaPago.deleteMany({
        where: { TenantId: tenantId },
      });

      // 36. Eliminar unidades de medida
      await tx.unidadMedida.deleteMany({
        where: { TenantId: tenantId },
      });

      // 38. Finalmente, eliminar el tenant
      await tx.tenant.delete({
        where: { Id: tenantId },
      });
    });

    // Eliminar usuarios de Supabase Auth (después de la transacción de Prisma)
    if (authUserIds.length > 0) {
      const deletePromises = authUserIds.map((authUserId) =>
        getSupabaseServiceClient().auth.admin.deleteUser(authUserId),
      );

      // Ejecutar todas las eliminaciones en paralelo y capturar errores
      const deleteResults = await Promise.allSettled(deletePromises);

      // Verificar si hubo errores (pero no fallar si algunos usuarios ya no existen)
      const errors = deleteResults.filter(
        (result) => result.status === "rejected",
      );

      if (errors.length > 0) {
        console.warn(
          `Advertencia: No se pudieron eliminar ${errors.length} de ${authUserIds.length} usuarios de Supabase Auth.`,
          errors.map((e) => e.reason),
        );
      }
    }

    return NextResponse.json({
      success: true,
      message: `Tenant "${tenantExistente.Nombre}" y todos sus datos han sido eliminados permanentemente`,
      tenantId: tenantIdNumber,
    });
  } catch (error) {
    return handleError(error);
  }
}
