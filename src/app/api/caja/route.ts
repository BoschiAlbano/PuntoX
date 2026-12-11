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
import { bloquearClaveCompartida, configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import {
  claveCajaConfig,
  consultarSesionCaja,
  nombreResponsable,
  resolverSesionCaja,
} from "@/lib/caja/sesionCaja";
import { resolverModalidadSucursal } from "@/lib/caja/configuracionModalidad";
import {
  conciliarProyecciones,
  construirAgregado,
  construirSnapshotV1,
  exigirIntegridadFinanciera,
  leerFilasMonetarias,
  resumirCaja,
  totalizarCajas,
  VERSION_RESUMEN_CIERRE,
} from "@/lib/caja/resumenFinanciero";
import { calcularArqueo, MOTIVO_MAX } from "@/lib/caja/calcularArqueo";
import { consultarPendientesCaja, exigirSinPendientes } from "@/lib/caja/pendientesCaja";
import { rangoDiaArgentina } from "@/lib/utils/rangoFechas";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import type { Prisma } from "../../../../prisma/generated/prisma";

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

// Schema para cerrar caja (exportado para tests de validación).
// Cierre ordinario: `{ montoCierre, motivoDiferencia? }`. Cierre excepcional: además
// `cajaId` y `motivoCierreExcepcional` (los dos juntos). Tenant, actor y capacidades
// nunca vienen del body.
export const cerrarCajaSchema = z
  .object({
    montoCierre: z
      .number()
      .min(0, "El monto de cierre debe ser mayor o igual a 0")
      .max(
        MONTO_CAJA_MAX,
        "El monto de cierre no puede exceder el límite permitido",
      ),
    motivoDiferencia: z
      .string()
      .max(
        MOTIVO_MAX,
        `El motivo de la diferencia no puede superar los ${MOTIVO_MAX} caracteres`,
      )
      .optional(),
    cajaId: z
      .union([
        z
          .number()
          .int("El id de la caja no es válido")
          .positive("El id de la caja no es válido"),
        z.string().regex(/^\d{1,18}$/, "El id de la caja no es válido"),
      ])
      .transform((v) => BigInt(v))
      .refine((v) => v > BigInt(0), "El id de la caja no es válido")
      .optional(),
    motivoCierreExcepcional: z
      .string()
      .max(
        MOTIVO_MAX,
        `El motivo del cierre excepcional no puede superar los ${MOTIVO_MAX} caracteres`,
      )
      .optional(),
  })
  .superRefine((data, ctx) => {
    const esExcepcional =
      data.cajaId !== undefined || data.motivoCierreExcepcional !== undefined;
    if (!esExcepcional) return;
    if (data.cajaId === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["cajaId"],
        message: "Indicá la caja que cerrás de forma excepcional",
      });
    }
    if (!data.motivoCierreExcepcional?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["motivoCierreExcepcional"],
        message: "El cierre excepcional requiere un motivo",
      });
    }
  });

// Función helper para calcular la Ganancia de Ventas de una caja específica
import { calcularGananciaVentasCaja } from "@/lib/caja/ganancias";

/** Id (de sucursal o de caja) del query string: solo dígitos (hasta 18) y mayor a 0; si no, null. */
function parsearSucursalId(valor: string | null): bigint | null {
  if (!valor || !/^\d{1,18}$/.test(valor.trim())) return null;
  const id = BigInt(valor.trim());
  return id > BigInt(0) ? id : null;
}

/**
 * Consulta de una caja (o del listado de una sucursal): la sucursal se valida con
 * la autorización releída de la base, sin locks. Exige `caja:get` con acceso a la
 * sucursal o supervisión de consulta (`caja_supervision` page+get; ADMINISTRADOR y
 * SUPERADMIN ven todas las sucursales de su comercio). Lo histórico sin sucursal
 * sólo lo ve ADMINISTRADOR/SUPERADMIN del comercio.
 */
async function exigirConsultaDeCaja(params: {
  tenantId: number;
  authUserId: string;
  sucursalId: bigint | null;
  esAdministrador: boolean;
  /** 404 cuando la sucursal no es del comercio (por defecto, el de una caja puntual). */
  noEncontrada?: string;
}): Promise<void> {
  if (params.sucursalId === null) {
    if (!params.esAdministrador) {
      throw createError.forbidden("No tenés acceso a esta caja");
    }
    return;
  }

  const usuario = await prisma.usuario.findFirst({
    where: {
      AuthUserId: params.authUserId,
      TenantId: BigInt(params.tenantId),
      EstaEliminado: false,
    },
    select: { Id: true },
  });
  if (!usuario) throw createError.unauthorized("Usuario no encontrado");

  const sesion = await consultarSesionCaja(prisma, {
    tenantId: params.tenantId,
    usuarioId: usuario.Id,
    sucursalId: params.sucursalId,
  });
  if (!sesion.autorizacion.sucursalDelTenant) {
    // Sucursal dada de baja: su historial sigue visible (solo lectura) para
    // ADMINISTRADOR/SUPERADMIN, igual que en GET /api/cajas.
    if (params.esAdministrador) {
      const eliminada = await prisma.sucursal.findFirst({
        where: { Id: params.sucursalId, TenantId: BigInt(params.tenantId), EstaEliminado: true },
        select: { Id: true },
      });
      if (eliminada) return;
    }
    throw createError.notFound(params.noEncontrada ?? "Caja no encontrada");
  }
  if (!sesion.capacidades.consultar) {
    throw createError.forbidden("No tenés acceso a la caja de esta sucursal");
  }
}

// GET: Obtener caja actual o historial
//
// Importes: `resumenFinanciero` (ledger de FormaPago, sin límite de 50) es la
// fuente de los importes por medio y por usuario; los acumuladores `Total*` y
// `DetalleCaja` de `caja` son proyecciones legacy que sólo se concilian (`desfases`).
// `Caja.Ganancia` se escribe una sola vez al abrir (siempre 0): NO es la ganancia
// real; se deja por compatibilidad y no debe mostrarse como tal (UI: T16/T17).
export async function GET(req: NextRequest) {
  try {
    // Sin `permission`: se conserva sesión y suscripción, pero el permiso de lectura
    // NO se decide con las claves de la sesión. Cada variante (?id=, soloAbierta,
    // resumenDia y el listado) lo resuelve acá con `consultarSesionCaja` (releído de
    // la base, sin locks): `caja:get` o supervisión page+get con acceso a la
    // sucursal; ADMINISTRADOR y SUPERADMIN, todas las del comercio.
    const { tenantId, user, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
    });

    const searchParams = req.nextUrl.searchParams;
    const cajaId = searchParams.get("id");
    const soloAbierta = searchParams.get("soloAbierta") === "true";
    const historial = searchParams.get("historial") === "true";
    const resumenDia = searchParams.get("resumenDia") === "true";
    const pagination = parsePaginationParams(req);

    const sucursalIdParam = req.nextUrl.searchParams.get("sucursalId");

    let sucursalId: bigint | null = null;

    // Si se solicita una caja específica
    if (cajaId) {
      const cajaIdBigInt = parsearSucursalId(cajaId);
      if (cajaIdBigInt === null) {
        throw createError.validation("El id de la caja no es válido");
      }

      // Se busca por tenant (nunca por la sucursal del query string): la sucursal
      // sale de la caja y se valida el acceso antes de devolverla.
      const caja = await prisma.caja.findFirst({
        where: {
          Id: cajaIdBigInt,
          TenantId: BigInt(tenantId),
          EstaEliminado: false,
        },
        include: {
          // Cantidad total de movimientos: la lista de abajo está paginada a 50.
          _count: {
            select: { Movimiento: { where: { EstaEliminado: false } } },
          },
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

      await exigirConsultaDeCaja({
        tenantId,
        authUserId: user.id,
        sucursalId: caja.SucursalId,
        esAdministrador: !!(isAdministrador || isSuperAdmin),
      });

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
      const { resumenFinanciero, inconsistencias, desfases } = await resumirCaja(
        prisma,
        caja,
      );

      return NextResponse.json({
        resumenFinanciero,
        inconsistencias,
        desfases,
        listaMovimientos: {
          total: caja._count?.Movimiento ?? caja.Movimiento.length,
          mostrados: caja.Movimiento.length,
          truncada:
            (caja._count?.Movimiento ?? caja.Movimiento.length) >
            caja.Movimiento.length,
        },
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
        where: {
          AuthUserId: user.id,
          TenantId: BigInt(tenantId),
          EstaEliminado: false,
        },
        select: { Id: true },
      });

      if (!usuario) {
        return NextResponse.json(
          { error: "Usuario no encontrado" },
          { status: 401 },
        );
      }

      const sucursalSolicitada = parsearSucursalId(sucursalIdParam);
      if (sucursalSolicitada === null) {
        throw createError.validation("Indicá la sucursal (sucursalId)");
      }

      // Lectura sin locks (no frena a las ventas): las capacidades son
      // informativas y cada escritura las vuelve a resolver dentro de su transacción.
      const sesion = await consultarSesionCaja(prisma, {
        tenantId,
        usuarioId: usuario.Id,
        sucursalId: sucursalSolicitada,
      });
      const { autorizacion, capacidades } = sesion;

      if (!autorizacion.sucursalDelTenant) {
        throw createError.notFound("Sucursal no encontrada");
      }
      // Consulta propia (caja:get) o de supervisión; una sucursal desactivada
      // igual se puede consultar: su sesión abierta no se esconde.
      if (!capacidades.consultar) {
        throw createError.forbidden("No tenés acceso a la caja de esta sucursal");
      }

      const sesionDto = {
        modalidad: sesion.modalidad,
        responsable: sesion.caja
          ? {
              id: Number(sesion.caja.UsuarioAperturaId),
              nombre: nombreResponsable(sesion.caja),
            }
          : null,
        esResponsable: sesion.esResponsable,
        suspendida: sesion.suspendida,
        capacidades,
      };

      const caja = sesion.caja
        ? await prisma.caja.findFirst({
            where: {
              Id: sesion.caja.Id,
              TenantId: BigInt(tenantId),
              SucursalId: sesion.caja.SucursalId,
              EstaEliminado: false,
              FechaCierre: null,
            },
            include: {
              // Cantidad total de movimientos: la lista de abajo está paginada a 50.
              _count: {
                select: { Movimiento: { where: { EstaEliminado: false } } },
              },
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
          })
        : null;

      if (!caja) {
        return NextResponse.json({ caja: null, sesion: sesionDto });
      }

      // Aviso "caja abierta por otro usuario" solo en TURNO_UNICO y solo a quien
      // podría operar: en COMPARTIDA se trabaja sobre la misma caja, y quien solo
      // consulta o supervisa no tiene un turno que empezar.
      if (
        sesion.modalidad === "TURNO_UNICO" &&
        autorizacion.operarCaja &&
        caja.UsuarioAperturaId !== usuario.Id
      ) {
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
          const nombreApertura = nombreResponsable(sesion.caja) ?? "otro usuario";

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
      const { resumenFinanciero, inconsistencias, desfases } = await resumirCaja(
        prisma,
        caja,
      );

      return NextResponse.json({
        sesion: sesionDto,
        resumenFinanciero,
        inconsistencias,
        desfases,
        listaMovimientos: {
          total: caja._count?.Movimiento ?? caja.Movimiento.length,
          mostrados: caja.Movimiento.length,
          truncada:
            (caja._count?.Movimiento ?? caja.Movimiento.length) >
            caja.Movimiento.length,
        },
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

    // Resumen del día de UNA sucursal (día calendario en hora Argentina), calculado
    // con el clasificador de FormaPago: no suma acumuladores ni cuenta corriente.
    if (resumenDia) {
      const usuario = await prisma.usuario.findFirst({
        where: {
          AuthUserId: user.id,
          TenantId: BigInt(tenantId),
          EstaEliminado: false,
        },
        select: { Id: true },
      });

      if (!usuario) {
        return NextResponse.json(
          { error: "Usuario no encontrado" },
          { status: 401 },
        );
      }

      const sucursalSolicitada = parsearSucursalId(sucursalIdParam);
      if (sucursalSolicitada === null) {
        throw createError.validation("Indicá la sucursal (sucursalId)");
      }

      // Sucursal autorizada: releída de la base, sin locks (lectura de pantalla).
      const sesion = await consultarSesionCaja(prisma, {
        tenantId,
        usuarioId: usuario.Id,
        sucursalId: sucursalSolicitada,
      });
      if (!sesion.autorizacion.sucursalDelTenant) {
        throw createError.notFound("Sucursal no encontrada");
      }
      if (!sesion.capacidades.consultar) {
        throw createError.forbidden("No tenés acceso a la caja de esta sucursal");
      }

      // El servidor corre en UTC: el día se cuenta en hora Argentina.
      const { fecha, desde, hasta } = rangoDiaArgentina();

      const cajasDelDia = await prisma.caja.findMany({
        where: {
          TenantId: BigInt(tenantId),
          SucursalId: sucursalSolicitada,
          EstaEliminado: false,
          FechaApertura: {
            gte: desde,
            lt: hasta,
          },
        },
        include: {
          DetalleCaja: {
            where: { EstaEliminado: false },
          },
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

      // Abierta: ledger vigente; cerrada con snapshot: el snapshot; cerrada
      // anterior al snapshot (legacy): sin desglose, no se reconstruye.
      const resumenes = await Promise.all(
        cajasDelDia.map((c) => resumirCaja(prisma, c)),
      );

      const totales = totalizarCajas(
        resumenes.map((r) => ({
          montoInicial: r.resumenFinanciero.montoInicial,
          filas: r.resumenFinanciero.filas,
          cuentaCorriente: r.resumenFinanciero.cuentaCorriente,
        })),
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

      const efectivoDe = (idx: number, dir: "entradas" | "salidas") => {
        const medio = resumenes[idx].resumenFinanciero.totales?.porMedio.find(
          (m) => m.tipoPago === 1,
        );
        return Number(medio?.[dir] ?? 0);
      };

      return NextResponse.json({
        resumenDia: {
          /** Día calendario en hora Argentina (YYYY-MM-DD). */
          fecha,
          sucursalId: Number(sucursalSolicitada),
          cantidadCajas: cajasDelDia.length,
          /** Cajas cerradas antes del snapshot: sin desglose, no entran a los importes por medio. */
          cantidadCajasLegacy: resumenes.filter((r) => r.resumenFinanciero.legacy).length,
          /** Falso si alguna caja abierta tiene pagos con asociación inconsistente. */
          integro: resumenes.every((r) => r.resumenFinanciero.integro),
          inconsistencias: resumenes.flatMap((r, idx) =>
            r.inconsistencias.map((i) => ({ cajaId: Number(cajasDelDia[idx].Id), ...i })),
          ),
          totales: {
            montoInicial: Number(totales.montoInicial),
            totalEntradaEfectivo: Number(totales.entradaEfectivo),
            totalSalidaEfectivo: Number(totales.salidaEfectivo),
            totalEntradaTarjeta: Number(totales.entradaTarjeta),
            totalSalidaTarjeta: Number(totales.salidaTarjeta),
            totalEntradaCheque: Number(totales.entradaCheque),
            totalSalidaCheque: Number(totales.salidaCheque),
            totalEntradaTransf: Number(totales.entradaTransf),
            totalSalidaTransf: Number(totales.salidaTransf),
            /** Compatibilidad: `Caja.Ganancia` se escribe una vez al abrir (siempre 0); NO es ganancia real. */
            ganancia: cajasDelDia.reduce((a, c) => a + Number(c.Ganancia), 0),
            efectivo: Number(totales.efectivo),
            tarjeta: Number(totales.tarjeta),
            cheque: Number(totales.cheque),
            transferencia: Number(totales.transferencia),
            /** Crédito de cuenta corriente: informativo, NO es dinero y no entra en `totalCaja`. */
            cuentaCorriente: {
              creditoOtorgado: Number(totales.creditoOtorgado),
              creditoRecibido: Number(totales.creditoRecibido),
            },
            /** Efectivo + tarjeta + cheque + transferencia (sin cuenta corriente). */
            totalCaja: Number(totales.totalCaja),
            gananciaVentas: gananciaVentasTotal,
          },
          cajas: cajasDelDia.map((c, idx) => ({
            Id: Number(c.Id),
            FechaApertura: c.FechaApertura,
            FechaCierre: c.FechaCierre,
            MontoInicial: Number(c.MontoInicial),
            MontoCierre: c.MontoCierre ? Number(c.MontoCierre) : null,
            origen: resumenes[idx].resumenFinanciero.origen,
            legacy: resumenes[idx].resumenFinanciero.legacy,
            efectivoEsperado:
              resumenes[idx].resumenFinanciero.efectivoEsperado === null
                ? null
                : Number(resumenes[idx].resumenFinanciero.efectivoEsperado),
            // Entradas/salidas de efectivo del ledger (null si la caja es legacy).
            TotalEntradaEfectivo: resumenes[idx].resumenFinanciero.totales
              ? efectivoDe(idx, "entradas")
              : null,
            TotalSalidaEfectivo: resumenes[idx].resumenFinanciero.totales
              ? efectivoDe(idx, "salidas")
              : null,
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

    // Listado de cajas: con sucursalId se autoriza igual que el resto (acceso releído
    // de la base; una sucursal sin acceso es 403, nunca cae al listado "sin sucursal").
    // Sin sucursalId solo se listan las cajas históricas sin sucursal: únicamente
    // ADMINISTRADOR/SUPERADMIN. El historial por sucursales vive en GET /api/cajas.
    if (sucursalIdParam) {
      sucursalId = parsearSucursalId(sucursalIdParam);
      if (sucursalId === null) {
        throw createError.validation("La sucursal no es válida");
      }
    }
    await exigirConsultaDeCaja({
      tenantId,
      authUserId: user.id,
      sucursalId,
      esAdministrador: !!(isAdministrador || isSuperAdmin),
      noEncontrada: "Sucursal no encontrada",
    });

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

    // La sucursal es obligatoria: ya no se abre una caja "sin sucursal".
    const sucursalId = parsearSucursalId(
      req.nextUrl.searchParams.get("sucursalId"),
    );
    if (sucursalId === null) {
      throw createError.validation("Indicá la sucursal en la que abrís la caja");
    }

    // El body se valida antes de la transacción: no se toman locks por un pedido inválido.
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw createError.validation("El cuerpo de la solicitud no es un JSON válido");
    }
    const data = abrirCajaSchema.parse(body);

    // Una sola transacción: timeout de locks -> caja-config (compartido) ->
    // auth-usuario/auth-rol (compartidos) -> caja:{tenant}:{sucursal} (exclusivo)
    // -> validaciones -> alta. El orden es el único del plan (SPEC-CAJA-001).
    // `timeout` de 30 s: mayor que el lock_timeout de 5 s, que es el que corta primero.
    const resultado = await prisma.$transaction(
      async (tx) => {
        await configurarTimeoutLocks(tx);

        // La apertura LEE la modalidad: toma caja-config en modo COMPARTIDO. Quien la
        // cambia (T05/T05B) la toma exclusiva y espera a las aperturas en curso, pero
        // dos aperturas de sucursales distintas no se esperan entre sí.
        await bloquearClaveCompartida(tx, claveCajaConfig(tenantId));

        // Autorización (usuario y roles) y lock exclusivo de la sucursal; la caja
        // abierta se lee recién con los locks tomados.
        const sesion = await resolverSesionCaja(tx, {
          tenantId,
          usuarioId: usuario.Id,
          sucursalId,
        });
        const { autorizacion } = sesion;

        if (!autorizacion.sucursalDelTenant || !autorizacion.sucursalActiva) {
          throw createError.notFound("Sucursal no encontrada o inactiva");
        }
        if (!autorizacion.accesoSucursal) {
          throw createError.forbidden("No tienes acceso a la sucursal solicitada");
        }
        if (!autorizacion.operarCaja) {
          throw createError.forbidden(
            "No tenés permiso para abrir la caja en esta sucursal",
          );
        }

        // Modalidad efectiva de la sucursal, leída con el lock de configuración tomado.
        const modalidad = await resolverModalidadSucursal(tx, tenantId, sucursalId);
        if (!modalidad) {
          throw createError.notFound("Sucursal no encontrada o inactiva");
        }
        if (!modalidad.disponibleEnEtapa1) {
          throw createError.conflict(
            "La modalidad de caja por usuario todavía no está disponible. Cambiá la modalidad de la sucursal a Turno único o Compartida",
            { modalidad: modalidad.modalidadCajaEfectiva },
          );
        }

        // Una sola sesión por sucursal en TURNO_UNICO y COMPARTIDA (y CAJA-4 por sucursal).
        // Una caja propia abierta en OTRA sucursal no impide abrir esta.
        if (sesion.caja) return { cajaAbierta: sesion.caja, nuevaCaja: null };

        const nuevaCaja = await tx.caja.create({
          data: {
            TenantId: BigInt(tenantId),
            SucursalId: sucursalId,
            UsuarioAperturaId: usuario.Id,
            // Copia efectiva de la modalidad: no cambia durante la vida de la sesión.
            ModalidadCaja: modalidad.modalidadCajaEfectiva,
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
      },
      { timeout: 30000 },
    );

    const { cajaAbierta, nuevaCaja } = resultado;

    if (cajaAbierta) {
      const nombreApertura = nombreResponsable(cajaAbierta) ?? "otro usuario";
      const esPropia = cajaAbierta.UsuarioAperturaId === usuario.Id;
      const esCompartida = cajaAbierta.ModalidadCaja === "COMPARTIDA";

      // Aviso de advertencia solo en TURNO_UNICO (hay un turno anterior que cerrar);
      // anti-spam: solo si no hay una sin leer para esta caja.
      if (!esCompartida && !esPropia) {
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
      }

      const mensaje = esPropia
        ? "Ya tenés una caja abierta en esta sucursal."
        : esCompartida
          ? `Ya hay una caja compartida abierta por ${nombreApertura} en esta sucursal. Usá esa caja o pedile que la cierre.`
          : `Hay una caja abierta por ${nombreApertura}. Cerrá el turno anterior antes de abrir una nueva caja.`;

      // 409: la sucursal ya tiene su sesión. Se conserva `error` como texto y
      // `cajaAbierta` para la pantalla actual.
      return NextResponse.json(
        {
          error: mensaje,
          cajaAbierta: {
            Id: Number(cajaAbierta.Id),
            FechaApertura: cajaAbierta.FechaApertura,
            UsuarioApertura: nombreApertura,
            ModalidadCaja: cajaAbierta.ModalidadCaja,
          },
        },
        { status: 409 },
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

/** Nombre para mostrar de un usuario (persona del empleado, o el nombre de usuario). */
function nombreCompletoUsuario(usuario: {
  Nombre?: string | null;
  Persona_Empleado?: unknown;
} | null): string | null {
  if (!usuario) return null;
  // Persona_Empleado es 1 a 1 (objeto); se acepta también un arreglo (código viejo).
  const empleado = usuario.Persona_Empleado;
  const persona = (Array.isArray(empleado) ? empleado[0] : empleado) as
    | { Persona?: { Nombre: string; Apellido: string } | null }
    | null
    | undefined;
  if (persona?.Persona) {
    return `${persona.Persona.Nombre} ${persona.Persona.Apellido}`.trim();
  }
  return usuario.Nombre || null;
}

/**
 * PATCH /api/caja?accion=cerrar&sucursalId=... — cierre terminal de la caja de la
 * sucursal (SPEC-CAJA-001 T12).
 *
 * Body ordinario: `{ montoCierre, motivoDiferencia? }` (solo el responsable).
 * Body excepcional: además `{ cajaId, motivoCierreExcepcional }` (supervisión:
 * `caja_supervision` page+get+set, ADMINISTRADOR o SUPERADMIN).
 *
 * Una sola transacción (30 s): timeout de locks -> sesión (auth compartida y
 * `caja:{tenant}:{sucursal}` exclusivo) -> capacidad -> cobros pendientes de la
 * sucursal -> ledger completo -> integridad -> arqueo -> `updateMany` condicional
 * (`FechaCierre IS NULL`). Cualquier error aborta todo. Notificaciones y mail
 * salen DESPUÉS del commit y nunca hacen fallar el cierre.
 *
 * No se exige `caja:set` en `getAuthContext`: un supervisor con solo
 * `caja_supervision:set` puede cerrar excepcionalmente. La capacidad real se
 * decide en la transacción con permisos releídos de la base.
 */
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, user } = await getAuthContext({ req });

    const usuario = await prisma.usuario.findFirst({
      where: {
        AuthUserId: user.id,
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      select: { Id: true },
    });

    if (!usuario) {
      return NextResponse.json(
        { error: "Usuario no encontrado" },
        { status: 401 },
      );
    }

    const searchParams = req.nextUrl.searchParams;
    const accion = searchParams.get("accion");

    if (accion !== "cerrar") {
      return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
    }

    // La sucursal es obligatoria: ya no se cierra "sin sucursal" ni se cae a null.
    const sucursalId = parsearSucursalId(searchParams.get("sucursalId"));
    if (sucursalId === null) {
      throw createError.validation("Indicá la sucursal en la que cerrás la caja");
    }

    // El body se valida antes de la transacción: no se toman locks por un pedido inválido.
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw createError.validation("El cuerpo de la solicitud no es un JSON válido");
    }
    const data = cerrarCajaSchema.parse(body);
    const tipoCierre =
      data.cajaId !== undefined ? ("EXCEPCIONAL" as const) : ("ORDINARIO" as const);

    const resultado = await prisma.$transaction(
      async (tx) => {
        await configurarTimeoutLocks(tx);

        // Autorización (usuario y roles, compartidos) + lock exclusivo de la sucursal;
        // la caja abierta se lee recién con los locks tomados.
        const sesion = await resolverSesionCaja(tx, {
          tenantId,
          usuarioId: usuario.Id,
          sucursalId,
        });
        const { autorizacion, capacidades } = sesion;

        if (!autorizacion.sucursalDelTenant) {
          throw createError.notFound("Sucursal no encontrada");
        }
        if (!autorizacion.accesoSucursal) {
          throw createError.forbidden("No tienes acceso a la sucursal solicitada");
        }
        // Primero el permiso: quien no puede cerrar no se entera del estado de la caja.
        if (tipoCierre === "ORDINARIO" && !autorizacion.operarCaja) {
          throw createError.forbidden(
            "No tenés permiso para cerrar la caja de esta sucursal",
          );
        }
        if (tipoCierre === "EXCEPCIONAL" && !autorizacion.cierreExcepcional) {
          throw createError.forbidden(
            "No tenés permiso para el cierre excepcional de esta caja",
          );
        }

        const caja = sesion.caja;
        if (!caja) {
          throw createError.conflict("No hay una caja abierta en esta sucursal");
        }
        if (tipoCierre === "EXCEPCIONAL" && data.cajaId !== caja.Id) {
          throw createError.conflict(
            "La caja indicada no es la caja abierta de esta sucursal",
          );
        }
        if (!sesion.modalidadDisponible) {
          throw createError.conflict(
            "La modalidad de esta caja todavía no está disponible",
            { modalidad: sesion.modalidad },
          );
        }

        if (tipoCierre === "ORDINARIO" && !capacidades.cerrarOrdinariamente) {
          if (sesion.suspendida) {
            throw createError.forbidden(
              "La caja compartida está suspendida: el responsable ya no puede cerrarla. Pedí un cierre excepcional a supervisión",
              { motivo: "SESION_SUSPENDIDA" },
            );
          }
          throw createError.forbidden(
            `La caja está a cargo de ${nombreResponsable(caja) ?? "otro usuario"}: solo el responsable puede cerrarla. Si hace falta, pedí un cierre excepcional a supervisión`,
            { motivo: "NO_ES_RESPONSABLE" },
          );
        }
        if (tipoCierre === "EXCEPCIONAL" && !capacidades.cerrarExcepcionalmente) {
          throw createError.forbidden(
            "No tenés permiso para el cierre excepcional de esta caja",
          );
        }

        // Cobros pendientes de ESTA sucursal (tenant + sucursal). Los históricos sin
        // sucursal no bloquean: se informan aparte. V11: bloquean el cierre ordinario;
        // el excepcional (supervisión, motivo obligatorio) los exceptúa y los informa,
        // sin tocar sus estados.
        const pendientes =
          tipoCierre === "EXCEPCIONAL"
            ? await consultarPendientesCaja(tx, { tenantId, sucursalId })
            : await exigirSinPendientes(tx, { tenantId, sucursalId });

        // Ledger completo (sin límite de 50) sobre la misma transacción y con el lock tomado.
        const filasLeidas = await leerFilasMonetarias(tx, {
          tenantId,
          cajaId: caja.Id,
        });
        const agregado = construirAgregado(filasLeidas, {
          tenantId,
          cajaId: caja.Id,
          sucursalId: caja.SucursalId,
          montoInicial: caja.MontoInicial,
        });
        // Una asociación inconsistente bloquea el cierre ordinario y el excepcional.
        exigirIntegridadFinanciera(agregado);

        // Desfases contra DetalleCaja/acumuladores: se informan, nunca cambian el esperado.
        const detalleCaja = await tx.detalleCaja.findMany({
          where: {
            TenantId: BigInt(tenantId),
            CajaId: caja.Id,
            EstaEliminado: false,
          },
          select: { TipoPago: true, Monto: true },
        });
        const desfases = conciliarProyecciones(agregado.filas, {
          ...caja,
          DetalleCaja: detalleCaja,
        });

        // Arqueo: el motivo es obligatorio si contado y esperado difieren. La ganancia
        // comercial no entra.
        const arqueo = calcularArqueo({
          efectivoEsperado: agregado.efectivoEsperado,
          montoContado: data.montoCierre,
          motivoDiferencia: data.motivoDiferencia,
        });

        // Cierre condicional: sesión abierta de esta sucursal. 0 filas = otro cierre ya ganó.
        const r = await tx.caja.updateMany({
          where: {
            Id: caja.Id,
            TenantId: BigInt(tenantId),
            SucursalId: sucursalId,
            FechaCierre: null,
            UsuarioCierreId: null,
          },
          data: {
            FechaCierre: new Date(),
            UsuarioCierreId: usuario.Id,
            // MontoCierre sigue siendo el efectivo contado.
            MontoCierre: arqueo.montoContado,
            EfectivoEsperadoCierre: arqueo.efectivoEsperado,
            DiferenciaCierre: arqueo.diferencia,
            MotivoDiferencia: arqueo.motivoDiferencia,
            TipoCierre: tipoCierre,
            MotivoCierreExcepcional:
              tipoCierre === "EXCEPCIONAL"
                ? (data.motivoCierreExcepcional ?? "").trim()
                : null,
            ResumenFinancieroCierre: construirSnapshotV1(
              agregado,
            ) as unknown as Prisma.InputJsonValue,
            VersionResumenCierre: VERSION_RESUMEN_CIERRE,
          },
        });
        if (r.count === 0) throw createError.conflict("La caja ya fue cerrada");

        const cajaCerrada = await tx.caja.findUniqueOrThrow({
          where: { Id: caja.Id },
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

        return {
          cajaCerrada,
          arqueo,
          agregado,
          desfases,
          pendientesNoAsignados: pendientes.noAsignados,
          pendientesExceptuados: tipoCierre === "EXCEPCIONAL" ? pendientes.pendientes : 0,
        };
      },
      { timeout: 30000 },
    );

    const {
      cajaCerrada,
      arqueo,
      agregado,
      desfases,
      pendientesNoAsignados,
      pendientesExceptuados,
    } = resultado;

    // Después del commit: nada de esto hace fallar el cierre ya confirmado.
    // Marca como leídas las notificaciones de advertencia de la caja.
    try {
      await prisma.notificacion.updateMany({
        where: {
          TenantId: BigInt(tenantId),
          EntidadTipo: "CAJA",
          EntidadId: cajaCerrada.Id.toString(),
          Leida: false,
        },
        data: { Leida: true },
      });
    } catch (error) {
      console.error("[caja] No se pudieron marcar las notificaciones del cierre", error);
    }

    // Email "Caja cerrada" a los administradores (si está activado), en segundo plano.
    try {
      after(async () => {
        try {
          await enviarEmailCierreCaja(cajaCerrada.Id, BigInt(tenantId));
        } catch (error) {
          console.error("[caja] No se pudo enviar el email de cierre", error);
        }
      });
    } catch (error) {
      console.error("[caja] No se pudo programar el email de cierre", error);
    }

    return NextResponse.json({
      caja: {
        ...cajaCerrada,
        Id: Number(cajaCerrada.Id),
        TenantId: Number(cajaCerrada.TenantId),
        UsuarioAperturaId: Number(cajaCerrada.UsuarioAperturaId),
        UsuarioCierreId: Number(cajaCerrada.UsuarioCierreId),
        UsuarioCierre: cajaCerrada.Usuario_Caja_UsuarioCierreIdToUsuario
          ? {
              Id: Number(cajaCerrada.Usuario_Caja_UsuarioCierreIdToUsuario.Id),
              Nombre: cajaCerrada.Usuario_Caja_UsuarioCierreIdToUsuario.Nombre,
              NombreCompleto: nombreCompletoUsuario(
                cajaCerrada.Usuario_Caja_UsuarioCierreIdToUsuario,
              ),
            }
          : null,
      },
      arqueo: {
        efectivoEsperado: arqueo.efectivoEsperado,
        montoContado: arqueo.montoContado,
        diferencia: arqueo.diferencia,
        motivoDiferencia: arqueo.motivoDiferencia,
        tipoCierre: cajaCerrada.TipoCierre,
        motivoCierreExcepcional: cajaCerrada.MotivoCierreExcepcional ?? null,
      },
      // Mismo agregado que se guardó como snapshot v1 (más totales derivados).
      resumenFinanciero: {
        version: agregado.version,
        montoInicial: agregado.montoInicial,
        filas: agregado.filas,
        totales: agregado.totales,
        efectivoEsperado: agregado.efectivoEsperado,
        cuentaCorriente: agregado.cuentaCorriente,
      },
      // Informativos: no bloquean ni cambian el efectivo esperado.
      desfases,
      pendientesNoAsignados,
      // Pendientes de la sucursal que el cierre excepcional dejó sin cobrar.
      pendientesExceptuados,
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
