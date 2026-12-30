/**
 * Validaciones de las rutas de entregas del proveedor (SPEC-PROV-008, §5.2).
 *
 * Los cuerpos son `.strict()`: ningún campo de más, en particular ningún tenant, usuario ni
 * monto a cobrar (el comercio sale siempre de la sesión y los importes los calcula el servidor).
 * Las referencias (pedidos, zona, chofer, detalles) se validan contra el comercio en
 * `src/lib/entregas/*`.
 */
import { z } from "zod";
import { fechaStringADb } from "@/lib/utils/rangoFechas";

/** Tope de pedidos que se arman en una sola carga. */
export const MAX_PEDIDOS_POR_CARGA = 200;
/** Tope de renglones de una parada (los mismos que un pedido). */
export const MAX_RENGLONES_PARADA = 500;

export const FORMAS_ENTREGA_LISTA = ["REPARTO", "RETIRO"] as const;
export const ESTADOS_CARGA = ["ARMADO", "EN_CURSO", "CERRADO"] as const;
export const ORDENES_HOJA = ["rubro", "ubicacion"] as const;
export const MOTIVOS_DIFERENCIA = [
  "FALTANTE",
  "ROTURA",
  "VENCIDO",
  "RECHAZO",
  "ERROR_PEDIDO",
  "OTRO",
] as const;
export const MOTIVOS_NO_ENTREGA = [
  "CERRADO",
  "NO_ATENDIO",
  "RECHAZO_TOTAL",
  "SIN_TIEMPO",
  "OTRO",
] as const;

/** Id numérico positivo que llega como número o como texto (body o query). */
const idSchema = z
  .union([
    z.number({ message: "Id inválido" }),
    z.string({ message: "Id inválido" }).regex(/^\d+$/, { message: "Id inválido" }),
  ])
  .transform((valor) => Number(valor))
  .pipe(
    z
      .number()
      .int({ message: "Id inválido" })
      .positive({ message: "Id inválido" })
      .max(Number.MAX_SAFE_INTEGER, { message: "Id inválido" }),
  );

/** Entero positivo de la query (`page`, `limit`). */
const enteroQuery = (max: number) =>
  z.coerce.number().int({ message: "Número inválido" }).min(1, { message: "Número inválido" }).max(max);

/** Fecha "AAAA-MM-DD" que existe en el calendario. */
const fechaSchema = z
  .string({ message: "La fecha tiene que ser un texto AAAA-MM-DD" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "La fecha tiene que tener el formato AAAA-MM-DD" })
  .refine(
    (valor) => {
      try {
        fechaStringADb(valor);
        return true;
      } catch {
        return false;
      }
    },
    { message: "La fecha no existe en el calendario" },
  );

/** Texto opcional: vacío o solo espacios cuenta como no enviado. */
const textoOpcional = (max: number, mensaje: string) =>
  z
    .string({ message: mensaje })
    .trim()
    .max(max, { message: `No puede exceder los ${max} caracteres` })
    .nullish()
    .transform((valor) => (valor ? valor : undefined));

/** Lista de ids sin repetidos. */
const idsSinRepetir = (max: number, mensajes: { lista: string; vacia: string }) =>
  z
    .array(idSchema, { message: mensajes.lista })
    .min(1, { message: mensajes.vacia })
    .max(max, { message: `No se pueden elegir más de ${max}` })
    .refine((ids) => new Set(ids).size === ids.length, { message: "Hay pedidos repetidos" });

/* ----------------------------- Para entregar ----------------------------- */

/**
 * GET /api/portal-proveedor/entregas: "Para entregar" y "Para retirar" (D1, D18).
 * `formaEntrega` por defecto `REPARTO`; `RETIRO` es la pestaña "Para retirar".
 */
export const listarParaEntregarQuerySchema = z.object({
  fecha: fechaSchema.optional(),
  zonaId: idSchema.optional(),
  localidadId: idSchema.optional(),
  clienteId: idSchema.optional(),
  formaEntrega: z.enum(FORMAS_ENTREGA_LISTA, { message: "Forma de entrega inválida" }).optional(),
  page: enteroQuery(100_000).default(1),
  limit: enteroQuery(100).default(20),
});

/* -------------------------------- Cargas -------------------------------- */

/** `?estado=` uno o varios separados por coma ("ARMADO,EN_CURSO"); vacío = todos. */
const estadosCargaQuerySchema = z
  .string()
  .transform((valor) =>
    [...new Set(valor.split(",").map((e) => e.trim().toUpperCase()).filter(Boolean))],
  )
  .pipe(z.array(z.enum(ESTADOS_CARGA, { message: "Estado de la carga inválido" })));

/**
 * GET /api/portal-proveedor/entregas/cargas: el listado paginado (`estado`, `fecha`, `zonaId`)
 * o, con `?Id=`, el detalle con el total por artículo y las paradas (`orden` del total).
 */
export const listarCargasQuerySchema = z.object({
  Id: idSchema.optional(),
  estado: estadosCargaQuerySchema.optional(),
  fecha: fechaSchema.optional(),
  zonaId: idSchema.optional(),
  orden: z.enum(ORDENES_HOJA, { message: "Orden inválido" }).optional(),
  page: enteroQuery(100_000).default(1),
  limit: enteroQuery(100).default(20),
});

/** POST /api/portal-proveedor/entregas/cargas: arma la carga (D2, D3). */
export const armarCargaSchema = z
  .object({
    pedidoIds: idsSinRepetir(MAX_PEDIDOS_POR_CARGA, {
      lista: "Los pedidos tienen que ser una lista",
      vacia: "Elegí al menos un pedido para la carga",
    }),
    fecha: fechaSchema,
    zonaRepartoId: idSchema.nullish().transform((v) => v ?? undefined),
    vehiculo: textoOpcional(100, "El vehículo tiene que ser un texto"),
    /** Un empleado del comercio… */
    choferEmpleadoId: idSchema.nullish().transform((v) => v ?? undefined),
    /** …o un nombre (un chofer que no es empleado). */
    chofer: textoOpcional(150, "El chofer tiene que ser un texto"),
    observaciones: textoOpcional(500, "Las observaciones tienen que ser un texto"),
  })
  .strict();

/** PATCH /api/portal-proveedor/entregas/cargas: agregar, quitar, ordenar, "Salió" (D3, D4) o cambiar el chofer (SPEC-CALLE-003 PQ6). */
export const modificarCargaSchema = z.discriminatedUnion(
  "accion",
  [
    z
      .object({
        id: idSchema,
        accion: z.literal("AGREGAR"),
        pedidoIds: idsSinRepetir(MAX_PEDIDOS_POR_CARGA, {
          lista: "Los pedidos tienen que ser una lista",
          vacia: "Elegí al menos un pedido para sumar",
        }),
      })
      .strict(),
    z
      .object({
        id: idSchema,
        accion: z.literal("QUITAR"),
        pedidoId: idSchema,
      })
      .strict(),
    z
      .object({
        id: idSchema,
        accion: z.literal("ORDENAR"),
        /** Ids de los pedidos de la carga, todos y en el orden nuevo. */
        ordenIds: idsSinRepetir(MAX_PEDIDOS_POR_CARGA, {
          lista: "El orden tiene que ser una lista",
          vacia: "El orden tiene que incluir los pedidos de la carga",
        }),
      })
      .strict(),
    z
      .object({
        id: idSchema,
        accion: z.literal("SALIR"),
      })
      .strict(),
    z
      .object({
        id: idSchema,
        accion: z.literal("CHOFER"),
        /** Un empleado o un nombre; sin ninguno, la carga queda sin chofer. */
        choferEmpleadoId: idSchema.nullish().transform((v) => v ?? undefined),
        chofer: textoOpcional(150, "El chofer tiene que ser un texto"),
      })
      .strict()
      .refine((d) => d.choferEmpleadoId === undefined || d.chofer === undefined, {
        message: "Elegí un repartidor o escribí un nombre, no los dos",
        path: ["chofer"],
      }),
  ],
  { message: "Acción inválida" },
);

/* ------------------------- Paradas y entrega local ------------------------ */

/** Un renglón de un parcial: cuánto se entregó y por qué la diferencia (D6). */
const renglonEntregaSchema = z
  .object({
    detalleId: idSchema,
    cantidadEntregada: z
      .number({ message: "La cantidad entregada tiene que ser un número" })
      .finite({ message: "La cantidad entregada tiene que ser un número" })
      .min(0, { message: "La cantidad entregada no puede ser negativa" })
      .max(1_000_000, { message: "La cantidad entregada es demasiado grande" }),
    motivo: z
      .enum(MOTIVOS_DIFERENCIA, { message: "Motivo de la diferencia inválido" })
      .nullish()
      .transform((v) => v ?? undefined),
  })
  .strict();

export const renglonesEntregaSchema = z
  .array(renglonEntregaSchema, { message: "Los renglones tienen que ser una lista" })
  .max(MAX_RENGLONES_PARADA, { message: `Se admiten hasta ${MAX_RENGLONES_PARADA} renglones` });

/** Bloque "Cobro" del formulario de una parada (D8). El medio lo valida `parada.ts`. */
export const cobroSchema = z
  .object({
    monto: z
      .number({ message: "El monto del cobro tiene que ser un número" })
      .finite({ message: "El monto del cobro tiene que ser un número" })
      .positive({ message: "El monto del cobro tiene que ser mayor a 0" })
      .max(1_000_000_000_000, { message: "El monto del cobro es demasiado grande" }),
    formasPago: z
      .array(
        z
          .object({
            tipoPago: z
              .number({ message: "El medio de cobro es inválido" })
              .int({ message: "El medio de cobro es inválido" })
              .positive({ message: "El medio de cobro es inválido" }),
            monto: z
              .number({ message: "El monto del medio tiene que ser un número" })
              .finite({ message: "El monto del medio tiene que ser un número" })
              .positive({ message: "Cada medio de cobro tiene que ser mayor a 0" })
              .max(1_000_000_000_000, { message: "El monto del medio es demasiado grande" }),
            chequeId: idSchema.optional(),
          })
          .strict(),
        { message: "Los medios de cobro tienen que ser una lista" },
      )
      .min(1, { message: "Indicá con qué medio se cobró" })
      .max(10, { message: "Se admiten hasta 10 medios de cobro" }),
  })
  .strict();

const detalleSchema = textoOpcional(500, "El detalle tiene que ser un texto");

/**
 * PATCH /api/portal-proveedor/entregas/paradas: marca una parada (D5 a D8) o la corrige (D12).
 * Sin `accion` es `MARCAR`.
 */
export const modificarParadaSchema = z.preprocess(
  (valor) =>
    valor !== null && typeof valor === "object" && !Array.isArray(valor) && !("accion" in valor)
      ? { ...valor, accion: "MARCAR" }
      : valor,
  z.discriminatedUnion(
    "accion",
    [
      z
        .object({
          accion: z.literal("MARCAR"),
          paradaId: idSchema,
          resultado: z.enum(["ENTREGADO", "ENTREGADO_PARCIAL", "NO_ENTREGADO"], {
            message: "Resultado inválido",
          }),
          renglones: renglonesEntregaSchema.optional(),
          motivoNoEntrega: z
            .enum(MOTIVOS_NO_ENTREGA, { message: "Motivo de no entrega inválido" })
            .optional(),
          detalle: detalleSchema,
          cobro: cobroSchema.nullish().transform((v) => v ?? undefined),
        })
        .strict(),
      z
        .object({
          accion: z.literal("CORREGIR"),
          paradaId: idSchema,
        })
        .strict(),
    ],
    { message: "Acción inválida" },
  ),
);

/** POST /api/portal-proveedor/entregas/local: "Entregar en el local" (D18). */
export const entregarEnLocalSchema = z
  .object({
    pedidoId: idSchema,
    resultado: z.enum(["ENTREGADO", "ENTREGADO_PARCIAL"], {
      message: "En el local solo se puede entregar o entregar parcialmente",
    }),
    renglones: renglonesEntregaSchema.optional(),
    cobro: cobroSchema.nullish().transform((v) => v ?? undefined),
    retiroNombre: textoOpcional(100, "El nombre de quien retiró tiene que ser un texto"),
  })
  .strict();

/* ---------------------- Pendientes de la caja y desde factura --------------------- */

export const ESTADOS_PENDIENTE_CAJA = ["PENDIENTE", "RESUELTO", "DESCARTADO"] as const;

/**
 * GET /api/caja/pendientes-entregas: los pendientes de la sucursal activa (D15). Por defecto, los
 * que esperan (`PENDIENTE`).
 */
export const listarPendientesQuerySchema = z.object({
  estado: z.enum(ESTADOS_PENDIENTE_CAJA, { message: "Estado del pendiente inválido" }).optional(),
  page: enteroQuery(100_000).default(1),
  limit: enteroQuery(100).default(20),
});

/**
 * PATCH /api/caja/pendientes-entregas: resuelve un pendiente con la caja de la sucursal activa
 * (D15). `datos` (monto y medios corregidos) solo vale en un cobro por registrar.
 */
export const resolverPendienteSchema = z
  .object({
    id: idSchema,
    accion: z.literal("RESOLVER", { message: "Acción inválida" }),
    datos: cobroSchema.nullish().transform((v) => v ?? undefined),
  })
  .strict();

/** POST /api/portal-proveedor/pedidos/desde-factura: "Enviar a entregas" (D13). */
export const pedidoDesdeFacturaSchema = z
  .object({
    comprobanteId: idSchema,
  })
  .strict();

export type ResolverPendienteInput = z.infer<typeof resolverPendienteSchema>;
export type ArmarCargaInput = z.infer<typeof armarCargaSchema>;
export type ModificarCargaInput = z.infer<typeof modificarCargaSchema>;
export type EntregarEnLocalInput = z.infer<typeof entregarEnLocalSchema>;
