"use client";

import { useDisclosure } from "@heroui/react";
import { User, X } from "lucide-react";
import ClienteSearchModal from "./ClienteSearchModal";
import { consumidorFinalSchema } from "@/lib/validations/consumidorFinal.schema";

interface ClienteSearchProps {
  selected: any;
  onSelect: (c: any) => void;
}

export default function ClienteSearch({
  selected,
  onSelect,
}: ClienteSearchProps) {
  const { isOpen, onOpen, onOpenChange, onClose } = useDisclosure();

  const handleSelect = (client: any) => {
    const mappedClient = {
      Id: client?.id || 0,
      Nombre: client.nombre,
      Apellido: client.apellido,
      Dni: client.dni,
      Mail: client.mail,
      // Para el WhatsApp de la barra de última venta (SPEC-COMP-002)
      Telefono: client.telefono ?? null,
      Direccion: client.direccion,
      ListaPrecioId: client.ListaPrecioId,
      // Sin esto el selector de comprobante tomaba a todos como Consumidor
      // Final y solo ofrecía la Factura B (o la C)
      CondicionIvaId: client.condicionIvaId ?? null,
      Persona_Cliente: {
        ActivarCtaCte: client.activarCtaCte,
        TieneLimiteCompra: client.tieneLimiteCompra,
        MontoMaximoCtaCte: client.montoMaximoCtaCte,
        SaldoActual: client.saldoActual,
        // Deuda vencida y días del atraso más viejo: aviso informativo del pie (SPEC-CTA-001)
        Vencido: client.vencido ?? 0,
        DiasAtraso: client.diasAtraso ?? 0,
        MargenDisponible: client.margenDisponible,
      },
    };
    onSelect(mappedClient);
    onClose();
  };

  // Vuelve al estado por defecto: Consumidor Final con datos completos
  const handleClear = () => {
    onSelect({
      Id: 0,
      Nombre: consumidorFinalSchema.Nombre,
      Apellido: consumidorFinalSchema.Apellido,
      Dni: consumidorFinalSchema.Dni,
      Mail: consumidorFinalSchema.Mail,
      Direccion: consumidorFinalSchema.Direccion,
      ListaPrecioId: null,
      CondicionIvaId: null,
      Persona_Cliente: {
        ActivarCtaCte: false,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
        SaldoActual: 0,
        Vencido: 0,
        DiasAtraso: 0,
        MargenDisponible: 0,
      },
    });
  };

  // "Sin selección" = estado inicial del store (solo Id y Nombre, sin Dni)
  // "CF seleccionado" = tiene Dni poblado (viene del botón Consumidor Final del modal)
  // "Cliente real" = Id !== 0
  const isNotSelected = selected.Id === 0 && !selected.Dni;
  const displayName =
    selected.Id === 0
      ? "Consumidor Final"
      : `${selected.Nombre ?? ""} ${selected.Apellido ?? ""}`.trim();

  return (
    <div className="w-full">
      {isNotSelected ? (
        <button
          onClick={onOpen}
          data-shortcut="cliente-trigger"
          className="w-full h-10 bg-white rounded-lg border border-[#CBD5E1] flex items-center justify-start gap-2 px-3 hover:border-[#0066ff] focus-visible:ring-2 focus-visible:ring-[#0066ff]/15 hover:bg-slate-50 transition-colors cursor-pointer"
          aria-label="Seleccionar cliente"
        >
          <User size={15} className="text-[#0050cb] shrink-0" />
          <span className="text-xs font-medium text-slate-500">
            Buscar cliente...
          </span>
        </button>
      ) : (
        <div className="flex bg-white rounded-lg border border-[#E2E8F0] items-center justify-between px-3 h-10">
          <div
            className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1"
            onClick={onOpen}
            data-shortcut="cliente-trigger"
          >
            <div className="w-7 h-7 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#0050cb] font-bold text-sm shrink-0">
              {selected.Nombre.charAt(0).toUpperCase()}
            </div>
            <span className="text-xs font-semibold text-slate-800 truncate">
              {displayName}
            </span>
          </div>
          <button
            onClick={handleClear}
            className="text-slate-300 hover:text-red-400 transition-colors p-1 rounded-lg hover:bg-red-50 shrink-0"
            aria-label="Quitar cliente"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <ClienteSearchModal
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        handleSelect={handleSelect}
      />
    </div>
  );
}
