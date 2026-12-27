/**
 * Seguidores del proveedor e "Invitar a ser cliente" (SPEC-PROV-012: D14, PD10).
 *
 * El proveedor ve nombre y localidad de quien lo sigue: nada de contacto, CUIT ni el id del
 * comercio. La invitación no crea un vínculo: le avisa a la tienda para que mande su solicitud.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { esVisibleEnDirectorio } from "@/lib/marketplace/directorio";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { fechaArgentina, parseFechaDesde, sumarDias } from "@/lib/utils/rangoFechas";

type Id = bigint | number;
type Db = Pick<Prisma.TransactionClient, "seguimientoProveedor" | "tenant" | "vinculoComercial">;

/** Lo que el proveedor ve de cada seguidor. Claves cerradas: hay un test que las fija. */
export interface Seguidor {
  /** Id del seguimiento, no del comercio. */
  id: number;
  nombre: string;
  localidad: string | null;
  esCliente: boolean;
  fechaSeguimiento: Date;
  /** Última invitación, aunque ya hayan pasado los 30 días. */
  invitadoEl: Date | null;
  puedeInvitar: boolean;
}

export interface ResumenSeguidores {
  total: number;
  clientes: number;
}

/** Días entre una invitación y la siguiente. */
export const DIAS_ENTRE_INVITACIONES = 30;

export const MENSAJE_SEGUIDOR_NO_ENCONTRADO = "No encontramos a este seguidor";
export const MENSAJE_YA_ES_CLIENTE = "Esta tienda ya es tu cliente";
export const MENSAJE_SOLICITUD_PENDIENTE =
  "Esta tienda ya tiene una solicitud pendiente: respondela desde Vínculos";
export const MENSAJE_NO_SE_PUEDE_INVITAR = "No podés invitar a esta tienda";
export const MENSAJE_NO_VISIBLE =
  "Para invitar tiendas tenés que aparecer en el directorio de proveedores";

export const MENSAJE_SIN_AVISO = "No pudimos avisarle a la tienda. Probá de nuevo más tarde";

const ESTADOS_CLIENTE = ["APROBADO", "SUSPENDIDO"] as const;

const esEstadoCliente = (estado?: string) => ESTADOS_CLIENTE.some((e) => e === estado);

const texto = (v: string | null | undefined) => v?.trim() || null;

/** Última configuración no eliminada del comercio. */
const ULTIMA_CONFIG = { where: { EstaEliminado: false }, orderBy: { Id: "desc" }, take: 1 } as const;

/** Las mismas tiendas que alcanza un comunicado: vigentes. */
const whereSeguidores = (ProveedorTenantId: bigint) =>
  ({
    ProveedorTenantId,
    TiendaTenant: { is: { Tipo: "TIENDA", EstaActivo: true, EstaEliminado: false } },
  }) satisfies Prisma.SeguimientoProveedorWhereInput;

/** "AAAA-MM-DD" como "DD/MM". */
const diaYMes = (fecha: string) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;

/**
 * Se puede volver a invitar si la última fue antes de este instante. Cuenta días de Argentina: lo
 * del 05/12 se habilita al empezar el 04/01, que es la fecha que dice el mensaje.
 */
export function limiteReinvitacion(ahora: Date): Date {
  return parseFechaDesde(sumarDias(fechaArgentina(ahora), 1 - DIAS_ENTRE_INVITACIONES));
}

function mensajeYaInvitada(invitadaEl: Date): string {
  const dia = fechaArgentina(invitadaEl);
  return `Ya la invitaste el ${diaYMes(dia)}. Podés volver a invitarla desde el ${diaYMes(
    sumarDias(dia, DIAS_ENTRE_INVITACIONES),
  )}`;
}

function leerProveedor(db: Pick<Db, "tenant">, proveedorTenantId: bigint) {
  return db.tenant.findUnique({
    where: { Id: proveedorTenantId },
    select: {
      Nombre: true,
      Tipo: true,
      EstaActivo: true,
      EstaEliminado: true,
      FechaVencimiento: true,
      PerfilProveedor: { select: { EstadoVerificacion: true, MostrarEnDirectorio: true } },
      Configuraciones: { ...ULTIMA_CONFIG, select: { NombreFantasia: true, RazonSocial: true } },
    },
  });
}

type Proveedor = Awaited<ReturnType<typeof leerProveedor>>;

/** Por qué no se puede invitar a esa tienda, o `null` si se puede. Regla única del GET y del POST. */
function motivoNoInvitar(p: {
  proveedorTenantId: bigint;
  proveedor: Proveedor;
  tiendaTenantId: bigint;
  estadoVinculo?: string;
  invitadaEl: Date | null;
  ahora: Date;
}): string | null {
  const { proveedor, estadoVinculo, invitadaEl, ahora } = p;
  if (esEstadoCliente(estadoVinculo)) return MENSAJE_YA_ES_CLIENTE;
  if (estadoVinculo === "PENDIENTE") return MENSAJE_SOLICITUD_PENDIENTE;
  if (estadoVinculo === "BLOQUEADO") return MENSAJE_NO_SE_PUEDE_INVITAR;
  const visible =
    proveedor !== null &&
    esVisibleEnDirectorio(
      {
        proveedorTenantId: p.proveedorTenantId,
        tipo: proveedor.Tipo,
        estaActivo: proveedor.EstaActivo,
        estaEliminado: proveedor.EstaEliminado,
        fechaVencimiento: proveedor.FechaVencimiento,
        estadoVerificacion: proveedor.PerfilProveedor?.EstadoVerificacion ?? "SIN_SOLICITAR",
        mostrarEnDirectorio: proveedor.PerfilProveedor?.MostrarEnDirectorio ?? false,
        tiendaTenantId: p.tiendaTenantId,
        bloqueoALaTienda: false,
      },
      ahora,
    );
  if (!visible) return MENSAJE_NO_VISIBLE;
  if (invitadaEl && invitadaEl >= limiteReinvitacion(ahora)) return mensajeYaInvitada(invitadaEl);
  return null;
}

/** Seguidores del proveedor, del más reciente al más viejo. El resumen no depende de `q`. */
export async function listarSeguidores(
  db: Db,
  params: { proveedorTenantId: Id; q?: string; page: number; limit: number; ahora?: Date },
): Promise<{ data: Seguidor[]; total: number; resumen: ResumenSeguidores }> {
  const { q, page, limit, ahora = new Date() } = params;
  const ProveedorTenantId = BigInt(params.proveedorTenantId);
  const todos = whereSeguidores(ProveedorTenantId);
  const tienda = todos.TiendaTenant.is;
  const contiene = { contains: q, mode: "insensitive" } as const;
  const where: Prisma.SeguimientoProveedorWhereInput = q
    ? {
        ProveedorTenantId,
        TiendaTenant: {
          is: {
            ...tienda,
            Configuraciones: {
              some: { EstaEliminado: false, OR: [{ NombreFantasia: contiene }, { RazonSocial: contiene }] },
            },
          },
        },
      }
    : todos;

  const [totalSeguidores, clientes, filtrados, filas] = await Promise.all([
    db.seguimientoProveedor.count({ where: todos }),
    db.seguimientoProveedor.count({
      where: {
        ProveedorTenantId,
        TiendaTenant: {
          is: {
            ...tienda,
            VinculosComoTienda: { some: { ProveedorTenantId, Estado: { in: [...ESTADOS_CLIENTE] } } },
          },
        },
      },
    }),
    q ? db.seguimientoProveedor.count({ where }) : null,
    db.seguimientoProveedor.findMany({
      where,
      orderBy: [{ FechaSeguimiento: "desc" }, { Id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        Id: true,
        TiendaTenantId: true,
        FechaSeguimiento: true,
        FechaSugerenciaCliente: true,
        TiendaTenant: {
          select: {
            Nombre: true,
            Configuraciones: {
              ...ULTIMA_CONFIG,
              select: {
                NombreFantasia: true,
                RazonSocial: true,
                Localidad: { select: { Descripcion: true } },
              },
            },
          },
        },
      },
    }),
  ]);
  const total = filtrados ?? totalSeguidores;
  const resumen = { total: totalSeguidores, clientes };
  if (filas.length === 0) return { data: [], total, resumen };

  const [proveedor, vinculos] = await Promise.all([
    leerProveedor(db, ProveedorTenantId),
    db.vinculoComercial.findMany({
      where: { ProveedorTenantId, TiendaTenantId: { in: filas.map((f) => f.TiendaTenantId) } },
      select: { TiendaTenantId: true, Estado: true },
    }),
  ]);
  const estados = new Map(vinculos.map((v) => [v.TiendaTenantId, v.Estado]));

  const data = filas.map((f): Seguidor => {
    const config = f.TiendaTenant.Configuraciones[0];
    const estadoVinculo = estados.get(f.TiendaTenantId);
    return {
      id: Number(f.Id),
      nombre: texto(config?.NombreFantasia) ?? texto(config?.RazonSocial) ?? f.TiendaTenant.Nombre,
      localidad: config?.Localidad?.Descripcion ?? null,
      esCliente: esEstadoCliente(estadoVinculo),
      fechaSeguimiento: f.FechaSeguimiento,
      invitadoEl: f.FechaSugerenciaCliente,
      puedeInvitar:
        motivoNoInvitar({
          proveedorTenantId: ProveedorTenantId,
          proveedor,
          tiendaTenantId: f.TiendaTenantId,
          estadoVinculo,
          invitadaEl: f.FechaSugerenciaCliente,
          ahora,
        }) === null,
    };
  });
  return { data, total, resumen };
}

/**
 * "Invitar a ser cliente": marca la fecha y le avisa a la tienda. La escritura es condicional, así
 * que dos clics a la vez mandan una sola.
 */
export async function invitarASerCliente(
  db: Db,
  p: { proveedorTenantId: Id; seguimientoId: Id; ahora?: Date },
): Promise<{ invitadoEl: Date }> {
  const ahora = p.ahora ?? new Date();
  const ProveedorTenantId = BigInt(p.proveedorTenantId);
  const where = { Id: BigInt(p.seguimientoId), ...whereSeguidores(ProveedorTenantId) };
  const leerSeguimiento = () =>
    db.seguimientoProveedor.findFirst({
      where,
      select: { TiendaTenantId: true, FechaSugerenciaCliente: true },
    });

  const seguimiento = await leerSeguimiento();
  if (!seguimiento) throw createError.notFound(MENSAJE_SEGUIDOR_NO_ENCONTRADO);
  const { TiendaTenantId } = seguimiento;

  const [proveedor, vinculo] = await Promise.all([
    leerProveedor(db, ProveedorTenantId),
    db.vinculoComercial.findUnique({
      where: { ProveedorTenantId_TiendaTenantId: { ProveedorTenantId, TiendaTenantId } },
      select: { Estado: true },
    }),
  ]);
  const motivo = motivoNoInvitar({
    proveedorTenantId: ProveedorTenantId,
    proveedor,
    tiendaTenantId: TiendaTenantId,
    estadoVinculo: vinculo?.Estado,
    invitadaEl: seguimiento.FechaSugerenciaCliente,
    ahora,
  });
  if (motivo) throw createError.conflict(motivo);

  const { count } = await db.seguimientoProveedor.updateMany({
    where: {
      ...where,
      OR: [{ FechaSugerenciaCliente: null }, { FechaSugerenciaCliente: { lt: limiteReinvitacion(ahora) } }],
    },
    data: { FechaSugerenciaCliente: ahora },
  });
  if (count === 0) {
    // Ganó otro clic, o la tienda dejó de seguirlo en el medio
    const actual = await leerSeguimiento();
    if (!actual) throw createError.notFound(MENSAJE_SEGUIDOR_NO_ENCONTRADO);
    throw createError.conflict(mensajeYaInvitada(actual.FechaSugerenciaCliente ?? ahora));
  }

  const config = proveedor?.Configuraciones[0];
  const nombre = texto(config?.NombreFantasia) ?? texto(config?.RazonSocial) ?? proveedor?.Nombre;
  const { creadas } = await notificarAdministradores(TiendaTenantId, {
    tipo: "INFO",
    titulo: "Te invitan a ser cliente",
    mensaje: `${nombre} te invita a ser su cliente: pedí ser cliente`,
    accionUrl: `/compras/marketplace/proveedores/${ProveedorTenantId}?solicitar=1`,
    entidadTipo: "SUGERENCIA_CLIENTE",
    entidadId: String(ProveedorTenantId),
  });
  if (creadas === 0) {
    // No se enteró nadie: la invitación no se gasta
    await db.seguimientoProveedor.updateMany({
      where: { Id: where.Id, ProveedorTenantId, FechaSugerenciaCliente: ahora },
      data: { FechaSugerenciaCliente: seguimiento.FechaSugerenciaCliente },
    });
    throw createError.conflict(MENSAJE_SIN_AVISO);
  }
  return { invitadoEl: ahora };
}
