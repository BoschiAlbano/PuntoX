"use client";

/**
 * Formulario de "Solicitar ser cliente" (SPEC-PROV-003, D6, D7, D13, D14):
 * sucursal de entrega, mensaje opcional y proveedor local. Si el proveedor no
 * tiene todos sus datos, la API avisa qué falta y se piden en el mismo paso.
 */
import { useState } from "react";
import { Button, Textarea, addToast } from "@heroui/react";
import { AlertTriangle, Send } from "lucide-react";
import {
  useSolicitarVinculo,
  type PerfilProveedorDto,
  type ProveedorLocalSugeridoDto,
} from "@/hooks/useMarketplace";
import { SelectorProveedorLocal } from "./SelectorProveedorLocal";
import { SelectorSucursalEntrega } from "./SelectorSucursalEntrega";
import { useFormularioVinculo } from "./useFormularioVinculo";

/** Largo máximo del mensaje (igual que el servidor). */
export const MENSAJE_MAX = 500;

interface Props {
  proveedor: PerfilProveedorDto;
  sugeridos: ProveedorLocalSugeridoDto[];
  onCancelar: () => void;
  /** Se llamó a la API y la solicitud quedó enviada. */
  onEnviada: () => void;
}

export function SolicitarVinculoForm({ proveedor, sugeridos, onCancelar, onEnviada }: Props) {
  const solicitar = useSolicitarVinculo();
  const form = useFormularioVinculo(sugeridos);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState<string | null>(null);

  const enviar = () => {
    if (form.sucursalId === null) return;
    setError(null);
    solicitar.mutate(
      {
        proveedorTenantId: proveedor.tenantId,
        sucursalEntregaId: form.sucursalId,
        mensaje: mensaje.trim() || undefined,
        proveedorLocal: form.eleccion(),
      },
      {
        onSuccess: () => {
          addToast({
            title: "Solicitud enviada",
            description: "Le avisamos al proveedor. Te avisamos cuando responda.",
            color: "success",
          });
          onEnviada();
        },
        onError: (e) => {
          // Si faltan datos del proveedor, se piden acá; el mensaje se muestra igual
          form.manejarFaltantes(e);
          setError(e.message);
        },
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.listo) enviar();
      }}
    >
      <SelectorSucursalEntrega
        value={form.sucursalId}
        onChange={form.setSucursalId}
        isDisabled={solicitar.isPending}
      />

      <Textarea
        label="Mensaje para el proveedor (opcional)"
        placeholder="Contale quién sos y qué querés comprarle"
        variant="bordered"
        minRows={2}
        maxLength={MENSAJE_MAX}
        value={mensaje}
        onValueChange={setMensaje}
        isDisabled={solicitar.isPending}
      />

      <SelectorProveedorLocal
        sugeridos={sugeridos}
        estado={form.local}
        onChange={form.setLocal}
        faltan={form.faltan}
        isDisabled={solicitar.isPending}
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button variant="light" onPress={onCancelar} isDisabled={solicitar.isPending}>
          Volver
        </Button>
        <Button
          type="submit"
          color="primary"
          isLoading={solicitar.isPending}
          isDisabled={!form.listo}
          startContent={!solicitar.isPending && <Send size={16} />}
        >
          Enviar solicitud
        </Button>
      </div>
    </form>
  );
}
