"use client";

/**
 * Modal para aprobar una solicitud de vínculo (SPEC-PROV-003, D8, D10, D13).
 *
 * El proveedor ve los datos de la tienda, elige el cliente (uno sugerido por CUIT o
 * "Crear cliente nuevo") y fija las condiciones: lista de precios, cuenta corriente,
 * límite y plazo de pago. Si a la tienda le faltan datos para crear el cliente, la API
 * responde 400 con `details.faltan` y el modal pide mail, localidad o condición IVA y
 * reintenta. Con un cliente existente solo se mandan las condiciones que se tocaron,
 * para no pisar las que ya tenía.
 */
import { useState } from "react";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  NumberInput,
  Radio,
  RadioGroup,
  Select,
  SelectItem,
  Spinner,
  Switch,
  addToast,
} from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";
import { useCurrency } from "@/hooks/useCurrency";
import { getCurrencyFormatOptions } from "@/lib/utils/formatCurrency";
import {
  CamposFaltantesTienda,
  DATOS_FALTANTES_VACIOS,
  faltantesCompletos,
  type DatosFaltantes,
} from "./CamposFaltantesTienda";
import { errorPlazoPago, formatearCuit } from "./formato";
import {
  ErrorApiVinculos,
  useCambiarVinculo,
  useVinculoDetalle,
  type CondicionesAprobacion,
  type DatosCompletados,
} from "./useVinculos";

interface Props {
  /** Vínculo a aprobar; `null` cierra el modal. */
  vinculoId: number | null;
  onClose: () => void;
}

const inputCls = {
  inputWrapper:
    "bg-white border border-[#e5e7eb] shadow-none hover:border-[#e0e0e0] focus-within:!border-[#67afc3]",
};

const CREAR = "crear";

async function pedirListasPrecios(): Promise<{ Id: number | string; Nombre: string }[]> {
  const res = await fetch("/api/listas-precios");
  if (!res.ok) throw new Error("Error fetching listas precios");
  const data = await res.json();
  return data.data || [];
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor?: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-slate-400 font-bold uppercase text-[10px] tracking-widest">
        {etiqueta}
      </p>
      <p className="mt-0.5 text-sm font-medium text-slate-700 break-words">
        {valor?.trim() ? valor : "—"}
      </p>
    </div>
  );
}

function Contenido({ vinculoId, onClose }: { vinculoId: number; onClose: () => void }) {
  const currency = useCurrency();
  const { data: detalle, isLoading, isError, error: errorCarga } = useVinculoDetalle(vinculoId);
  const cambiar = useCambiarVinculo();
  const { data: listas = [], isLoading: cargandoListas } = useQuery({
    queryKey: ["listas-precios-generic"],
    queryFn: pedirListasPrecios,
  });

  // `null` = todavía no eligió: se propone el primer sugerido o crear uno nuevo
  const [eleccionManual, setEleccionManual] = useState<string | null>(null);
  const [condiciones, setCondiciones] = useState<CondicionesAprobacion>({});
  const [faltan, setFaltan] = useState<string[]>([]);
  const [completado, setCompletado] = useState<DatosFaltantes>(DATOS_FALTANTES_VACIOS);
  const [mensajeError, setMensajeError] = useState<string | null>(null);

  const sugeridos = detalle?.clientesSugeridos ?? [];
  const eleccion = eleccionManual ?? (sugeridos[0] ? String(sugeridos[0].id) : CREAR);
  const creaCliente = eleccion === CREAR;

  const activarCtaCte = condiciones.activarCtaCte ?? false;
  const tieneLimite = condiciones.tieneLimiteCompra ?? false;
  const plazo = condiciones.diasPlazoPago ?? null;
  const errorDePlazo = activarCtaCte ? errorPlazoPago(plazo) : null;

  const cambiarCondicion = (cambios: Partial<CondicionesAprobacion>) =>
    setCondiciones((previas) => ({ ...previas, ...cambios }));

  const faltantesPendientes = creaCliente && faltan.length > 0;
  const puedeAprobar =
    !!detalle &&
    !errorDePlazo &&
    (!faltantesPendientes || faltantesCompletos(faltan, completado));

  const aprobar = async () => {
    setMensajeError(null);

    const datos: DatosCompletados = {};
    if (completado.mail.trim()) datos.mail = completado.mail.trim();
    if (completado.localidadId) datos.localidadId = completado.localidadId;
    if (completado.condicionIvaId) datos.condicionIvaId = completado.condicionIvaId;

    try {
      const resultado = await cambiar.mutateAsync({
        id: vinculoId,
        accion: "APROBAR",
        cliente: creaCliente ? { crear: datos } : { personaClienteId: Number(eleccion) },
        ...(Object.keys(condiciones).length > 0 ? { condiciones } : {}),
      });
      addToast({
        title: "Solicitud aprobada",
        description: resultado.clienteCreado
          ? `Se creó el cliente ${resultado.cliente?.nombre ?? ""} y la tienda ya está vinculada.`
          : "La tienda quedó vinculada a ese cliente.",
        color: "success",
      });
      onClose();
    } catch (e) {
      if (e instanceof ErrorApiVinculos && e.status === 400 && e.faltan.length > 0) {
        // A la tienda le faltan datos: se piden acá y se reintenta
        // (si ya los había pedido, el dato que mandó no sirvió: se muestra el motivo)
        setMensajeError(faltan.length > 0 ? e.message : null);
        setFaltan(e.faltan);
        return;
      }
      setMensajeError(e instanceof Error ? e.message : "No se pudo aprobar la solicitud");
    }
  };

  const tienda = detalle?.tienda;

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-[#67afc3]/10 border border-[#67afc3]/20 text-[#67afc3] shrink-0">
          <CheckCircle2 size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">
            Aprobar solicitud
          </span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            Elegí el cliente y las condiciones con las que va a comprarte
          </p>
        </div>
      </ModalHeader>

      <ModalBody>
        {isLoading && (
          <div className="flex justify-center py-8">
            <Spinner label="Cargando la solicitud…" />
          </div>
        )}

        {isError && (
          <p role="alert" className="text-sm text-red-600">
            {errorCarga instanceof Error
              ? errorCarga.message
              : "No se pudo cargar la solicitud"}
          </p>
        )}

        {detalle && tienda && (
          <div className="space-y-5">
            <section aria-label="Datos de la tienda">
              <h3 className="text-sm font-bold text-slate-800 mb-2">La tienda</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                <Dato etiqueta="Razón social" valor={tienda.razonSocial} />
                <Dato etiqueta="Nombre de fantasía" valor={tienda.nombreFantasia} />
                <Dato etiqueta="CUIT" valor={formatearCuit(tienda.cuit)} />
                <Dato etiqueta="Condición IVA" valor={tienda.condicionIva} />
                <Dato etiqueta="Dirección" valor={tienda.direccion} />
                <Dato etiqueta="Localidad" valor={tienda.localidad} />
                <Dato etiqueta="Teléfono" valor={tienda.telefono} />
                <Dato etiqueta="Email" valor={tienda.email} />
                <Dato
                  etiqueta="Sucursal de entrega"
                  valor={[tienda.sucursalEntrega.nombre, tienda.sucursalEntrega.direccion]
                    .filter(Boolean)
                    .join(" · ")}
                />
                {detalle.mensajeSolicitud && (
                  <Dato etiqueta="Mensaje" valor={detalle.mensajeSolicitud} />
                )}
              </div>
            </section>

            <section aria-label="Cliente">
              <RadioGroup
                label="Cliente"
                value={eleccion}
                onValueChange={(valor) => {
                  setEleccionManual(valor);
                  setMensajeError(null);
                }}
                classNames={{ label: "text-sm font-bold text-slate-800" }}
              >
                {sugeridos.map((c) => (
                  <Radio key={c.id} value={String(c.id)} description={c.mail}>
                    {c.nombre}
                  </Radio>
                ))}
                <Radio
                  value={CREAR}
                  description="Se crea con los datos de la tienda"
                >
                  Crear cliente nuevo
                </Radio>
              </RadioGroup>
              {sugeridos.length > 0 && (
                <p className="mt-1 text-xs text-slate-400">
                  Sugeridos por tener el mismo CUIT que la tienda.
                </p>
              )}
            </section>

            {faltantesPendientes && (
              <section aria-label="Datos que faltan" className="space-y-3">
                <div
                  role="note"
                  className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800"
                >
                  A la tienda le faltan datos para crear el cliente. Completalos acá
                  y volvé a aprobar.
                </div>
                <CamposFaltantesTienda
                  faltan={faltan}
                  valor={completado}
                  onChange={(cambios) =>
                    setCompletado((previo) => ({ ...previo, ...cambios }))
                  }
                />
              </section>
            )}

            <section aria-label="Condiciones" className="space-y-3">
              <h3 className="text-sm font-bold text-slate-800">Condiciones</h3>
              {!creaCliente && (
                <p className="text-xs text-slate-400">
                  Solo se cambia lo que modifiques acá; el resto queda como lo tenía el
                  cliente.
                </p>
              )}
              <Select
                label="Lista de precios (opcional)"
                placeholder="Lista por defecto"
                selectedKeys={
                  condiciones.listaPrecioId ? [String(condiciones.listaPrecioId)] : []
                }
                onSelectionChange={(keys) => {
                  const val = Array.from(keys)[0];
                  cambiarCondicion({ listaPrecioId: val ? Number(val) : null });
                }}
                isLoading={cargandoListas}
                classNames={{
                  trigger:
                    "bg-white border border-[#e5e7eb] shadow-none hover:border-[#e0e0e0]",
                }}
              >
                {listas.map((lista) => (
                  <SelectItem key={String(lista.Id)} textValue={lista.Nombre}>
                    {lista.Nombre}
                  </SelectItem>
                ))}
              </Select>

              <Switch
                isSelected={activarCtaCte}
                onValueChange={(val) =>
                  cambiarCondicion(
                    val
                      ? { activarCtaCte: true }
                      : // Sin cuenta corriente no hay plazo ni límite (D1)
                        {
                          activarCtaCte: false,
                          diasPlazoPago: null,
                          tieneLimiteCompra: false,
                          montoMaximoCtaCte: 0,
                        },
                  )
                }
                classNames={{ label: "text-sm text-slate-700 font-medium ml-2" }}
              >
                Cuenta corriente
              </Switch>

              <Input
                label="Plazo de pago (días)"
                type="number"
                min={0}
                max={365}
                step={1}
                placeholder="Sin plazo"
                value={activarCtaCte && plazo !== null ? String(plazo) : ""}
                onValueChange={(val) =>
                  cambiarCondicion({ diasPlazoPago: val === "" ? null : Number(val) })
                }
                isDisabled={!activarCtaCte}
                isInvalid={!!errorDePlazo}
                errorMessage={errorDePlazo}
                description="Vacío: sin plazo. 0: contado"
                classNames={inputCls}
              />

              {activarCtaCte && (
                <div className="p-3 rounded-xl border border-slate-100 bg-slate-50/80 space-y-3">
                  <Switch
                    size="sm"
                    isSelected={tieneLimite}
                    onValueChange={(val) =>
                      cambiarCondicion(
                        val
                          ? { tieneLimiteCompra: true }
                          : { tieneLimiteCompra: false, montoMaximoCtaCte: 0 },
                      )
                    }
                    classNames={{ label: "text-sm text-slate-700 font-medium ml-2" }}
                  >
                    Limitar compra
                  </Switch>
                  {tieneLimite && (
                    <NumberInput
                      label="Monto máximo"
                      placeholder="0,00"
                      value={condiciones.montoMaximoCtaCte ?? 0}
                      onValueChange={(valor) =>
                        cambiarCondicion({
                          montoMaximoCtaCte: Number.isFinite(valor) ? valor : 0,
                        })
                      }
                      formatOptions={getCurrencyFormatOptions(currency)}
                      classNames={inputCls}
                    />
                  )}
                </div>
              )}
            </section>

            {mensajeError && (
              <p role="alert" className="text-sm text-red-600">
                {mensajeError}
              </p>
            )}
          </div>
        )}
      </ModalBody>

      <ModalFooter>
        <Button variant="flat" onPress={onClose} isDisabled={cambiar.isPending}>
          Cancelar
        </Button>
        <Button
          className="modal-primary-action font-bold"
          onPress={aprobar}
          isLoading={cambiar.isPending}
          isDisabled={!puedeAprobar}
        >
          Aprobar
        </Button>
      </ModalFooter>
    </>
  );
}

export function AprobarSolicitudModal({ vinculoId, onClose }: Props) {
  return (
    <Modal
      isOpen={vinculoId !== null}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      size="2xl"
      motionProps={modalMotionProps}
      classNames={{
        backdrop: "bg-slate-900/50 backdrop-blur-md z-[999]",
        wrapper: "z-[1000]",
        base: "font-sans bg-white rounded-[24px] shadow-2xl border border-slate-100",
        header: "border-b border-slate-100 pb-4 pt-5 px-6",
        body: "py-5 px-6",
        footer: "border-t border-slate-100 py-4 px-6",
        closeButton: "hover:bg-slate-100 text-slate-400 mt-2 mr-2 rounded-xl",
      }}
    >
      <ModalContent>
        {/* `key`: cada solicitud arranca con su estado limpio */}
        {vinculoId !== null && (
          <Contenido key={vinculoId} vinculoId={vinculoId} onClose={onClose} />
        )}
      </ModalContent>
    </Modal>
  );
}
