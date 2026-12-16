"use client";

/**
 * Acceso al carrito con la cantidad de artículos (SPEC-PROV-005, §5.4). La cantidad sale
 * del navegador: se muestra recién al montar, para no desfasar el HTML del servidor.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { ShoppingCart } from "lucide-react";
import { useCarritoB2B } from "@/store/useCarritoB2BStore";

export const URL_CARRITO = "/compras/marketplace/carrito";

export function IconoCarrito() {
  const { cantidadRenglones } = useCarritoB2B();
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  const cantidad = montado ? cantidadRenglones : 0;

  return (
    <Button
      as={Link}
      href={URL_CARRITO}
      variant="flat"
      color="primary"
      aria-label={
        cantidad > 0
          ? `Ir al carrito, ${cantidad} ${cantidad === 1 ? "artículo" : "artículos"}`
          : "Ir al carrito"
      }
      startContent={<ShoppingCart size={16} aria-hidden />}
    >
      Carrito
      {cantidad > 0 && (
        <span
          data-testid="cantidad-carrito"
          className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-[#FF6100] px-1.5 text-xs font-extrabold text-white"
        >
          {cantidad}
        </span>
      )}
    </Button>
  );
}
