import { NextRequest, NextResponse, after } from "next/server";
import { enviarEmailCierreCaja } from "@/lib/caja/emailCierre";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import {
  parsePaginationParams,
  createPaginationResponse,
} from "@/lib/pagination";
import { handleError } from "@/lib/errors/handler";
import { verifyUserBranchAccess } from "@/lib/sucursal/verifyUserBranch";
import { bloquearClave } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import {
  GET_PERMISSIONS,
  SET_PERMISSIONS,
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
} from "@/lib/constants/comprobantes";

/** Límite máximo razonable para montos de caja (evita overflow/DoS) */
const MONTO_CAJA_MAX = 999_999_999_999;

// Schema para abrir caja (exportado para tests de validación)
export const abrirCajaSchema = z.object({
  montoInicial: z
    .number()
    .min(0, "El monto inicial debe ser mayor o igual a 0")
    .max(
      MONTO_CAJA_MAX,
      "El monto inicial no puede exceder el límite permitido",
    ),
});

// Schema para cerrar caja (exportado para tests de validación)
export const cerrarCajaSchema = z.object({
  montoCierre: z
    .number()
    .min(0, "El monto de cierre debe ser mayor o igual a 0")
    .max(
      MONTO_CAJA_MAX,
      "El monto de cierre no puede exceder el límite permitido",
    ),
});

// Función helper para calcular la Ganancia de Ventas de una caja específica
import { calcularGananciaVentasCaja } from "@/lib/caja/ganancias";
// GET: Obtener caja actual o historial
export async function GET(req: NextRequest) {
  try {
    const { tenantId, user } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CAJA,
    });

    const searchParams = req.nextUrl.searchParams;
    const cajaId = searchParams.get("id");
    const soloAbierta = searchParams.get("soloAbierta") === "true";
    const historial = searchParams.get("historial") === "true";
    const resumenDia = searchParams.get("resumenDia") === "true";
    const pagination = parsePaginationParams(req);

    const sucursalIdParam = req.nextUrl.searchParams.get("sucursalId");

    let sucursalId: bigint | null = null;

    if (sucursalIdParam) {
      const access = await verifyUserBranchAccess(
        BigInt(tenantId),
        user.id,
        sucursalIdParam,
      );
      if (access) {
        sucursalId = access.sucursal.Id;
      }
    }

    // Si se solicita una caja específica
    if (cajaId) {
      const caja = await prisma.caja.findFirst({
        where: {
          Id: BigInt(cajaId),
          TenantId: BigInt(tenantId),
          SucursalId: sucursalId,
          EstaEliminado: false,
        },
        include: {
          Usuario_Caja_UsuarioAperturaIdToUsuario: {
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
          Usuario_Caja_UsuarioCierreIdToUsuario: {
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
          DetalleCaja: {
            where: { EstaEliminado: false },
          },
          Gasto: {
            where: { EstaEliminado: false },
            include: {
              ConceptoGastos: {
                select: {
                  Id: true,
                  Descripcion: true,
                },
              },
              FormaPago: {
                where: { EstaEliminado: false },
              },
            },
            orderBy: { Fecha: "desc" },
          },
          Movimiento: {
            where: { EstaEliminado: false },
            include: {
              Comprobante: {
                select: {
                  Id: true,
                  Numero: true,
                  TipoComprobante: true,
                  Total: true,
                  Fecha: true,
                  FacturaElectronica: {
                    select: {
                      Estado: true,
                      CAE: true,
                      Observaciones: true,
                    }
                  }
                },
              },
              Usuario: {
                select: {
                  Id: true,
                  Nombre: true,
                },
              },
            },
            orderBy: { Fecha: "desc" },
            take: 50,
          },
        },
      });

      if (!caja) {
        return NextResponse.json(
          { error: "Caja no encontrada" },
          { status: 404 },
        );
      }

      // Formatear nombre completo del usuario
      const formatearNombreUsuario = (usuario: any) => {
        if (!usuario) return null;
        const persona = usuario.Persona_Empleado?.[0]?.Persona;
        if (persona) {
          return `${persona.Nombre} ${persona.Apellido}`.trim();
        }
        return usuario.Nombre || null;
      };

      const gananciaVentas = await calcularGananciaVentasCaja(caja.Id);

      return NextResponse.json({
        caja: {
          ...caja,
          GananciaVentas: gananciaVentas,
          Id: Number(caja.Id),
          TenantId: Number(caja.TenantId),
          UsuarioAperturaId: Number(caja.UsuarioAperturaId),
          UsuarioCierreId: caja.UsuarioCierreId
            ? Number(caja.UsuarioCierreId)
            : null,
          UsuarioApertura: caja.Usuario_Caja_UsuarioAperturaIdToUsuario
            ? {
                Id: Number(caja.Usuario_Caja_UsuarioAperturaIdToUsuario.Id),
                Nombre: caja.Usuario_Caja_UsuarioAperturaIdToUsuario.Nombre,
                NombreCompleto: formatearNombreUsuario(
                  caja.Usuario_Caja_UsuarioAperturaIdToUsuario,
                ),
              }
            : null,
          UsuarioCierre: caja.Usuario_Caja_UsuarioCierreIdToUsuario
            ? {
                Id: Number(caja.Usuario_Caja_UsuarioCierreIdToUsuario.Id),
                Nombre: caja.Usuario_Caja_UsuarioCierreIdToUsuario.Nombre,
                NombreCompleto: formatearNombreUsuario(
                  caja.Usuario_Caja_UsuarioCierreIdToUsuario,
                ),
              }
            : null,
          DetalleCaja: caja.DetalleCaja.map((d) => ({
            ...d,
            Id: Number(d.Id),
            CajaId: Number(d.CajaId),
            TenantId: Number(d.TenantId),
          })),
          Gasto: caja.Gasto.map((g) => ({
            ...g,
            Id: Number(g.Id),
            CajaId: Number(g.CajaId),
            ConceptoGastoId: Number(g.ConceptoGastoId),
            TenantId: Number(g.TenantId),
            FormaPago: g.FormaPago.map((p) => ({
              ...p,
              Id: Number(p.Id),
              GastoId: Number(p.GastoId),
              TenantId: Number(p.TenantId),
              TipoPago: Number(p.TipoPago),
              Monto: Number(p.Monto),
            })),
          })),
          Movimiento: caja.Movimiento.map((m) => ({
            ...m,
            Id: Number(m.Id),
            CajaId: Number(m.CajaId),
            ComprobanteId: Number(m.ComprobanteId),
            UsuarioId: Number(m.UsuarioId),
            TenantId: Number(m.TenantId),
            Comprobante: {
              ...m.Comprobante,
              Id: Number(m.Comprobante.Id),
            },
            Usuario: {
              ...m.Usuario,
              Id: Number(m.Usuario.Id),
            },
          })),
        },
      });
    }

    // Si se solicita la caja abierta de la sucursal (cualquier usuario/turno)
    if (soloAbierta) {
      const usuario = await prisma.usuario.findFirst({
        where: { AuthUserId: user.id, EstaEliminado: false },
        select: { Id: true },
      });

      if (!usuario) {
        return NextResponse.json(
          { error: "Usuario no encontrado" },
          { status: 401 },
        );
      }

      const caja = await prisma.caja.findFirst({
        where: {
          TenantId: BigInt(tenantId),
          SucursalId: sucursalId,
          EstaEliminado: false,
          FechaCierre: null,
        },
        include: {
          Usuario_Caja_UsuarioAperturaIdToUsuario: {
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
          DetalleCaja: {
            where: { EstaEliminado: false },
          },
          Gasto: {
            where: { EstaEliminado: false },
            include: {
              ConceptoGastos: {
                select: {
                  Id: true,
                  Descripcion: true,
                },
              },
              FormaPago: {
                where: { EstaEliminado: false },
              },
            },
            orderBy: { Fecha: "desc" },
          },
          Movimiento: {
            where: { EstaEliminado: false },
            include: {
              Comprobante: {
                select: {
                  Id: true,
                  Numero: true,
                  TipoComprobante: true,
                  Total: true,
                  Fecha: true,
                  FacturaElectronica: {
                    select: {
                      Estado: true,
                      CAE: true,
                      Observaciones: true,
                    }
                  }
                },
              },
              Usuario: {
                select: {
                  Id: true,
                  Nombre: true,
                },
              },
            },
            orderBy: { Fecha: "desc" },
            take: 50,
          },
        },
      });

      if (!caja) {
        return NextResponse.json({ caja: null });
      }

      // Si la caja fue abierta por otro usuario, crear notificación para el usuario actual
      if (caja.UsuarioAperturaId !== usuario.Id) {
        const cajaIdStr = caja.Id.toString();
        const existingNotif = await prisma.notificacion.findFirst({
          where: {
            TenantId: BigInt(tenantId),
            UsuarioId: usuario.Id,
            EntidadTipo: "CAJA",
            EntidadId: cajaIdStr,
            Leida: false,
          },
        });

        if (!existingNotif) {
          const usuarioApertura = caja.Usuario_Caja_UsuarioAperturaIdToUsuario as any;
          const persona = usuarioApertura?.Persona_Empleado?.[0]?.Persona;
          const nombreApertura = persona
            ? `${persona.Nombre} ${persona.Apellido}`.trim()
            : (usuarioApertura?.Nombre ?? "otro usuario");

          await prisma.notificacion.create({
            data: {
              TenantId: BigInt(tenantId),
              UsuarioId: usuario.Id,
              Tipo: "WARNING",
              Titulo: "Caja abierta por otro usuario",
              Mensaje: `La caja está abierta por ${nombreApertura}. Por favor, realizá el cierre antes de comenzar tu turno.`,
              AccionUrl: "/caja",
              EntidadTipo: "CAJA",
              EntidadId: cajaIdStr,
              Leida: false,
            },
          });
        }
      }

      // Formatear nombre completo del usuario
      const formatearNombreUsuario = (usuario: any) => {
        if (!usuario) return null;
        const persona = usuario.Persona_Empleado?.[0]?.Persona;
        if (persona) {
          return `${persona.Nombre} ${persona.Apellido}`.trim();
        }
        return usuario.Nombre || null;
      };

      const gananciaVentas = await calcularGananciaVentasCaja(caja.Id);

      return NextResponse.json({
        caja: {
          ...caja,
          GananciaVentas: gananciaVentas,
          Id: Number(caja.Id),
          TenantId: Number(caja.TenantId),
          UsuarioAperturaId: Number(caja.UsuarioAperturaId),
          UsuarioCierreId: null,
          UsuarioApertura: caja.Usuario_Caja_UsuarioAperturaIdToUsuario
            ? {
                Id: Number(caja.Usuario_Caja_UsuarioAperturaIdToUsuario.Id),
                Nombre: caja.Usuario_Caja_UsuarioAperturaIdToUsuario.Nombre,
                NombreCompleto: formatearNombreUsuario(
                  caja.Usuario_Caja_UsuarioAperturaIdToUsuario,
                ),
              }
            : null,
          UsuarioCierre: null,
          DetalleCaja: caja.DetalleCaja.map((d) => ({
            ...d,
            Id: Number(d.Id),
            CajaId: Number(d.CajaId),
            TenantId: Number(d.TenantId),
          })),
          Gasto: caja.Gasto.map((g) => ({
            ...g,
            Id: Number(g.Id),
            CajaId: Number(g.CajaId),
            ConceptoGastoId: Number(g.ConceptoGastoId),
            TenantId: Number(g.TenantId),
            FormaPago: g.FormaPago.map((p) => ({
              ...p,
              Id: Number(p.Id),
              GastoId: Number(p.GastoId),
              TenantId: Number(p.TenantId),
              TipoPago: Number(p.TipoPago),
              Monto: Number(p.Monto),
            })),
          })),
          Movimiento: caja.Movimiento.map((m) => ({
            ...m,
            Id: Number(m.Id),
            CajaId: Number(m.CajaId),
            ComprobanteId: Number(m.ComprobanteId),
            UsuarioId: Number(m.UsuarioId),
            TenantId: Number(m.TenantId),
            Comprobante: {
              ...m.Comprobante,
              Id: Number(m.Comprobante.Id),
            },
            Usuario: {
              ...m.Usuario,
              Id: Number(m.Usuario.Id),
            },
          })),
        },
      });
    }

    // Resumen del día (todas las cajas del día actual)
    if (resumenDia) {
      const hoy = new Date();
      hoy.setHours(0, 0, 0, 0);
      const manana = new Date(hoy);
      manana.setDate(manana.getDate() + 1);

      const cajasDelDia = await prisma.caja.findMany({
        where: {
          TenantId: BigInt(tenantId),
          EstaEliminado: false,
          FechaApertura: {
            gte: hoy,
            lt: manana,
          },
        },
        include: {
          Usuario_Caja_UsuarioAperturaIdToUsuario: {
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
          Usuario_Caja_UsuarioCierreIdToUsuario: {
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
        orderBy: { FechaApertura: "asc" },
      });

      // Calcular totales del día
      const totalesDia = cajasDelDia.reduce(
        (acc, caja) => ({
          montoInicial: acc.montoInicial + Number(caja.MontoInicial),
          totalEntradaEfectivo:
            acc.totalEntradaEfectivo + Number(caja.TotalEntradaEfectivo),
          totalSalidaEfectivo:
            acc.totalSalidaEfectivo + Number(caja.TotalSalidaEfectivo),
          totalEntradaTarjeta:
            acc.totalEntradaTarjeta + Number(caja.TotalEntradaTarjeta),
          totalSalidaTarjeta:
            acc.totalSalidaTarjeta + Number(caja.TotalSalidaTarjeta),
          totalEntradaCheque:
            acc.totalEntradaCheque + Number(caja.TotalEntradaCheque),
          totalSalidaCheque:
            acc.totalSalidaCheque + Number(caja.TotalSalidaCheque),
          totalEntradaCtaCte:
            acc.totalEntradaCtaCte + Number(caja.TotalEntradaCtaCte),
          totalSalidaCtaCte:
            acc.totalSalidaCtaCte + Number(caja.TotalSalidaCtaCte),
          totalEntradaTransf:
            acc.totalEntradaTransf + Number(caja.TotalEntradaTransf),
          totalSalidaTransf:
            acc.totalSalidaTransf + Number(caja.TotalSalidaTransf),
          ganancia: acc.ganancia + Number(caja.Ganancia),
        }),
        {
          montoInicial: 0,
          totalEntradaEfectivo: 0,
          totalSalidaEfectivo: 0,
          totalEntradaTarjeta: 0,
          totalSalidaTarjeta: 0,
          totalEntradaCheque: 0,
          totalSalidaCheque: 0,
          totalEntradaCtaCte: 0,
          totalSalidaCtaCte: 0,
          totalEntradaTransf: 0,
          totalSalidaTransf: 0,
          ganancia: 0,
        },
      );

      // Formatear nombre completo del usuario
      const formatearNombreUsuario = (usuario: any) => {
        if (!usuario) return null;
        const persona = usuario.Persona_Empleado?.[0]?.Persona;
        if (persona) {
          return `${persona.Nombre} ${persona.Apellido}`.trim();
        }
        return usuario.Nombre || null;
      };

      // Obtener ganancia de ventas por cada caja
      const cajasGanancias = await Promise.all(
        cajasDelDia.map(c => calcularGananciaVentasCaja(c.Id))
      );
      const gananciaVentasTotal = cajasGanancias.reduce((a, b) => a + b, 0);

      return NextResponse.json({
        resumenDia: {
          fecha: hoy.toISOString(),
          cantidadCajas: cajasDelDia.length,
          totales: {
            ...totalesDia,
            efectivo:
              totalesDia.montoInicial +
              totalesDia.totalEntradaEfectivo -
              totalesDia.totalSalidaEfectivo,
            tarjeta:
              totalesDia.totalEntradaTarjeta - totalesDia.totalSalidaTarjeta,
            cheque:
              totalesDia.totalEntradaCheque - totalesDia.totalSalidaCheque,
            cuentaCorriente:
              totalesDia.totalEntradaCtaCte - totalesDia.totalSalidaCtaCte,
            transferencia:
              totalesDia.totalEntradaTransf - totalesDia.totalSalidaTransf,
            totalCaja:
              totalesDia.montoInicial +
              totalesDia.totalEntradaEfectivo -
              totalesDia.totalSalidaEfectivo +
              totalesDia.totalEntradaTarjeta -
              totalesDia.totalSalidaTarjeta +
              totalesDia.totalEntradaCheque -
              totalesDia.totalSalidaCheque +
              totalesDia.totalEntradaCtaCte -
              totalesDia.totalSalidaCtaCte +
              totalesDia.totalEntradaTransf -
              totalesDia.totalSalidaTransf,
            gananciaVentas: gananciaVentasTotal,
          },
          cajas: cajasDelDia.map((c, idx) => ({
            Id: Number(c.Id),
            FechaApertura: c.FechaApertura,
            FechaCierre: c.FechaCierre,
            MontoInicial: Number(c.MontoInicial),
            MontoCierre: c.MontoCierre ? Number(c.MontoCierre) : null,
            TotalEntradaEfectivo: Number(c.TotalEntradaEfectivo),
            TotalSalidaEfectivo: Number(c.TotalSalidaEfectivo),
            Ganancia: Number(c.Ganancia),
            GananciaVentas: cajasGanancias[idx],
            estaCerrada: !!c.FechaCierre,
            UsuarioApertura: c.Usuario_Caja_UsuarioAperturaIdToUsuario
              ? {
                  Id: Number(c.Usuario_Caja_UsuarioAperturaIdToUsuario.Id),
                  Nombre: c.Usuario_Caja_UsuarioAperturaIdToUsuario.Nombre,
                  NombreCompleto: formatearNombreUsuario(
                    c.Usuario_Caja_UsuarioAperturaIdToUsuario,
                  ),
                }
              : null,
            UsuarioCierre: c.Usuario_Caja_UsuarioCierreIdToUsuario
              ? {
                  Id: Number(c.Usuario_Caja_UsuarioCierreIdToUsuario.Id),
                  Nombre: c.Usuario_Caja_UsuarioCierreIdToUsuario.Nombre,
                  NombreCompleto: formatearNombreUsuario(
                    c.Usuario_Caja_UsuarioCierreIdToUsuario,
                  ),
                }
              : null,
          })),
        },
      });
    }

    // Historial de cajas
    const where: any = {
      TenantId: BigInt(tenantId),
      SucursalId: sucursalId,
      EstaEliminado: false,
    };

    if (historial) {
      where.FechaCierre = { isNot: null };
    }

    const total = await prisma.caja.count({ where });

    const cajas = await prisma.caja.findMany({
      where,
      skip: pagination.skip,
      take: pagination.limit,
      include: {
        Usuario_Caja_UsuarioAperturaIdToUsuario: {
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
        Usuario_Caja_UsuarioCierreIdToUsuario: {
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
      orderBy: { FechaApertura: "desc" },
    });

    const response = createPaginationResponse(
      cajas.map((c) => ({
        ...c,
        Id: Number(c.Id),
        TenantId: Number(c.TenantId),
        UsuarioAperturaId: Number(c.UsuarioAperturaId),
        UsuarioCierreId: c.UsuarioCierreId ? Number(c.UsuarioCierreId) : null,
      })),
      total,
      pagination,
    );

    return NextResponse.json(response);
  } catch (error) {
    return handleError(error);
  }
}

// POST: Abrir caja
export async function POST(req: NextRequest) {
  try {
    const { tenantId, user } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
    });

    const usuario = await prisma.usuario.findFirst({
      where: { AuthUserId: user.id, EstaEliminado: false },
      select: { Id: true },
    });

    if (!usuario) {
      return NextResponse.json(
        { error: "Usuario no encontrado" },
        { status: 401 },
      );
    }

    const sucursalIdParam = req.nextUrl.searchParams.get("sucursalId");

    let sucursalId: bigint | null = null;

    if (sucursalIdParam) {
      const access = await verifyUserBranchAccess(
        BigInt(tenantId),
        user.id,
        sucursalIdParam,
      );
      // Sin acceso a la sucursal pedida no se abre caja (ni "sin sucursal")
      if (!access) {
        return NextResponse.json(
          { error: "No tienes acceso a la sucursal solicitada" },
          { status: 403 },
        );
      }
      sucursalId = access.sucursal.Id;
    }

    // Buscar caja abierta (cualquier usuario) y crear la nueva en una sola
    // transacción con lock por tenant+sucursal: evita dos cajas abiertas a la vez.
    const resultado = await prisma.$transaction(async (tx) => {
      await bloquearClave(tx, `caja:${tenantId}:${sucursalId ?? 0}`);

      const cajaAbierta = await tx.caja.findFirst({
        where: {
          TenantId: BigInt(tenantId),
          SucursalId: sucursalId,
          EstaEliminado: false,
          FechaCierre: null,
        },
        include: {
          Usuario_Caja_UsuarioAperturaIdToUsuario: {
            select: {
              Id: true,
              Nombre: true,
              Persona_Empleado: {
                select: {
                  Persona: { select: { Nombre: true, Apellido: true } },
                },
              },
            },
          },
        },
      });

      if (cajaAbierta) return { cajaAbierta, nuevaCaja: null };

      // Una sola caja abierta por usuario en todo el comercio (D8): el lock por
      // usuario evita que dos aperturas simultáneas en sucursales distintas se crucen.
      await bloquearClave(tx, `caja-usuario:${tenantId}:${usuario.Id}`);

      const cajaPropiaAbierta = await tx.caja.findFirst({
        where: {
          TenantId: BigInt(tenantId),
          UsuarioAperturaId: usuario.Id,
          FechaCierre: null,
          UsuarioCierreId: null,
          EstaEliminado: false,
        },
        include: { Sucursal: { select: { Nombre: true } } },
      });

      if (cajaPropiaAbierta) {
        const nombre = cajaPropiaAbierta.Sucursal?.Nombre ?? "otra sucursal";
        throw createError.validation(`Ya tenés una caja abierta en ${nombre}`);
      }

      const body = await req.json();
      const data = abrirCajaSchema.parse(body);

      const nuevaCaja = await tx.caja.create({
        data: {
          TenantId: BigInt(tenantId),
          SucursalId: sucursalId,
          UsuarioAperturaId: usuario.Id,
          MontoInicial: data.montoInicial,
          FechaApertura: new Date(),
          TotalEntradaEfectivo: 0,
          TotalSalidaEfectivo: 0,
          TotalEntradaTarjeta: 0,
          TotalSalidaTarjeta: 0,
          TotalEntradaCheque: 0,
          TotalSalidaCheque: 0,
          TotalEntradaCtaCte: 0,
          TotalSalidaCtaCte: 0,
          TotalEntradaTransf: 0,
          TotalSalidaTransf: 0,
          EstaEliminado: false,
          Ganancia: 0,
        },
        include: {
          Usuario_Caja_UsuarioAperturaIdToUsuario: {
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
      });

      return { cajaAbierta: null, nuevaCaja };
    });

    const { cajaAbierta, nuevaCaja } = resultado;

    if (cajaAbierta) {
      // Formatear nombre del usuario que dejó la caja abierta
      const usuarioApertura = cajaAbierta.Usuario_Caja_UsuarioAperturaIdToUsuario as any;
      const persona = usuarioApertura?.Persona_Empleado?.[0]?.Persona;
      const nombreApertura = persona
        ? `${persona.Nombre} ${persona.Apellido}`.trim()
        : (usuarioApertura?.Nombre ?? "otro usuario");

      // Crear notificación de advertencia (anti-spam: solo si no hay una sin leer para esta caja)
      const cajaIdStr = cajaAbierta.Id.toString();
      const existingNotif = await prisma.notificacion.findFirst({
        where: {
          TenantId: BigInt(tenantId),
          EntidadTipo: "CAJA",
          EntidadId: cajaIdStr,
          Leida: false,
        },
      });
      if (!existingNotif) {
        await prisma.notificacion.create({
          data: {
            TenantId: BigInt(tenantId),
            UsuarioId: null, // visible para todos en el tenant
            Tipo: "WARNING",
            Titulo: "Caja abierta sin cerrar",
            Mensaje: `Hay una caja abierta por ${nombreApertura} desde el ${new Date(cajaAbierta.FechaApertura).toLocaleString("es-AR")}. Cerrá el turno anterior antes de abrir una nueva caja.`,
            AccionUrl: "/caja",
            EntidadTipo: "CAJA",
            EntidadId: cajaIdStr,
            Leida: false,
          },
        });
      }

      return NextResponse.json(
        {
          error: `Hay una caja abierta por ${nombreApertura}. Cerrá el turno anterior antes de abrir una nueva caja.`,
          cajaAbierta: {
            Id: Number(cajaAbierta.Id),
            FechaApertura: cajaAbierta.FechaApertura,
            UsuarioApertura: nombreApertura,
          },
        },
        { status: 400 },
      );
    }

    return NextResponse.json({
      caja: {
        ...nuevaCaja,
        Id: Number(nuevaCaja.Id),
        TenantId: Number(nuevaCaja.TenantId),
        UsuarioAperturaId: Number(nuevaCaja.UsuarioAperturaId),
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

// PATCH: Cerrar caja o agregar gasto
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, user } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
    });

    const usuario = await prisma.usuario.findFirst({
      where: { AuthUserId: user.id, EstaEliminado: false },
      select: { Id: true },
    });

    if (!usuario) {
      return NextResponse.json(
        { error: "Usuario no encontrado" },
        { status: 401 },
      );
    }

    const sucursalIdParam = req.nextUrl.searchParams.get("sucursalId");

    let sucursalId: bigint | null = null;

    if (sucursalIdParam) {
      const access = await verifyUserBranchAccess(
        BigInt(tenantId),
        user.id,
        sucursalIdParam,
      );
      if (access) {
        sucursalId = access.sucursal.Id;
      }
    }

    const searchParams = req.nextUrl.searchParams;
    const accion = searchParams.get("accion");

    if (accion === "cerrar") {
      // Cerrar caja (cualquier caja abierta de la sucursal, no solo la del usuario actual)
      const cajaAbierta = await prisma.caja.findFirst({
        where: {
          TenantId: BigInt(tenantId),
          SucursalId: sucursalId,
          EstaEliminado: false,
          FechaCierre: null,
        },
      });

      if (!cajaAbierta) {
        return NextResponse.json(
          { error: "No hay una caja abierta en esta sucursal" },
          { status: 400 },
        );
      }

      // Guard: no cerrar si hay comprobantes pendientes de cobro
      const pendientesCount = await prisma.comprobante.count({
        where: {
          TenantId: BigInt(tenantId),
          EstaEliminado: false,
          TipoComprobante: {
            in: [
              TIPO_COMPROBANTE_VENTA.FACTURA_A,
              TIPO_COMPROBANTE_VENTA.FACTURA_B,
              TIPO_COMPROBANTE_VENTA.FACTURA_C,
            ],
          },
          Comprobante_Factura: {
            Estado: ESTADO_FACTURA.PENDIENTE,
          },
        },
      });

      if (pendientesCount > 0) {
        return NextResponse.json(
          {
            error: `No se puede cerrar la caja: hay ${pendientesCount} comprobante${pendientesCount > 1 ? "s" : ""} pendiente${pendientesCount > 1 ? "s" : ""} de cobro. Completá los cobros desde Caja › Cobros antes de cerrar.`,
            pendientesCount,
          },
          { status: 400 },
        );
      }

      const body = await req.json();
      const data = cerrarCajaSchema.parse(body);

      // Cierre condicional: si otro request ya cerró la caja, no se pisa (409)
      const cajaCerrada = await prisma.$transaction(async (tx) => {
        const r = await tx.caja.updateMany({
          where: { Id: cajaAbierta.Id, FechaCierre: null },
          data: {
            UsuarioCierreId: usuario.Id,
            FechaCierre: new Date(),
            MontoCierre: data.montoCierre,
          },
        });
        if (r.count === 0) throw createError.conflict("La caja ya fue cerrada");

        return tx.caja.findUniqueOrThrow({
          where: { Id: cajaAbierta.Id },
          include: {
            Usuario_Caja_UsuarioCierreIdToUsuario: {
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
        });
      });

      // Al cerrar la caja, marcar como leídas las notificaciones de advertencia asociadas
      await prisma.notificacion.updateMany({
        where: {
          TenantId: BigInt(tenantId),
          EntidadTipo: "CAJA",
          EntidadId: cajaAbierta.Id.toString(),
          Leida: false,
        },
        data: { Leida: true },
      });

      // Email "Caja cerrada" a los administradores (si está activado), en
      // segundo plano: no demora la respuesta ni hace fallar el cierre.
      after(() => enviarEmailCierreCaja(cajaAbierta.Id, BigInt(tenantId)));

      // Formatear nombre completo del usuario
      const formatearNombreUsuario = (usuario: any) => {
        if (!usuario) return null;
        const persona = usuario.Persona_Empleado?.[0]?.Persona;
        if (persona) {
          return `${persona.Nombre} ${persona.Apellido}`.trim();
        }
        return usuario.Nombre || null;
      };

      return NextResponse.json({
        caja: {
          ...cajaCerrada,
          Id: Number(cajaCerrada.Id),
          TenantId: Number(cajaCerrada.TenantId),
          UsuarioAperturaId: Number(cajaCerrada.UsuarioAperturaId),
          UsuarioCierreId: Number(cajaCerrada.UsuarioCierreId),
          UsuarioCierre: cajaCerrada.Usuario_Caja_UsuarioCierreIdToUsuario
            ? {
                Id: Number(
                  cajaCerrada.Usuario_Caja_UsuarioCierreIdToUsuario.Id,
                ),
                Nombre:
                  cajaCerrada.Usuario_Caja_UsuarioCierreIdToUsuario.Nombre,
                NombreCompleto: formatearNombreUsuario(
                  cajaCerrada.Usuario_Caja_UsuarioCierreIdToUsuario,
                ),
              }
            : null,
        },
      });
    }

    return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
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
