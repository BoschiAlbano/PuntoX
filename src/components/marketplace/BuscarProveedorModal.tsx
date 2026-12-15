"use client";

/**
 * "Buscar proveedor por CUIT" (SPEC-PROV-003, D6, D10): la tienda escribe el
 * CUIT exacto y ve el perfil público del proveedor, el estado de su vínculo si
 * ya hay uno y, si corresponde, "Solicitar ser cliente".
 */
import { useState } from "react";
import {
  Button,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalHeader,
} from "@heroui/react";
import { AlertTriangle, Search } from "lucide-react";
import { useBuscarProveedor } from "@/hooks/useMarketplace";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "./modalEstilos";
import { PerfilProveedorCard } from "./PerfilProveedorCard";
import { SolicitarVinculoForm } from "./SolicitarVinculoForm";
import {
  colorEstado,
  cuitCompleto,
  normalizarCuitEscrito,
  sePuedeSolicitar,
  textoEstado,
} from "./presentacion";

interface Props {
  isOpen: boolean;
  onOpenChange: (abierto: boolean) => void;
}

export function BuscarProveedorModal({ isOpen, onOpenChange }: Props) {
  const [escrito, setEscrito] = useState("");
  const [buscado, setBuscado] = useState<string | null>(null);
  const [solicitando, setSolicitando] = useState(false);

  const busqueda = useBuscarProveedor(buscado);
  const resultado = busqueda.data;

  const reiniciar = () => {
    setEscrito("");
    setBuscado(null);
    setSolicitando(false);
  };

  const cambiarAbierto = (abierto: boolean) => {
    if (!abierto) reiniciar();
    onOpenChange(abierto);
  };

  const buscar = () => {
    if (!cuitCompleto(escrito)) return;
    setSolicitando(false);
    setBuscado(normalizarCuitEscrito(escrito));
  };

  const vinculo = resultado?.vinculo ?? null;

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={cambiarAbierto}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader className="flex flex-col gap-0.5">
              <span className="text-lg font-extrabold text-slate-800">
                Buscar proveedor por CUIT
              </span>
              <span className="text-xs font-medium text-slate-400">
                Escribí el CUIT del proveedor para ver si ya usa PuntoX.
              </span>
            </ModalHeader>
            <ModalBody className="flex flex-col gap-4">
              <form
                className="flex items-start gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  buscar();
                }}
              >
                <Input
                  label="CUIT del proveedor"
                  placeholder="30-12345678-9"
                  variant="bordered"
                  inputMode="numeric"
                  value={escrito}
                  onValueChange={setEscrito}
                  description="11 dígitos, con o sin guiones."
                  className="flex-1"
                />
                <Button
                  type="submit"
                  color="primary"
                  className="mt-1 h-12"
                  isDisabled={!cuitCompleto(escrito)}
                  isLoading={busqueda.isFetching}
                  startContent={!busqueda.isFetching && <Search size={16} />}
                >
                  Buscar
                </Button>
              </form>

              {busqueda.isError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
                >
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
                  <span>{busqueda.error.message}</span>
                </div>
              )}

              {resultado && !resultado.proveedor && (
                <p
                  role="status"
                  className="rounded-xl bg-slate-50 px-4 py-3 text-sm font-medium text-slate-600"
                >
                  No encontramos un proveedor con ese CUIT.
                </p>
              )}

              {resultado?.proveedor && !solicitando && (
                <div className="flex flex-col gap-3">
                  <PerfilProveedorCard proveedor={resultado.proveedor} />

                  {vinculo && (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                      <span>Tu vínculo con este proveedor:</span>
                      <Chip size="sm" variant="flat" color={colorEstado(vinculo.estado)}>
                        {textoEstado(vinculo.estado, vinculo.motivoEstado)}
                      </Chip>
                    </div>
                  )}

                  {sePuedeSolicitar(vinculo?.estado) ? (
                    <div className="flex justify-end">
                      <Button color="primary" onPress={() => setSolicitando(true)}>
                        Solicitar ser cliente
                      </Button>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Ya tenés un vínculo con este proveedor: lo ves en tu lista.
                    </p>
                  )}
                </div>
              )}

              {resultado?.proveedor && solicitando && (
                <div className="flex flex-col gap-4">
                  <PerfilProveedorCard proveedor={resultado.proveedor} />
                  <SolicitarVinculoForm
                    proveedor={resultado.proveedor}
                    sugeridos={resultado.proveedoresLocalesSugeridos ?? []}
                    onCancelar={() => setSolicitando(false)}
                    onEnviada={() => cambiarAbierto(false)}
                  />
                </div>
              )}
            </ModalBody>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
