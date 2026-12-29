"use client";

/** La ruta y la cartera son del preventista: a quien solo reparte lo lleva a sus cargas (PD12). */
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { usePermisoCalle } from "./api";

export function SoloPreventista({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { esPreventista } = usePermisoCalle();
  useEffect(() => {
    if (!esPreventista) router.replace("/calle/cargas");
  }, [esPreventista, router]);
  return esPreventista ? children : null;
}
