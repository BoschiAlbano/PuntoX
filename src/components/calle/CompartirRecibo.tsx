"use client";

/**
 * "Compartir recibo" por WhatsApp (SPEC-CALLE-003 D8). El link se pide antes de tocar el botón: si
 * se abriera WhatsApp después de esperar, el teléfono lo bloquearía como ventana emergente.
 */
import type { ReactNode } from "react";
import { Button } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { urlWhatsappComprobante } from "@/lib/utils/whatsapp";
import { useUserStore } from "@/store/useUserStore";
import { pedirCalle } from "./api";
import { BOTON, LINK_BOTON } from "./Piezas";

/** El botón de compartir; `children` recibe el link, para sumar otra acción. */
export function Compartir({
  clave,
  preparar,
  nombre,
  etiqueta,
  cliente,
  telefono,
  children,
}: {
  clave: unknown[];
  preparar: () => Promise<string>;
  /** "recibo", "remito", "factura" */
  nombre: string;
  /** Cómo lo nombra el mensaje */
  etiqueta: string;
  cliente: string;
  telefono?: string | null;
  children?: (link: string) => ReactNode;
}) {
  const comercio = useUserStore((s) => s.tenant?.Nombre);
  const { data, error, isFetching, refetch } = useQuery({
    networkMode: "always",
    retry: false,
    // Fuera de "calle": refrescar las pantallas no vuelve a pedir los links
    queryKey: clave,
    queryFn: preparar,
  });
  if (error && !isFetching) {
    return (
      <Button variant="flat" className={BOTON} onPress={() => refetch()}>
        No se pudo preparar: {nombre}. Reintentar
      </Button>
    );
  }
  if (!data) {
    return (
      <Button variant="flat" className={BOTON} isLoading>
        Preparando: {nombre}
      </Button>
    );
  }
  return (
    <>
      <a
        href={urlWhatsappComprobante({ telefono, nombreCliente: cliente, etiqueta, comercio, link: data })}
        target="_blank"
        rel="noopener noreferrer"
        className={`${LINK_BOTON} bg-emerald-700 text-white`}
      >
        <MessageCircle size={18} aria-hidden /> Compartir {nombre}
      </a>
      {children?.(data)}
    </>
  );
}

export function CompartirRecibo({
  ids,
  cliente,
  telefono,
}: {
  /** Un cobro mayor a la factura deja dos recibos */
  ids: number[];
  cliente: string;
  telefono?: string | null;
}) {
  return (
    <Compartir
      clave={["enlace-recibo", ids]}
      preparar={async () => {
        const enlaces = await Promise.all(
          ids.map((id) => pedirCalle<{ ruta: string }>(`cobros/${id}/enlace`, { metodo: "POST", cuerpo: {} })),
        );
        return enlaces.map((e) => `${window.location.origin}${e.ruta}`).join(" y ");
      }}
      nombre="recibo"
      etiqueta="recibo de pago"
      cliente={cliente}
      telefono={telefono}
    />
  );
}
