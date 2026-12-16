"use client";

/**
 * Carga el pedido B2B en el POS (`/ventas?pedido={id}`, SPEC-PROV-006 PD6).
 * Sin `pedidoId` limpia cualquier pedido que haya quedado en el store.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import { fetchProductosVentas } from "@/hooks/useProductos";
import { useVentaStore } from "@/store/ventaStore";
import {
  armarClienteDePedido,
  armarItemsDePedido,
  armarPedidoEnVenta,
  type DatosParaVentaPos,
} from "./modoPedido";

type Carga = Parameters<ReturnType<typeof useVentaStore.getState>["cargarPedido"]>[0];

/** Datos completos del cliente (condición de IVA, saldo), por su Id. */
async function buscarClienteCompleto(
  datos: DatosParaVentaPos,
  signal: AbortSignal,
) {
  try {
    const res = await fetch(`/api/ventas/clientes?Id=${datos.cliente.id}`, { signal });
    if (!res.ok) return undefined;
    const filas = await res.json();
    return Array.isArray(filas)
      ? filas.find((c: any) => Number(c.id) === datos.cliente.id)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Cada artículo del pedido, como lo ve el POS (stock, IVA, promociones). */
async function buscarProductos(datos: DatosParaVentaPos, signal: AbortSignal) {
  const resultados = await Promise.all(
    datos.renglones.map(async (r) => {
      try {
        const res = await fetchProductosVentas({
          signal,
          search: String(r.codigo),
          page: 1,
          limit: 5,
        });
        return res.data;
      } catch {
        return [];
      }
    }),
  );
  return resultados.flat();
}

export function usePedidoVenta(
  pedidoId: number | null,
  desde: "caja" | "pedido",
) {
  const router = useRouter();
  const { items, pedido, cargarPedido, clearVenta } = useVentaStore();
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState<Carga | null>(null);

  // Siempre lo último del store, sin re-disparar la carga
  const estado = useRef({ items, pedido });
  estado.current = { items, pedido };

  useEffect(() => {
    setError(null);
    setPendiente(null);
    if (!pedidoId) {
      // Sin ?pedido el POS es el de siempre: no queda nada de un pedido anterior
      if (estado.current.pedido) clearVenta();
      return;
    }
    if (estado.current.pedido?.id === pedidoId) return;

    const control = new AbortController();
    setCargando(true);
    (async () => {
      try {
        const url =
          desde === "caja"
            ? `/api/caja/pedidos-para-facturar?Id=${pedidoId}&paraVenta=true`
            : `/api/portal-proveedor/pedidos?Id=${pedidoId}&paraVenta=true`;
        const res = await fetch(url, { signal: control.signal });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(extractErrorMessage(json, "No se pudo cargar el pedido"));
        }
        const datos = json as DatosParaVentaPos;
        if (!datos.pedido.facturable) {
          throw new Error(
            datos.pedido.estado === "FACTURADO"
              ? "Este pedido ya fue facturado"
              : "Este pedido ya no se puede facturar",
          );
        }
        const [productos, completo] = await Promise.all([
          buscarProductos(datos, control.signal),
          buscarClienteCompleto(datos, control.signal),
        ]);
        if (control.signal.aborted) return;

        const carga: Carga = {
          pedido: armarPedidoEnVenta(datos, desde),
          cliente: armarClienteDePedido(datos, completo),
          items: armarItemsDePedido(datos, productos),
        };
        // Si había un carrito en curso, se confirma antes de pisarlo
        if (estado.current.items.length > 0) setPendiente(carga);
        else cargarPedido(carga);
      } catch (e) {
        if (control.signal.aborted) return;
        setError(e instanceof Error ? e.message : "No se pudo cargar el pedido");
      } finally {
        if (!control.signal.aborted) setCargando(false);
      }
    })();
    return () => control.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoId, desde]);

  const confirmarReemplazo = useCallback(() => {
    if (pendiente) cargarPedido(pendiente);
    setPendiente(null);
  }, [pendiente, cargarPedido]);

  /** No se pisa el carrito: se vuelve al POS de siempre. */
  const cancelarReemplazo = useCallback(() => {
    setPendiente(null);
    router.replace("/ventas");
  }, [router]);

  /** Vacía el carrito y vuelve a `/ventas` sin pedido. */
  const salirDelPedido = useCallback(() => {
    clearVenta();
    setError(null);
    router.replace("/ventas");
  }, [clearVenta, router]);

  return {
    cargando,
    error,
    pendiente,
    confirmarReemplazo,
    cancelarReemplazo,
    salirDelPedido,
  };
}
