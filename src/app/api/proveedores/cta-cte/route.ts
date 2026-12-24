import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PERMISSIONS, GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import {
  TIPO_COMPROBANTE_COMPRA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { z } from "zod";
import { lineaPagoSchema } from "@/lib/validations/lineaPago.schema";
import { registrarPagoProveedor } from "@/lib/compras/registrarPagoProveedor";

export const pagoCtaCteProveedorSchema = z.object({
  proveedorId: z.number().int().positive(),
  monto: z
    .number()
    .positive()
    .max(999_999_999_999, "El monto no puede exceder el límite permitido"),
  formasPago: z.array(lineaPagoSchema("PAGO_PROVEEDOR", { controlarMedio: false })).min(1),
});

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PROVEEDORES,
    });

    const searchParams = req.nextUrl.searchParams;
    const proveedorIdStr = searchParams.get("proveedorId");

    if (!proveedorIdStr) {
      return NextResponse.json(
        { error: "Proveedor ID es requerido" },
        { status: 400 },
      );
    }

    const proveedorId = BigInt(proveedorIdStr);
    const tenantIdBigInt = BigInt(tenantId);

    // 1. Obtener compras (Facturas que aumentan la deuda/Haber desde la perspectiva del proveedor)
    const compras = await prisma.comprobante.findMany({
      where: {
        TenantId: tenantIdBigInt,
        EstaEliminado: false,
        Comprobante_Compra: {
          ProveedorId: proveedorId,
        },
        FormaPago: {
          some: {
            TipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
          },
        },
      },
      include: {
        FormaPago: {
          where: {
            TipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
          },
        },
        Movimiento: true,
        Comprobante_Compra: { select: { PedidoB2BId: true, Observacion: true } },
      },
    });

    // 2. Obtener Pagos al Proveedor (Tipo: 9, reducen la deuda)
    const pagos = await prisma.comprobante.findMany({
      where: {
        TenantId: tenantIdBigInt,
        EstaEliminado: false,
        TipoComprobante: TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
        Comprobante_CtaCteProveedor: {
          ProveedorId: proveedorId,
        },
      },
      include: {
        Movimiento: true,
      },
    });

    // 3. Notas de Crédito del proveedor (tipo 13, reducen la deuda). No tienen
    // Movimiento (no mueven caja): se leen directo del comprobante (SPEC-PROV-009 D9).
    const notasCredito = await prisma.comprobante.findMany({
      where: {
        TenantId: tenantIdBigInt,
        EstaEliminado: false,
        TipoComprobante: TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR,
        Comprobante_Compra: {
          ProveedorId: proveedorId,
        },
      },
      select: {
        Id: true,
        Fecha: true,
        Numero: true,
        Total: true,
        Comprobante_Compra: { select: { Observacion: true, PedidoB2BId: true } },
      },
    });

    const movimientos = [];

    // Por convención: Debe = Pagos efectuados (Reduce deuda) | Haber = Compras realizadas (Aumenta deuda)
    // O al revés: Saldos positivos = Deuda que tenemos con el proveedor.
    for (const c of compras) {
      const montoCtaCte = c.FormaPago.reduce(
        (sum: number, fp: any) => sum + Number(fp.Monto),
        0,
      );

      const base = c.Movimiento?.[0]?.Descripcion || `Compra #${c.Numero}`;
      // La descripción del movimiento ya puede traer la observación: no se repite
      const observacion = c.Comprobante_Compra?.Observacion;
      const descripcion =
        observacion && !base.includes(observacion) ? `${base} - ${observacion}` : base;
      const pedidoB2BId = c.Comprobante_Compra?.PedidoB2BId;

      movimientos.push({
        id: Number(c.Id),
        fecha: c.Fecha,
        tipo: "Compra",
        detalles: descripcion,
        debe: montoCtaCte, // Lo que incrementa la deuda (Debe para nosotros, Haber para el proveedor)
        haber: 0,
        // Compra que vino de un pedido del marketplace (link al pedido en la pantalla)
        ...(pedidoB2BId != null ? { pedidoB2BId: Number(pedidoB2BId) } : {}),
      });
    }

    for (const p of pagos) {
      const descripcion =
        p.Movimiento?.[0]?.Descripcion || `Pago #${p.Numero}`;

      movimientos.push({
        id: Number(p.Id),
        fecha: p.Fecha,
        tipo: "Pago",
        detalles: descripcion,
        debe: 0,
        haber: Number(p.Total), // Lo que reduce la deuda
      });
    }

    for (const nc of notasCredito ?? []) {
      const observacion = nc.Comprobante_Compra?.Observacion;
      movimientos.push({
        id: Number(nc.Id),
        fecha: nc.Fecha,
        tipo: "Nota de crédito",
        detalles: observacion
          ? `Nota de crédito #${nc.Numero} - ${observacion}`
          : `Nota de crédito #${nc.Numero}`,
        debe: 0,
        haber: Number(nc.Total), // Lo que reduce la deuda
        ...(nc.Comprobante_Compra?.PedidoB2BId != null
          ? { pedidoB2BId: Number(nc.Comprobante_Compra.PedidoB2BId) }
          : {}),
      });
    }

    // Ordenar cronológicamente
    movimientos.sort(
      (a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime(),
    );

    let saldo = 0;
    const items = movimientos.map((m) => {
      // Saldo positivo indica cuánta plata le debemos al proveedor
      saldo += m.debe - m.haber;
      return {
        ...m,
        saldo: parseFloat(saldo.toFixed(2)),
      };
    });

    return NextResponse.json({ items, saldoTotal: saldo }, { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const {
      tenantId,
      usuarioId: ctxUsuarioId,
      sucursalId: ctxSucursalId,
    } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PROVEEDORES,
    });
    const tenantIdBigInt = BigInt(tenantId);

    const usuario = await prisma.usuario.findFirst({
      where: { Id: BigInt(ctxUsuarioId), TenantId: tenantIdBigInt, EstaEliminado: false },
      select: {
        Id: true,
        EmpleadoId: true,
        Sucursales: {
          where: { EsDefault: true },
          select: { SucursalId: true },
          take: 1,
        },
      },
    });

    if (!usuario || !usuario.EmpleadoId) {
      return NextResponse.json(
        { error: "Usuario o empleado no encontrado" },
        { status: 400 },
      );
    }

    // La sucursal activa viene del header (ya validada); sin header, la por defecto
    const sucursalId = ctxSucursalId
      ? BigInt(ctxSucursalId)
      : usuario.Sucursales[0]?.SucursalId;
    if (!sucursalId) {
      return NextResponse.json({ error: "Sucursal no encontrada" }, { status: 400 });
    }

    const body = await req.json();
    const parsed = pagoCtaCteProveedorSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 },
      );
    }

    const { proveedorId, monto, formasPago } = parsed.data;
    const totalPago = formasPago.reduce((sum, fp) => sum + fp.monto, 0);

    if (Math.abs(totalPago - monto) > 0.01) {
      return NextResponse.json({ error: "Los pagos no cuadran" }, { status: 400 });
    }

    // La cuenta corriente es deuda, no plata: una deuda no se paga con otra deuda
    if (formasPago.some((fp) => fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE)) {
      return NextResponse.json(
        { error: "No se puede pagar una deuda con cuenta corriente" },
        { status: 400 },
      );
    }

    // El proveedor tiene que ser del comercio (puede estar dado de baja: se le puede pagar deuda igual).
    const proveedor = await prisma.proveedor.findFirst({
      where: { Id: BigInt(proveedorId), TenantId: tenantIdBigInt },
      select: { Id: true },
    });
    if (!proveedor) {
      return NextResponse.json({ error: "Proveedor no encontrado" }, { status: 404 });
    }

    // El pago (caja, numeración, movimientos) vive en registrarPagoProveedor()
    const resultado = await registrarPagoProveedor({
      tenantId: tenantIdBigInt,
      usuarioId: usuario.Id,
      empleadoId: usuario.EmpleadoId,
      sucursalId,
      proveedorId: BigInt(proveedorId),
      monto,
      formasPago,
    });

    return NextResponse.json(
      {
        success: true,
        comprobanteId: Number(resultado.Id),
        numero: resultado.Numero,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}
