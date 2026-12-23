/**
 * Lo que un comercio ve del otro en un vínculo (SPEC-PROV-003, D10, R9, PD4).
 *
 * Son los únicos lectores permitidos: devuelven claves fijas (hay tests que las
 * fijan) para que ninguna ruta exponga un campo de más. Nada de stock, ventas
 * ni clientes del otro comercio.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { cuitValido, mismoCuit, normalizarCuit } from "./invitacion";

type Id = bigint | number;

/** Cliente de Prisma o de una transacción, solo lo que usan los lectores. */
type DbPerfiles = Pick<
  Prisma.TransactionClient,
  "configuracion" | "perfilProveedor" | "sucursal"
>;

/** Cliente de Prisma o de una transacción para buscar por CUIT. */
type DbBusqueda = Pick<Prisma.TransactionClient, "configuracion">;

/** Perfil público del proveedor: lo que ve la tienda (D6, D10). */
export interface PerfilPublicoProveedor {
  tenantId: number;
  razonSocial: string;
  nombreFantasia: string | null;
  /** Logo del comercio (`Configuracion.Foto`). */
  logo: string | null;
  /** Nombre de la localidad. */
  localidad: string | null;
  /** Descripción del `PerfilProveedor`. */
  descripcion: string | null;
}

/** Datos de la tienda que ve el proveedor (D10). */
export interface DatosTienda {
  tenantId: number;
  razonSocial: string;
  nombreFantasia: string | null;
  /** Solo dígitos. */
  cuit: string;
  direccion: string;
  localidad: string | null;
  condicionIva: string | null;
  /** `Telefono`, o `Celular` si no hay. */
  telefono: string | null;
  email: string | null;
  sucursalEntrega: { id: number; nombre: string; direccion: string | null };
}

/** Nombre y logo del proveedor para la página pública (D5, R9). */
export interface NombrePublicoProveedor {
  /** Nombre de fantasía o, si no hay, razón social. */
  nombre: string;
  logo: string | null;
}

/** Solo los comercios proveedor activos y no eliminados tienen perfil público. */
const PROVEEDOR_ACTIVO = {
  Tipo: "PROVEEDOR",
  EstaActivo: true,
  EstaEliminado: false,
} as const satisfies Prisma.TenantWhereInput;

/** Última `Configuracion` no eliminada de un comercio (no es única por comercio). */
const ULTIMA = { Id: "desc" } as const;

const texto = (valor: string | null | undefined): string | null => {
  const limpio = valor?.trim();
  return limpio ? limpio : null;
};

/**
 * Perfil público de un comercio proveedor (D6, D10): razón social, nombre de
 * fantasía, logo, localidad y descripción. `null` si no es un proveedor activo
 * o todavía no tiene `Configuracion`.
 */
export async function perfilPublicoProveedor(
  db: DbPerfiles,
  tenantId: Id,
): Promise<PerfilPublicoProveedor | null> {
  const TenantId = BigInt(tenantId);
  const config = await db.configuracion.findFirst({
    where: { TenantId, EstaEliminado: false, Tenant: PROVEEDOR_ACTIVO },
    orderBy: ULTIMA,
    select: {
      RazonSocial: true,
      NombreFantasia: true,
      Foto: true,
      Localidad: { select: { Descripcion: true } },
    },
  });
  if (!config) return null;

  const perfil = await db.perfilProveedor.findUnique({
    where: { TenantId },
    select: { Descripcion: true },
  });

  return {
    tenantId: Number(TenantId),
    razonSocial: config.RazonSocial,
    nombreFantasia: texto(config.NombreFantasia),
    logo: texto(config.Foto),
    localidad: config.Localidad?.Descripcion ?? null,
    descripcion: texto(perfil?.Descripcion),
  };
}

/**
 * Datos fiscales y de contacto de una tienda y su sucursal de entrega, para el
 * proveedor (D10). `null` si la tienda no tiene `Configuracion` o la sucursal no
 * es suya. No lleva stock, ventas ni clientes (R9).
 */
export async function datosTienda(
  db: DbPerfiles,
  tenantId: Id,
  sucursalId: Id,
): Promise<DatosTienda | null> {
  const TenantId = BigInt(tenantId);
  const config = await db.configuracion.findFirst({
    where: { TenantId, EstaEliminado: false },
    orderBy: ULTIMA,
    select: {
      RazonSocial: true,
      NombreFantasia: true,
      Cuit: true,
      Direccion: true,
      Telefono: true,
      Celular: true,
      Email: true,
      Localidad: { select: { Descripcion: true } },
      CondicionIva: { select: { Descripcion: true } },
    },
  });
  if (!config) return null;

  // La sucursal tiene que ser de esa tienda: el id viene de un vínculo, pero se verifica
  const sucursal = await db.sucursal.findFirst({
    where: { Id: BigInt(sucursalId), TenantId, EstaEliminado: false },
    select: { Id: true, Nombre: true, Direccion: true },
  });
  if (!sucursal) return null;

  return {
    tenantId: Number(TenantId),
    razonSocial: config.RazonSocial,
    nombreFantasia: texto(config.NombreFantasia),
    cuit: normalizarCuit(config.Cuit),
    direccion: config.Direccion,
    localidad: config.Localidad?.Descripcion ?? null,
    condicionIva: config.CondicionIva?.Descripcion ?? null,
    telefono: texto(config.Telefono) ?? texto(config.Celular),
    email: texto(config.Email),
    sucursalEntrega: {
      id: Number(sucursal.Id),
      nombre: sucursal.Nombre,
      direccion: texto(sucursal.Direccion),
    },
  };
}

/**
 * Nombre y logo de un proveedor para la página pública de la invitación (D5,
 * R9). `null` si no es un proveedor activo o no tiene `Configuracion`.
 */
export async function nombrePublicoProveedor(
  db: DbPerfiles,
  tenantId: Id,
): Promise<NombrePublicoProveedor | null> {
  const config = await db.configuracion.findFirst({
    where: {
      TenantId: BigInt(tenantId),
      EstaEliminado: false,
      Tenant: PROVEEDOR_ACTIVO,
    },
    orderBy: ULTIMA,
    select: { RazonSocial: true, NombreFantasia: true, Foto: true },
  });
  if (!config) return null;
  return {
    nombre: texto(config.NombreFantasia) ?? config.RazonSocial,
    logo: texto(config.Foto),
  };
}

/**
 * Busca el comercio proveedor cuyo CUIT es `cuit` (D6, D14, R6). Devuelve su
 * `tenantId` o `null`.
 *
 * Solo cuentan los comercios `PROVEEDOR` activos y no eliminados, y se compara
 * con la ÚLTIMA `Configuracion` no eliminada de cada uno. Un CUIT que no pasa el
 * dígito verificador (o el placeholder de once ceros) no encuentra a nadie.
 *
 * `Configuracion.Cuit` es texto libre y puede traer guiones o espacios, así que
 * no se compara por igualdad: se traen los candidatos cuyo CUIT contiene los
 * 8 dígitos del medio (siempre contiguos, con cualquier separador entre el tipo
 * y el verificador) y se confirma en JS con `mismoCuit`. Si hubiera más de un
 * comercio con ese CUIT (no es único), gana el de menor Id.
 */
export async function buscarProveedorPorCuit(
  db: DbBusqueda,
  cuit: string,
): Promise<number | null> {
  if (!cuitValido(cuit)) return null;
  const digitos = normalizarCuit(cuit);

  const candidatas = await db.configuracion.findMany({
    where: {
      EstaEliminado: false,
      Tenant: PROVEEDOR_ACTIVO,
      Cuit: { contains: digitos.slice(2, 10) },
    },
    select: { TenantId: true },
  });
  const tenantIds = [...new Set(candidatas.map((c) => c.TenantId))];
  if (tenantIds.length === 0) return null;

  // La última configuración de cada candidato: la anterior ya no vale
  const ultimas = await db.configuracion.findMany({
    where: { TenantId: { in: tenantIds }, EstaEliminado: false },
    orderBy: [{ TenantId: "asc" }, ULTIMA],
    distinct: ["TenantId"],
    select: { TenantId: true, Cuit: true },
  });

  const coincidentes = ultimas
    .filter((c) => mismoCuit(c.Cuit, digitos))
    .map((c) => c.TenantId)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return coincidentes.length > 0 ? Number(coincidentes[0]) : null;
}
