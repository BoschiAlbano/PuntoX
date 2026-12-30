"use client";

/** Compartir o ver el remito de entrega o la factura de un pedido entregado (SPEC-CALLE-002 D14, D15). */
import { ExternalLink } from "lucide-react";
import { pedirCalle } from "./api";
import { Compartir } from "./CompartirRecibo";
import { LINK_BOTON } from "./Piezas";

const TEXTOS = {
  REMITO: { nombre: "remito", etiqueta: "remito de entrega" },
  FACTURA: { nombre: "factura", etiqueta: "factura" },
} as const;

export function CompartirPapel({
  pedidoId,
  papel,
  cliente,
  telefono,
}: {
  pedidoId: number;
  papel: keyof typeof TEXTOS;
  cliente: string;
  telefono: string | null;
}) {
  const { nombre, etiqueta } = TEXTOS[papel];
  return (
    <Compartir
      clave={["enlace-entrega", pedidoId, papel]}
      preparar={async () => {
        const { ruta } = await pedirCalle<{ ruta: string }>(`pedidos/${pedidoId}/enlace`, {
          metodo: "POST",
          cuerpo: { papel },
        });
        return `${window.location.origin}${ruta}`;
      }}
      nombre={nombre}
      etiqueta={etiqueta}
      cliente={cliente}
      telefono={telefono}
    >
      {(link) => (
        <a href={link} target="_blank" rel="noopener noreferrer" className={`${LINK_BOTON} bg-slate-100 text-slate-800`}>
          <ExternalLink size={18} aria-hidden /> Ver {nombre} para imprimir
        </a>
      )}
    </Compartir>
  );
}
