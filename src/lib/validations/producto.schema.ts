import { z } from "zod";
import { TiposVenta } from "../../../prisma/generated/prisma";
import { redondearCantidad } from "../stock/cantidad";

/**
 * Cantidad de stock: se redondea a 3 decimales sin error (SPEC-STOCK-002, D8).
 * `overwrite` no cambia el tipo del esquema, a diferencia de `transform`.
 */
const cantidadStock = () => z.number().overwrite(redondearCantidad);

/**
 * Los productos vendidos por PESO admiten cantidades decimales en sus escalas
 * de promoción (ej. "a partir de 3,550kg"); el resto exige cantidades enteras.
 */
function validarPromocionesCantidad(
  data: { TipoVenta?: TiposVenta; PromocionesCantidad?: { Cantidad: number }[] },
  ctx: z.RefinementCtx
) {
  const esPeso = data.TipoVenta === TiposVenta.PESO;
  data.PromocionesCantidad?.forEach((promo, index) => {
    if (!esPeso && !Number.isInteger(promo.Cantidad)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "La cantidad debe ser un número entero para productos por unidad",
        path: ["PromocionesCantidad", index, "Cantidad"],
      });
    }
    if (!esPeso && promo.Cantidad < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "La cantidad debe ser mayor o igual a 2",
        path: ["PromocionesCantidad", index, "Cantidad"],
      });
    }
  });
}

/** Nombre de una marca, rubro o unidad que se crea junto con el artículo (SPEC-ART-001 D9). */
const nombreNuevo = () =>
  z
    .string()
    .trim()
    .min(1, { message: "El nombre no puede estar vacío" })
    .max(250, { message: "El nombre no puede superar los 250 caracteres" })
    .optional();

/** Cada referencia del alta: el id de una existente o el nombre de una nueva, nunca las dos. */
const REFERENCIAS_ALTA = [
  { id: "MarcaId", nueva: "MarcaNueva", falta: "Seleccione una marca" },
  { id: "RubroId", nueva: "RubroNuevo", falta: "Seleccione un rubro" },
  { id: "UnidadMedidaId", nueva: "UnidadNueva", falta: "Seleccione una unidad de medida" },
] as const;

export const createProductoSchema = z.object({
  // Relaciones (IDs) - Se esperan números mayores a 0
  MarcaId: z
    .number()
    .int({ message: "MarcaId debe ser un entero" })
    .min(1, { message: "Seleccione una marca" })
    .optional(),
  RubroId: z
    .number()
    .int({ message: "RubroId debe ser un entero" })
    .min(1, { message: "Seleccione un rubro" })
    .optional(),
  UnidadMedidaId: z
    .number()
    .int({ message: "UnidadMedidaId debe ser un entero" })
    .min(1, { message: "Seleccione una unidad de medida" })
    .optional(),
  IvaId: z
    .number()
    .int({ message: "IvaId debe ser un entero" })
    .min(1, { message: "Seleccione un IVA" }),
  // En lugar del Id, si todavía no existe en el comercio
  MarcaNueva: nombreNuevo(),
  RubroNuevo: nombreNuevo(),
  UnidadNueva: nombreNuevo(),

  // Identificación
  Codigo: z.number().int({ message: "El código debe ser un número entero" }),
  CodigoBarra: z
    .string({ message: "El código de barras debe ser texto" })
    .trim()
    .min(1, { message: "El código de barras es obligatorio" })
    .max(100, {
      message: "El código de barras no puede superar los 100 caracteres",
    }),
  // true si el código fue autogenerado (no es un código de barra real)
  CodigoBarraGenerado: z.boolean().optional().default(false),
  Abreviatura: z.string().max(20).optional().nullable(),

  // Descripción
  Descripcion: z
    .string({ message: "La descripción debe ser texto" })
    .min(1, { message: "La descripción es obligatoria" })
    .max(250, { message: "La descripción no puede superar los 250 caracteres" })
    .trim(),
  Detalle: z.string().max(500).optional().nullable(),
  Ubicacion: z.string().max(500).optional().nullable(),

  // Configuración de Venta
  ActivarLimiteVenta: z.boolean().default(false),
  LimiteVenta: cantidadStock().min(0).default(0),
  ActivarHoraVenta: z.boolean().default(false),
  // Las horas suelen venir como string "HH:mm" del input type="time" o ISO Dates
  HoraLimiteVentaDesde: z.string().optional().nullable(),
  HoraLimiteVentaHasta: z.string().optional().nullable(),
  TipoVenta: z.nativeEnum(TiposVenta).default(TiposVenta.UNIDAD),

  // Stock
  PermiteStockNegativo: z.boolean().default(false),
  DescuentaStock: z.boolean().default(true),
  StockMinimo: cantidadStock().min(0).default(0),
  VencimientoDias: z.number().int().min(0).default(0),

  Stock: cantidadStock().min(0).default(0),

  // Estado
  EstaEliminado: z.boolean().default(false),

  // Imagen (Opcional, puede ser base64)
  Foto: z.any().optional(), // Se valida aparte o se procesa como Buffer

  EsCombo: z.boolean().optional(),
  ComponentesCombo: z.array(
    z.object({
      Id: z.number().optional(),
      ComponenteId: z.number().int(),
      CantidadRequerida: z.number().positive(),
    })
  ).optional(),

  PrecioCosto: z.number({ message: "El precio de costo debe ser un número" }).min(0).default(0),
  PreciosLista: z.array(
    z.object({
      ListaPrecioId: z.number().int(),
      PorcentajeGanancia: z.number().min(0),
      PrecioFinal: z.number().min(0),
    })
  ).default([]),
  PromocionesCantidad: z.array(
    z.object({
      Id: z.number().optional(),
      Cantidad: z.number().positive(),
      DescuentoPorcentaje: z.number().min(0).max(100).default(0),
      EstaActiva: z.boolean().default(true),
    })
  ).optional().default([]),
}).superRefine((data, ctx) => {
  validarPromocionesCantidad(data, ctx);
  for (const { id, nueva, falta } of REFERENCIAS_ALTA) {
    if ((data[id] === undefined) !== (data[nueva] === undefined)) continue;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: data[id] === undefined ? falta : "Elegí una existente o escribí una nueva, no las dos",
      path: [id],
    });
  }
});

export const updateProductoSchemaBase = z.object({
  Id: z.number().int({ message: "Id debe ser un entero" }),
  // Relaciones (IDs) - Se esperan números
  MarcaId: z.number().int({ message: "MarcaId debe ser un entero" }).optional(),
  RubroId: z.number().int({ message: "RubroId debe ser un entero" }).optional(),
  UnidadMedidaId: z
    .number()
    .int({ message: "UnidadMedidaId debe ser un entero" })
    .optional(),
  IvaId: z.number().int({ message: "IvaId debe ser un entero" }).optional(),

  // Identificación
  Codigo: z
    .number()
    .int({ message: "El código debe ser un número entero" })
    .optional(),
  CodigoBarra: z
    .string({ message: "El código de barras debe ser texto" })
    .trim()
    .min(1, { message: "El código de barras es obligatorio" })
    .max(100, {
      message: "El código de barras no puede superar los 100 caracteres",
    })
    .optional(),
  CodigoBarraGenerado: z.boolean().optional(),
  Abreviatura: z.string().max(20).optional().nullable(),

  // Descripción
  Descripcion: z
    .string({ message: "La descripción debe ser texto" })
    .min(1, { message: "La descripción es obligatoria" })
    .max(250, { message: "La descripción no puede superar los 250 caracteres" })
    .trim()
    .optional(),
  Detalle: z.string().max(500).optional().nullable(),
  Ubicacion: z.string().max(500).optional().nullable(),

  // Precios
  PrecioCosto: z.number().min(0).optional(),
  PreciosLista: z.array(
    z.object({
      ListaPrecioId: z.number().int(),
      PorcentajeGanancia: z.number().min(0),
      PrecioFinal: z.number().min(0),
    })
  ).optional(),
  // Configuración de Venta
  ActivarLimiteVenta: z.boolean().optional(),
  LimiteVenta: cantidadStock().min(0).optional(),
  ActivarHoraVenta: z.boolean().optional(),
  // Las horas suelen venir como string "HH:mm" del input type="time" o ISO Dates
  HoraLimiteVentaDesde: z.string().optional().nullable(),
  HoraLimiteVentaHasta: z.string().optional().nullable(),
  TipoVenta: z.nativeEnum(TiposVenta).optional(),

  // Stock
  PermiteStockNegativo: z.boolean().optional(),
  DescuentaStock: z.boolean().optional(),
  StockMinimo: cantidadStock().min(0).optional(),
  VencimientoDias: z.number().int().min(0).optional(),

  Stock: cantidadStock().optional(),
  // Stock con el que el navegador abrió el formulario: el servidor aplica solo la diferencia
  StockAnterior: cantidadStock().optional(),

  // Estado
  EstaEliminado: z.boolean().optional(),

  // Imagen (Opcional, puede ser base64)
  Foto: z.any().optional(), // Se valida aparte o se procesa como Buffer

  EsCombo: z.boolean().optional(),
  ComponentesCombo: z.array(
    z.object({
      Id: z.number().optional(),
      ComponenteId: z.number().int(),
      CantidadRequerida: z.number().positive(),
    })
  ).optional(),

  PromocionesCantidad: z.array(
    z.object({
      Id: z.number().optional(),
      Cantidad: z.number().positive(),
      DescuentoPorcentaje: z.number().min(0).max(100).default(0),
      EstaActiva: z.boolean().default(true),
    })
  ).optional(),
});

export const updateProductoSchema = updateProductoSchemaBase.superRefine(validarPromocionesCantidad);

export type CreateProductoInput = z.infer<typeof createProductoSchema>;
export type UpdateProductoInput = z.infer<typeof updateProductoSchema>;

export interface Producto {
  Id: number;
  MarcaId: number;
  RubroId: number;
  UnidadMedidaId: number;
  /** Solo al crear, en lugar del Id: lo que se crea junto con el artículo (SPEC-ART-001). */
  MarcaNueva?: string;
  RubroNuevo?: string;
  UnidadNueva?: string;
  IvaId: number;
  Codigo: number;
  CodigoBarra: string;
  CodigoBarraGenerado?: boolean;
  Abreviatura?: string;
  Descripcion: string;
  Detalle?: string;
  Ubicacion?: string;
  Foto?: string; // Base64 o URL
  ActivarLimiteVenta: boolean;
  LimiteVenta: number;
  ActivarHoraVenta: boolean;
  HoraLimiteVentaDesde: string;
  HoraLimiteVentaHasta: string;
  PermiteStockNegativo: boolean;
  DescuentaStock: boolean;
  StockMinimo: number;
  VencimientoDias: number;
  TipoVenta: TiposVenta;
  Stock: number;
  /** Reservado por pedidos B2B en la sucursal (SPEC-PROV-005); ausente = sin dato */
  CantidadReservada?: number;
  /** En la carga de un preventista (SPEC-CALLE-002 D16); ausente = nada */
  CantidadEnCalle?: number;
  /** Lo que el POS puede vender: el stock menos lo reservado y lo que está en la calle; ausente = usar Stock */
  Disponible?: number;
  /** Solo al editar: stock con el que se abrió el formulario (el servidor aplica la diferencia) */
  StockAnterior?: number;
  EstaEliminado: boolean;
  SucursalNombre?: string | null; // Nombre de la sucursal del stock mostrado
  FechaActualizacion?: string; // ISO string para cache-busting de foto
  Marca?: { Descripcion: string } | null;
  Rubro?: { Descripcion: string } | null;
  PrecioCosto: number;
  PreciosLista: {
    ListaPrecioId: number;
    PorcentajeGanancia: number;
    PrecioFinal: number;
    ListaPrecio?: { Nombre: string };
  }[];
  Iva?: {
    Id?: number;
    Porcentaje?: number;
    Descripcion?: string;
  };
  PromocionesCantidad?: {
    Id?: number;
    Cantidad: number;
    DescuentoPorcentaje: number;
    EstaActiva: boolean;
  }[];
  EsCombo?: boolean;
  ComponentesCombo?: {
    ComponenteId?: number;
    CantidadRequerida: number;
    Descripcion?: string;
    Stock?: number;
  }[];
}
