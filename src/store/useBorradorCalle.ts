"use client";

/**
 * Borrador del pedido que arma el preventista (SPEC-CALLE-002 D8, PD9). Vive en el teléfono,
 * separado por comercio, usuario y cliente: sobrevive a un corte, a recargar y a cerrar sesión, y
 * otro usuario del mismo teléfono no lo ve. Guarda la clave del envío: reintentar es el mismo.
 */
import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { CANTIDAD_MAXIMA_CARRITO, claveCuenta } from "@/store/useCarritoB2BStore";
import { useUserStore } from "@/store/useUserStore";

/** Guarda el nombre para que se lea sin conexión; los precios los da siempre el servidor. */
export interface RenglonBorrador {
  articuloId: number;
  cantidad: number;
  descripcion: string;
  unidad: string;
  /** De a cuánto suma el botón "+". */
  paso: number;
  minimo: number;
}

export interface Borrador {
  clave: string;
  renglones: RenglonBorrador[];
  condicionPago: string | null;
  notas: string;
  /** Se envió sin saber si llegó: se puede reintentar aunque los controles ya no den. */
  sinConfirmar: boolean;
}

interface EstadoBorradores {
  porCuenta: Record<string, Record<string, Borrador>>;
  guardar: (cuenta: string, destino: string, cambio: Partial<Borrador>) => void;
  borrar: (cuenta: string, destino: string) => void;
}

/** `randomUUID` no existe si la página no es segura (al probar desde la red local). */
export const claveNueva = () =>
  crypto.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 8)}`;

export const useBorradorCalleStore = create<EstadoBorradores>()(
  persist(
    (set) => ({
      porCuenta: {},
      guardar: (cuenta, destino, cambio) =>
        set((estado) => {
          const deCuenta = estado.porCuenta[cuenta] ?? {};
          const actual = deCuenta[destino] ?? {
            clave: claveNueva(),
            renglones: [],
            condicionPago: null,
            notas: "",
            sinConfirmar: false,
          };
          return {
            porCuenta: {
              ...estado.porCuenta,
              [cuenta]: { ...deCuenta, [destino]: { ...actual, ...cambio } },
            },
          };
        }),
      borrar: (cuenta, destino) =>
        set((estado) => {
          const resto = { ...estado.porCuenta[cuenta] };
          delete resto[destino];
          return { porCuenta: { ...estado.porCuenta, [cuenta]: resto } };
        }),
    }),
    { name: "puntox-borrador-calle", version: 1 },
  ),
);

const acotar = (cantidad: number) =>
  Math.min(Math.max(Math.trunc(cantidad) || 1, 1), CANTIDAD_MAXIMA_CARRITO);

/** El pedido nuevo de un cliente, o lo que se le agrega a uno que ya existe. */
export const destinoBorrador = (clienteId: number, pedidoId: number | null) =>
  pedidoId === null ? `${clienteId}` : `${clienteId}:${pedidoId}`;

const SIN_RENGLONES: RenglonBorrador[] = [];

export function useBorradorCalle(clienteId: number, pedidoId: number | null) {
  const cuenta = useUserStore((s) => claveCuenta(s.tenant?.Id ?? s.tenant?.id, s.user?.Id));
  const destino = destinoBorrador(clienteId, pedidoId);
  const borrador = useBorradorCalleStore((s) => (cuenta ? s.porCuenta[cuenta]?.[destino] : undefined));

  const acciones = useMemo(() => {
    const store = useBorradorCalleStore.getState;
    const renglones = () => (cuenta && store().porCuenta[cuenta]?.[destino]?.renglones) || SIN_RENGLONES;
    const guardar = (cambio: Partial<Borrador>) => {
      // Cambió el contenido: lo que se haya enviado antes ya no es este pedido
      if (cuenta) store().guardar(cuenta, destino, { sinConfirmar: false, ...cambio });
    };
    return {
      guardar,
      /** Suma artículos; el que ya estaba queda con la cantidad que tenía. */
      agregar: (nuevos: RenglonBorrador[]) => {
        const actuales = renglones();
        const faltan = nuevos.filter((n) => !actuales.some((r) => r.articuloId === n.articuloId));
        guardar({ renglones: [...actuales, ...faltan.map((r) => ({ ...r, cantidad: acotar(r.cantidad) }))] });
      },
      fijarCantidad: (articuloId: number, cantidad: number) =>
        guardar({
          renglones: renglones().map((r) =>
            r.articuloId === articuloId ? { ...r, cantidad: acotar(cantidad) } : r,
          ),
        }),
      quitar: (articuloId: number) =>
        guardar({ renglones: renglones().filter((r) => r.articuloId !== articuloId) }),
      /** El mismo contenido, como un envío distinto. */
      renovarClave: () => guardar({ clave: claveNueva() }),
      borrar: () => {
        if (cuenta) store().borrar(cuenta, destino);
      },
      /** Pasa lo que se quería agregar a un pedido aparte (D12). */
      pasarAPedidoAparte: () => {
        if (!cuenta) return;
        const aparte = destinoBorrador(clienteId, null);
        // Si ya había un borrador para el cliente, se suma a ese
        const juntos = new Map(
          (store().porCuenta[cuenta]?.[aparte]?.renglones ?? SIN_RENGLONES).map((r) => [r.articuloId, r]),
        );
        for (const r of renglones()) {
          const cantidad = acotar(r.cantidad + (juntos.get(r.articuloId)?.cantidad ?? 0));
          juntos.set(r.articuloId, { ...r, cantidad });
        }
        store().guardar(cuenta, aparte, { sinConfirmar: false, renglones: [...juntos.values()] });
        store().borrar(cuenta, destino);
      },
    };
  }, [cuenta, destino, clienteId]);

  return { borrador, renglones: borrador?.renglones ?? SIN_RENGLONES, ...acciones };
}
