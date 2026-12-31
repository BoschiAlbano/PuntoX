"use client";

/**
 * La ruta y la cartera son del preventista: a quien solo reparte lo lleva a sus cargas (PD12), y a
 * quien solo vende, a "Vender" (SPEC-CALLE-004, corrección 7).
 */
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { usePermisoCalle } from "./api";

export function SoloPreventista({
  children,
  tambienVendedor = false,
}: {
  children: ReactNode;
  /** Su carga y lo que vendió también los ve quien hace autoventa */
  tambienVendedor?: boolean;
}) {
  const router = useRouter();
  const { esPreventista, esRepartidor, esVendedor } = usePermisoCalle();
  const puede = esPreventista || (tambienVendedor && esVendedor);
  const destino = esVendedor && !esRepartidor ? "/calle/vender" : "/calle/cargas";
  useEffect(() => {
    if (!puede) router.replace(destino);
  }, [puede, destino, router]);
  return puede ? children : null;
}
