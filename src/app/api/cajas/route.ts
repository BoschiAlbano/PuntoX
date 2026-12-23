import { NextRequest, NextResponse } from "next/server";
import {
  parsePaginationParams,
  createPaginationResponse,
} from "@/lib/pagination";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import {
  GET_PERMISSIONS,
  PAGE_PERMISSIONS,
} from "@/lib/constants/permissions";
import { Prisma } from "../../../../prisma/generated/prisma";
import { calcularGananciaVentasCajas } from "@/lib/caja/ganancias";
import { z } from "zod";
import { consultarSesionCaja } from "@/lib/caja/sesionCaja";
import {
  parseFechaDesde,
  rangoDiaArgentina,
} from "@/lib/utils/rangoFechas";

const SOLO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Vacío o ausente = filtro no pedido. */
const sinValor = (v: unknown) =>
  v === null || v === undefined || String(v).trim() === "" ? undefined : v;

/** Enum que acepta minúsculas y mayúsculas (`abierta` y `ABIERTA`), normalizado a mayúsculas. */
const enumInsensible = <const T extends readonly [string, ...string[]]>(valores: T, nombre: string) =>
  z.preprocess(
    (v) => {
      const valor = sinValor(v);
      return typeof valor === "string" ? valor.trim().toUpperCase() : valor;
    },
    z.enum(valores, { error: `${nombre} no es válido` }).optional(),
  );

/** Id entero positivo (como texto) convertido a BigInt. */
const idFiltro = (nombre: string) =>
  z.preprocess(
    (v) => {
      const valor = sinValor(v);
      return typeof valor === "string" ? valor.trim() : valor;
    },
    z
      .string({ error: `${nombre} no es válido` })
      .regex(/^[1-9]\d{0,17}$/, `${nombre} no es válido`)
      .transform((v) => BigInt(v))
      .optional(),
  );

/**
 * Filtros del historial (querystring). `estado` conserva los valores en
 * minúscula del contrato anterior y acepta `ABIERTA`/`CERRADA`/`TODAS`.
 * Un valor desconocido es 400 (antes se ignoraba).
 */
const filtrosHistorialSchema = z.object({
  responsableId: idFiltro("El responsable"),
  usuarioCierreId: idFiltro("El usuario de cierre"),
  modalidad: enumInsensible(["TURNO_UNICO", "COMPARTIDA", "POR_USUARIO"], "La modalidad"),
  tipoCierre: enumInsensible(["ORDINARIO", "EXCEPCIONAL"], "El tipo de cierre"),
  estado: enumInsensible(["TODAS", "ABIERTA", "CERRADA"], "El estado"),
});

/** Fecha de un filtro; 400 si no se puede interpretar. */
function fechaDeFiltro(valor: string, nombre: string): Date {
  const fecha = parseFechaDesde(valor);
  if (Number.isNaN(fecha.getTime())) {
    throw createError.validation(`${nombre} no es una fecha válida`);
  }
  return fecha;
}

/**
 * Listado e historial de cajas (SPEC-CAJA-001 T14).
 *
 * Alcance: la caja se consulta con `caja:get` o con supervisión de consulta
 * (`caja_supervision` page+get); ADMINISTRADOR y SUPERADMIN ven todas las
 * sucursales de SU comercio. El resto, solo las sucursales que tiene asignadas.
 * Los permisos se releen de la base (el JWT y las cachés no son autoridad).
 * Solo lectura: no toma locks.
 *
 * Filtros (SPEC-CAJA-002 T09): `responsableId`, `modalidad`, `estado`,
 * `tipoCierre` y `usuarioCierreId`, validados con Zod y siempre dentro del
 * alcance por sucursal. Sin supervisión de consulta, las cajas POR_USUARIO de
 * otros no se listan. La ganancia de la página sale de una sola consulta.
 *
 * `Ganancia` es la proyección legacy de la caja (no es una ganancia real ni
 * dinero en efectivo): se devuelve por compatibilidad, las pantallas usan
 * `GananciaVentas`.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId, sucursalId: sucursalHeader } =
      await getAuthContext({ req });
    const tenantIdBig = BigInt(tenantId);

    const searchParams = req.nextUrl.searchParams;
    const pagination = parsePaginationParams(req);

    // Filtros
    const sucursalIdParam = searchParams.get("sucursalId");
    const q = searchParams.get("q"); // Nombre, Apellido, DNI
    // responsableId, modalidad, estado, tipoCierre y usuarioCierreId (Zod)
    const filtros = filtrosHistorialSchema.parse({
      responsableId: searchParams.get("responsableId"),
      usuarioCierreId: searchParams.get("usuarioCierreId"),
      modalidad: searchParams.get("modalidad"),
      tipoCierre: searchParams.get("tipoCierre"),
      estado: searchParams.get("estado"),
    });
    const fechaDesde = searchParams.get("fechaDesde");
    const fechaHasta = searchParams.get("fechaHasta");

    let sucursalSolicitada: bigint | null = null;
    if (sucursalIdParam) {
      const texto = sucursalIdParam.trim();
      if (!/^\d+$/.test(texto) || Number(texto) <= 0) {
        throw createError.validation("La sucursal no es válida");
      }
      sucursalSolicitada = BigInt(texto);
    }

    // Permisos efectivos desde la base. La sucursal de referencia no importa para
    // los permisos globales (rol, estado del usuario): sólo para sus flags de acceso.
    const { autorizacion } = await consultarSesionCaja(prisma, {
      tenantId: tenantIdBig,
      usuarioId,
      sucursalId: sucursalSolicitada ?? BigInt(sucursalHeader || 0),
    });
    const alcanceTotal = autorizacion.esAdministrador || autorizacion.esSuperAdmin;
    const permisos = autorizacion.permisos;
    // Supervisión de consulta (mismo criterio que `supervisarConsulta` de
    // `autorizacionCaja.ts`, sin atarlo a la sucursal de referencia).
    const supervisaConsulta =
      alcanceTotal ||
      (permisos.includes(PAGE_PERMISSIONS.CAJA_SUPERVISION) &&
        permisos.includes(GET_PERMISSIONS.CAJA_SUPERVISION));
    const puedeConsultar =
      autorizacion.usuarioActivo &&
      (supervisaConsulta || permisos.includes(GET_PERMISSIONS.CAJA));
    if (!puedeConsultar) {
      throw createError.forbidden("No tenés permiso para consultar las cajas");
    }

    // Construir filtro (siempre por comercio)
    const where: Prisma.CajaWhereInput = {
      TenantId: tenantIdBig,
      EstaEliminado: false,
    };

    if (alcanceTotal) {
      // Todas las sucursales del comercio (incluidas las dadas de baja: el
      // historial no se esconde). Si pide una, tiene que ser de este comercio.
      if (sucursalSolicitada !== null) {
        const sucursal = await prisma.sucursal.findFirst({
          where: { Id: sucursalSolicitada, TenantId: tenantIdBig },
          select: { Id: true },
        });
        if (!sucursal) throw createError.notFound("Sucursal no encontrada");
        where.SucursalId = sucursalSolicitada;
      }
    } else {
      const asignadas = await prisma.usuarioSucursal.findMany({
        where: {
          UsuarioId: BigInt(usuarioId),
          TenantId: tenantIdBig,
          Sucursal: { EstaEliminado: false, TenantId: tenantIdBig },
        },
        select: { SucursalId: true },
      });
      const idsAutorizados = asignadas.map((a) => a.SucursalId);
      if (sucursalSolicitada !== null) {
        if (!idsAutorizados.includes(sucursalSolicitada)) {
          return NextResponse.json(
            { error: "No tienes acceso a esta sucursal" },
            { status: 403 },
          );
        }
        where.SucursalId = sucursalSolicitada;
      } else {
        // Sin sucursal pedida: solo las asignadas, nunca todo el comercio.
        where.SucursalId = { in: idsAutorizados };
      }
    }

    // Sin supervisión, las cajas POR_USUARIO ajenas no se listan (spec: `caja:get`
    // no muestra cajas de otros). Va en el where, así `count` y `pagination`
    // coinciden, y se combina con AND: `responsableId` no lo puede saltear.
    if (!supervisaConsulta) {
      where.AND = [
        {
          OR: [
            { ModalidadCaja: { not: "POR_USUARIO" } },
            { UsuarioAperturaId: BigInt(usuarioId) },
          ],
        },
      ];
    }

    // Filtros del historial. Se suman al alcance de sucursal ya armado arriba:
    // ninguno lo puede ampliar.
    if (filtros.estado === "ABIERTA") {
      where.FechaCierre = null;
    } else if (filtros.estado === "CERRADA") {
      where.FechaCierre = { not: null };
    }
    if (filtros.responsableId !== undefined) {
      where.UsuarioAperturaId = filtros.responsableId;
    }
    if (filtros.usuarioCierreId !== undefined) {
      where.UsuarioCierreId = filtros.usuarioCierreId;
    }
    if (filtros.modalidad) where.ModalidadCaja = filtros.modalidad;
    if (filtros.tipoCierre) where.TipoCierre = filtros.tipoCierre;

    // Filtro por fecha (FechaApertura), en hora Argentina. Un "YYYY-MM-DD" en
    // fechaHasta incluye TODO ese día: límite superior exclusivo (00:00 del día
    // siguiente); una fecha-hora completa se respeta tal cual (inclusive).
    if (fechaDesde || fechaHasta) {
      const rango: Prisma.DateTimeFilter = {};
      if (fechaDesde) {
        rango.gte = fechaDeFiltro(fechaDesde, "fechaDesde");
      }
      if (fechaHasta) {
        const hasta = fechaDeFiltro(fechaHasta, "fechaHasta");
        if (SOLO_FECHA.test(fechaHasta)) {
          rango.lt = rangoDiaArgentina(hasta).hasta;
        } else {
          rango.lte = hasta;
        }
      }
      where.FechaApertura = rango;
    }

    // Filtro por búsqueda (Usuario Apertura)
    if (q) {
      where.Usuario_Caja_UsuarioAperturaIdToUsuario = {
        OR: [
          { Nombre: { contains: q, mode: "insensitive" } },
          {
            Persona_Empleado: {
              Persona: {
                OR: [
                  { Nombre: { contains: q, mode: "insensitive" } },
                  { Apellido: { contains: q, mode: "insensitive" } },
                  { Dni: { contains: q, mode: "insensitive" } },
                ],
              },
            },
          },
        ],
      };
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
                    Dni: true,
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

    // Helper para formatear nombre
    const formatearNombreUsuario = (usuario: any) => {
      if (!usuario) return null;
      const persona =
        usuario.Persona_Empleado?.[0]?.Persona ||
        usuario.Persona_Empleado?.Persona; // Prisma devuelve array o objeto dependiendo de la relación? Persona_Empleado es unique FK, pero en schema dice Persona_Empleado? @relation...
      // Revisando el schema: Usuario tiene `EmpleadoId`. `Persona_Empleado` es el related model.
      // En `route.ts` existente usaban `usuario.Persona_Empleado?.Persona`.
      // Pero en include use `Persona_Empleado: { select: ... }`.

      // Wait, en la query original:
      // Persona_Empleado: { select: { Persona: ... } }
      // Significa que usuario.Persona_Empleado es un objeto.

      if (persona) {
        return `${persona.Nombre} ${persona.Apellido}`.trim();
      }
      return usuario.Nombre || null;
    };

    // Una sola consulta para las cajas de la página (sin una por fila).
    const gananciasPorCaja = await calcularGananciaVentasCajas(
      cajas.map((c) => c.Id),
    );

    const data = cajas.map((c) => {
      const gananciaVentas = gananciasPorCaja.get(c.Id) ?? 0;

      return {
        ...c,
        Id: Number(c.Id),
        TenantId: Number(c.TenantId),
        SucursalId: c.SucursalId ? Number(c.SucursalId) : null,
        UsuarioAperturaId: Number(c.UsuarioAperturaId),
        UsuarioCierreId: c.UsuarioCierreId ? Number(c.UsuarioCierreId) : null,
        MontoInicial: Number(c.MontoInicial),
        MontoCierre: c.MontoCierre ? Number(c.MontoCierre) : null,
        TotalEntradaEfectivo: Number(c.TotalEntradaEfectivo),
        TotalSalidaEfectivo: Number(c.TotalSalidaEfectivo),
        TotalEntradaTarjeta: Number(c.TotalEntradaTarjeta),
        TotalSalidaTarjeta: Number(c.TotalSalidaTarjeta),
        TotalEntradaCheque: Number(c.TotalEntradaCheque),
        TotalSalidaCheque: Number(c.TotalSalidaCheque),
        TotalEntradaCtaCte: Number(c.TotalEntradaCtaCte),
        TotalSalidaCtaCte: Number(c.TotalSalidaCtaCte),
        TotalEntradaTransf: Number(c.TotalEntradaTransf),
        TotalSalidaTransf: Number(c.TotalSalidaTransf),
        Ganancia: Number(c.Ganancia),
        GananciaVentas: gananciaVentas,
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
      };
    });

    return NextResponse.json(createPaginationResponse(data, total, pagination));
  } catch (error) {
    return handleError(error);
  }
}
