/**
 * Pedidos B2B para facturar desde la caja (SPEC-PROV-006, D14, PD5).
 *
 * GET `caja:get`, solo comercios proveedores:
 * - sin `Id`: `{ data, pagination }` con los pedidos `PENDIENTE` o `EN_REVISION` cuyo depósito
 *   es la sucursal activa (`x-sucursal-id`), los más viejos primero. `?q=` busca por número
 *   (`PED-000123`, `123`) o por nombre del cliente. Sin sucursal activa, 400.
 * - con `?Id=` (y `paraVenta=true`): lo que el POS precarga en modo pedido (`datosParaVenta`);
 *   404 si el pedido no es del comercio o su depósito no es la sucursal activa.
 *
 * El comercio sale de la sesión; nunca del query string.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../../prisma/generated/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import { datosParaVenta } from "@/lib/pedidos/facturarPedido";
import { redondear2 } from "@/lib/marketplace/importes";
import { nombreDeUsuario, SELECT_NOMBRE_USUARIO } from "@/lib/preventa/preventistas";
import { formatearNumeroPedido, leerNumeroPedido } from "@/lib/pedidos/numero";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";

/** Estados en los que un pedido se puede facturar (T8). */
const ESTADOS_FACTURABLES = ["PENDIENTE", "EN_REVISION"] as const;

/** Lo que se lee del pedido para una fila de la lista. */
const selectFila = {
  Id: true,
  NumeroPedido: true,
  Origen: true,
  Estado: true,
  Total: true,
  CondicionPago: true,
  FormaEntrega: true,
  FechaCreacion: true,
  ReservaVenceEn: true,
  ReservaVencida: true,
  EntregadoEnCalle: true,
  FechaEntregaCalle: true,
  EntregadoPorUsuarioId: true,
  PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
} satisfies Prisma.PedidoB2BSelect;

/**
 * De los que ya entregó un preventista (SPEC-CALLE-002 D9): quién, cuándo y lo que cobró, que espera
 * la factura. No consulta nada si en la página no hay ninguno.
 */
async function entregasEnLaCalle(
  tenantId: bigint,
  pedidos: Prisma.PedidoB2BGetPayload<{ select: typeof selectFila }>[],
) {
  const entregados = pedidos.filter((p) => p.EntregadoEnCalle);
  if (entregados.length === 0) return new Map<bigint, object>();
  const [usuarios, cobros] = await Promise.all([
    prisma.usuario.findMany({
      where: { TenantId: tenantId, Id: { in: entregados.flatMap((p) => p.EntregadoPorUsuarioId ?? []) } },
      select: SELECT_NOMBRE_USUARIO,
    }),
    prisma.comprobante_CuentaCorriente.findMany({
      where: {
        PedidoB2BId: { in: entregados.map((p) => p.Id) },
        EsperaFactura: true,
        Comprobante: { TenantId: tenantId, EstaEliminado: false },
      },
      select: { PedidoB2BId: true, Comprobante: { select: { Total: true } } },
    }),
  ]);
  const nombres = new Map(usuarios.map((u) => [u.Id, nombreDeUsuario(u)]));
  return new Map(
    entregados.map((p) => [
      p.Id,
      {
        por: (p.EntregadoPorUsuarioId && nombres.get(p.EntregadoPorUsuarioId)) || "Preventista",
        fecha: p.FechaEntregaCalle,
        cobrado: redondear2(
          cobros
            .filter((c) => c.PedidoB2BId === p.Id)
            .reduce((suma, c) => suma + Number(c.Comprobante.Total), 0),
        ),
      },
    ]),
  );
}

/** Id (de pedido) del query string: solo dígitos (hasta 18) y mayor a 0; si no, null. */
function parsearId(valor: string | null): bigint | null {
  if (!valor || !/^\d{1,18}$/.test(valor.trim())) return null;
  const id = BigInt(valor.trim());
  return id > BigInt(0) ? id : null;
}

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CAJA,
      tipoComercio: "PROVEEDOR",
    });
    const ProveedorTenantId = BigInt(tenantId);

    if (!sucursalId) {
      throw createError.validation("Elegí la sucursal para ver los pedidos para facturar");
    }
    const DepositoId = BigInt(sucursalId);

    const params = req.nextUrl.searchParams;

    // Datos para el POS en modo pedido
    const idParam = params.get("Id");
    if (idParam !== null && idParam.trim() !== "") {
      const pedidoId = parsearId(idParam);
      if (pedidoId === null) throw createError.validation("El id del pedido no es válido");

      const delDeposito = await prisma.pedidoB2B.findFirst({
        where: { Id: pedidoId, ProveedorTenantId, DepositoId },
        select: { Id: true },
      });
      if (!delDeposito) throw createError.notFound("Pedido no encontrado");

      return NextResponse.json(await datosParaVenta(prisma, { tenantId, pedidoId }));
    }

    // Lista paginada
    const pagination = parsePaginationParams(req);
    const q = (params.get("q") ?? "").trim();
    const condiciones: Prisma.PedidoB2BWhereInput[] = [];
    if (q) {
      const numero = leerNumeroPedido(q);
      // Cada palabra tiene que estar en el nombre o en el apellido del cliente
      const porNombre: Prisma.PedidoB2BWhereInput = {
        PersonaCliente: {
          Persona: {
            AND: q
              .split(/\s+/)
              .filter(Boolean)
              .map((palabra) => ({
                OR: [
                  { Nombre: { contains: palabra, mode: "insensitive" as const } },
                  { Apellido: { contains: palabra, mode: "insensitive" as const } },
                ],
              })),
          },
        },
      };
      condiciones.push(numero === null ? porNombre : { OR: [{ NumeroPedido: numero }, porNombre] });
    }

    const where: Prisma.PedidoB2BWhereInput = {
      ProveedorTenantId,
      DepositoId,
      Estado: { in: [...ESTADOS_FACTURABLES] },
      ...(condiciones.length > 0 ? { AND: condiciones } : {}),
    };

    const [total, pedidos] = await Promise.all([
      prisma.pedidoB2B.count({ where }),
      prisma.pedidoB2B.findMany({
        where,
        orderBy: [{ FechaCreacion: "asc" }, { Id: "asc" }],
        skip: pagination.skip,
        take: pagination.limit,
        select: selectFila,
      }),
    ]);

    const entregas = await entregasEnLaCalle(ProveedorTenantId, pedidos);
    return NextResponse.json(
      createPaginationResponse(
        pedidos.map((p) => ({
          id: Number(p.Id),
          numeroTexto: formatearNumeroPedido(p.NumeroPedido),
          cliente: nombreCliente(p.PersonaCliente.Persona),
          origen: p.Origen,
          total: Number(p.Total),
          condicionPago: p.CondicionPago,
          formaEntrega: p.FormaEntrega,
          estado: p.Estado,
          fechaCreacion: p.FechaCreacion,
          reservaVenceEn: p.ReservaVenceEn,
          reservaVencida: p.ReservaVencida,
          ...(p.EntregadoEnCalle && { entregado: entregas.get(p.Id) }),
        })),
        total,
        pagination,
      ),
    );
  } catch (error) {
    return handleError(error);
  }
}
