import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/serverClient";
import prisma from "@/DB/prisma";
import { User } from "@supabase/supabase-js";
import { PerfilTipo, Prisma } from "../../../prisma/generated/prisma";
import { PermisoError } from "../requirePermiso";
import { createError } from "@/lib/errors/types";
import { Permission } from "./permissions";
import { getRequestAuthContext, setRequestAuthContext } from "./requestContext";
import { cookies } from "next/headers";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import {
  estadoSuscripcion,
  suscripcionBloqueada,
  type EstadoSuscripcion,
} from "@/lib/suscripcion/vencimiento";

// Definimos el tipo del resultado de la consulta de usuario
type UserContextData = Prisma.UsuarioGetPayload<{
  select: {
    Id: true;
    EstaBloqueado: true;
    PerfilUsuario: {
      select: {
        Perfiles: { select: { Tipo: true } };
      };
    };
  };
}>;

// ============================================================================
// CACHES - Optimización de rendimiento
// ============================================================================

// Cache de JWT de Supabase (evita llamadas de red)
const jwtCache = new Map<string, { user: User; timestamp: number }>();
const JWT_CACHE_TTL = 60 * 1000; // 60 segundos

// Cache de datos de usuario de la DB
const userContextCache = new Map<
  string,
  { data: UserContextData; timestamp: number }
>();

// Cache de acceso a sucursales
const branchAccessCache = new Map<
  string,
  { valid: boolean; timestamp: number }
>();

// Cache del estado de suscripción y del tipo de comercio por tenant
const suscripcionCache = new Map<
  number,
  { estado: EstadoSuscripcion; tipo: TipoComercio; timestamp: number }
>();

// Cache de sesiones activas (para logout forzado)
const sessionCache = new Map<string, { valid: boolean; timestamp: number }>();

const DB_CACHE_TTL = 30 * 1000; // 30 segundos para datos de DB

// ============================================================================
// TIPOS Y INTERFACES
// ============================================================================

/** Tipo de comercio: tienda (el de siempre) o proveedor del portal. */
export type TipoComercio = "TIENDA" | "PROVEEDOR";

export interface AuthContext {
  user: User;
  tenantId: number;
  usuarioId: number;
  sucursalId: number; // 0 si no se especificó header
  isSuperAdmin: boolean;
  isAdministrador: boolean; // Dueño del negocio — acceso completo a su tenant
  permissions: string[]; // Permisos del usuario desde JWT
  tipoComercio: TipoComercio; // Tipo del comercio de la sesión (siempre presente)
}

interface GetAuthContextOptions {
  req?: NextRequest; // Para leer headers (x-sucursal-id)
  permission?: Permission; // Permiso requerido (tipo estricto)
  checkActiveSession?: boolean; // Verificar en DB si la sesión sigue activa
  /**
   * No rechazar si la suscripción del comercio está bloqueada (vencida o
   * desactivada). Solo para lo que tiene que andar igual: ver el estado de
   * la suscripción, cerrar sesión.
   */
  permitirSuscripcionBloqueada?: boolean;
  /**
   * Tipo de comercio que exige el endpoint. Si el de la sesión es otro, 403.
   * Vale también para el superadmin: no es un permiso, es lo que el comercio es.
   */
  tipoComercio?: TipoComercio;
}

/** Motivo en `details` del 403 por suscripción bloqueada (lo usa el cliente). */
export const MOTIVO_SUSCRIPCION_BLOQUEADA = "SUSCRIPCION_BLOQUEADA";

// ============================================================================
// FUNCIÓN PRINCIPAL DE AUTENTICACIÓN
// ============================================================================

/** Rechaza con 403 si el comercio de la sesión no es del tipo pedido. */
function assertTipoComercio(
  actual: TipoComercio,
  requerido: TipoComercio | undefined,
): void {
  if (requerido && actual !== requerido) {
    throw createError.forbidden(
      requerido === "PROVEEDOR"
        ? "Esta función es solo para proveedores"
        : "Esta función es solo para tiendas",
    );
  }
}

/**
 * Función UNIFICADA de seguridad para Backend (API Routes / Server Actions).
 *
 * Valida:
 * 1. Autenticación (Supabase JWT con cache)
 * 2. Tenant (app_metadata)
 * 3. Sucursal (Header x-sucursal-id + pertenencia en DB)
 * 4. Permisos (JWT)
 *
 * Optimizaciones implementadas:
 * - JWT caching (evita llamadas a Supabase)
 * - Request-level caching (evita múltiples validaciones en el mismo request)
 * - DB query caching (reduce queries repetitivas)
 * - Tipos estrictos para permisos
 */
export async function getAuthContext(
  options: GetAuthContextOptions = {},
): Promise<AuthContext> {
  // 🚀 OPTIMIZACIÓN: Request-level cache
  // Si ya validamos este request, retornar resultado cacheado
  const cachedContext = getRequestAuthContext();
  if (cachedContext) {
    // El tipo de comercio se controla igual con el contexto cacheado
    assertTipoComercio(cachedContext.tipoComercio, options.tipoComercio);
    // Validar permiso si se requiere uno nuevo
    if (
      options.permission &&
      !cachedContext.isSuperAdmin &&
      !cachedContext.isAdministrador
    ) {
      if (!cachedContext.permissions.includes(options.permission)) {
        throw new PermisoError(`Permiso denegado: ${options.permission}`, 403);
      }
    }
    return cachedContext;
  }

  const { req, permission, checkActiveSession = false } = options;

  // 1. 🚀 Autenticación con JWT caching
  const user = await getCachedUser();

  if (!user) {
    throw createError.unauthorized("No autenticado");
  }

  // 2. Extraer Tenant
  const tenantIdRaw =
    user.app_metadata?.tenant_id || user.app_metadata?.tenantId;
  if (!tenantIdRaw) {
    throw createError.unauthorized("Usuario sin TenantId configurado");
  }
  const tenantId = Number(tenantIdRaw);

  // 3. Verificar Sesión Activa (Opcional, para logout forzado)
  if (checkActiveSession) {
    const isValid = await checkSessionAlive(user.id, tenantId);
    if (!isValid) throw createError.unauthorized("Sesión cerrada o expirada");
  }

  // 4. 🚀 Buscar Usuario en DB con cache
  const dbUsuario = await getCachedUserContext(user.id, tenantId);

  if (!dbUsuario)
    throw createError.unauthorized("Usuario no encontrado en base de datos");
  if (dbUsuario.EstaBloqueado) throw createError.forbidden("Usuario bloqueado");

  const usuarioId = Number(dbUsuario.Id);
  const isSuperAdmin = dbUsuario.PerfilUsuario.some(
    (pu) => pu.Perfiles.Tipo === PerfilTipo.SUPERADMIN,
  );

  // Administrador tiene acceso completo a su propio tenant (no a otros tenants)
  const isAdministrador =
    !isSuperAdmin &&
    dbUsuario.PerfilUsuario.some(
      (pu) => pu.Perfiles.Tipo === PerfilTipo.ADMINISTRADOR,
    );

  // 5. Suscripción del comercio: vencida (pasada la gracia) o desactivada
  //    → sin acceso. El superadmin nunca queda bloqueado. La misma lectura
  //    (con su caché) trae el tipo de comercio, que va siempre en el contexto.
  const { estado, tipo: tipoComercio } = await getCachedInfoTenant(tenantId);
  if (!isSuperAdmin && !options.permitirSuscripcionBloqueada) {
    if (suscripcionBloqueada(estado)) {
      throw createError.forbidden(
        estado === "desactivada"
          ? "El comercio está desactivado. Contactá a PuntoX para reactivarlo."
          : "La suscripción del comercio está vencida. Renovala para volver a usar PuntoX.",
        { motivo: MOTIVO_SUSCRIPCION_BLOQUEADA, estado },
      );
    }
  }

  // 5a. Tipo de comercio pedido por el endpoint (el superadmin no lo saltea)
  assertTipoComercio(tipoComercio, options.tipoComercio);

  // 5b. 🚀 Validar Sucursal con cache (Si se provee request)
  let sucursalId = 0;
  if (req) {
    const sucursalHeader = req.headers.get("x-sucursal-id");
    if (sucursalHeader) {
      if (!/^\d+$/.test(sucursalHeader.trim())) {
        throw createError.forbidden("No tienes acceso a la sucursal solicitada");
      }
      sucursalId = Number(sucursalHeader.trim());

      // SuperAdmin y Administrador acceden a todas las sucursales de SU
      // tenant; antes no se verificaba nada y podían mandar el Id de una
      // sucursal de otro comercio. El resto, solo a las asignadas.
      const tieneAcceso =
        isSuperAdmin || isAdministrador
          ? await getCachedBranchInTenant(sucursalId, tenantId)
          : await getCachedBranchAccess(usuarioId, sucursalId, tenantId);

      if (!tieneAcceso) {
        throw createError.forbidden(
          "No tienes acceso a la sucursal solicitada",
        );
      }
    }
  }

  // 6. 🚀 Validar Permiso (Solo JWT, sin fallback a DB)
  let permissions = (user.app_metadata?.permissions as string[]) || [];

  if (permission && !isSuperAdmin && !isAdministrador) {
    if (!permissions.includes(permission)) {
      // 🚀 FALLBACK: Verificar en DB por si el token está stale (no actualizado)
      // Esto pasa cuando se asignan permisos pero el usuario no ha relogueado
      try {
        const { calcularPermisosUsuario } =
          await import("./updateUserPermissions");
        const { permisos: dbPermissions, isAdministrador: isAdminDB } =
          await calcularPermisosUsuario(user.id);

        // Si en DB es Administrador, tiene acceso completo
        if (isAdminDB) {
          permissions = ["*"];
        } else if (!dbPermissions.includes(permission)) {
          throw new PermisoError(`Permiso denegado: ${permission}`, 403);
        } else {
          // Si tiene permiso en DB, permitimos continuar
          // Nota: El JWT seguirá stale hasta el próximo login/refresh
          permissions = dbPermissions;
        }
      } catch (error) {
        if (error instanceof PermisoError) throw error;
        // Si falla la verificación en DB, asumir que no tiene permiso
        throw new PermisoError(`Permiso denegado: ${permission}`, 403);
      }
    }
  }

  // 7. Límite de escrituras por usuario (POST/PUT/PATCH/DELETE). Las
  //    lecturas no se cuentan. Se consume una vez por request (después queda
  //    el contexto en cache). Si la base falla, se permite (fail open).
  if (req && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    await assertDentroDelLimite(LIMITES_API.escrituraUsuario, String(usuarioId));
  }

  // Construir contexto
  const context: AuthContext = {
    user,
    tenantId,
    usuarioId,
    sucursalId,
    isSuperAdmin,
    isAdministrador,
    permissions,
    tipoComercio,
  };

  // 🚀 Guardar en request-level cache
  setRequestAuthContext(context);

  return context;
}

// ============================================================================
// HELPER FUNCTIONS - Caching optimizado
// ============================================================================

/**
 * 🚀 Obtiene el usuario de Supabase con JWT caching
 * Evita llamadas de red repetitivas a Supabase
 */
async function getCachedUser(): Promise<User | null> {
  const cookieStore = await cookies();
  const accessToken =
    cookieStore.get("sb-access-token")?.value ||
    cookieStore.get("supabase-auth-token")?.value;

  if (!accessToken) {
    // Si no hay token, hacer llamada normal
    const supabase = await getSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user;
  }

  // Verificar cache
  const cached = jwtCache.get(accessToken);
  const now = Date.now();

  if (cached && now - cached.timestamp < JWT_CACHE_TTL) {
    return cached.user;
  }

  // Cache miss - obtener de Supabase
  const supabase = await getSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (user && !error) {
    jwtCache.set(accessToken, { user, timestamp: now });

    // Limpieza periódica del cache (cada 100 requests aprox)
    if (Math.random() < 0.01) {
      cleanExpiredCache(jwtCache, JWT_CACHE_TTL);
    }
  }

  return user;
}

/**
 * 🚀 Obtiene datos del usuario de la DB con cache
 */
async function getCachedUserContext(
  authUserId: string,
  tenantId: number,
): Promise<UserContextData | null> {
  const cacheKey = `${authUserId}-${tenantId}`;
  const now = Date.now();
  const cached = userContextCache.get(cacheKey);

  if (cached && now - cached.timestamp < DB_CACHE_TTL) {
    return cached.data;
  }

  const dbUsuario = await prisma.usuario.findFirst({
    where: {
      AuthUserId: authUserId,
      TenantId: BigInt(tenantId),
      EstaEliminado: false,
    },
    select: {
      Id: true,
      EstaBloqueado: true,
      PerfilUsuario: {
        select: {
          Perfiles: { select: { Tipo: true } },
        },
      },
    },
  });

  if (dbUsuario) {
    userContextCache.set(cacheKey, { data: dbUsuario, timestamp: now });
  }

  return dbUsuario;
}

/**
 * 🚀 Valida acceso a sucursal con cache
 */
async function getCachedBranchAccess(
  usuarioId: number,
  sucursalId: number,
  tenantId: number,
): Promise<boolean> {
  const cacheKey = `${usuarioId}-${sucursalId}-${tenantId}`;
  const now = Date.now();
  const cached = branchAccessCache.get(cacheKey);

  if (cached && now - cached.timestamp < DB_CACHE_TTL) {
    return cached.valid;
  }

  const count = await prisma.usuarioSucursal.count({
    where: {
      UsuarioId: BigInt(usuarioId),
      SucursalId: BigInt(sucursalId),
      TenantId: BigInt(tenantId),
      // La sucursal debe ser del comercio y no estar dada de baja
      Sucursal: { TenantId: BigInt(tenantId), EstaEliminado: false },
    },
  });

  const isValid = count > 0;
  branchAccessCache.set(cacheKey, { valid: isValid, timestamp: now });
  return isValid;
}

/**
 * Estado de la suscripción y tipo del tenant en una sola lectura (con cache
 * de 30 s: al renovar, el acceso vuelve en menos de medio minuto). El tipo
 * nulo o desconocido cuenta como TIENDA.
 */
async function getCachedInfoTenant(
  tenantId: number,
): Promise<{ estado: EstadoSuscripcion; tipo: TipoComercio }> {
  const now = Date.now();
  const cached = suscripcionCache.get(tenantId);
  if (cached && now - cached.timestamp < DB_CACHE_TTL) {
    return { estado: cached.estado, tipo: cached.tipo };
  }

  const tenant = await prisma.tenant.findUnique({
    where: { Id: BigInt(tenantId) },
    select: { EstaActivo: true, FechaVencimiento: true, Tipo: true },
  });
  // Sin tenant no hay a quién bloquear: lo rechaza el resto de la validación.
  const estado = tenant ? estadoSuscripcion(tenant) : "activa";
  const tipo: TipoComercio = tenant?.Tipo === "PROVEEDOR" ? "PROVEEDOR" : "TIENDA";
  suscripcionCache.set(tenantId, { estado, tipo, timestamp: now });
  return { estado, tipo };
}

/**
 * Estado de la suscripción del tenant (misma caché de 30 s).
 */
export async function getCachedEstadoSuscripcion(
  tenantId: number,
): Promise<EstadoSuscripcion> {
  return (await getCachedInfoTenant(tenantId)).estado;
}

/**
 * La sucursal existe, no está eliminada y es del tenant (con cache).
 */
async function getCachedBranchInTenant(
  sucursalId: number,
  tenantId: number,
): Promise<boolean> {
  const cacheKey = `tenant-${sucursalId}-${tenantId}`;
  const now = Date.now();
  const cached = branchAccessCache.get(cacheKey);
  if (cached && now - cached.timestamp < DB_CACHE_TTL) {
    return cached.valid;
  }

  const count = await prisma.sucursal.count({
    where: {
      Id: BigInt(sucursalId),
      TenantId: BigInt(tenantId),
      EstaEliminado: false,
    },
  });

  const isValid = count > 0;
  branchAccessCache.set(cacheKey, { valid: isValid, timestamp: now });
  return isValid;
}

/**
 * Verifica si la sesión sigue activa en la DB
 */
async function checkSessionAlive(
  userId: string,
  tenantId: number,
): Promise<boolean> {
  const cacheKey = `${userId}-${tenantId}`;
  const now = Date.now();
  const cached = sessionCache.get(cacheKey);

  if (cached && now - cached.timestamp < DB_CACHE_TTL) {
    return cached.valid;
  }

  // Verificar en DB con query optimizada
  const sesiones = await prisma.$queryRaw`
    SELECT "Id" FROM "SesionActiva"
    WHERE "TenantId" = ${BigInt(tenantId)}
    AND "UsuarioId" = (SELECT "Id" FROM "Usuario" WHERE "AuthUserId" = ${userId} LIMIT 1)
    AND "EstaActiva" = true
    LIMIT 1
  `;

  const isValid = Array.isArray(sesiones) && sesiones.length > 0;

  sessionCache.set(cacheKey, { valid: isValid, timestamp: now });
  return isValid;
}

/**
 * Limpia entradas expiradas del cache
 */
function cleanExpiredCache<T>(
  cache: Map<string, { timestamp: number } & T>,
  ttl: number,
): void {
  const now = Date.now();
  for (const [key, value] of cache.entries()) {
    if (now - value.timestamp > ttl) {
      cache.delete(key);
    }
  }
}

// ============================================================================
// FUNCIONES DE UTILIDAD Y COMPATIBILIDAD
// ============================================================================

/**
 * 🚀 Invalida todos los caches de un usuario específico
 * Útil cuando cambian permisos o se bloquea al usuario
 */
export function invalidateUserCache(authUserId: string, tenantId?: number) {
  // Limpiar JWT cache (todas las entradas del usuario)
  for (const [key] of jwtCache.entries()) {
    jwtCache.delete(key);
  }

  // Limpiar user context cache
  if (tenantId) {
    userContextCache.delete(`${authUserId}-${tenantId}`);
    sessionCache.delete(`${authUserId}-${tenantId}`);
  } else {
    // Limpiar todas las entradas del usuario
    for (const [key] of userContextCache.entries()) {
      if (key.startsWith(`${authUserId}-`)) {
        userContextCache.delete(key);
      }
    }
    for (const [key] of sessionCache.entries()) {
      if (key.startsWith(`${authUserId}-`)) {
        sessionCache.delete(key);
      }
    }
  }
}

/**
 * 🚀 Invalida cache de acceso a sucursales
 */
export function invalidateBranchCache(usuarioId: number) {
  for (const [key] of branchAccessCache.entries()) {
    if (key.startsWith(`${usuarioId}-`)) {
      branchAccessCache.delete(key);
    }
  }
}

/**
 * Mantenemos compatibilidad hacia atrás (deprecado)
 * @deprecated Usar getAuthContext directamente
 */
export async function getAuthUser(verificarSesionActiva: boolean = false) {
  try {
    const ctx = await getAuthContext({
      checkActiveSession: verificarSesionActiva,
    });
    return {
      user: ctx.user,
      tenantId: ctx.tenantId,
      error: null,
    };
  } catch (e: any) {
    return {
      user: null,
      tenantId: null,
      error: NextResponse.json({ message: e.message }, { status: 401 }),
    };
  }
}
