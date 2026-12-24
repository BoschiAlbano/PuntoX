import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { requireSuperAdmin } from "@/lib/auth/requireSuperAdmin";
import { handleError } from "@/lib/errors/handler";
import { esMedioValido, leerMedioPorDefecto } from "@/lib/pagos/medios";

const savePreferenciasSchema = z.object({
  imprimir: z.boolean(),
  unificarRenglonesProducto: z.boolean(),
  // TIPO_PAGO 1 a 5, igual que el resto del sistema. El campo anterior
  // (tipoFormaPagoDefault, 0 a 3) cambió de nombre para que nunca se interprete mal.
  tipoFormaPagoPorDefectoVenta: z
    .number({ message: "Forma de pago inválida" })
    .refine(esMedioValido, "Forma de pago inválida"),
  facturaDescuentaStock: z.boolean(),
  presupuestoDescuentaStock: z.boolean(),
  remitoDescuentaStock: z.boolean(),
  ingresoManualCajaInicial: z.boolean(),
  puestoCajaSeparado: z.boolean(),
  activarRetiroDeCaja: z.boolean(),
  montoMaximoRetiroCaja: z
    .number()
    .min(0, "El monto máximo de retiro debe ser mayor o igual a 0"),
  activarBascula: z.boolean(),
  etiquetaPorPeso: z.boolean(),
  codigoBascula: z.string().nullable(),
  mostrarPreciosConIva: z.boolean(),
  abrirCajonEfectivo: z.boolean(),
  numerarPedidosPantalla: z.boolean(),
});

// Solo superadmin. El tenant sale de app_metadata (antes se leía de
// user_metadata, que el propio usuario puede modificar).

export async function GET() {
  const auth = await requireSuperAdmin();
  if (auth instanceof NextResponse) return auth;
  const { tenantId } = auth;

  try {
    // Obtener Configuracion vigente
    const configuracion = await prisma.configuracion.findFirst({
      where: {
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      orderBy: {
        Id: "desc",
      },
      select: {
        Imprimir: true,
        UnificarRenglonesIngresarMismoProducto: true,
        TipoFormaPagoPorDefectoVenta: true,
        FacturaDescuentaStock: true,
        PresupuestoDescuentaStock: true,
        RemitoDescuentaStock: true,
        IngresoManualCajaInicial: true,
        PuestoCajaSeparado: true,
        ActivarRetiroDeCaja: true,
        MontoMaximoRetiroCaja: true,
        ActivarBascula: true,
        EtiquetaPorPeso: true,
        CodigoBascula: true,
        MostrarPreciosConIva: true,
        AbrirCajonEfectivo: true,
        NumerarPedidosPantalla: true,
      },
    });

    if (!configuracion) {
      return NextResponse.json(
        {
          existsConfiguracion: false,
          error: "No existe configuración. Completa primero el Perfil del negocio.",
          code: "CONFIG_MISSING",
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        existsConfiguracion: true,
        imprimir: configuracion.Imprimir,
        unificarRenglonesProducto: configuracion.UnificarRenglonesIngresarMismoProducto,
        tipoFormaPagoPorDefectoVenta: leerMedioPorDefecto(configuracion.TipoFormaPagoPorDefectoVenta),
        facturaDescuentaStock: configuracion.FacturaDescuentaStock,
        presupuestoDescuentaStock: configuracion.PresupuestoDescuentaStock,
        remitoDescuentaStock: configuracion.RemitoDescuentaStock,
        ingresoManualCajaInicial: configuracion.IngresoManualCajaInicial,
        puestoCajaSeparado: configuracion.PuestoCajaSeparado,
        activarRetiroDeCaja: configuracion.ActivarRetiroDeCaja,
        montoMaximoRetiroCaja: Number(configuracion.MontoMaximoRetiroCaja),
        activarBascula: configuracion.ActivarBascula,
        etiquetaPorPeso: configuracion.EtiquetaPorPeso,
        codigoBascula: configuracion.CodigoBascula,
        mostrarPreciosConIva: configuracion.MostrarPreciosConIva ?? true,
        abrirCajonEfectivo: configuracion.AbrirCajonEfectivo ?? true,
        numerarPedidosPantalla: configuracion.NumerarPedidosPantalla ?? true,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    return handleError(error);
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireSuperAdmin();
  if (auth instanceof NextResponse) return auth;
  const { tenantId } = auth;

  const json = await req.json().catch(() => null);
  const parsed = savePreferenciasSchema.safeParse(json);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.issues },
      { status: 400 }
    );
  }

  const data = parsed.data;

  try {
    // Buscar Configuracion vigente
    const configuracionVigente = await prisma.configuracion.findFirst({
      where: {
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      orderBy: {
        Id: "desc",
      },
    });

    if (!configuracionVigente) {
      return NextResponse.json(
        {
          error: "No existe configuración. Completa primero el Perfil del negocio.",
          code: "CONFIG_MISSING",
        },
        { status: 404 }
      );
    }

    // Actualizar solo los campos de venta/caja/stock
    await prisma.configuracion.update({
      where: { Id: configuracionVigente.Id },
      data: {
        Imprimir: data.imprimir,
        UnificarRenglonesIngresarMismoProducto: data.unificarRenglonesProducto,
        TipoFormaPagoPorDefectoVenta: data.tipoFormaPagoPorDefectoVenta,
        FacturaDescuentaStock: data.facturaDescuentaStock,
        PresupuestoDescuentaStock: data.presupuestoDescuentaStock,
        RemitoDescuentaStock: data.remitoDescuentaStock,
        IngresoManualCajaInicial: data.ingresoManualCajaInicial,
        PuestoCajaSeparado: data.puestoCajaSeparado,
        ActivarRetiroDeCaja: data.activarRetiroDeCaja,
        MontoMaximoRetiroCaja: data.montoMaximoRetiroCaja,
        ActivarBascula: data.activarBascula,
        EtiquetaPorPeso: data.etiquetaPorPeso,
        CodigoBascula: data.codigoBascula,
        MostrarPreciosConIva: data.mostrarPreciosConIva,
        AbrirCajonEfectivo: data.abrirCajonEfectivo,
        NumerarPedidosPantalla: data.numerarPedidosPantalla,
      },
    });

    // Retornar datos actualizados
    const configuracion = await prisma.configuracion.findFirst({
      where: {
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      orderBy: {
        Id: "desc",
      },
      select: {
        Imprimir: true,
        UnificarRenglonesIngresarMismoProducto: true,
        TipoFormaPagoPorDefectoVenta: true,
        FacturaDescuentaStock: true,
        PresupuestoDescuentaStock: true,
        RemitoDescuentaStock: true,
        IngresoManualCajaInicial: true,
        PuestoCajaSeparado: true,
        ActivarRetiroDeCaja: true,
        MontoMaximoRetiroCaja: true,
        ActivarBascula: true,
        EtiquetaPorPeso: true,
        CodigoBascula: true,
        MostrarPreciosConIva: true,
        AbrirCajonEfectivo: true,
        NumerarPedidosPantalla: true,
      },
    });

    return NextResponse.json(
      {
        existsConfiguracion: true,
        imprimir: configuracion!.Imprimir,
        unificarRenglonesProducto: configuracion!.UnificarRenglonesIngresarMismoProducto,
        tipoFormaPagoPorDefectoVenta: leerMedioPorDefecto(configuracion!.TipoFormaPagoPorDefectoVenta),
        facturaDescuentaStock: configuracion!.FacturaDescuentaStock,
        presupuestoDescuentaStock: configuracion!.PresupuestoDescuentaStock,
        remitoDescuentaStock: configuracion!.RemitoDescuentaStock,
        ingresoManualCajaInicial: configuracion!.IngresoManualCajaInicial,
        puestoCajaSeparado: configuracion!.PuestoCajaSeparado,
        activarRetiroDeCaja: configuracion!.ActivarRetiroDeCaja,
        montoMaximoRetiroCaja: Number(configuracion!.MontoMaximoRetiroCaja),
        activarBascula: configuracion!.ActivarBascula,
        etiquetaPorPeso: configuracion!.EtiquetaPorPeso,
        codigoBascula: configuracion!.CodigoBascula,
        mostrarPreciosConIva: configuracion!.MostrarPreciosConIva ?? true,
        abrirCajonEfectivo: configuracion!.AbrirCajonEfectivo ?? true,
        numerarPedidosPantalla: configuracion!.NumerarPedidosPantalla ?? true,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    return handleError(error);
  }
}

