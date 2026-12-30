/**
 * Cargas (hojas de carga) del proveedor (SPEC-PROV-008, D2 a D4, D14, R7, R8, R13, §5.2).
 *
 * - GET: el listado paginado (`?estado=&fecha=&zonaId=&page=&limit=`) o, con `?Id=`, el detalle de
 *   una carga con el total por artículo y las paradas (`&orden=rubro|ubicacion`).
 * - POST `{ pedidoIds, fecha, zonaRepartoId?, vehiculo?, choferEmpleadoId?, chofer?, observaciones? }`:
 *   arma la carga; cada pedido pasa a `EN_REPARTO` (T11).
 * - PATCH `{ id, accion }`: `AGREGAR` (`pedidoIds`), `QUITAR` (`pedidoId`), `ORDENAR` (`ordenIds`,
 *   los ids de los pedidos), `SALIR` ("Salió", la carga pasa a `EN_CURSO`) y `CHOFER`
 *   (`choferEmpleadoId` o `chofer`), hasta que se cierra.
 *
 * El comercio sale siempre de la sesión y toda lectura filtra por `TenantId` (R8). Cada operación
 * corre en una sola transacción: lo que hace se confirma junto o no queda nada. Las reglas (R7,
 * R13, depósito único, zona y chofer del comercio, estado de la carga) están en
 * `src/lib/entregas/carga.ts`; acá solo se valida el cuerpo y se arma la respuesta.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../../../prisma/generated/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import {
  agregarACarga,
  armarCarga,
  cambiarChofer,
  ordenarParadas,
  quitarDeCarga,
  salioCarga,
} from "@/lib/entregas/carga";
import { datosHojaDeCarga } from "@/lib/entregas/hoja";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse } from "@/lib/pagination";
import { fechaADb, fechaDeDb } from "@/lib/reparto/contexto";
import {
  armarCargaSchema,
  listarCargasQuerySchema,
  modificarCargaSchema,
} from "@/lib/validations/entregas.schema";

/** Armar una carga mueve varios pedidos: más margen que los 5 s de siempre. */
const OPCIONES_TX = { timeout: 30_000, maxWait: 10_000 } as const;

/** Parámetros de la query sin los que vienen vacíos (`?zonaId=` no es un filtro). */
function paramsDeLaQuery(req: NextRequest): Record<string, string> {
  return Object.fromEntries(
    [...req.nextUrl.searchParams].filter(([, valor]) => valor.trim() !== ""),
  );
}

/** Lo que se lee de cada carga para el listado. */
const SELECT_FILA_CARGA = {
  Id: true,
  Numero: true,
  Fecha: true,
  Estado: true,
  DepositoId: true,
  Deposito: { select: { Nombre: true } },
  ZonaRepartoId: true,
  ZonaReparto: { select: { Nombre: true } },
  Vehiculo: true,
  ChoferEmpleadoId: true,
  ChoferNombre: true,
  FechaSalida: true,
  FechaCierre: true,
  Paradas: { select: { Resultado: true } },
} satisfies Prisma.RepartoSelect;

/* ------------------------------ GET ------------------------------ */

/**
 * Listado: `{ data: [{ id, numero, fecha, estado, deposito: { id, nombre }, zona, vehiculo,
 * chofer, paradas, pendientes, fechaSalida, fechaCierre }], pagination }`, de la más nueva a la
 * más vieja. Con `?Id=`: `{ carga, totalPorArticulo, paradas }` de `datosHojaDeCarga()`; una carga
 * de otro comercio, 404.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.ENTREGAS,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);
    const query = listarCargasQuerySchema.parse(paramsDeLaQuery(req));

    if (query.Id !== undefined) {
      return NextResponse.json(
        await datosHojaDeCarga(prisma, {
          tenantId: TenantId,
          repartoId: query.Id,
          orden: query.orden,
        }),
      );
    }

    const where: Prisma.RepartoWhereInput = {
      TenantId,
      ...(query.estado && query.estado.length > 0 ? { Estado: { in: query.estado } } : {}),
      ...(query.fecha ? { Fecha: fechaADb(query.fecha) } : {}),
      ...(query.zonaId !== undefined ? { ZonaRepartoId: BigInt(query.zonaId) } : {}),
    };
    const { page, limit } = query;

    const [cargas, total] = await Promise.all([
      prisma.reparto.findMany({
        where,
        orderBy: [{ Fecha: "desc" }, { Numero: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: SELECT_FILA_CARGA,
      }),
      prisma.reparto.count({ where }),
    ]);

    // Choferes que son empleados: un solo pedido de nombres
    const empleadoIds = [
      ...new Set(
        cargas
          .filter((c) => !c.ChoferNombre && c.ChoferEmpleadoId !== null)
          .map((c) => c.ChoferEmpleadoId as bigint),
      ),
    ];
    const personas =
      empleadoIds.length > 0
        ? await prisma.persona.findMany({
            where: { Id: { in: empleadoIds }, TenantId },
            select: { Id: true, Nombre: true, Apellido: true },
          })
        : [];
    const nombrePorEmpleado = new Map(
      personas.map((p) => [p.Id.toString(), `${p.Nombre} ${p.Apellido}`.trim()]),
    );

    const data = cargas.map((c) => ({
      id: Number(c.Id),
      numero: c.Numero,
      fecha: fechaDeDb(c.Fecha),
      estado: c.Estado,
      deposito: { id: Number(c.DepositoId), nombre: c.Deposito.Nombre },
      zona:
        c.ZonaRepartoId !== null && c.ZonaReparto
          ? { id: Number(c.ZonaRepartoId), nombre: c.ZonaReparto.Nombre }
          : null,
      vehiculo: c.Vehiculo,
      chofer:
        c.ChoferNombre ??
        (c.ChoferEmpleadoId !== null
          ? (nombrePorEmpleado.get(c.ChoferEmpleadoId.toString()) ?? null)
          : null),
      paradas: c.Paradas.length,
      pendientes: c.Paradas.filter((p) => p.Resultado === "PENDIENTE").length,
      fechaSalida: c.FechaSalida,
      fechaCierre: c.FechaCierre,
    }));

    return NextResponse.json(createPaginationResponse(data, total, { page, limit }));
  } catch (error) {
    return handleError(error);
  }
}

/* ------------------------------ POST ------------------------------ */

/**
 * Arma la carga con los pedidos elegidos (201). Responde `{ id, numero, fecha, estado, paradas:
 * [{ pedidoId, orden }], pedidosConFechaNueva }`. Un pedido para retirar o ya en otra carga
 * abierta, 409; pedidos de depósitos distintos, 400; uno que no es del comercio, 404.
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.ENTREGAS,
      tipoComercio: "PROVEEDOR",
    });
    const datos = armarCargaSchema.parse(await req.json());

    const armado = await prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);
      return armarCarga(tx, {
        tenantId: BigInt(tenantId),
        usuarioId: BigInt(usuarioId),
        pedidoIds: datos.pedidoIds,
        fecha: datos.fecha,
        zonaRepartoId: datos.zonaRepartoId,
        vehiculo: datos.vehiculo,
        choferEmpleadoId: datos.choferEmpleadoId,
        choferNombre: datos.chofer,
        observaciones: datos.observaciones,
      });
    }, OPCIONES_TX);

    return NextResponse.json(
      {
        id: Number(armado.reparto.Id),
        numero: armado.reparto.Numero,
        fecha: datos.fecha,
        estado: armado.reparto.Estado,
        paradas: armado.paradas.map((p) => ({ pedidoId: Number(p.pedidoId), orden: p.orden })),
        pedidosConFechaNueva: armado.pedidosConFechaNueva.map(Number),
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}

/* ------------------------------ PATCH ------------------------------ */

/**
 * Cambia una carga. Una carga que ya salió o se cerró no admite `AGREGAR`, `QUITAR`, `ORDENAR` ni
 * `SALIR` (409); sin paradas, `SALIR` responde 400; una carga de otro comercio, 404.
 */
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.ENTREGAS,
      tipoComercio: "PROVEEDOR",
    });
    const datos = modificarCargaSchema.parse(await req.json());
    const TenantId = BigInt(tenantId);
    const UsuarioId = BigInt(usuarioId);

    const resultado = await prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);
      switch (datos.accion) {
        case "AGREGAR": {
          const r = await agregarACarga(tx, {
            tenantId: TenantId,
            usuarioId: UsuarioId,
            repartoId: datos.id,
            pedidoIds: datos.pedidoIds,
          });
          return {
            id: datos.id,
            paradas: r.paradas.map((p) => ({ pedidoId: Number(p.pedidoId), orden: p.orden })),
            pedidosConFechaNueva: r.pedidosConFechaNueva.map(Number),
          };
        }
        case "QUITAR": {
          const r = await quitarDeCarga(tx, {
            tenantId: TenantId,
            usuarioId: UsuarioId,
            repartoId: datos.id,
            pedidoId: datos.pedidoId,
          });
          return { id: datos.id, pedidoId: datos.pedidoId, estadoDevuelto: r.estadoDevuelto };
        }
        case "ORDENAR": {
          const r = await ordenarParadas(tx, {
            tenantId: TenantId,
            repartoId: datos.id,
            ordenIds: datos.ordenIds,
          });
          return {
            id: datos.id,
            paradas: r.paradas.map((p) => ({ pedidoId: Number(p.pedidoId), orden: p.orden })),
          };
        }
        case "SALIR": {
          const r = await salioCarga(tx, { tenantId: TenantId, repartoId: datos.id });
          return {
            id: Number(r.repartoId),
            numero: r.numero,
            estado: "EN_CURSO" as const,
            fechaSalida: r.fechaSalida,
          };
        }
        case "CHOFER": {
          await cambiarChofer(tx, {
            tenantId: TenantId,
            repartoId: datos.id,
            choferEmpleadoId: datos.choferEmpleadoId,
            choferNombre: datos.chofer,
          });
          return { id: datos.id };
        }
      }
    }, OPCIONES_TX);

    return NextResponse.json(resultado);
  } catch (error) {
    return handleError(error);
  }
}
