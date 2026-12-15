"use client";

/**
 * Estado compartido por los formularios que vinculan a la tienda con un
 * proveedor (solicitar y aceptar una invitación): sucursal de entrega, proveedor
 * local y los datos que falten (SPEC-PROV-003, D4, D6, D7, D13).
 */
import { useState } from "react";
import { ErrorApi, type ProveedorLocalSugeridoDto } from "@/hooks/useMarketplace";
import {
  aEleccion,
  eleccionCompleta,
  estadoInicialProveedorLocal,
  type EstadoProveedorLocal,
} from "./eleccionProveedorLocal";

export function useFormularioVinculo(sugeridos: ProveedorLocalSugeridoDto[]) {
  const [sucursalId, setSucursalId] = useState<number | null>(null);
  const [local, setLocal] = useState<EstadoProveedorLocal>(() =>
    estadoInicialProveedorLocal(sugeridos),
  );
  const [faltan, setFaltan] = useState<string[]>([]);

  /** Con los faltantes pedidos, hay que completarlos todos antes de reintentar. */
  const faltantesCompletos =
    local.modo !== "crear" ||
    faltan.every((campo) => {
      if (campo === "mail") return local.mail.trim() !== "";
      if (campo === "localidadId") return local.localidadId !== null;
      if (campo === "condicionIvaId") return local.condicionIvaId !== null;
      return true;
    });

  const listo = sucursalId !== null && eleccionCompleta(local) && faltantesCompletos;

  /**
   * Si el 400 trae `details.faltan`, muestra esos campos y devuelve `true`
   * (no es un error para mostrar como toast: es el pedido de completar datos).
   */
  const manejarFaltantes = (error: unknown): boolean => {
    if (error instanceof ErrorApi && error.status === 400 && error.faltan.length > 0) {
      setFaltan(error.faltan);
      setLocal((actual) => ({ ...actual, modo: "crear", proveedorId: null }));
      return true;
    }
    return false;
  };

  return {
    sucursalId,
    setSucursalId,
    local,
    setLocal,
    faltan,
    listo,
    eleccion: () => aEleccion(local),
    manejarFaltantes,
  };
}
