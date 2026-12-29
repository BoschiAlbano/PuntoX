"use client";

/** Foto opcional, con la firma en pantalla como alternativa (SPEC-CALLE-003 D6, D9, PD11). */
import { useState } from "react";
import { Button } from "@heroui/react";
import { Camera, PenLine } from "lucide-react";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import { Firma } from "./Firma";
import { BOTON } from "./Piezas";
import type { useFoto } from "./useFoto";

export function CampoFoto({
  campo: { vista, preparando, error, elegir, usar, quitar },
  etiqueta,
  conFirma = false,
}: {
  campo: ReturnType<typeof useFoto>;
  etiqueta: string;
  conFirma?: boolean;
}) {
  const [firmando, setFirmando] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      {vista && (
        // eslint-disable-next-line @next/next/no-img-element -- es un archivo del teléfono
        <img src={vista} alt="Lo que se va a guardar" className="max-h-48 rounded-xl object-contain" />
      )}
      <label
        className={`${BOTON} flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-100 px-3 text-center text-slate-800 focus-within:ring-2 focus-within:ring-[#0066FF]`}
      >
        <Camera size={18} className="shrink-0" aria-hidden />
        {preparando ? "Preparando…" : vista ? "Cambiar foto" : etiqueta}
        <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={elegir} />
      </label>
      {conFirma && (
        <Button
          variant="flat"
          className={BOTON}
          startContent={<PenLine size={18} aria-hidden />}
          onPress={() => setFirmando(true)}
        >
          Firmar en pantalla
        </Button>
      )}
      {vista && (
        <Button variant="light" className={BOTON} onPress={quitar}>
          Quitar
        </Button>
      )}
      {error && <MensajeError>{error}</MensajeError>}
      {firmando && <Firma onListo={usar} onClose={() => setFirmando(false)} />}
    </div>
  );
}
