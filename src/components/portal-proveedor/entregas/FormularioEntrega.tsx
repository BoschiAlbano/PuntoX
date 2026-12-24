"use client";

/**
 * Formulario de una entrega (SPEC-PROV-008, D5 a D8, D18, §5.4): la parada de una carga (entregado,
 * entregado parcial o no entregado) o "Entregar en el local" (sin "No entregado" y con "Retiró").
 * Incluye el bloque "Cobro" (efectivo, transferencia y cheque) con el aviso del cobro mayor. Al confirmar
 * muestra lo que pasó: estado, cobro, NC con ARCA y pendientes para la caja.
 */
import { useState } from "react";
import {
  Button,
  Checkbox,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Radio,
  RadioGroup,
  Select,
  SelectItem,
  Textarea,
} from "@heroui/react";
import { AlertTriangle, PackageCheck } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";
import { useMediosPago } from "@/hooks/useMediosPago";
import { formatearPesos } from "@/lib/pedidos/numero";
import { milesimas } from "@/lib/stock/cantidad";
import { inputClassNames, modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { formatearCantidad, formatearDiaMes } from "@/components/portal-proveedor/pedidos/tipos";
import {
  armarEntrega,
  cantidadEntregadaDe,
  lineaDe,
  lineasPrecargadas,
  totalCobrado,
  type LineaFormulario,
  type ResultadoFormulario,
} from "./cuerpoEntrega";
import { ResultadoEntregaAviso } from "./ResultadoEntregaAviso";
import {
  MOTIVOS_DIFERENCIA,
  MOTIVOS_NO_ENTREGA,
  TEXTO_CONDICION_PAGO,
  TEXTO_MOTIVO_DIFERENCIA,
  TEXTO_MOTIVO_NO_ENTREGA,
  TEXTO_NO_ENTREGADO_CON_RECEPCION,
  avisoCobroMayor,
  hayMenosQueLoFacturado,
  recibioMenos,
  textoCobrar,
  textoTiendaConfirmo,
  textoTiendaConfirmoRenglon,
  TIPO_PAGO_CHEQUE,
  TIPO_PAGO_EFECTIVO,
  TIPO_PAGO_TRANSFERENCIA,
  type CobroEnviado,
  type CondicionPago,
  type MotivoDiferencia,
  type MotivoNoEntrega,
  type RecepcionTiendaParada,
  type RenglonParada,
  type ResultadoEntrega,
} from "./tipos";
import { useEntregarEnLocal, useMarcarParada } from "./useEntregas";

/** Qué se entrega: una parada de una carga o un pedido en el local. */
export interface DestinoEntrega {
  tipo: "PARADA" | "LOCAL";
  /** Solo en `PARADA`. */
  paradaId?: number;
  pedidoId: number;
  /** "PED-000123" */
  numero: string;
  cliente: string;
  condicionPago: CondicionPago;
  montoACobrar: number;
}

/** Lo que se confirmó, para que la pantalla de la carga sume los totales por medio. */
export interface EntregaConfirmada {
  destino: DestinoEntrega;
  resultado: ResultadoEntrega;
  cobro: CobroEnviado | null;
}

interface Props {
  destino: DestinoEntrega | null;
  /** Renglones facturados del pedido; `undefined` mientras no se cargaron. */
  renglones: RenglonParada[] | undefined;
  /** El estado de la carga de los renglones (en el local se leen del pedido). */
  renglonesEstado?: "cargando" | "error" | "listo";
  /** Resultado con el que abre el formulario. */
  resultadoInicial?: ResultadoFormulario;
  /**
   * Lo que confirmó la tienda de este pedido (SPEC-PROV-009, D22). Con recepción se muestra "La tienda
   * confirmó 4 de 5", se precargan esas cantidades y "No entregado" no se ofrece (D17).
   */
  recepcionTienda?: RecepcionTiendaParada | null;
  onClose: () => void;
  /** Se llama apenas el servidor confirma (antes de cerrar). */
  onHecho?: (entrega: EntregaConfirmada) => void;
}

function Contenido({
  destino,
  renglones,
  renglonesEstado = "listo",
  resultadoInicial = "ENTREGADO",
  recepcionTienda,
  onClose,
  onHecho,
}: Omit<Props, "destino"> & { destino: DestinoEntrega }) {
  const esLocal = destino.tipo === "LOCAL";
  const marcar = useMarcarParada();
  const local = useEntregarEnLocal();
  const enCurso = marcar.isPending || local.isPending;

  // La tienda ya confirmó (D22): si contó menos, se abre en "Entregado parcial" con sus cantidades
  // precargadas (el proveedor las puede cambiar); y "No entregado" no se ofrece (D17)
  const confirmoLaTienda = !esLocal && !!recepcionTienda;
  const contoMenos = confirmoLaTienda && hayMenosQueLoFacturado(recepcionTienda, renglones ?? []);
  const apertura: ResultadoFormulario =
    resultadoInicial === "NO_ENTREGADO" && confirmoLaTienda
      ? contoMenos
        ? "ENTREGADO_PARCIAL"
        : "ENTREGADO"
      : resultadoInicial === "ENTREGADO" && contoMenos
        ? "ENTREGADO_PARCIAL"
        : resultadoInicial;

  const [resultado, setResultado] = useState<ResultadoFormulario>(apertura);
  const [lineas, setLineas] = useState<Record<number, LineaFormulario>>(() =>
    confirmoLaTienda ? lineasPrecargadas(renglones ?? [], recepcionTienda) : {},
  );
  const [motivoNoEntrega, setMotivoNoEntrega] = useState<MotivoNoEntrega | "">("");
  const [detalle, setDetalle] = useState("");
  const [retiroNombre, setRetiroNombre] = useState("");
  const porDefectoCobra = destino.condicionPago === "CONTRA_ENTREGA" && destino.montoACobrar > 0;
  // Si la tienda contó menos y el formulario abrió en un parcial, el saldo cambia con la NC: el cobro
  // arranca en "No cobrado" y se carga a mano
  const cobraDeEntrada = porDefectoCobra && apertura === resultadoInicial;
  const [cobrar, setCobrar] = useState(cobraDeEntrada);
  const [efectivoEscrito, setEfectivo] = useState(cobraDeEntrada ? String(destino.montoACobrar) : "");
  const [transferenciaEscrito, setTransferencia] = useState("");
  const [chequeEscrito, setCheque] = useState("");
  // Un medio deshabilitado no se ofrece, y lo que tuviera escrito no cuenta (SPEC-PAGO-001)
  const { habilitados } = useMediosPago();
  const efectivo = habilitados.includes(TIPO_PAGO_EFECTIVO) ? efectivoEscrito : "";
  const transferencia = habilitados.includes(TIPO_PAGO_TRANSFERENCIA) ? transferenciaEscrito : "";
  const cheque = habilitados.includes(TIPO_PAGO_CHEQUE) ? chequeEscrito : "";
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<ResultadoEntrega | null>(null);

  const lista = renglones ?? [];
  const cobraAlEntregar = destino.condicionPago !== "ANTICIPADO" && resultado !== "NO_ENTREGADO";
  const cobrado = cobrar ? totalCobrado({ efectivo, transferencia, cheque }) : 0;
  // Con un entregado el saldo es el que se ve; en un parcial lo calcula el servidor (después de la NC)
  const avisoMayor =
    cobraAlEntregar && cobrar && resultado === "ENTREGADO" ? avisoCobroMayor(destino.montoACobrar, cobrado) : null;

  const cambiarResultado = (nuevo: ResultadoFormulario) => {
    setResultado(nuevo);
    setMensajeError(null);
    // En un parcial el saldo cambia con la NC: el cobro arranca en "No cobrado" y se carga a mano
    if (nuevo === "ENTREGADO_PARCIAL" && resultado === "ENTREGADO" && porDefectoCobra) {
      setCobrar(false);
      setEfectivo("");
    }
    if (nuevo === "ENTREGADO" && resultado !== "ENTREGADO" && porDefectoCobra) {
      setCobrar(true);
      setEfectivo(String(destino.montoACobrar));
    }
  };

  const cambiarLinea = (detalleId: number, cambio: Partial<LineaFormulario>, r: RenglonParada) =>
    setLineas((prev) => ({ ...prev, [detalleId]: { ...lineaDe(r, prev), ...cambio } }));

  const confirmar = async () => {
    setMensajeError(null);
    const datos = armarEntrega({
      resultado,
      renglones: lista,
      lineas,
      motivoNoEntrega,
      detalle,
      condicionPago: destino.condicionPago,
      cobrar,
      efectivo,
      transferencia,
      cheque,
    });
    if (!datos.ok) {
      setMensajeError(datos.error);
      return;
    }
    try {
      let respuesta: ResultadoEntrega;
      if (esLocal) {
        if (datos.resultado === "NO_ENTREGADO") return;
        respuesta = await local.mutateAsync({
          pedidoId: destino.pedidoId,
          resultado: datos.resultado,
          ...(datos.renglones ? { renglones: datos.renglones } : {}),
          ...(datos.cobro ? { cobro: datos.cobro } : {}),
          ...(retiroNombre.trim() ? { retiroNombre: retiroNombre.trim() } : {}),
        });
      } else {
        respuesta = await marcar.mutateAsync({
          paradaId: destino.paradaId as number,
          resultado: datos.resultado,
          ...(datos.renglones ? { renglones: datos.renglones } : {}),
          ...(datos.motivoNoEntrega ? { motivoNoEntrega: datos.motivoNoEntrega } : {}),
          ...(datos.detalle ? { detalle: datos.detalle } : {}),
          ...(datos.cobro ? { cobro: datos.cobro } : {}),
        });
      }
      setHecho(respuesta);
      onHecho?.({ destino, resultado: respuesta, cobro: datos.cobro ?? null });
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudo registrar la entrega");
    }
  };

  const titulo = esLocal ? "Entregar en el local" : "Marcar la parada";

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 shrink-0">
          <PackageCheck size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">{titulo}</span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            {destino.numero} · {destino.cliente}
          </p>
        </div>
      </ModalHeader>

      {hecho ? (
        <>
          <ModalBody>
            <ResultadoEntregaAviso resultado={hecho} />
          </ModalBody>
          <ModalFooter>
            <Button color="primary" onPress={onClose}>
              Listo
            </Button>
          </ModalFooter>
        </>
      ) : (
        <>
          <ModalBody className="flex flex-col gap-4">
            <p className="text-sm text-slate-500">
              {TEXTO_CONDICION_PAGO[destino.condicionPago]} · {textoCobrar(destino)}
            </p>

            {confirmoLaTienda && (
              <section
                aria-label="Lo que confirmó la tienda"
                data-testid="recepcion-tienda"
                className="flex flex-col gap-1 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900"
              >
                <p className="font-bold">{textoTiendaConfirmo(recepcionTienda, lista)}</p>
                <p>
                  {recepcionTienda?.fecha ? `Confirmó la recepción el ${formatearDiaMes(recepcionTienda.fecha)}. ` : ""}
                  {contoMenos
                    ? "Contó menos de lo facturado: abrimos el formulario con sus cantidades y podés cambiarlas. Si marcás el pedido entregado completo, lo que contó la tienda queda como diferencia informada para que la resuelvas."
                    : "Contó todo lo facturado."}
                </p>
              </section>
            )}

            <RadioGroup
              label="¿Qué pasó?"
              orientation="horizontal"
              value={resultado}
              onValueChange={(v) => cambiarResultado(v as ResultadoFormulario)}
            >
              <Radio value="ENTREGADO">Entregado</Radio>
              <Radio value="ENTREGADO_PARCIAL">Entregado parcial</Radio>
              {!esLocal && (
                <Radio value="NO_ENTREGADO" isDisabled={confirmoLaTienda}>
                  No entregado
                </Radio>
              )}
            </RadioGroup>
            {confirmoLaTienda && (
              <p data-testid="no-entregado-bloqueado" className="-mt-2 text-xs text-slate-500">
                {TEXTO_NO_ENTREGADO_CON_RECEPCION}
              </p>
            )}

            {resultado === "ENTREGADO_PARCIAL" && (
              <section aria-label="Renglones del parcial" className="flex flex-col gap-2">
                <p className="text-sm text-slate-500">
                  Cargá cuánto se entregó de lo que cambió. Por lo que falta se emite una nota de crédito.
                </p>
                {renglonesEstado === "cargando" && <p className="text-sm text-slate-400">Cargando los renglones…</p>}
                {renglonesEstado === "error" && (
                  <p role="alert" className="text-sm text-red-600">
                    No se pudieron cargar los renglones del pedido.
                  </p>
                )}
                {lista.map((r) => {
                  const linea = lineaDe(r, lineas);
                  const cantidad = cantidadEntregadaDe(r, lineas);
                  const hayDiferencia =
                    cantidad !== null && cantidad >= 0 && milesimas(cantidad) < milesimas(r.cantidadFacturada);
                  return (
                    <div
                      key={r.detalleId}
                      data-testid={`renglon-${r.detalleId}`}
                      className="grid grid-cols-1 items-end gap-2 rounded-xl border border-slate-100 p-3 sm:grid-cols-[1fr_120px_200px]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-700">{r.descripcion}</p>
                        <p className="text-xs text-slate-400">
                          Facturado: {formatearCantidad(r.cantidadFacturada)} {r.unidad.toLowerCase()}
                        </p>
                        {confirmoLaTienda && textoTiendaConfirmoRenglon(recepcionTienda, r) && (
                          <p
                            data-testid={`tienda-confirmo-${r.detalleId}`}
                            className={`text-xs font-semibold ${recibioMenos(recepcionTienda, r) ? "text-amber-700" : "text-slate-500"}`}
                          >
                            {textoTiendaConfirmoRenglon(recepcionTienda, r)}
                          </p>
                        )}
                      </div>
                      <Input
                        size="sm"
                        label="Entregó"
                        aria-label={`Entregó de ${r.descripcion}`}
                        inputMode="decimal"
                        value={linea.cantidad}
                        onValueChange={(v) => cambiarLinea(r.detalleId, { cantidad: v }, r)}
                        classNames={inputClassNames}
                      />
                      {hayDiferencia ? (
                        <Select
                          size="sm"
                          label="Motivo"
                          aria-label={`Motivo de la diferencia de ${r.descripcion}`}
                          selectedKeys={linea.motivo ? [linea.motivo] : []}
                          onSelectionChange={(keys) => {
                            const clave = [...keys][0];
                            cambiarLinea(r.detalleId, { motivo: clave ? (String(clave) as MotivoDiferencia) : "" }, r);
                          }}
                        >
                          {MOTIVOS_DIFERENCIA.map((m) => (
                            <SelectItem key={m}>{TEXTO_MOTIVO_DIFERENCIA[m]}</SelectItem>
                          ))}
                        </Select>
                      ) : (
                        <span aria-hidden />
                      )}
                    </div>
                  );
                })}
              </section>
            )}

            {resultado === "NO_ENTREGADO" && (
              <section aria-label="No entregado" className="flex flex-col gap-3">
                <Select
                  label="Motivo *"
                  aria-label="Motivo de la no entrega"
                  selectedKeys={motivoNoEntrega ? [motivoNoEntrega] : []}
                  onSelectionChange={(keys) => {
                    const clave = [...keys][0];
                    setMotivoNoEntrega(clave ? (String(clave) as MotivoNoEntrega) : "");
                  }}
                >
                  {MOTIVOS_NO_ENTREGA.map((m) => (
                    <SelectItem key={m}>{TEXTO_MOTIVO_NO_ENTREGA[m]}</SelectItem>
                  ))}
                </Select>
                <p className="text-sm text-slate-500">
                  El pedido vuelve a &quot;Para entregar&quot; para armarlo en otra carga.
                </p>
              </section>
            )}

            {!esLocal && (
              <Textarea
                label="Detalle (opcional)"
                value={detalle}
                onValueChange={setDetalle}
                maxLength={500}
                minRows={2}
              />
            )}

            {esLocal && (
              <Input
                label="Retiró (opcional)"
                value={retiroNombre}
                onValueChange={setRetiroNombre}
                maxLength={100}
                classNames={inputClassNames}
              />
            )}

            {destino.condicionPago === "ANTICIPADO" && resultado !== "NO_ENTREGADO" && (
              <p className="text-sm text-slate-500">Pedido con pago anticipado: ya está cobrado, no se registra otro cobro.</p>
            )}

            {cobraAlEntregar && (
              <section aria-label="Cobro" className="flex flex-col gap-3 rounded-2xl border border-slate-200 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Cobro</h3>
                  <Checkbox isSelected={cobrar} onValueChange={setCobrar} size="sm">
                    Registrar cobro
                  </Checkbox>
                </div>
                {!cobrar && (
                  <p className="text-sm text-slate-500">
                    No cobrado: lo que falta queda en la cuenta corriente del cliente.
                  </p>
                )}
                {cobrar && (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {habilitados.includes(TIPO_PAGO_EFECTIVO) && (
                        <Input
                          label="Efectivo"
                          inputMode="decimal"
                          startContent={<span className="text-sm text-slate-400">$</span>}
                          value={efectivo}
                          onValueChange={setEfectivo}
                          classNames={inputClassNames}
                        />
                      )}
                      {habilitados.includes(TIPO_PAGO_TRANSFERENCIA) && (
                        <Input
                          label="Transferencia"
                          inputMode="decimal"
                          startContent={<span className="text-sm text-slate-400">$</span>}
                          value={transferencia}
                          onValueChange={setTransferencia}
                          classNames={inputClassNames}
                        />
                      )}
                      {habilitados.includes(TIPO_PAGO_CHEQUE) && (
                        <Input
                          label="Cheque"
                          inputMode="decimal"
                          startContent={<span className="text-sm text-slate-400">$</span>}
                          value={cheque}
                          onValueChange={setCheque}
                          classNames={inputClassNames}
                        />
                      )}
                    </div>
                    <p className="text-sm text-slate-600">
                      Total cobrado: <strong>{formatearPesos(cobrado)}</strong>
                    </p>
                    {resultado === "ENTREGADO_PARCIAL" && (
                      <p className="text-xs text-slate-500">
                        El saldo después de la nota de crédito lo calcula el sistema: lo que se cobre de más va a cuenta.
                      </p>
                    )}
                  </>
                )}
                {avisoMayor && (
                  <p
                    role="alert"
                    data-testid="aviso-cobro-mayor"
                    className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
                  >
                    <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
                    {avisoMayor}
                  </p>
                )}
              </section>
            )}

            {mensajeError && (
              <p role="alert" className="text-sm text-red-600">
                {mensajeError}
              </p>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="flat" onPress={onClose} isDisabled={enCurso}>
              Cancelar
            </Button>
            <Button
              color="primary"
              className="font-bold"
              onPress={confirmar}
              isLoading={enCurso}
              isDisabled={resultado === "ENTREGADO_PARCIAL" && lista.length === 0}
            >
              {resultado === "NO_ENTREGADO"
                ? "Marcar no entregado"
                : esLocal
                  ? "Confirmar la entrega"
                  : "Confirmar la parada"}
            </Button>
          </ModalFooter>
        </>
      )}
    </>
  );
}

export function FormularioEntregaModal({ destino, onClose, ...resto }: Props) {
  return (
    <Modal
      isOpen={destino !== null}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-2xl")}
    >
      <ModalContent>
        {destino && (
          <Contenido
            key={`${destino.tipo}-${destino.paradaId ?? destino.pedidoId}`}
            destino={destino}
            onClose={onClose}
            {...resto}
          />
        )}
      </ModalContent>
    </Modal>
  );
}
