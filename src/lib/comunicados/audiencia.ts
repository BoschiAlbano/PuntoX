/**
 * Audiencia de un comunicado (SPEC-PROV-012: D2 a D4, R1, R2, PD4).
 *
 * Es el ÚNICO lugar que decide a qué tiendas les llega. Lo usan la vista previa y el envío.
 * La visibilidad es la de `directorio.ts` y la lista de precios, la del catálogo.
 */
import type {
  AudienciaComunicado,
  Prisma,
  TipoComunicado,
} from "../../../prisma/generated/prisma";
import { esVisibleEnDirectorio } from "@/lib/marketplace/directorio";
import { listaParaCliente } from "@/lib/marketplace/publicacion";
import { estadoSuscripcion, suscripcionBloqueada } from "@/lib/suscripcion/vencimiento";

/** Cliente de Prisma (o de una transacción) con solo lo que lee este módulo. */
export type DbAudiencia = Pick<
  Prisma.TransactionClient,
  | "tenant"
  | "seguimientoProveedor"
  | "vinculoComercial"
  | "configuracion"
  | "zonaRepartoLocalidad"
  | "listaPrecio"
>;

export interface TiendaAlcanzada {
  tiendaTenantId: bigint;
  /** Vínculo `APROBADO` o `SUSPENDIDO`. */
  esCliente: boolean;
}

/** Tiendas por consulta: PostgreSQL admite hasta 32.767 parámetros. */
const LOTE = 5000;

const SELECT_LISTA = {
  Id: true,
  Nombre: true,
  PorDefecto: true,
  EstaEliminado: true,
} as const;

/**
 * Vínculos del proveedor que cambian la audiencia: clientes y bloqueados. Los demás estados
 * (pendiente, rechazado, cancelado) cuentan como no cliente.
 */
function leerVinculos(db: DbAudiencia, proveedorTenantId: bigint) {
  return db.vinculoComercial.findMany({
    where: {
      ProveedorTenantId: proveedorTenantId,
      Estado: { in: ["APROBADO", "SUSPENDIDO", "BLOQUEADO"] },
    },
    select: {
      TiendaTenantId: true,
      Estado: true,
      SucursalEntrega: { select: { LocalidadId: true } },
      PersonaCliente: {
        select: {
          Persona: { select: { LocalidadId: true } },
          ListaPrecio: { select: SELECT_LISTA },
        },
      },
    },
  });
}

type Vinculo = Awaited<ReturnType<typeof leerVinculos>>[number];

/** Misma regla que `localidadDeEntrega()` del reparto, sobre datos ya leídos. */
function localidadDelCliente(v: Vinculo): bigint | null {
  return v.SucursalEntrega?.LocalidadId ?? v.PersonaCliente?.Persona?.LocalidadId ?? null;
}

/** Localidad de cada comercio: la de su última configuración no eliminada. */
async function localidadesDeComercios(
  db: DbAudiencia,
  tenantIds: bigint[]
): Promise<Map<bigint, bigint | null>> {
  const mapa = new Map<bigint, bigint | null>();
  for (let i = 0; i < tenantIds.length; i += LOTE) {
    const filas = await db.configuracion.findMany({
      where: { TenantId: { in: tenantIds.slice(i, i + LOTE) }, EstaEliminado: false },
      orderBy: { Id: "desc" },
      select: { TenantId: true, LocalidadId: true },
    });
    for (const f of filas) {
      if (!mapa.has(f.TenantId)) mapa.set(f.TenantId, f.LocalidadId);
    }
  }
  return mapa;
}

/**
 * Tiendas a las que les llega un comunicado ahora. Vacío si el proveedor tiene la suscripción
 * bloqueada. `refIds`: localidades, zonas o listas, según la audiencia.
 */
export async function resolverAudiencia(
  db: DbAudiencia,
  p: {
    proveedorTenantId: bigint;
    tipo: TipoComunicado;
    audiencia: AudienciaComunicado;
    refIds: bigint[];
    ahora?: Date;
  }
): Promise<TiendaAlcanzada[]> {
  const { proveedorTenantId, tipo, audiencia } = p;
  if (audiencia === "PIDIERON_AVISO") {
    throw new Error("PIDIERON_AVISO no se resuelve con resolverAudiencia(): sale de AvisoReposicion");
  }
  const ahora = p.ahora ?? new Date();

  const proveedor = await db.tenant.findUnique({
    where: { Id: proveedorTenantId },
    select: {
      Tipo: true,
      EstaActivo: true,
      EstaEliminado: true,
      FechaVencimiento: true,
      PerfilProveedor: { select: { EstadoVerificacion: true, MostrarEnDirectorio: true } },
    },
  });
  if (!proveedor || proveedor.EstaEliminado) return [];
  if (suscripcionBloqueada(estadoSuscripcion(proveedor, ahora))) return [];

  const seguimientos = await db.seguimientoProveedor.findMany({
    where: {
      ProveedorTenantId: proveedorTenantId,
      Silenciado: false,
      TiendaTenant: { Tipo: "TIENDA", EstaActivo: true, EstaEliminado: false },
    },
    orderBy: { TiendaTenantId: "asc" },
    select: { TiendaTenantId: true, TiposSilenciados: true },
  });
  const seguidores = seguimientos.filter((s) => !s.TiposSilenciados.includes(tipo));
  if (seguidores.length === 0) return [];

  const vinculos = new Map(
    (await leerVinculos(db, proveedorTenantId)).map((v) => [v.TiendaTenantId, v])
  );

  const clientes: { tienda: bigint; vinculo: Vinculo }[] = [];
  const noClientes: bigint[] = [];
  for (const { TiendaTenantId: tienda } of seguidores) {
    const vinculo = vinculos.get(tienda);
    if (vinculo && vinculo.Estado !== "BLOQUEADO") {
      clientes.push({ tienda, vinculo });
      continue;
    }
    const visible = esVisibleEnDirectorio(
      {
        proveedorTenantId,
        tipo: proveedor.Tipo,
        estaActivo: proveedor.EstaActivo,
        estaEliminado: proveedor.EstaEliminado,
        fechaVencimiento: proveedor.FechaVencimiento,
        estadoVerificacion: proveedor.PerfilProveedor?.EstadoVerificacion ?? "SIN_SOLICITAR",
        mostrarEnDirectorio: proveedor.PerfilProveedor?.MostrarEnDirectorio ?? false,
        tiendaTenantId: tienda,
        bloqueoALaTienda: vinculo?.Estado === "BLOQUEADO",
      },
      ahora
    );
    if (visible) noClientes.push(tienda);
  }

  const refs = new Set(p.refIds);
  const comoClientes = (lista: typeof clientes): TiendaAlcanzada[] =>
    lista.map((c) => ({ tiendaTenantId: c.tienda, esCliente: true }));
  const comoNoClientes = (lista: bigint[]): TiendaAlcanzada[] =>
    lista.map((tiendaTenantId) => ({ tiendaTenantId, esCliente: false }));
  const clientesEn = (localidades: Set<bigint>) =>
    clientes.filter(({ vinculo }) => {
      const localidad = localidadDelCliente(vinculo);
      return localidad !== null && localidades.has(localidad);
    });

  switch (audiencia) {
    case "SEGUIDORES":
      return [...comoClientes(clientes), ...comoNoClientes(noClientes)];

    case "CLIENTES":
      return comoClientes(clientes);

    case "LOCALIDADES": {
      if (refs.size === 0) return [];
      const localidades = await localidadesDeComercios(db, noClientes);
      const enLocalidad = noClientes.filter((t) => {
        const localidad = localidades.get(t) ?? null;
        return localidad !== null && refs.has(localidad);
      });
      return [...comoClientes(clientesEn(refs)), ...comoNoClientes(enLocalidad)];
    }

    case "ZONAS": {
      if (refs.size === 0) return [];
      const filas = await db.zonaRepartoLocalidad.findMany({
        where: {
          TenantId: proveedorTenantId,
          ZonaId: { in: [...refs] },
          Zona: { TenantId: proveedorTenantId, EstaEliminado: false },
        },
        select: { LocalidadId: true },
      });
      return comoClientes(clientesEn(new Set(filas.map((f) => f.LocalidadId))));
    }

    case "LISTA_PRECIO": {
      if (refs.size === 0) return [];
      const listas = await db.listaPrecio.findMany({
        where: { TenantId: proveedorTenantId, EstaEliminado: false },
        select: SELECT_LISTA,
      });
      return comoClientes(
        clientes.filter(({ vinculo }) => {
          const lista = listaParaCliente({
            listaCliente: vinculo.PersonaCliente?.ListaPrecio,
            listas,
          });
          return lista !== null && refs.has(lista.Id);
        })
      );
    }

    default: {
      const nunca: never = audiencia;
      throw new Error(`Audiencia desconocida: ${String(nunca)}`);
    }
  }
}
