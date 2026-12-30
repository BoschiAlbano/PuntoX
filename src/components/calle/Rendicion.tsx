"use client";

/** Lo que cobró y gastó, y "Rendir" (SPEC-CALLE-003 D11). */
import { useState } from "react";
import Link from "next/link";
import { Button, Input, Modal, ModalBody, ModalContent, ModalHeader, addToast } from "@heroui/react";
import { useMutation } from "@tanstack/react-query";
import { modalClassNames } from "@/components/marketplace/modalEstilos";
import { formatearFechaHora } from "@/components/marketplace/presentacion";
import {
  aCentavos,
  aNumero,
  plural,
  TIPO_PAGO_CHEQUE,
  TIPO_PAGO_EFECTIVO,
} from "@/components/portal-proveedor/entregas/tipos";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatearPesos } from "@/lib/pedidos/numero";
import { pedirCalle, useMiRendicion, useRefrescarCalle, type Rendicion as Datos } from "./api";
import { CompartirRecibo } from "./CompartirRecibo";
import { BOTON, Dato, Encabezado, EstadoCalle, LINK_BOTON, PRINCIPAL, Seccion, TARJETA } from "./Piezas";

type Abierta = NonNullable<Datos["abierta"]>;
type Cobro = Abierta["cobros"][number];

const nombreMedio = (tipo: number) =>
  tipo === TIPO_PAGO_EFECTIVO ? "Efectivo" : tipo === TIPO_PAGO_CHEQUE ? "Cheque" : "Transferencia";

function Rendir({ datos, abierta, onClose }: { datos: Datos; abierta: Abierta; onClose: () => void }) {
  const [contado, setContado] = useState("");
  const refrescar = useRefrescarCalle();
  const numero = aNumero(contado);
  const valido = numero !== null && numero >= 0;
  const diferencia = valido ? aCentavos(numero) - aCentavos(abierta.esperado.efectivo) : 0;
  const rendir = useMutation({
    networkMode: "always",
    mutationFn: () =>
      pedirCalle("rendicion", {
        metodo: "PATCH",
        cuerpo: { accion: "RENDIR", efectivoContado: aCentavos(numero!) / 100 },
      }),
    onSuccess: () => {
      addToast({ title: "Rendición entregada", description: "Llevala a la caja para que la reciban", color: "success" });
      onClose();
    },
    // También si falla: puede haberse guardado sin que llegara la respuesta
    onSettled: () => refrescar(),
  });
  return (
    <Modal
      isOpen
      onOpenChange={(abierto) => !abierto && !rendir.isPending && onClose()}
      isDismissable={false}
      placement="center"
      backdrop="opaque"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        <ModalHeader>Rendir en {datos.deposito}</ModalHeader>
        <ModalBody>
          <div className="flex flex-col gap-4">
            {datos.paradasSinMarcar > 0 && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">
                Te {datos.paradasSinMarcar === 1 ? "queda" : "quedan"}{" "}
                {plural(datos.paradasSinMarcar, "parada", "paradas")} sin marcar. Podés rendir igual: lo que
                cobres después va en otra rendición.
              </p>
            )}
            <p className="text-slate-700">
              Tenés que entregar <strong>{formatearPesos(abierta.esperado.efectivo)}</strong> en efectivo
              {abierta.esperado.cobrado.cheque > 0 && (
                <>
                  {" "}
                  y <strong>{formatearPesos(abierta.esperado.cobrado.cheque)}</strong> en cheques
                </>
              )}
              .
            </p>
            <Input
              label="Efectivo que contaste"
              size="lg"
              inputMode="decimal"
              autoComplete="off"
              startContent={<span className="text-slate-500">$</span>}
              value={contado}
              onValueChange={setContado}
              isDisabled={rendir.isPending}
            />
            {valido && diferencia !== 0 && (
              <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">
                {diferencia < 0 ? "Faltan" : "Sobran"} {formatearPesos(Math.abs(diferencia) / 100)}. Contalo de
                nuevo antes de rendir.
              </p>
            )}
            {rendir.error && <MensajeError>{rendir.error.message}</MensajeError>}
            <Button
              className={PRINCIPAL}
              isDisabled={!valido}
              isLoading={rendir.isPending}
              onPress={() => rendir.mutate()}
            >
              {valido ? `Rendir ${formatearPesos(numero)}` : "Rendir"}
            </Button>
          </div>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

function FilaCobro({ cobro: c }: { cobro: Cobro }) {
  const [compartiendo, setCompartiendo] = useState(false);
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-semibold wrap-anywhere text-slate-900">{c.cliente}</span>
          <span className="block text-sm text-slate-600">
            {c.lineas.map((l) => nombreMedio(l.tipoPago)).join(" y ")} · recibo {c.numero}
          </span>
        </span>
        <span className="shrink-0 font-bold text-slate-900">{formatearPesos(c.monto)}</span>
      </div>
      {compartiendo ? (
        <CompartirRecibo ids={[c.id]} cliente={c.cliente} />
      ) : (
        <Button
          variant="light"
          className="min-h-11 self-start px-2 font-semibold text-[#0050cb]"
          aria-label={`Compartir el recibo ${c.numero}`}
          onPress={() => setCompartiendo(true)}
        >
          Compartir recibo
        </Button>
      )}
    </li>
  );
}

function Contenido({ datos }: { datos: Datos }) {
  const [rindiendo, setRindiendo] = useState(false);
  const { abierta } = datos;
  return (
    <>
      {datos.entregadas.map((r) => (
        <p key={r.numero} className="rounded-2xl bg-blue-50 p-4 text-sm text-blue-900">
          Entregaste la rendición N.º {r.numero} con {formatearPesos(r.efectivoDeclarado)}
          {r.fecha && ` (${formatearFechaHora(r.fecha)})`}. La caja todavía no la recibió.
        </p>
      ))}
      {!abierta ? (
        <div className={`${TARJETA} text-center`}>
          <h2 className="font-bold text-slate-900">No tenés nada para rendir</h2>
          <p className="mt-1 text-slate-600">Lo que cobres va a aparecer acá.</p>
        </div>
      ) : (
        <>
          <Seccion titulo="Tenés que entregar">
            <dl>
              <Dato nombre="Efectivo" clase="text-2xl text-slate-900">
                {formatearPesos(abierta.esperado.efectivo)}
              </Dato>
              {abierta.esperado.cobrado.cheque > 0 && (
                <Dato nombre="Cheques" clase="text-xl text-slate-900">
                  {formatearPesos(abierta.esperado.cobrado.cheque)}
                </Dato>
              )}
            </dl>
            <dl className="mt-2 border-t border-slate-100 pt-2 text-sm">
              {abierta.cambio > 0 && <Dato nombre="Cambio que te dieron">{formatearPesos(abierta.cambio)}</Dato>}
              <Dato nombre="Cobrado en efectivo">{formatearPesos(abierta.esperado.cobrado.efectivo)}</Dato>
              {abierta.esperado.gastado > 0 && (
                <Dato nombre="Gastos">−{formatearPesos(abierta.esperado.gastado)}</Dato>
              )}
              {abierta.esperado.cobrado.transferencia > 0 && (
                <Dato nombre="Transferencias (las confirma la caja)">
                  {formatearPesos(abierta.esperado.cobrado.transferencia)}
                </Dato>
              )}
            </dl>
          </Seccion>
          {datos.hayCajaAbierta ? (
            <Button className={PRINCIPAL} onPress={() => setRindiendo(true)}>
              Rendir
            </Button>
          ) : (
            <p className="rounded-2xl bg-amber-50 p-4 font-medium text-amber-900">
              No hay caja abierta en {datos.deposito}: rendí cuando la abran.
            </p>
          )}
          <Link href="/calle/gasto" className={`${LINK_BOTON} ${BOTON} border-2 border-slate-200 bg-white text-slate-800`}>
            Registrar gasto
          </Link>
          {abierta.cobros.length > 0 && (
            <Seccion titulo="Cobros">
              <ul className="divide-y divide-slate-100">
                {abierta.cobros.map((c) => (
                  <FilaCobro key={c.id} cobro={c} />
                ))}
              </ul>
            </Seccion>
          )}
          {abierta.gastos.length > 0 && (
            <Seccion titulo="Gastos">
              <ul className="divide-y divide-slate-100">
                {abierta.gastos.map((g) => (
                  <li key={g.id} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0 wrap-anywhere text-slate-800">
                      {g.concepto}
                      {g.descripcion && <span className="block text-sm text-slate-600">{g.descripcion}</span>}
                    </span>
                    <span className="shrink-0 font-bold text-slate-900">{formatearPesos(g.monto)}</span>
                  </li>
                ))}
              </ul>
            </Seccion>
          )}
          {rindiendo && <Rendir datos={datos} abierta={abierta} onClose={() => setRindiendo(false)} />}
        </>
      )}
    </>
  );
}

export function Rendicion() {
  const consulta = useMiRendicion();
  return (
    <>
      <Encabezado titulo="Mi rendición" detalle={consulta.data && `Se rinde en ${consulta.data.deposito}`} />
      <EstadoCalle consulta={consulta}>{consulta.data && <Contenido datos={consulta.data} />}</EstadoCalle>
    </>
  );
}
