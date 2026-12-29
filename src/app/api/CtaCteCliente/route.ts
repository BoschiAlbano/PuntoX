import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { registrarPagoCuentaCorriente } from "@/lib/services/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import {
  estadoCuentaCorriente,
  hoyArgentina,
  leerMovimientosCtaCte,
  TIPOS_DEBE_CTA_CTE,
} from "@/lib/cuentaCorriente";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { nombreDeUsuario, SELECT_NOMBRE_USUARIO } from "@/lib/preventa/preventistas";
import { pagoCtaCteSchema } from "@/lib/validations/pagoCtaCte.schema";

/** Nombre del tipo de comprobante en la pantalla (los que no tienen uno propio figuran como "Venta"). */
function nombreTipo(tipoComprobante: number): string {
  switch (tipoComprobante) {
    case TIPO_COMPROBANTE_VENTA.FACTURA_A:
      return "Factura A";
    case TIPO_COMPROBANTE_VENTA.FACTURA_B:
      return "Factura B";
    case TIPO_COMPROBANTE_VENTA.FACTURA_C:
      return "Factura C";
    case TIPO_COMPROBANTE_VENTA.NOTA_DEBITO:
      return "Nota de Débito";
    case TIPO_COMPROBANTE_VENTA.NOTA_CREDITO:
      return "Nota de Crédito";
    case TIPO_COMPROBANTE_VENTA.DEVOLUCION:
      return "Devolución";
    case TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE:
      return "Pago";
    default:
      return "Venta";
  }
}

/**
 * Cuenta corriente de un cliente: movimientos con saldo acumulado, resumen (saldo,
 * vencido, días de atraso, cobros en espera) y facturas pendientes para aplicar un cobro.
 * Todo sale de `src/lib/cuentaCorriente/` (SPEC-CTA-001, R1): la ruta no suma nada.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CLIENTES,
    });

    const searchParams = req.nextUrl.searchParams;
    const clienteIdStr = searchParams.get("clienteId");

    if (!clienteIdStr) {
      return NextResponse.json(
        { error: "Cliente ID es requerido" },
        { status: 400 },
      );
    }

    const clienteId = BigInt(clienteIdStr);
    const tenantIdBigInt = BigInt(tenantId);

    // 1. Movimientos y estado: la lectura única filtra por el comercio de la sesión (R7)
    const movimientos =
      (await leerMovimientosCtaCte(prisma, tenantIdBigInt, [clienteId])).get(
        clienteId.toString(),
      ) ?? [];
    const estado = estadoCuentaCorriente(movimientos, hoyArgentina());

    // 2. Datos para mostrar (tipo, número, descripción): no entran en ningún cálculo
    const datos = movimientos.length
      ? await prisma.comprobante.findMany({
          where: {
            TenantId: tenantIdBigInt,
            EstaEliminado: false,
            Id: { in: [...new Set(movimientos.map((m) => BigInt(m.comprobanteId)))] },
          },
          select: {
            Id: true,
            Numero: true,
            TipoComprobante: true,
            Movimiento: { select: { Descripcion: true } },
            Comprobante_CuentaCorriente: {
              select: {
                RendicionCalle: {
                  select: { Estado: true, Usuario: { select: SELECT_NOMBRE_USUARIO } },
                },
                PedidoB2B: { select: { NumeroPedido: true } },
              },
            },
          },
        })
      : [];
    const datosPorId = new Map(datos.map((d) => [Number(d.Id), d]));

    const estadoPagoPorId = new Map(estado.estadosPago.map((e) => [e.comprobanteId, e]));
    const pendientePorId = new Map(estado.pendientes.map((p) => [p.comprobanteId, p]));

    // 3. Línea de tiempo por fecha (el orden de la lectura desempata) con el saldo acumulado
    const ordenados = [...movimientos].sort(
      (a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime(),
    );
    let acumuladoCentavos = 0;
    const items = ordenados.map((m) => {
      const dato = datosPorId.get(m.comprobanteId);
      const esDebe = m.tipo === "DEBE";
      const esCobro = dato?.TipoComprobante === TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE;
      acumuladoCentavos += Math.round(m.monto * 100) * (esDebe ? 1 : -1);

      const estadoPago = esDebe ? estadoPagoPorId.get(m.comprobanteId) : undefined;
      const pendiente = esDebe ? pendientePorId.get(m.comprobanteId) : undefined;
      const { RendicionCalle: rendicion, PedidoB2B: pedido } = dato?.Comprobante_CuentaCorriente ?? {};
      return {
        id: m.comprobanteId,
        fecha: m.fecha,
        tipo: dato ? nombreTipo(dato.TipoComprobante) : esCobro ? "Pago" : "Venta",
        detalles: dato?.Movimiento?.[0]?.Descripcion || `Comp. #${dato?.Numero ?? m.comprobanteId}`,
        debe: esDebe ? m.monto : 0,
        haber: esDebe ? 0 : m.monto,
        saldo: acumuladoCentavos / 100,
        // Solo los movimientos del debe tienen vencimiento, pendiente y estado de pago
        vencimiento: esDebe ? m.vencimiento : null,
        pendiente: esDebe ? (estadoPago?.pendiente ?? 0) : null,
        estadoPago: esDebe ? (estadoPago?.estado ?? null) : null,
        vencida: pendiente?.vencida ?? false,
        // Solo los cobros pueden esperar una factura o estar aplicados a una (D8, D10)
        esperaFactura: m.esperaFactura ?? false,
        facturaImputadaId: m.facturaImputadaId ?? null,
        // Lo cobró alguien en la calle (SPEC-CALLE-003): hasta que la caja lo recibe, está a rendir
        ...(rendicion && {
          cobradoEnLaCalle: {
            por: nombreDeUsuario(rendicion.Usuario),
            aRendir: rendicion.Estado !== "RECIBIDA",
            pedido: pedido ? formatearNumeroPedido(pedido.NumeroPedido) : null,
          },
        }),
      };
    });

    // 4. Facturas con algo pendiente, para el selector "Aplicar a la factura" (D8)
    const fechaPorId = new Map(movimientos.map((m) => [m.comprobanteId, m.fecha]));
    const facturasPendientes = estado.pendientes.map((p) => {
      const dato = datosPorId.get(p.comprobanteId);
      return {
        id: p.comprobanteId,
        tipo: dato ? nombreTipo(dato.TipoComprobante) : "Venta",
        numero: dato?.Numero ?? null,
        fecha: fechaPorId.get(p.comprobanteId) ?? null,
        pendiente: p.pendiente,
        vencimiento: p.vencimiento,
        vencida: p.vencida,
      };
    });

    return NextResponse.json(
      {
        items,
        saldoTotal: estado.saldo,
        resumen: {
          saldo: estado.saldo,
          vencido: estado.vencido,
          diasAtraso: estado.diasAtraso,
          enEspera: estado.enEspera,
        },
        facturasPendientes,
      },
      { status: 200 },
    );
  } catch (error) {
    return handleError(error);
  }
}

/**
 * Valida la factura a la que se aplica un cobro (D8): del comercio de la sesión, de un tipo
 * que suma al debe, con parte en cuenta corriente de este cliente y algo pendiente.
 * Lee con `leerMovimientosCtaCte(tx, ...)`, así que el cliente y el comercio salen del mismo
 * cálculo de la cuenta corriente. Si no cumple, 400.
 */
async function validarFacturaImputada(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  tenantId: bigint,
  clienteId: bigint,
  facturaId: bigint,
) {
  const factura = await tx.comprobante.findFirst({
    where: { Id: facturaId, TenantId: tenantId, EstaEliminado: false },
    select: { Id: true, TipoComprobante: true },
  });
  if (!factura) {
    throw createError.validation("La factura elegida no existe");
  }
  if (!TIPOS_DEBE_CTA_CTE.includes(factura.TipoComprobante)) {
    throw createError.validation("El comprobante elegido no es una factura que sume a la cuenta corriente");
  }

  const movimientos =
    (await leerMovimientosCtaCte(tx, tenantId, [clienteId])).get(clienteId.toString()) ?? [];
  const estado = estadoCuentaCorriente(movimientos, hoyArgentina());
  const deLaFactura = estado.estadosPago.find((e) => e.comprobanteId === Number(facturaId));
  if (!deLaFactura) {
    throw createError.validation("La factura elegida no tiene deuda en la cuenta corriente de este cliente");
  }
  if (deLaFactura.pendiente <= 0) {
    throw createError.validation("La factura elegida ya está pagada");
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
      permission: SET_PERMISSIONS.CLIENTES,
    });
    const tenantIdBigInt = BigInt(tenantId);

    const usuario = await prisma.usuario.findFirst({
      where: { Id: BigInt(ctxUsuarioId), TenantId: tenantIdBigInt, EstaEliminado: false },
      select: {
        Id: true,
        EmpleadoId: true,
        Sucursales: {
          where: {
            EsDefault: true,
          },
          select: {
            EsDefault: true,
            SucursalId: true,
          },
          take: 1,
        },
      },
    });

    if (!usuario) {
      return NextResponse.json(
        { error: "Usuario no encontrado" },
        { status: 401 },
      );
    }

    // La sucursal activa viene del header (ya validada); sin header, la por defecto
    const sucursalId = ctxSucursalId
      ? BigInt(ctxSucursalId)
      : usuario.Sucursales[0]?.SucursalId;
    if (!sucursalId) {
      return NextResponse.json(
        { error: "El usuario no tiene una sucursal por defecto asignada" },
        { status: 400 },
      );
    }

    if (!usuario.EmpleadoId) {
      return NextResponse.json(
        {
          error:
            "El usuario no tiene un empleado asociado para registrar pagos.",
        },
        { status: 400 },
      );
    }

    // Parse Body
    const body = await req.json();
    const parsed = pagoCtaCteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 },
      );
    }

    const { clienteId, monto, formasPago, facturaImputadaId } = parsed.data;

    // Validate Total Matches FormasPago
    const totalPago = formasPago.reduce((sum, fp) => sum + fp.monto, 0);
    // Allow small float diff
    if (Math.abs(totalPago - monto) > 0.01) {
      return NextResponse.json(
        {
          error: `El total de formas de pago (${totalPago}) no coincide con el monto (${monto})`,
        },
        { status: 400 },
      );
    }

    // La cuenta corriente es deuda, no plata: una deuda no se cobra con otra deuda (CTA-PAY-02)
    if (formasPago.some((fp) => fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE)) {
      return NextResponse.json(
        { error: "No se puede cobrar una deuda con cuenta corriente" },
        { status: 400 },
      );
    }

    // El cliente tiene que ser del comercio (la relación Persona lleva el TenantId).
    const cliente = await prisma.persona_Cliente.findFirst({
      where: { Id: BigInt(clienteId), Persona: { TenantId: tenantIdBigInt } },
      select: { Id: true },
    });
    if (!cliente) {
      return NextResponse.json({ error: "Cliente no encontrado" }, { status: 404 });
    }

    // Recibo de cuenta corriente del cliente
    const tipoComprobante = TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE;

    const resultado = await prisma.$transaction(
      async (tx) => {
        // Timeout de locks, autorización (caja:set + clientes:set) y lock de la caja de la
        // sucursal (403/409). Va antes que el contador: el orden de locks es único.
        await configurarTimeoutLocks(tx);
        const { caja } = await exigirCajaParaEscritura(
          tx,
          { tenantId: tenantIdBigInt, usuarioId: usuario.Id, sucursalId },
          { permisoDominio: SET_PERMISSIONS.CLIENTES },
        );

        // Factura elegida (D8): se valida con el mismo cálculo de la cuenta corriente, sin lock (PD4)
        if (facturaImputadaId !== undefined) {
          await validarFacturaImputada(tx, tenantIdBigInt, BigInt(clienteId), BigInt(facturaImputadaId));
        }

        // Número del recibo: el servicio toma el lock del contador dentro de esta transacción.
        const numero = await getNextNumeroComprobante(
          tenantIdBigInt,
          tipoComprobante,
          sucursalId,
          tx,
        );

        // Registrar el pago
        return registrarPagoCuentaCorriente(
          tx,
          tenantIdBigInt,
          usuario.Id,
          usuario.EmpleadoId!,
          sucursalId,
          caja.Id,
          clienteId,
          monto,
          formasPago,
          numero,
          facturaImputadaId !== undefined
            ? { facturaImputadaId: BigInt(facturaImputadaId) }
            : undefined,
        );
      },
      { timeout: 30000 },
    );

    return NextResponse.json(
      {
        success: true,
        message: "Pago registrado exitosamente",
        comprobanteId: Number(resultado.Id),
        numero: resultado.Numero,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}
