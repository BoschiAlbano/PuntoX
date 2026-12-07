import { z } from "zod";

export const detalleCompraSchema = z.object({
  articuloId: z.number().int().positive(),
  codigo: z.string(),
  descripcion: z.string(),
  cantidad: z.number().positive(),
  costoUnitario: z.number().nonnegative(),
  subtotal: z.number().nonnegative(),
  preciosListaActualizados: z.array(z.object({
    ListaPrecioId: z.number().int().positive(),
    PorcentajeGanancia: z.number().min(0),
    PrecioFinal: z.number().min(0),
  })).optional().default([]),
});

export const createCompraSchema = z.object({
  proveedorId: z
    .number()
    .int()
    .positive({ message: "Debe seleccionar un proveedor" }),
  detalles: z
    .array(detalleCompraSchema)
    .min(1, "Debe agregar al menos un producto"),
  formasPago: z
    .array(
      z.object({ tipoPago: z.number().int(), monto: z.number().positive() }),
    )
    .min(1, "Debe agregar al menos una forma de pago"),
  fecha: z.string(),
});

/** Body de una compra ya validado (con los defaults aplicados). */
export type CompraInput = z.output<typeof createCompraSchema>;
