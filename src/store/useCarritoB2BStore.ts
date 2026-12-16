"use client";

/**
 * Carrito de la tienda para los pedidos B2B (SPEC-PROV-005, D3, D26, PQ5).
 *
 * Vive en el navegador (`localStorage`), separado por comercio y usuario: cada renglón
 * guarda solo proveedor, artículo y cantidad. Precios, disponible y totales los pide la
 * pantalla a `POST /api/marketplace/carrito/validar` en cada cambio. Hay un carrito por
 * proveedor; el pedido se envía de a un proveedor.
 *
 * Todas las acciones reciben la `cuenta` (`claveCuenta`), así el mismo navegador puede
 * tener los carritos de varios usuarios sin mezclarlos.
 */
import { useCallback, useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useUserStore } from "@/store/useUserStore";

/** Tope de la cantidad de un renglón (el mismo del servidor, R5 de la spec 4). */
export const CANTIDAD_MAXIMA_CARRITO = 100_000;

/** Un renglón del carrito: solo lo que decide la tienda (D26). */
export interface RenglonCarrito {
  proveedorId: number;
  articuloId: number;
  cantidad: number;
}

/** Avisos de "Repetir pedido" que la pantalla del carrito muestra una vez (D21). No se persisten. */
export interface AvisosRepetir {
  cuenta: string;
  proveedorId: number;
  /** "Coca-Cola: ajustado al múltiplo de 6". */
  ajustes: string[];
  /** Descripciones de lo que ya no se puede pedir. */
  noDisponibles: string[];
}

interface CarritoB2BState {
  /** Renglones de cada cuenta (`tenantId:usuarioId`). */
  porCuenta: Record<string, RenglonCarrito[]>;
  avisosRepetir: AvisosRepetir | null;
  /** Suma la cantidad al renglón del artículo (o lo crea). */
  agregar: (cuenta: string, proveedorId: number, articuloId: number, cantidad: number) => void;
  /** Deja el renglón con esa cantidad (si no existe, lo crea). */
  fijarCantidad: (cuenta: string, proveedorId: number, articuloId: number, cantidad: number) => void;
  quitar: (cuenta: string, proveedorId: number, articuloId: number) => void;
  vaciarProveedor: (cuenta: string, proveedorId: number) => void;
  /** Cambia todo el carrito de un proveedor por estos renglones. */
  reemplazarProveedor: (
    cuenta: string,
    proveedorId: number,
    renglones: ReadonlyArray<{ articuloId: number; cantidad: number }>,
  ) => void;
  setAvisosRepetir: (avisos: AvisosRepetir | null) => void;
}

/** Clave del carrito de un usuario de un comercio; `null` si todavía no se conocen. */
export function claveCuenta(
  tenantId: number | string | null | undefined,
  usuarioId: number | string | null | undefined,
): string | null {
  if (tenantId === null || tenantId === undefined || tenantId === "") return null;
  if (usuarioId === null || usuarioId === undefined || usuarioId === "") return null;
  return `${tenantId}:${usuarioId}`;
}

/** Cantidad entera entre 1 y el tope; cualquier otra cosa no entra al carrito. */
function acotar(cantidad: number): number {
  if (!Number.isFinite(cantidad)) return 0;
  return Math.min(Math.max(Math.trunc(cantidad), 0), CANTIDAD_MAXIMA_CARRITO);
}

const mismoRenglon = (proveedorId: number, articuloId: number) => (r: RenglonCarrito) =>
  r.proveedorId === proveedorId && r.articuloId === articuloId;

export const useCarritoB2BStore = create<CarritoB2BState>()(
  persist(
    (set) => ({
      porCuenta: {},
      avisosRepetir: null,

      agregar: (cuenta, proveedorId, articuloId, cantidad) =>
        set((estado) => {
          const suma = acotar(cantidad);
          if (suma < 1) return estado;
          const actuales = estado.porCuenta[cuenta] ?? [];
          const existente = actuales.find(mismoRenglon(proveedorId, articuloId));
          const nuevos = existente
            ? actuales.map((r) =>
                r === existente ? { ...r, cantidad: acotar(r.cantidad + suma) } : r,
              )
            : [...actuales, { proveedorId, articuloId, cantidad: suma }];
          return { porCuenta: { ...estado.porCuenta, [cuenta]: nuevos } };
        }),

      fijarCantidad: (cuenta, proveedorId, articuloId, cantidad) =>
        set((estado) => {
          const fija = acotar(cantidad);
          if (fija < 1) return estado;
          const actuales = estado.porCuenta[cuenta] ?? [];
          const existe = actuales.some(mismoRenglon(proveedorId, articuloId));
          const nuevos = existe
            ? actuales.map((r) =>
                mismoRenglon(proveedorId, articuloId)(r) ? { ...r, cantidad: fija } : r,
              )
            : [...actuales, { proveedorId, articuloId, cantidad: fija }];
          return { porCuenta: { ...estado.porCuenta, [cuenta]: nuevos } };
        }),

      quitar: (cuenta, proveedorId, articuloId) =>
        set((estado) => ({
          porCuenta: {
            ...estado.porCuenta,
            [cuenta]: (estado.porCuenta[cuenta] ?? []).filter(
              (r) => !mismoRenglon(proveedorId, articuloId)(r),
            ),
          },
        })),

      vaciarProveedor: (cuenta, proveedorId) =>
        set((estado) => ({
          porCuenta: {
            ...estado.porCuenta,
            [cuenta]: (estado.porCuenta[cuenta] ?? []).filter((r) => r.proveedorId !== proveedorId),
          },
        })),

      reemplazarProveedor: (cuenta, proveedorId, renglones) =>
        set((estado) => {
          const otros = (estado.porCuenta[cuenta] ?? []).filter((r) => r.proveedorId !== proveedorId);
          const nuevos = renglones
            .map((r) => ({ proveedorId, articuloId: r.articuloId, cantidad: acotar(r.cantidad) }))
            .filter((r) => r.cantidad >= 1);
          return { porCuenta: { ...estado.porCuenta, [cuenta]: [...otros, ...nuevos] } };
        }),

      setAvisosRepetir: (avisos) => set({ avisosRepetir: avisos }),
    }),
    {
      name: "puntox-carrito-b2b",
      version: 1,
      // Los avisos de "Repetir pedido" se ven una sola vez: no se guardan
      partialize: (estado) => ({ porCuenta: estado.porCuenta }),
    },
  ),
);

const SIN_RENGLONES: RenglonCarrito[] = [];

/**
 * El carrito del usuario de la sesión: sus renglones, los proveedores con carrito y las
 * acciones ya atadas a su cuenta. Sin sesión cargada, está vacío y las acciones no hacen nada.
 */
export function useCarritoB2B() {
  const { user, tenant } = useUserStore();
  const cuenta = claveCuenta(tenant?.Id ?? tenant?.id, user?.Id);

  const renglones = useCarritoB2BStore((estado) =>
    cuenta ? (estado.porCuenta[cuenta] ?? SIN_RENGLONES) : SIN_RENGLONES,
  );
  const avisosRepetir = useCarritoB2BStore((estado) =>
    estado.avisosRepetir && estado.avisosRepetir.cuenta === cuenta ? estado.avisosRepetir : null,
  );

  const proveedoresIds = useMemo(
    () => [...new Set(renglones.map((r) => r.proveedorId))],
    [renglones],
  );

  const de = useCallback(
    (proveedorId: number) => renglones.filter((r) => r.proveedorId === proveedorId),
    [renglones],
  );

  const acciones = useMemo(() => {
    const s = useCarritoB2BStore.getState;
    return {
      agregar: (proveedorId: number, articuloId: number, cantidad: number) => {
        if (cuenta) s().agregar(cuenta, proveedorId, articuloId, cantidad);
      },
      fijarCantidad: (proveedorId: number, articuloId: number, cantidad: number) => {
        if (cuenta) s().fijarCantidad(cuenta, proveedorId, articuloId, cantidad);
      },
      quitar: (proveedorId: number, articuloId: number) => {
        if (cuenta) s().quitar(cuenta, proveedorId, articuloId);
      },
      vaciarProveedor: (proveedorId: number) => {
        if (cuenta) s().vaciarProveedor(cuenta, proveedorId);
      },
      reemplazarProveedor: (
        proveedorId: number,
        nuevos: ReadonlyArray<{ articuloId: number; cantidad: number }>,
      ) => {
        if (cuenta) s().reemplazarProveedor(cuenta, proveedorId, nuevos);
      },
      limpiarAvisosRepetir: () => s().setAvisosRepetir(null),
    };
  }, [cuenta]);

  return {
    cuenta,
    renglones,
    proveedoresIds,
    /** Cantidad de renglones (artículos distintos) de todos los proveedores. */
    cantidadRenglones: renglones.length,
    avisosRepetir,
    de,
    ...acciones,
  };
}
