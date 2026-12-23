/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Transacción simulada para probar los writers financieros con la sesión de caja
 * REAL en modalidad POR_USUARIO (SPEC-CAJA-002 T06).
 *
 * `resolverSesionCaja`, `resolverAutorizacionCaja`, `bloquearClave*` y
 * `configurarTimeoutLocks` corren de verdad; lo único simulado es Prisma: el
 * `tx` responde las lecturas de autorización (usuario, roles, acceso a la
 * sucursal) y de cajas abiertas a partir de un escenario chico, y registra los
 * locks advisory que se piden (modo y clave) para poder afirmar que las
 * escrituras toman `caja:{t}:{s}` COMPARTIDO.
 *
 * Los modelos de escritura (`movimiento`, `gasto`, `formaPago`, ...) son
 * `vi.fn()` que devuelven filas con Id creciente; cada test mira sus llamadas.
 */
import { vi } from "vitest";

export const TENANT_ID = 1n;
export const SUCURSAL_ID = 5n;
export const OTRA_SUCURSAL_ID = 6n;

export const LAURA = 20n;
export const SOFIA = 30n;
export const PEDRO = 40n;

export const CAJA_LAURA = 201n;
export const CAJA_SOFIA = 301n;

/** Usuario del escenario: sus permisos efectivos (`modulo:nivel`) y su rol. */
export interface UsuarioPrueba {
  id: bigint;
  permisos: string[];
  /** ADMINISTRADOR del comercio (tiene todo, no depende de claves sueltas). */
  admin?: boolean;
  /** Sin fila en UsuarioSucursal: no tiene acceso a la sucursal. */
  sinAcceso?: boolean;
}

/** Cajero común: `caja:get`, `caja:set` y los permisos de dominio que se indiquen. */
export const cajero = (id: bigint, ...dominio: string[]): UsuarioPrueba => ({
  id,
  permisos: ["caja:get", "caja:set", ...dominio],
});

/** Caja abierta `POR_USUARIO` de un titular. */
export function cajaAbiertaPorUsuario(
  id: bigint,
  titular: bigint,
  over: Record<string, unknown> = {},
) {
  return {
    Id: id,
    TenantId: TENANT_ID,
    SucursalId: SUCURSAL_ID,
    UsuarioAperturaId: titular,
    ModalidadCaja: "POR_USUARIO",
    FechaCierre: null,
    UsuarioCierreId: null,
    EstaEliminado: false,
    Usuario_Caja_UsuarioAperturaIdToUsuario: {
      Id: titular,
      Nombre: `usuario${titular}`,
      Persona_Empleado: null,
    },
    ...over,
  };
}

export interface LockTomado {
  modo: "compartido" | "exclusivo";
  clave: string;
}

export interface EscenarioCajas {
  usuarios: UsuarioPrueba[];
  cajas: ReturnType<typeof cajaAbiertaPorUsuario>[];
  /** `Sucursal.ModalidadCaja` propia; por defecto hereda. */
  modalidadSucursal?: string | null;
  /** `Configuracion.ModalidadCajaPredeterminada`; por defecto no hay configuración. */
  modalidadComercio?: string | null;
}

/** Id de rol por usuario (uno por usuario, para que el resolver bloquee su rol). */
const rolDe = (usuarioId: bigint) => 1000n + usuarioId;

/**
 * Transacción simulada con la autorización, las cajas abiertas y los locks de
 * un escenario POR_USUARIO. Los modelos de escritura los agrega `modelosEscritura`.
 */
export function crearTxCajasPorUsuario(escenario: EscenarioCajas) {
  const locks: LockTomado[] = [];
  const usuarioDe = (id: bigint) => escenario.usuarios.find((u) => u.id === id);

  const tx: Record<string, any> = {
    // Locks advisory (tagged template): se registran; `SET LOCAL` no es un lock.
    $executeRaw: vi.fn(async (strings: TemplateStringsArray, ...valores: unknown[]) => {
      const sql = Array.from(strings).join("?");
      if (sql.includes("pg_advisory_xact_lock_shared")) {
        locks.push({ modo: "compartido", clave: String(valores[0]) });
      } else if (sql.includes("pg_advisory_xact_lock")) {
        locks.push({ modo: "exclusivo", clave: String(valores[0]) });
      }
      return 0;
    }),
    $queryRaw: vi.fn(async () => []),

    // --- Lecturas de autorización (resolverAutorizacionCaja) ---
    perfilUsuario: {
      findMany: vi.fn(async ({ where }: any) =>
        usuarioDe(where.Usuario_Id) ? [{ Perfil_Id: rolDe(where.Usuario_Id) }] : [],
      ),
    },
    usuario: {
      findFirst: vi.fn(async ({ where }: any) => {
        const u = usuarioDe(where.Id);
        if (!u) return null;
        return {
          Id: u.id,
          EstaBloqueado: false,
          PerfilUsuario: [
            {
              Perfiles: {
                Id: rolDe(u.id),
                Tipo: u.admin ? "ADMINISTRADOR" : "EMPLEADO",
                TenantId: TENANT_ID,
                EstaEliminado: false,
                PerfilPermiso: u.permisos.map((Clave) => ({
                  Permiso: { Clave, EstaEliminado: false },
                })),
              },
            },
          ],
        };
      }),
    },
    // Sirve a la autorización (`EstaActiva`) y a la modalidad efectiva (`ModalidadCaja`).
    sucursal: {
      findFirst: vi.fn(async () => ({
        Id: SUCURSAL_ID,
        EstaActiva: true,
        ModalidadCaja: escenario.modalidadSucursal ?? null,
      })),
    },
    usuarioSucursal: {
      count: vi.fn(async ({ where }: any) =>
        usuarioDe(where.UsuarioId)?.sinAcceso ? 0 : 1,
      ),
    },
    configuracion: {
      findFirst: vi.fn(async () =>
        escenario.modalidadComercio
          ? { Id: 1n, ModalidadCajaPredeterminada: escenario.modalidadComercio }
          : null,
      ),
    },

    // --- Cajas: lectura del resolver y reclamos condicionales de los writers ---
    caja: {
      findMany: vi.fn(async ({ where, take }: any) => {
        const filas = escenario.cajas.filter(
          (c) =>
            c.TenantId === where.TenantId &&
            c.SucursalId === where.SucursalId &&
            c.FechaCierre === null &&
            (where.UsuarioAperturaId === undefined ||
              c.UsuarioAperturaId === where.UsuarioAperturaId),
        );
        return take ? filas.slice(0, take) : filas;
      }),
      findFirst: vi.fn(async ({ where }: any) =>
        escenario.cajas.find((c) => c.Id === where.Id && c.TenantId === where.TenantId) ??
        null,
      ),
      // Afecta una fila solo si esa caja existe y sigue abierta (`FechaCierre IS NULL`).
      updateMany: vi.fn(async ({ where }: any) => ({
        count: escenario.cajas.some((c) => c.Id === where.Id && c.FechaCierre === null) ? 1 : 0,
      })),
      count: vi.fn(async ({ where }: any) =>
        escenario.cajas.some((c) => c.Id === where.Id && c.FechaCierre === null) ? 1 : 0,
      ),
    },
  };

  Object.assign(tx, modelosEscritura());
  return { tx, locks, cajas: escenario.cajas };
}

export type TxCajasPorUsuario = ReturnType<typeof crearTxCajasPorUsuario>["tx"];

/**
 * Modelos que escriben los writers financieros. Devuelven filas con Id creciente
 * y eco de los datos, para que cada test inspeccione `mock.calls`.
 */
function modelosEscritura(): Record<string, any> {
  let secuencia = 5000n;
  const crear = () =>
    vi.fn(async (args?: { data?: Record<string, unknown> }) => ({
      Id: ++secuencia,
      ...(args?.data ?? {}),
    }));
  const simple = () => vi.fn(async () => ({}));

  return {
    comprobante: { create: crear(), update: simple() },
    comprobante_Factura: {
      create: simple(),
      update: simple(),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    comprobante_NotaCredito: { create: simple(), findMany: vi.fn(async (): Promise<any[]> => []) },
    comprobante_NotaDebito: { create: simple() },
    comprobante_Compra: { create: simple() },
    comprobante_CtaCteProveedor: { create: simple() },
    formaPago: {
      create: crear(),
      createMany: vi.fn(async () => ({ count: 0 })),
      findMany: vi.fn(async (): Promise<any[]> => []),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    formaPago_CtaCte: { create: simple() },
    // Plazo del cliente (SPEC-CTA-001): sin plazo, la ND/venta a cuenta corriente no vence
    persona_Cliente: {
      findFirst: vi.fn(async (): Promise<any> => ({ ActivarCtaCte: true, DiasPlazoPago: null })),
    },
    movimiento: { create: crear() },
    movimiento_CuentaCorrienteProveedor: { create: simple() },
    movimiento_CuentaCorriente: { create: crear() },
    comprobante_CuentaCorriente: { create: simple() },
    detalleCaja: {
      findFirst: vi.fn(async () => null),
      create: simple(),
      update: simple(),
    },
    detalleComprobante: { create: simple() },
    articulo: { findMany: vi.fn(async () => []), update: simple() },
    articuloStock: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      upsert: simple(),
    },
    precioLista: { update: simple(), updateMany: simple() },
    persona: { findFirst: vi.fn(async () => ({ Id: 5n })) },
    gasto: {
      create: crear(),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findFirstOrThrow: vi.fn(async () => ({})),
    },
    conceptoGastos: { findFirst: vi.fn(async () => ({ Id: 1n })) },
  };
}

/** Ids de caja que recibieron `updateMany` (acumuladores), sin repetir. */
export const cajasReclamadas = (tx: TxCajasPorUsuario): bigint[] =>
  Array.from(new Set(tx.caja.updateMany.mock.calls.map((c: any[]) => c[0].where.Id as bigint)));

/** `CajaId` de cada `movimiento.create`. */
export const cajasDeMovimientos = (tx: TxCajasPorUsuario): bigint[] =>
  tx.movimiento.create.mock.calls.map((c: any[]) => c[0].data.CajaId as bigint);

/** `CajaId` de cada `detalleCaja.create`. */
export const cajasDeDetalles = (tx: TxCajasPorUsuario): bigint[] =>
  tx.detalleCaja.create.mock.calls.map((c: any[]) => c[0].data.CajaId as bigint);

/** `data` de cada `caja.updateMany` (los incrementos de los acumuladores). */
export const incrementosDeCaja = (tx: TxCajasPorUsuario): Record<string, unknown>[] =>
  tx.caja.updateMany.mock.calls.map((c: any[]) => c[0].data);

/** El lock de la sucursal fue COMPARTIDO y nunca exclusivo (D1). */
export const lockSucursalCompartido = (locks: LockTomado[]) => {
  const clave = `caja:${TENANT_ID}:${SUCURSAL_ID}`;
  return (
    locks.some((l) => l.clave === clave && l.modo === "compartido") &&
    !locks.some((l) => l.clave === clave && l.modo === "exclusivo")
  );
};

/** Mensaje de la spec (§7.2) para quien no tiene su caja en POR_USUARIO. */
export const MENSAJE_SIN_CAJA_PROPIA =
  "No tenés una caja abierta en esta sucursal. Abrí tu caja para operar.";
