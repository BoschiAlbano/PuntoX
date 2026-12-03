"use client";

import { useEffect } from "react";
import { Select, SelectItem } from "@heroui/react";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import {
  condicionIvaAfipDesdeDescripcion,
  letraFacturaLocal,
} from "@/lib/constants/afip";

import { useQuery } from "@tanstack/react-query";

interface ComprobanteSelectorProps {
  tipoComprobante: number;
  setTipoComprobante: (tipoComprobante: number) => void;
  clienteCondicionIvaId?: number | string | null;
  configuracionCondicionIvaId?: number | string | null;
}

export default function ComprobanteSelector({
  tipoComprobante,
  setTipoComprobante,
  clienteCondicionIvaId,
  configuracionCondicionIvaId,
}: ComprobanteSelectorProps) {
  const { data: condicionesIva = [] } = useQuery({
    queryKey: ["condiciones-iva"],
    queryFn: async () => {
      const res = await fetch("/api/condiciones-iva");
      if (!res.ok) throw new Error("Error al cargar condiciones de IVA");
      return res.json();
    },
  });

  // Determinar opciones válidas
  let allowedTipos = [
    TIPO_COMPROBANTE_VENTA.FACTURA_A,
    TIPO_COMPROBANTE_VENTA.FACTURA_B,
    TIPO_COMPROBANTE_VENTA.FACTURA_C,
    TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
    TIPO_COMPROBANTE_VENTA.REMITO,
  ];

  let letraSugerida: number | null = null;

  if (condicionesIva.length > 0 && configuracionCondicionIvaId) {
    const issuerCondicion = condicionesIva.find(
      (c: any) => String(c.id) === String(configuracionCondicionIvaId),
    );
    const clientCondicion = clienteCondicionIvaId
      ? condicionesIva.find(
          (c: any) => String(c.id) === String(clienteCondicionIvaId),
        )
      : null;

    if (issuerCondicion) {
      // Letra según emisor y receptor: un Responsable Inscripto le hace
      // Factura A a otro RI y a un monotributista (RG 5003), y B al resto.
      const letra = letraFacturaLocal(
        condicionIvaAfipDesdeDescripcion(issuerCondicion.descripcion),
        condicionIvaAfipDesdeDescripcion(clientCondicion?.descripcion),
      );
      letraSugerida = letra;
      allowedTipos = [
        letra,
        TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
        TIPO_COMPROBANTE_VENTA.REMITO,
      ];
    }
  }

  // Si cambia el cliente y la factura elegida ya no corresponde (por ejemplo,
  // había una B y ahora el cliente es monotributista), pasa a la letra
  // correcta. Presupuesto y remito no se tocan.
  useEffect(() => {
    const esFactura = (
      [
        TIPO_COMPROBANTE_VENTA.FACTURA_A,
        TIPO_COMPROBANTE_VENTA.FACTURA_B,
        TIPO_COMPROBANTE_VENTA.FACTURA_C,
      ] as number[]
    ).includes(tipoComprobante);
    if (letraSugerida !== null && esFactura && tipoComprobante !== letraSugerida) {
      setTipoComprobante(letraSugerida);
    }
  }, [letraSugerida, tipoComprobante, setTipoComprobante]);

  return (
    <div className="flex gap-2 w-full items-center">
      <Select
        aria-label="Comprobante"
        placeholder="Comprobante"
        // Sin esto, cerrar la lista con Escape (o tocar la opción elegida)
        // dejaba la venta sin tipo de comprobante: "Datos inválidos"
        disallowEmptySelection
        size="sm"
        className="w-full"
        selectedKeys={[tipoComprobante.toString()]}
        value={tipoComprobante.toString()}
        onChange={(e) => {
          if (e.target.value) setTipoComprobante(Number(e.target.value));
        }}
        classNames={{
          trigger:
            "h-10 min-h-10 rounded-lg shadow-none bg-white border border-[#CBD5E1] hover:border-[#0066ff] focus-visible:ring-2 focus-visible:ring-[#0066ff]/15 hover:bg-slate-50 text-slate-900 transition-colors",
        }}
      >
        {allowedTipos.includes(TIPO_COMPROBANTE_VENTA.FACTURA_A) ? (
          <SelectItem
            key={TIPO_COMPROBANTE_VENTA.FACTURA_A}
            textValue={"Factura A"}
          >
            Factura A
          </SelectItem>
        ) : null}
        {allowedTipos.includes(TIPO_COMPROBANTE_VENTA.FACTURA_B) ? (
          <SelectItem
            key={TIPO_COMPROBANTE_VENTA.FACTURA_B}
            textValue={"Factura B"}
          >
            Factura B
          </SelectItem>
        ) : null}
        {allowedTipos.includes(TIPO_COMPROBANTE_VENTA.FACTURA_C) ? (
          <SelectItem
            key={TIPO_COMPROBANTE_VENTA.FACTURA_C}
            textValue={"Factura C"}
          >
            Factura C
          </SelectItem>
        ) : null}
        {allowedTipos.includes(TIPO_COMPROBANTE_VENTA.PRESUPUESTO) ? (
          <SelectItem
            key={TIPO_COMPROBANTE_VENTA.PRESUPUESTO}
            textValue={"Presupuesto"}
          >
            Presupuesto
          </SelectItem>
        ) : null}
        {allowedTipos.includes(TIPO_COMPROBANTE_VENTA.REMITO) ? (
          <SelectItem key={TIPO_COMPROBANTE_VENTA.REMITO} textValue={"Remito"}>
            Remito
          </SelectItem>
        ) : null}
      </Select>
    </div>
  );
}
