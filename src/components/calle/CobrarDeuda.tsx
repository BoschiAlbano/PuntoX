"use client";

/** Cobrar una deuda desde la ficha o la parada (SPEC-CALLE-003 D7). */
import { useState } from "react";
import { Button, Modal, ModalBody, ModalContent, ModalHeader } from "@heroui/react";
import { modalClassNames } from "@/components/marketplace/modalEstilos";
import { armarCobro } from "@/components/portal-proveedor/entregas/cuerpoEntrega";
import {
  formatearDia,
  textoCobroRegistrado,
  type CobroEnviado,
  type ResultadoEntrega,
} from "@/components/portal-proveedor/entregas/tipos";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatearPesos } from "@/lib/pedidos/numero";
import { pedirCalle, useCuenta, type Cuenta } from "./api";
import { CamposCobro, useCobro } from "./Cobro";
import { CompartirRecibo } from "./CompartirRecibo";
import { PieEnvio } from "./PieEnvio";
import { BOTON, EstadoCalle, Opciones } from "./Piezas";
import { useEnvio } from "./useEnvio";

export type Cobrado = NonNullable<ResultadoEntrega["cobro"]>;
export const recibosDe = (c: Cobrado) => [c.aplicadoId, c.excedenteId].filter((id) => id !== null);

const LO_MAS_VIEJO = "LO_MAS_VIEJO";

function Formulario({ cuenta, onCobrado }: { cuenta: Cuenta; onCobrado: (c: Cobrado) => void }) {
  const [elegida, setElegida] = useState(LO_MAS_VIEJO);
  const [error, setError] = useState<string | null>(null);
  const factura = cuenta.facturas.find((f) => String(f.id) === elegida);
  // Sin elegir factura no se sabe cuánto va a pagar: no se sugiere el saldo entero
  const cobro = useCobro(factura?.pendiente ?? null);
  const envio = useEnvio(
    (cobro: CobroEnviado, clave) =>
      pedirCalle<Cobrado>("cobros", {
        metodo: "POST",
        cuerpo: { clave, clienteId: cuenta.cliente.id, ...(factura && { facturaId: factura.id }), cobro },
      }),
    onCobrado,
  );
  const textos: Record<string, string> = { [LO_MAS_VIEJO]: "A lo más viejo" };
  for (const f of cuenta.facturas) {
    const vence = f.vencimiento ? ` · ${f.vencida ? "venció" : "vence"} el ${formatearDia(f.vencimiento)}` : "";
    textos[f.id] = `${f.texto} · debe ${formatearPesos(f.pendiente)}${vence}`;
  }
  return (
    <>
      <fieldset disabled={envio.fijo} className="contents">
        <p className="flex justify-between gap-3 font-semibold text-slate-900">
          <span>{cuenta.saldo < 0 ? "Saldo a favor" : "Debe"}</span>
          <span>{formatearPesos(Math.abs(cuenta.saldo))}</span>
        </p>
        {cuenta.facturas.length > 0 && (
          <Opciones
            titulo="¿Qué paga?"
            opciones={Object.keys(textos).sort((a, b) => Number(b === LO_MAS_VIEJO) - Number(a === LO_MAS_VIEJO))}
            textos={textos}
            valor={elegida}
            onElegir={setElegida}
          />
        )}
        <CamposCobro cobro={cobro} />
      </fieldset>
      <PieEnvio
        envio={envio}
        texto="Cobrar"
        error={error}
        onEnviar={() => {
          const armado = armarCobro(cobro.medios);
          setError(armado.ok ? null : armado.error);
          if (armado.ok) envio.enviar(armado.cobro);
        }}
      />
    </>
  );
}

export function CobrarDeuda({
  clienteId,
  telefono,
  onClose,
}: {
  clienteId: number;
  telefono: string | null;
  onClose: () => void;
}) {
  const consulta = useCuenta(clienteId);
  const [cobrado, setCobrado] = useState<Cobrado | null>(null);
  const cuenta = consulta.data;
  return (
    <Modal
      isOpen
      onOpenChange={(abierto) => !abierto && onClose()}
      isDismissable={false}
      placement="center"
      backdrop="opaque"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        <ModalHeader className="wrap-anywhere">
          {cuenta ? `Cobrar a ${cuenta.cliente.nombre}` : "Cobrar"}
        </ModalHeader>
        <ModalBody>
          <EstadoCalle consulta={consulta}>
            {cuenta && (
              <div className="flex flex-col gap-4">
                {cobrado ? (
                  <>
                    <p role="status" className="rounded-xl bg-emerald-50 p-3 font-medium text-emerald-900">
                      {textoCobroRegistrado(cobrado)}
                    </p>
                    <CompartirRecibo
                      ids={recibosDe(cobrado)}
                      cliente={cuenta.cliente.nombre}
                      telefono={telefono}
                    />
                    <Button variant="bordered" className={BOTON} onPress={onClose}>
                      Listo
                    </Button>
                  </>
                ) : (
                  <Formulario cuenta={cuenta} onCobrado={setCobrado} />
                )}
              </div>
            )}
          </EstadoCalle>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
