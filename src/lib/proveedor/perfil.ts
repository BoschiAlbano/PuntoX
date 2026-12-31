import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { assertSucursalActivaDelTenant } from "@/lib/tenant/pertenencia";
import { depositoEnUso } from "@/lib/proveedor/depositoEnUso";
import { exigirSinCargasAbiertas } from "@/lib/calle/cargaPreventista";
import { asegurarPerfilesPreventa } from "@/lib/preventa/perfiles";
import {
  faltaParaVerificar,
  TRANSICIONES_VERIFICACION,
  type EstadoVerif,
  type Faltante,
} from "@/lib/marketplace/directorio";
import type { PerfilProveedorInput } from "@/lib/validations/perfilProveedor.schema";

/** Perfil comercial del proveedor tal como lo usa la pantalla. */
export interface PerfilProveedorDto {
  descripcion: string | null;
  /** `null` solo si el proveedor todavía no tiene perfil guardado. */
  depositoPedidosId: number | null;
  depositoPedidosNombre: string | null;
  fechaActualizacion: string | null;
  /** Monto mínimo del pedido, con IVA y sin percepciones; 0 = sin mínimo (SPEC-PROV-005 D5). */
  montoMinimoPedido: number;
  /** Acepta contra entrega (D6); por defecto sí. */
  aceptaContraEntrega: boolean;
  /** Acepta pago anticipado (D6); por defecto no. */
  aceptaAnticipado: boolean;
  /** Días de atraso que se toleran antes de revisar un pedido (D7). */
  diasToleranciaDeudaVencida: number;
  /** Todos los pedidos de las tiendas pasan por revisión (D7). */
  revisarTodosLosPedidos: boolean;
  /** Los clientes pueden retirar en el local (D17). */
  permiteRetiro: boolean;
  /** Días que dura la reserva de un pedido; 0 = no vence (SPEC-PROV-006 D11). */
  diasVigenciaReserva: number;
  /** Estado de la verificación del comercio (SPEC-PROV-011). */
  estadoVerificacion: EstadoVerif;
  /** Motivo visible del rechazo o del retiro de la verificación. */
  observacionVerificacion: string | null;
  /** Quiere aparecer en el directorio (solo rige si está verificado). */
  mostrarEnDirectorio: boolean;
  /** Qué precios ve quien no es cliente. */
  preciosPublicos: "OCULTOS" | "LISTA_POR_DEFECTO";
  /** Usa el módulo de preventa (SPEC-CALLE-001 D1); apagado por defecto. */
  moduloPreventaActivo: boolean;
  /** Avisa a las tiendas el día antes de la visita (SPEC-CALLE-002 D11). */
  avisarVisita: boolean;
  /** Pide foto o firma al entregar desde la calle (SPEC-CALLE-003 D6). */
  pedirComprobanteEntrega: boolean;
  /** Los preventistas pueden cobrar en sus visitas (SPEC-CALLE-003 D7). */
  preventistaCobra: boolean;
  /** Los preventistas pueden entregar en el momento (SPEC-CALLE-002 D9); apagado por defecto. */
  entregaEnCalle: boolean;
  /** Se puede vender desde el vehículo (SPEC-CALLE-004 D1); apagado por defecto. */
  autoventa: boolean;
}

/** Datos de `Configuracion` que la pantalla muestra de solo lectura (E7). */
export interface ComercioProveedorDto {
  razonSocial: string;
  nombreFantasia: string | null;
  cuit: string;
  /** Logo (`Configuracion.Foto`). */
  logo: string | null;
  direccion: string;
  telefono: string | null;
  celular: string | null;
  email: string | null;
}

export interface SucursalSelectorDto {
  id: number;
  nombre: string;
}

export interface PerfilProveedorCompletoDto {
  perfil: PerfilProveedorDto;
  /** `null` si el comercio todavía no cargó su configuración. */
  comercio: ComercioProveedorDto | null;
  /** Sucursales activas, para el selector de depósito. */
  sucursales: SucursalSelectorDto[];
  /** Lo que falta para pedir la verificación (D2); vacío si se puede pedir. */
  faltaParaVerificar: Faltante[];
}

const SELECT_PERFIL = {
  EstadoVerificacion: true,
  ObservacionVerificacion: true,
  MostrarEnDirectorio: true,
  PreciosPublicos: true,
  Descripcion: true,
  DepositoPedidosId: true,
  FechaActualizacion: true,
  MontoMinimoPedido: true,
  AceptaContraEntrega: true,
  AceptaAnticipado: true,
  DiasToleranciaDeudaVencida: true,
  RevisarTodosLosPedidos: true,
  PermiteRetiro: true,
  DiasVigenciaReserva: true,
  ModuloPreventaActivo: true,
  AvisarVisita: true,
  PedirComprobanteEntrega: true,
  PreventistaCobra: true,
  EntregaEnCalle: true,
  Autoventa: true,
  DepositoPedidos: { select: { Nombre: true } },
} as const;

type FilaPerfil = {
  Descripcion: string | null;
  DepositoPedidosId: bigint;
  FechaActualizacion: Date;
  MontoMinimoPedido: { toString(): string } | number | string;
  AceptaContraEntrega: boolean;
  AceptaAnticipado: boolean;
  DiasToleranciaDeudaVencida: number;
  RevisarTodosLosPedidos: boolean;
  PermiteRetiro: boolean;
  DiasVigenciaReserva: number;
  ModuloPreventaActivo: boolean;
  AvisarVisita: boolean;
  PedirComprobanteEntrega: boolean;
  PreventistaCobra: boolean;
  EntregaEnCalle: boolean;
  Autoventa: boolean;
  DepositoPedidos: { Nombre: string };
  EstadoVerificacion: EstadoVerif;
  ObservacionVerificacion: string | null;
  MostrarEnDirectorio: boolean;
  PreciosPublicos: "OCULTOS" | "LISTA_POR_DEFECTO";
};

/** Valores de los campos de pedidos cuando todavía no hay perfil (los del esquema). */
const PEDIDOS_POR_DEFECTO = {
  montoMinimoPedido: 0,
  aceptaContraEntrega: true,
  aceptaAnticipado: false,
  diasToleranciaDeudaVencida: 0,
  revisarTodosLosPedidos: false,
  permiteRetiro: false,
  diasVigenciaReserva: 3,
  estadoVerificacion: "SIN_SOLICITAR",
  observacionVerificacion: null,
  mostrarEnDirectorio: false,
  preciosPublicos: "OCULTOS",
  moduloPreventaActivo: false,
  avisarVisita: false,
  pedirComprobanteEntrega: false,
  preventistaCobra: true,
  entregaEnCalle: false,
  autoventa: false,
} as const;

function aPerfilDto(fila: FilaPerfil | null): PerfilProveedorDto {
  if (!fila) {
    return {
      descripcion: null,
      depositoPedidosId: null,
      depositoPedidosNombre: null,
      fechaActualizacion: null,
      ...PEDIDOS_POR_DEFECTO,
    };
  }
  return {
    descripcion: fila.Descripcion,
    depositoPedidosId: Number(fila.DepositoPedidosId),
    depositoPedidosNombre: fila.DepositoPedidos.Nombre,
    fechaActualizacion: fila.FechaActualizacion.toISOString(),
    montoMinimoPedido: Number(fila.MontoMinimoPedido),
    aceptaContraEntrega: fila.AceptaContraEntrega,
    aceptaAnticipado: fila.AceptaAnticipado,
    diasToleranciaDeudaVencida: fila.DiasToleranciaDeudaVencida,
    revisarTodosLosPedidos: fila.RevisarTodosLosPedidos,
    permiteRetiro: fila.PermiteRetiro,
    diasVigenciaReserva: fila.DiasVigenciaReserva,
    estadoVerificacion: fila.EstadoVerificacion,
    observacionVerificacion: fila.ObservacionVerificacion,
    mostrarEnDirectorio: fila.MostrarEnDirectorio,
    preciosPublicos: fila.PreciosPublicos,
    moduloPreventaActivo: fila.ModuloPreventaActivo === true,
    avisarVisita: fila.AvisarVisita === true,
    pedirComprobanteEntrega: fila.PedirComprobanteEntrega === true,
    preventistaCobra: fila.PreventistaCobra !== false,
    entregaEnCalle: fila.EntregaEnCalle === true,
    autoventa: fila.Autoventa === true,
  };
}

/** Cliente de Prisma o transacción: lo mínimo que usa el cálculo de lo que falta. */
type Lector = Pick<typeof prisma, "perfilProveedor" | "configuracion" | "zonaReparto" | "publicacionArticulo">;

/**
 * D2 y A3: lo que falta para pedir la verificación, leído de la base. Sin fila de perfil
 * solo informa "guardar el perfil". El comercio sale de la sesión (R7).
 */
export async function calcularFaltantesVerificacion(
  db: Lector,
  tenantId: number | bigint,
): Promise<Faltante[]> {
  const TenantId = BigInt(tenantId);
  const perfil = await db.perfilProveedor.findUnique({
    where: { TenantId },
    select: { Descripcion: true, DiasEntregaFueraZona: true },
  });
  if (!perfil) return faltaParaVerificar({ perfilGuardado: false, cantidadZonas: 0, publicaciones: [] });

  const [config, cantidadZonas, publicacion] = await Promise.all([
    db.configuracion.findFirst({
      where: { TenantId, EstaEliminado: false },
      orderBy: { Id: "desc" }, // la vigente: la más reciente no eliminada (igual que la pantalla de Configuración)
      select: { RazonSocial: true, Cuit: true, Foto: true, Direccion: true, Telefono: true, Celular: true },
    }),
    db.zonaReparto.count({ where: { TenantId, EstaEliminado: false } }),
    // Alcanza con una que cuente (A3): no quitada, de artículo vigente y no pausada
    db.publicacionArticulo.findFirst({
      where: {
        TenantId,
        EstaEliminado: false,
        Visibilidad: { not: "PAUSADA" },
        Articulo: { EstaEliminado: false },
      },
      select: { Visibilidad: true },
    }),
  ]);

  return faltaParaVerificar({
    perfilGuardado: true,
    razonSocial: config?.RazonSocial,
    cuit: config?.Cuit,
    direccion: config?.Direccion,
    telefono: config?.Telefono,
    celular: config?.Celular,
    logo: config?.Foto,
    descripcion: perfil.Descripcion,
    cantidadZonas,
    diasEntregaFueraZona: perfil.DiasEntregaFueraZona,
    publicaciones: publicacion
      ? [{ quitada: false, articuloDadoDeBaja: false, visibilidad: publicacion.Visibilidad }]
      : [],
  });
}

/**
 * Pide la verificación (D2): pasa a `PENDIENTE` con un `updateMany` condicional
 * (`SIN_SOLICITAR` o `RECHAZADO`), así un doble envío no pisa. Rechaza con el detalle
 * de lo que falta (400) y con 409 si el estado ya no admite el pedido.
 */
export async function pedirVerificacion(tenantId: number | bigint): Promise<void> {
  const TenantId = BigInt(tenantId);

  const faltan = await calcularFaltantesVerificacion(prisma, TenantId);
  if (faltan.length > 0) {
    throw createError.validation(
      `No se puede pedir la verificación todavía. ${faltan.map((f) => f.texto).join(". ")}`,
      { faltan },
    );
  }

  const { desde, hasta } = TRANSICIONES_VERIFICACION.PEDIR;
  const { count } = await prisma.perfilProveedor.updateMany({
    where: { TenantId, EstadoVerificacion: { in: [...desde] } },
    data: {
      EstadoVerificacion: hasta,
      FechaSolicitudVerificacion: new Date(),
      ObservacionVerificacion: null,
    },
  });
  if (count === 0) {
    throw createError.conflict("La verificación ya está pedida o el comercio ya está verificado");
  }
}

/**
 * Perfil del proveedor, datos de `Configuracion` y sucursales activas del
 * comercio. El comercio sale siempre de la sesión (R7).
 */
export async function leerPerfilProveedor(
  tenantId: number | bigint,
): Promise<PerfilProveedorCompletoDto> {
  const TenantId = BigInt(tenantId);

  const [perfil, configuracion, sucursales] = await Promise.all([
    prisma.perfilProveedor.findUnique({ where: { TenantId }, select: SELECT_PERFIL }),
    prisma.configuracion.findFirst({
      where: { TenantId, EstaEliminado: false },
      orderBy: { Id: "desc" }, // la vigente: la más reciente no eliminada (igual que la pantalla de Configuración)
      select: {
        RazonSocial: true,
        NombreFantasia: true,
        Cuit: true,
        Foto: true,
        Direccion: true,
        Telefono: true,
        Celular: true,
        Email: true,
      },
    }),
    prisma.sucursal.findMany({
      where: { TenantId, EstaEliminado: false, EstaActiva: true },
      orderBy: [{ EsPrincipal: "desc" }, { Nombre: "asc" }],
      select: { Id: true, Nombre: true },
    }),
  ]);

  return {
    perfil: aPerfilDto(perfil),
    comercio: configuracion
      ? {
          razonSocial: configuracion.RazonSocial,
          nombreFantasia: configuracion.NombreFantasia,
          cuit: configuracion.Cuit,
          logo: configuracion.Foto,
          direccion: configuracion.Direccion,
          telefono: configuracion.Telefono,
          celular: configuracion.Celular,
          email: configuracion.Email,
        }
      : null,
    sucursales: sucursales.map((s) => ({ id: Number(s.Id), nombre: s.Nombre })),
    faltaParaVerificar: await calcularFaltantesVerificacion(prisma, TenantId),
  };
}

/** Campos de pedidos del perfil que llegan del body, listos para Prisma (solo lo que vino). */
function datosDePedidos(datos: PerfilProveedorInput) {
  return {
    ...(datos.montoMinimoPedido !== undefined
      ? { MontoMinimoPedido: datos.montoMinimoPedido }
      : {}),
    ...(datos.aceptaContraEntrega !== undefined
      ? { AceptaContraEntrega: datos.aceptaContraEntrega }
      : {}),
    ...(datos.aceptaAnticipado !== undefined
      ? { AceptaAnticipado: datos.aceptaAnticipado }
      : {}),
    ...(datos.diasToleranciaDeudaVencida !== undefined
      ? { DiasToleranciaDeudaVencida: datos.diasToleranciaDeudaVencida }
      : {}),
    ...(datos.revisarTodosLosPedidos !== undefined
      ? { RevisarTodosLosPedidos: datos.revisarTodosLosPedidos }
      : {}),
    ...(datos.permiteRetiro !== undefined ? { PermiteRetiro: datos.permiteRetiro } : {}),
    ...(datos.diasVigenciaReserva !== undefined
      ? { DiasVigenciaReserva: datos.diasVigenciaReserva }
      : {}),
    ...(datos.mostrarEnDirectorio !== undefined
      ? { MostrarEnDirectorio: datos.mostrarEnDirectorio }
      : {}),
    ...(datos.preciosPublicos !== undefined ? { PreciosPublicos: datos.preciosPublicos } : {}),
    ...(datos.moduloPreventaActivo !== undefined
      ? { ModuloPreventaActivo: datos.moduloPreventaActivo }
      : {}),
    ...(datos.avisarVisita !== undefined ? { AvisarVisita: datos.avisarVisita } : {}),
    ...(datos.pedirComprobanteEntrega !== undefined
      ? { PedirComprobanteEntrega: datos.pedirComprobanteEntrega }
      : {}),
    ...(datos.preventistaCobra !== undefined ? { PreventistaCobra: datos.preventistaCobra } : {}),
    ...(datos.entregaEnCalle !== undefined ? { EntregaEnCalle: datos.entregaEnCalle } : {}),
    ...(datos.autoventa !== undefined ? { Autoventa: datos.autoventa } : {}),
  };
}

/**
 * Guarda la descripción, el depósito de pedidos y la configuración de pedidos
 * del proveedor (monto mínimo, condiciones, tolerancia, revisión, retiro y días de vigencia de la reserva).
 * `UltimoNumeroPedido` no se edita: lo mueve solo el envío de pedidos.
 *
 * - R6: el depósito tiene que ser una sucursal activa del comercio; se valida
 *   antes de escribir y, si no cumple, el perfil no cambia (400).
 * - D16 (PROV-005): el depósito no se cambia mientras tenga pedidos abiertos (400
 *   con el texto de `depositoEnUso`). Volver a guardar el mismo depósito no cuenta.
 * - Con cargas de preventistas abiertas no se apaga la entrega en el momento ni la preventa, ni se
 *   cambia el depósito (SPEC-CALLE-002 D16): nadie podría registrar la vuelta.
 * - R7: se escribe siempre con el `tenantId` de la sesión.
 * - Prender la preventa crea en la misma transacción los perfiles que falten
 *   (SPEC-CALLE-001 D3): si algo falla, el módulo tampoco queda prendido.
 * - Un proveedor viejo sin perfil lo recibe acá: se crea con el depósito pedido
 *   o, si no vino, con Casa Central (la sucursal principal activa).
 */
export async function guardarPerfilProveedor(
  tenantId: number | bigint,
  datos: PerfilProveedorInput,
): Promise<PerfilProveedorDto> {
  const TenantId = BigInt(tenantId);

  const fila = await prisma.$transaction(async (tx) => {
    if (datos.depositoPedidosId !== undefined) {
      await assertSucursalActivaDelTenant(TenantId, datos.depositoPedidosId, tx);
    }

    const actual = await tx.perfilProveedor.findUnique({
      where: { TenantId },
      select: { TenantId: true, DepositoPedidosId: true, EntregaEnCalle: true, Autoventa: true },
    });

    if (actual) {
      const cambiaDeposito =
        datos.depositoPedidosId !== undefined &&
        BigInt(datos.depositoPedidosId) !== actual.DepositoPedidosId;
      // Solo puede haber cargas con la entrega o la autoventa, y no se apagan mientras haya una abierta
      const revisaCargas =
        (actual.EntregaEnCalle || actual.Autoventa) &&
        (cambiaDeposito ||
          (actual.EntregaEnCalle && datos.entregaEnCalle === false) ||
          (actual.Autoventa && datos.autoventa === false) ||
          datos.moduloPreventaActivo === false);
      if (cambiaDeposito || revisaCargas) {
        // Se toma la fila del perfil antes de contar: el envío de un pedido la
        // actualiza (número), así no se cuela un pedido entre el conteo y el cambio.
        // La salida de una carga también la toma.
        await tx.$queryRaw`SELECT "TenantId" FROM "PerfilProveedor" WHERE "TenantId" = ${TenantId} FOR UPDATE`;
      }
      if (revisaCargas) await exigirSinCargasAbiertas(tx, TenantId);
      if (cambiaDeposito) {
        const uso = await depositoEnUso(tx, TenantId, actual.DepositoPedidosId);
        if (uso.enUso) throw createError.validation(uso.mensaje!);
      }

      const guardado = await tx.perfilProveedor.update({
        where: { TenantId },
        data: {
          ...(datos.descripcion !== undefined ? { Descripcion: datos.descripcion } : {}),
          ...(datos.depositoPedidosId !== undefined
            ? { DepositoPedidosId: BigInt(datos.depositoPedidosId) }
            : {}),
          ...datosDePedidos(datos),
        },
        select: SELECT_PERFIL,
      });
      // El update ya tomó la fila del perfil: dos activaciones a la vez van de a una (R2)
      if (datos.moduloPreventaActivo) await asegurarPerfilesPreventa(tx, TenantId);
      return guardado;
    }

    // Sin perfil: el depósito pedido o Casa Central / la sucursal principal
    let depositoId: bigint;
    if (datos.depositoPedidosId !== undefined) {
      depositoId = BigInt(datos.depositoPedidosId);
    } else {
      const principal = await tx.sucursal.findFirst({
        where: { TenantId, EstaEliminado: false, EstaActiva: true },
        orderBy: [{ EsPrincipal: "desc" }, { Id: "asc" }],
        select: { Id: true },
      });
      if (!principal) {
        throw createError.validation(
          "El comercio no tiene una sucursal activa para usar de depósito de pedidos",
        );
      }
      depositoId = principal.Id;
    }

    const creado = await tx.perfilProveedor.create({
      data: {
        TenantId,
        Descripcion: datos.descripcion ?? null,
        DepositoPedidosId: depositoId,
        ...datosDePedidos(datos),
      },
      select: SELECT_PERFIL,
    });
    if (datos.moduloPreventaActivo) await asegurarPerfilesPreventa(tx, TenantId);
    return creado;
  });

  return aPerfilDto(fila);
}
