"use client";

/**
 * Pantalla del carrito de la tienda (SPEC-PROV-005, §5.4, D3, D21): una sección por proveedor
 * con artículos y los avisos de "Repetir pedido" (lo que se ajustó y lo que ya no está).
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Skeleton } from "@heroui/react";
import { Info, ShoppingCart, X } from "lucide-react";
import { useCarritoB2B } from "@/store/useCarritoB2BStore";
import { textoNoDisponibles } from "../pedidos/repetirPedido";
import { SeccionCarrito } from "./SeccionCarrito";

export default function PaginaCarrito() {
  const { proveedoresIds, avisosRepetir, limpiarAvisosRepetir } = useCarritoB2B();

  // El carrito sale del navegador: recién se muestra al montar
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);

  if (!montado) {
    return <Skeleton data-testid="carrito-cargando" className="h-48 rounded-2xl" />;
  }

  const hayAvisos =
    avisosRepetir && (avisosRepetir.ajustes.length > 0 || avisosRepetir.noDisponibles.length > 0);

  return (
    <div className="flex flex-col gap-4">
      {hayAvisos && (
        <div
          role="status"
          data-testid="avisos-repetir"
          className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900"
        >
          <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
          <ul className="min-w-0 flex-1 list-none space-y-0.5">
            {avisosRepetir.ajustes.map((texto) => (
              <li key={texto}>{texto}</li>
            ))}
            {avisosRepetir.noDisponibles.length > 0 && (
              <li>{textoNoDisponibles(avisosRepetir.noDisponibles)}</li>
            )}
          </ul>
          <button
            type="button"
            aria-label="Cerrar los avisos"
            className="text-amber-700 hover:text-amber-900"
            onClick={limpiarAvisosRepetir}
          >
            <X size={16} aria-hidden />
          </button>
        </div>
      )}

      {proveedoresIds.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <ShoppingCart size={36} className="text-slate-300" aria-hidden />
          <p className="max-w-md text-sm text-slate-600">
            Tu carrito está vacío. Agregá artículos desde el catálogo de tus proveedores.
          </p>
          <Button as={Link} href="/compras/marketplace" color="primary">
            Ir al catálogo
          </Button>
        </div>
      ) : (
        proveedoresIds.map((id) => <SeccionCarrito key={id} proveedorId={id} />)
      )}
    </div>
  );
}
