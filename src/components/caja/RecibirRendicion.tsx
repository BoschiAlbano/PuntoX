"use client";

/**
 * Recibir una rendición (SPEC-CALLE-003 D12, D15, D16, PQ3): se cuenta el efectivo, se confirma cada
 * cheque y cada transferencia, y la diferencia se ve antes de confirmar. Sin poder recibir, o ya
 * recibida, es solo para mirar.
 */
import { useState, type ReactNode } from "react";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Textarea,
  addToast,
} from "@heroui/react";
import {
  aCentavos,
  TIPO_PAGO_CHEQUE,
  TIPO_PAGO_EFECTIVO,
} from "@/components/portal-proveedor/entregas/tipos";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { handleMontoConMiles, parseMontoConMiles } from "@/lib/input/number";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatearPesos } from "@/lib/pedidos/numero";
import { useAnularCobro, useRecibirRendicion, type Rendicion } from "./useRendiciones";

type Cobro = Rendicion["cobros"][number];

const nombreMedio = (tipo: number) =>
  tipo === TIPO_PAGO_EFECTIVO ? "Efectivo" : tipo === TIPO_PAGO_CHEQUE ? "Cheque" : "Transferencia";

function Seccion({ titulo, accion, children }: { titulo: string; accion?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-2 border-t border-slate-100 pt-4">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="font-bold text-slate-800">{titulo}</h3>
        {accion}
      </div>
      {children}
    </section>
  );
}

function Renglon({ etiqueta, valor, fuerte }: { etiqueta: string; valor: number; fuerte?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${fuerte ? "font-bold text-slate-900" : "text-slate-600"}`}>
      <dt>{etiqueta}</dt>
      <dd className="tabular-nums">{formatearPesos(valor)}</dd>
    </div>
  );
}

/** Un cobro, con "Anular" si todavía se puede (D16). */
function FilaCobro({ cobro: c, anulable }: { cobro: Cobro; anulable: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const anular = useAnularCobro();
  return (
    <li className="flex flex-col gap-2 py-2 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold wrap-anywhere text-slate-700">{c.cliente}</p>
          <p className="text-xs text-slate-500">
            Recibo {c.numero} · {c.lineas.map((l) => nombreMedio(l.tipoPago)).join(" y ")}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-bold text-slate-800">{formatearPesos(c.monto)}</p>
          {anulable && !abierto && (
            <button
              type="button"
              aria-label={`Anular el recibo ${c.numero}`}
              onClick={() => setAbierto(true)}
              className="text-xs font-semibold text-rose-600 hover:underline"
            >
              Anular
            </button>
          )}
        </div>
      </div>
      {anulable && abierto && (
        <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
          <Input
            size="sm"
            label="¿Por qué lo anulás?"
            description={`${c.cliente} vuelve a deber ${formatearPesos(c.monto)}.`}
            value={motivo}
            onValueChange={setMotivo}
            maxLength={300}
          />
          {anular.error && <MensajeError>{anular.error.message}</MensajeError>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="flat" onPress={() => setAbierto(false)} isDisabled={anular.isPending}>
              No anular
            </Button>
            <Button
              size="sm"
              color="danger"
              isDisabled={motivo.trim().length < 3}
              isLoading={anular.isPending}
              onPress={() =>
                anular.mutate(
                  { id: c.id, motivo: motivo.trim() },
                  { onSuccess: () => addToast({ title: `Recibo ${c.numero} anulado`, color: "success" }) },
                )
              }
            >
              Anular el cobro
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Lo que hay que confirmar de a uno: nada viene elegido. */
function Confirmar({
  titulo,
  si,
  no,
  todos,
  filas,
  elegidos,
  onElegir,
}: {
  titulo: string;
  si: string;
  no: string;
  todos: string;
  filas: { id: number; cliente: string; monto: number }[];
  elegidos: Record<number, boolean>;
  onElegir: (cambio: Record<number, boolean>) => void;
}) {
  if (filas.length === 0) return null;
  return (
    <Seccion
      titulo={titulo}
      accion={
        filas.length > 1 && (
          <Button
            size="sm"
            variant="light"
            color="primary"
            onPress={() => onElegir(Object.fromEntries(filas.map((f) => [f.id, true])))}
          >
            {todos}
          </Button>
        )
      }
    >
      <ul className="flex flex-col gap-3">
        {filas.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="min-w-0 wrap-anywhere text-slate-700">
              {f.cliente} · <strong>{formatearPesos(f.monto)}</strong>
            </span>
            <span role="group" aria-label={`${f.cliente}, ${formatearPesos(f.monto)}`} className="flex gap-1">
              {[true, false].map((valor) => (
                <Button
                  key={String(valor)}
                  size="sm"
                  variant={elegidos[f.id] === valor ? "solid" : "bordered"}
                  color={elegidos[f.id] === valor ? (valor ? "success" : "danger") : "default"}
                  aria-pressed={elegidos[f.id] === valor}
                  onPress={() => onElegir({ [f.id]: valor })}
                >
                  {valor ? si : no}
                </Button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Seccion>
  );
}

function Diferencia({ centavos, persona }: { centavos: number; persona: string }) {
  if (centavos === 0) {
    return (
      <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
        Está justo.
      </p>
    );
  }
  return (
    <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
      {centavos < 0 ? "Faltan" : "Sobran"} {formatearPesos(Math.abs(centavos) / 100)}: queda registrado a nombre
      de {persona}.
    </p>
  );
}

export function RecibirRendicion({
  rendicion: r,
  puedeRecibir,
  onClose,
}: {
  rendicion: Rendicion;
  puedeRecibir: boolean;
  onClose: () => void;
}) {
  const [contado, setContado] = useState("");
  const [elegidos, setElegidos] = useState<Record<number, boolean>>({});
  const [observacion, setObservacion] = useState("");
  const [motivo, setMotivo] = useState("");
  const recibir = useRecibirRendicion();

  const recibida = r.estado === "RECIBIDA";
  const sinRendir = r.estado === "ABIERTA";
  const recibiendo = puedeRecibir && !recibida;
  const { cobrado, gastado, efectivo } = r.esperado;
  const lineas = r.cobros.flatMap((c) => c.lineas.map((l) => ({ ...l, cliente: c.cliente })));
  const medios = lineas.filter((l) => l.tipoPago !== TIPO_PAGO_EFECTIVO);
  const cheques = medios.filter((l) => l.tipoPago === TIPO_PAGO_CHEQUE);
  const transferencias = medios.filter((l) => l.tipoPago !== TIPO_PAGO_CHEQUE);

  const importe = parseMontoConMiles(contado);
  const faltanElegir = medios.some((m) => elegidos[m.id] === undefined);
  // Lo mismo que calcula el servidor: el efectivo que falta o sobra y los cheques que no trajo
  const diferencia =
    importe === null
      ? null
      : aCentavos(importe) -
        aCentavos(efectivo) -
        cheques.reduce((s, c) => s + (elegidos[c.id] === false ? aCentavos(c.monto) : 0), 0);
  const elegir = (cambio: Record<number, boolean>) => setElegidos((previo) => ({ ...previo, ...cambio }));

  const confirmar = () =>
    recibir.mutate(
      {
        id: r.id,
        efectivoRecibido: importe!,
        efectivoEsperado: efectivo,
        medios: medios.map((m) => ({ formaPagoId: m.id, confirmado: elegidos[m.id] })),
        ...(observacion.trim() && { observacion: observacion.trim() }),
        ...(sinRendir && { motivoSinRendir: motivo.trim() }),
      },
      {
        onSuccess: (hecho) => {
          addToast({
            title: `Rendición N.º ${hecho.numero} recibida`,
            description:
              hecho.diferencia === 0
                ? "Entró en tu caja sin diferencias."
                : `Entró en tu caja. ${hecho.diferencia < 0 ? "Faltaron" : "Sobraron"} ${formatearPesos(Math.abs(hecho.diferencia))}.`,
            color: "success",
          });
          onClose();
        },
      },
    );

  return (
    <Modal
      isOpen
      onClose={onClose}
      isDismissable={!recibiendo}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-2xl")}
    >
      <ModalContent>
        <ModalHeader>
          Rendición N.º {r.numero} de {r.persona}
        </ModalHeader>
        <ModalBody className="gap-4">
          {sinRendir && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              {r.persona} todavía no la rindió: puede seguir cobrando.
              {recibiendo && " Si no puede hacerlo, recibila igual y escribí por qué."}
            </p>
          )}
          <dl className="flex flex-col gap-1 text-sm">
            <Renglon etiqueta="Cambio que se llevó" valor={r.cambio} />
            <Renglon etiqueta="Cobró en efectivo" valor={cobrado.efectivo} />
            <Renglon etiqueta="Gastó" valor={-gastado} />
            <Renglon etiqueta="Efectivo a entregar" valor={efectivo} fuerte />
            {r.efectivoDeclarado !== null && (
              <Renglon etiqueta={`${r.persona} dice que trae`} valor={r.efectivoDeclarado} />
            )}
            {recibida && (
              <>
                <Renglon etiqueta="Se recibió" valor={r.efectivoRecibido ?? 0} />
                <Renglon etiqueta="Diferencia" valor={r.diferencia ?? 0} fuerte />
              </>
            )}
          </dl>
          {r.motivoSinRendir && (
            <p className="text-sm text-slate-600">Se recibió sin que la rindiera: {r.motivoSinRendir}</p>
          )}
          {r.observacion && <p className="text-sm text-slate-600">Observación: {r.observacion}</p>}

          {recibiendo && (
            <>
              <Input
                label="Efectivo que contaste"
                inputMode="decimal"
                autoComplete="off"
                startContent={<span className="text-slate-500">$</span>}
                value={contado}
                onValueChange={(v) => handleMontoConMiles(v, setContado)}
              />
              <Confirmar
                titulo="Cheques"
                si="Recibido"
                no="No lo entregó"
                todos="Todos recibidos"
                filas={cheques}
                elegidos={elegidos}
                onElegir={elegir}
              />
              <Confirmar
                titulo="Transferencias"
                si="Se acreditó"
                no="No se acreditó"
                todos="Todas acreditadas"
                filas={transferencias}
                elegidos={elegidos}
                onElegir={elegir}
              />
              {transferencias.some((t) => elegidos[t.id] === false) && (
                <p className="text-sm text-slate-600">
                  Lo que no se acreditó vuelve a la deuda del cliente, y se le avisa a {r.persona}.
                </p>
              )}
            </>
          )}

          <Seccion titulo={`Cobros (${r.cobros.length})`}>
            {r.cobros.length === 0 ? (
              <p className="text-sm text-slate-500">No tiene cobros.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {r.cobros.map((c) => (
                  <FilaCobro key={c.id} cobro={c} anulable={recibiendo} />
                ))}
              </ul>
            )}
          </Seccion>
          {r.gastos.length > 0 && (
            <Seccion titulo={`Gastos (${r.gastos.length})`}>
              <ul className="divide-y divide-slate-100">
                {r.gastos.map((g) => (
                  <li key={g.id} className="flex justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 wrap-anywhere text-slate-700">
                      {[g.concepto, g.descripcion].filter(Boolean).join(" · ")}
                      {g.ticket && (
                        <>
                          {" · "}
                          <a
                            href={g.ticket}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-[#0066FF] hover:underline"
                          >
                            Ver ticket
                          </a>
                        </>
                      )}
                    </span>
                    <strong className="shrink-0 text-slate-800">{formatearPesos(g.monto)}</strong>
                  </li>
                ))}
              </ul>
            </Seccion>
          )}

          {recibiendo && (
            <div className="flex flex-col gap-3 border-t border-slate-100 pt-4">
              {sinRendir && (
                <Input
                  label="¿Por qué la recibís sin que la rinda?"
                  isRequired
                  value={motivo}
                  onValueChange={setMotivo}
                  maxLength={300}
                />
              )}
              <Textarea
                label="Observación (opcional)"
                value={observacion}
                onValueChange={setObservacion}
                maxLength={500}
                minRows={1}
              />
              {diferencia !== null && !faltanElegir && (
                <Diferencia centavos={diferencia} persona={r.persona} />
              )}
              {recibir.error && <MensajeError>{recibir.error.message}</MensajeError>}
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={recibir.isPending}>
            {recibiendo ? "Cancelar" : "Cerrar"}
          </Button>
          {recibiendo && (
            <Button
              color="primary"
              className="font-bold"
              isDisabled={importe === null || faltanElegir || (sinRendir && !motivo.trim())}
              isLoading={recibir.isPending}
              onPress={confirmar}
            >
              Recibir en mi caja
            </Button>
          )}
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
