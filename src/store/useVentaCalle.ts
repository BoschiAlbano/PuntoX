"use client";

/**
 * La venta que se está armando en `/calle` (SPEC-CALLE-004 D6, R7). Vive en el teléfono, separada
 * por comercio y usuario. Lo enviado queda guardado hasta saber si llegó: aunque se cierre la
 * pantalla, solo se puede reintentar lo mismo, con la misma clave.
 */
import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ClienteParaVender } from "@/lib/calle/autoventa";
import type { AutoventaInput } from "@/lib/validations/calle.schema";
import { claveNueva } from "./useBorradorCalle";
import { claveCuenta } from "./useCarritoB2BStore";
import { useUserStore } from "./useUserStore";

export interface RenglonVenta {
  articuloId: number;
  cantidad: number;
  descripcion: string;
}

export interface VentaEnCurso {
  cliente: ClienteParaVender;
  renglones: RenglonVenta[];
  /** Lo que se mandó sin saber todavía si se guardó */
  enviada: AutoventaInput | null;
}

interface EstadoVentas {
  porCuenta: Record<string, VentaEnCurso>;
  guardar: (cuenta: string, venta: VentaEnCurso) => void;
  borrar: (cuenta: string) => void;
}

export const useVentaCalleStore = create<EstadoVentas>()(
  persist(
    (set) => ({
      porCuenta: {},
      guardar: (cuenta, venta) => set((e) => ({ porCuenta: { ...e.porCuenta, [cuenta]: venta } })),
      borrar: (cuenta) =>
        set((e) => {
          const porCuenta = { ...e.porCuenta };
          delete porCuenta[cuenta];
          return { porCuenta };
        }),
    }),
    { name: "puntox-venta-calle", version: 1 },
  ),
);

export function useVentaCalle() {
  const cuenta = useUserStore((s) => claveCuenta(s.tenant?.Id ?? s.tenant?.id, s.user?.Id));
  const venta = useVentaCalleStore((s) => (cuenta ? s.porCuenta[cuenta] : undefined)) ?? null;

  const acciones = useMemo(() => {
    const store = useVentaCalleStore.getState;
    const cambiar = (cambio: Partial<VentaEnCurso>) => {
      const actual = cuenta && store().porCuenta[cuenta];
      if (cuenta && actual) store().guardar(cuenta, { ...actual, ...cambio });
    };
    return {
      /** Empieza con un cliente, o cambia de cliente sin perder los artículos. */
      elegirCliente: (cliente: ClienteParaVender) => {
        if (!cuenta) return;
        const renglones = store().porCuenta[cuenta]?.renglones ?? [];
        store().guardar(cuenta, { cliente, renglones, enviada: null });
      },
      /** Con cantidad 0, sale de la venta. */
      fijarCantidad: (r: RenglonVenta) => {
        const actuales = (cuenta && store().porCuenta[cuenta]?.renglones) || [];
        const cantidad = Math.max(Math.trunc(r.cantidad) || 0, 0);
        const estaba = actuales.some((a) => a.articuloId === r.articuloId);
        const renglones = estaba
          ? actuales.map((a) => (a.articuloId === r.articuloId ? { ...r, cantidad } : a))
          : [...actuales, { ...r, cantidad }];
        cambiar({ renglones: renglones.filter((a) => a.cantidad > 0) });
      },
      marcarEnviada: (datos: AutoventaInput | null) => cambiar({ enviada: datos }),
      borrar: () => {
        if (cuenta) store().borrar(cuenta);
      },
    };
  }, [cuenta]);

  return { venta, claveNueva, ...acciones };
}
