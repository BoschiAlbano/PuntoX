"use client";

/**
 * Pantalla de recepción de la tienda (SPEC-PROV-009, D2 a D8, D10, D15, D17, D19, D20, D22, §5.4):
 * arriba la factura (o el presupuesto), las NC de la entrega y el estado de pago; el resumen de avisos
 * de costo con su filtro; la tabla de renglones; y abajo el pago sugerido, "Guardar conteo" y
 * "Confirmar recepción". Al cambiar el factor o lo recibido se recalcula en el navegador con las mismas
 * funciones puras que usa el servidor; el servidor vuelve a calcular al guardar.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Button,
  Chip,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Skeleton,
  addToast,
} from "@heroui/react";
import { AlertTriangle, ArrowLeft, FileText, Filter, PackageCheck, Save } from "lucide-react";
import { colorEstadoPagoFactura, textoEstadoPagoFactura } from "@/lib/pedidos/estadoPago";
import { formatearPesos } from "@/lib/pedidos/numero";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatearFecha, formatearFechaHora } from "../presentacion";
import { modalClassNames } from "../modalEstilos";
import { ModalCrearArticulo } from "./ModalCrearArticulo";
import { PagoRecepcion } from "./PagoRecepcion";
import { RenglonRecepcion } from "./RenglonRecepcion";
import {
  borradoresIniciales,
  cambiarArticuloCompleto,
  calcularRenglon,
  conArticulo,
  formasIniciales,
  formasParaEnviar,
  renglonesParaEnviar,
  resumirRecepcion,
  textoBajan,
  textoCantidad,
  textoQueFalta,
  textoSuben,
  tituloDeLaFactura,
  validarPago,
  type CalculoRenglon,
} from "./presentacion";
import {
  useAccionRecepcion,
  usePantallaRecepcion,
  usePuedeCrearArticulos,
} from "./useRecepcion";
import type {
  AccionRecepcion,
  ArticuloElegido,
  BorradorRenglon,
  FormaPagoEditable,
  PantallaRecepcionDto,
  RenglonRecepcionDto,
} from "./tipos";

export const urlPedido = (id: number) => `/compras/marketplace/pedidos/${id}`;

function VolverAlPedido({ id }: { id: number }) {
  return (
    <Button
      as={Link}
      href={urlPedido(id)}
      variant="light"
      size="sm"
      className="self-start"
      startContent={<ArrowLeft size={14} aria-hidden />}
    >
      Volver al pedido
    </Button>
  );
}

/** La factura (o el presupuesto) con su total, su fecha y el estado de pago. */
function TarjetaFactura({ pantalla }: { pantalla: PantallaRecepcionDto }) {
  const { factura } = pantalla;
  if (!factura) {
    return (
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-800">
        El pedido todavía no tiene factura.
      </section>
    );
  }
  return (
    <section
      data-testid="tarjeta-factura"
      className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4"
    >
      <div className="flex min-w-0 items-start gap-3">
        <FileText size={20} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden />
        <div className="min-w-0">
          <p className="font-extrabold text-slate-800">{tituloDeLaFactura(factura)}</p>
          <p className="text-sm text-slate-600">
            {pantalla.proveedor.local?.razonSocial ? `${pantalla.proveedor.local.razonSocial} · ` : ""}
            {formatearPesos(factura.total)} · {formatearFecha(factura.fecha)}
          </p>
          {!factura.esFiscal && (
            <p className="text-xs text-slate-500">No es una factura fiscal: la compra se carga sin esos datos.</p>
          )}
          {pantalla.estadoPago && (
            <Chip
              size="sm"
              variant="flat"
              color={colorEstadoPagoFactura(pantalla.estadoPago.estado)}
              data-testid="estado-pago-factura"
              className="mt-1"
            >
              {textoEstadoPagoFactura(pantalla.estadoPago)}
            </Chip>
          )}
        </div>
      </div>

      {(pantalla.notasCredito.length > 0 || pantalla.ncPorEmitir.length > 0) && (
        <ul data-testid="notas-de-credito" className="space-y-1 text-sm text-slate-700">
          {pantalla.notasCredito.map((n) => (
            <li key={n.id}>
              <strong>
                {n.tipoTexto} {n.numeroTexto}
              </strong>{" "}
              · {formatearPesos(n.total)} · {formatearFecha(n.fecha)}
            </li>
          ))}
          {pantalla.ncPorEmitir.map((n) => (
            <li key={`por-emitir-${n.id}`} className="font-medium text-amber-700">
              El proveedor va a emitir {n.esDevolucion ? "una devolución" : "una Nota de Crédito"}
              {n.anulacion ? " por todo el pedido" : ""}: está por emitir.
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface MarcarProps {
  abierto: boolean;
  guardando: boolean;
  onConfirmar: () => void;
  onClose: () => void;
}

/** Confirmación de "Marcar como recibido sin cargar la compra" (D19): no mueve stock ni caja. */
function ModalMarcarRecibido({ abierto, guardando, onConfirmar, onClose }: MarcarProps) {
  return (
    <Modal
      isOpen={abierto}
      onOpenChange={(a) => {
        if (!a) onClose();
      }}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader className="text-lg font-extrabold text-slate-800">Marcar como recibido</ModalHeader>
            <ModalBody>
              <p className="text-sm text-slate-600">
                El pedido queda como recibido, pero <strong>no se carga la compra</strong>: no suma stock, no cambia
                costos ni precios, y no mueve la caja ni la cuenta corriente. Hacelo solo si ya cargaste esta compra
                a mano. Después no se puede deshacer.
              </p>
            </ModalBody>
            <ModalFooter>
              <Button variant="light" onPress={onClose} isDisabled={guardando}>
                Volver
              </Button>
              <Button color="primary" onPress={onConfirmar} isLoading={guardando}>
                Marcar como recibido
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}

function RecepcionCargada({ id, pantalla }: { id: number; pantalla: PantallaRecepcionDto }) {
  const router = useRouter();
  const accion = useAccionRecepcion(id);
  const puedeCrearArticulo = usePuedeCrearArticulos();
  const renglones = pantalla.renglones as RenglonRecepcionDto[];

  const [borradores, setBorradores] = useState<Record<number, BorradorRenglon>>(() => borradoresIniciales(pantalla));
  const [formas, setFormas] = useState<FormaPagoEditable[]>(() => formasIniciales(pantalla));
  const [soloSuben, setSoloSuben] = useState(false);
  const [crearPara, setCrearPara] = useState<RenglonRecepcionDto | null>(null);
  const [marcando, setMarcando] = useState(false);

  const editable = pantalla.puedeContar && !pantalla.pedido.recepcionConfirmada;
  const total = pantalla.factura?.total ?? 0;

  const calculos = useMemo(() => {
    const resultado: Record<number, CalculoRenglon> = {};
    for (const r of renglones) resultado[r.detalleId] = calcularRenglon(r, borradores[r.detalleId]);
    return resultado;
  }, [renglones, borradores]);
  const resumen = useMemo(() => resumirRecepcion(renglones, calculos), [renglones, calculos]);
  const pago = useMemo(() => validarPago(formas, total), [formas, total]);
  const hayErrores = renglones.some((r) => calculos[r.detalleId].hayErrores);

  const visibles = soloSuben ? renglones.filter((r) => calculos[r.detalleId].avisoCosto?.tipo === "SUBE") : renglones;

  // Lo recibido, el motivo y el comentario son de cada renglón; el artículo, el factor y los
  // porcentajes se copian a los demás renglones del mismo artículo del proveedor
  const cambiar = (detalleId: number, { factor, ...propios }: Partial<BorradorRenglon>) =>
    setBorradores((prev) => {
      const nuevos = { ...prev, [detalleId]: { ...prev[detalleId], ...propios } };
      return factor === undefined
        ? nuevos
        : cambiarArticuloCompleto(renglones, nuevos, detalleId, (b) => ({ ...b, factor }));
    });
  const elegirArticulo = (detalleId: number, articulo: ArticuloElegido) =>
    setBorradores((prev) => cambiarArticuloCompleto(renglones, prev, detalleId, (b) => conArticulo(b, articulo)));
  const cambiarPorcentaje = (detalleId: number, listaPrecioId: number, texto: string) =>
    setBorradores((prev) =>
      cambiarArticuloCompleto(renglones, prev, detalleId, (b) => ({
        ...b,
        porcentajes: { ...b.porcentajes, [listaPrecioId]: texto },
      })),
    );

  const puedeGuardar = editable && !hayErrores && !accion.isPending;
  const puedeConfirmarAhora =
    editable && pantalla.puedeConfirmar && resumen.sinAsociar === 0 && !hayErrores && pago.ok && !accion.isPending;
  const queFalta = textoQueFalta({ sinAsociar: resumen.sinAsociar, hayErrores, pagoOk: pago.ok });

  const enviar = (tipo: AccionRecepcion) => {
    const datos =
      tipo === "MARCAR_RECIBIDO"
        ? { accion: tipo }
        : {
            accion: tipo,
            renglones: renglonesParaEnviar(renglones, borradores, calculos),
            ...(tipo === "CONFIRMAR" ? { formasPago: formasParaEnviar(formas) } : {}),
          };
    accion.mutate(datos, {
      onSuccess: () => {
        if (tipo === "CONTAR") {
          addToast({ title: "Conteo guardado", description: "Lo confirma quien tenga la caja abierta.", color: "success" });
          return;
        }
        addToast({
          title: tipo === "CONFIRMAR" ? "Recepción confirmada" : "Pedido marcado como recibido",
          color: "success",
        });
        router.push(urlPedido(id));
      },
      onError: (e) => {
        setMarcando(false);
        addToast({ title: "No se pudo guardar", description: e.message, color: "danger" });
      },
    });
  };

  const motivoSinConfirmar = !pantalla.puedeConfirmar && editable ? pantalla.motivoNoPuedeConfirmar : null;
  const textoSuben_ = textoSuben(resumen.suben);
  const textoBajan_ = textoBajan(resumen.bajan);

  return (
    <div className="flex flex-col gap-4">
      <VolverAlPedido id={id} />

      {pantalla.pedido.recepcionConfirmada && (
        <section
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800"
        >
          Este pedido ya se recibió
          {pantalla.pedido.fechaRecepcion ? ` el ${formatearFecha(pantalla.pedido.fechaRecepcion)}` : ""}.
        </section>
      )}
      {!pantalla.pedido.recepcionConfirmada && pantalla.pedido.enReparto && (
        <section role="status" className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
          El pedido todavía está en reparto: podés confirmar lo que ya te llegó (hasta lo facturado). Si es menos, el
          proveedor lo ve cuando marque la entrega.
        </section>
      )}
      {pantalla.conteo.guardado && !pantalla.pedido.recepcionConfirmada && (
        <section role="status" data-testid="conteo-guardado" className="rounded-2xl border border-slate-200 bg-white p-3 text-sm text-slate-600">
          Ya hay un conteo guardado{pantalla.conteo.fecha ? ` (${formatearFechaHora(pantalla.conteo.fecha)})` : ""}.
          Podés corregirlo hasta que se confirme.
        </section>
      )}

      <TarjetaFactura pantalla={pantalla} />

      {pantalla.compraParecida && !pantalla.pedido.recepcionConfirmada && (
        <section
          role="alert"
          data-testid="compra-parecida"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"
        >
          <p className="flex items-start gap-2 text-sm font-medium text-amber-900">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
            {pantalla.compraParecida.texto}
          </p>
          {pantalla.puedeMarcarRecibido && (
            <Button size="sm" variant="flat" color="warning" onPress={() => setMarcando(true)}>
              Marcar como recibido sin cargar la compra
            </Button>
          )}
        </section>
      )}

      {/* Resumen de avisos (D17) */}
      <section
        aria-label="Resumen de la recepción"
        data-testid="resumen-recepcion"
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3"
      >
        <span className="text-sm text-slate-600">
          {textoCantidad(resumen.unidadesQueEntran)} unidades entran al stock
        </span>
        {textoSuben_ && (
          <Button
            size="sm"
            variant={soloSuben ? "solid" : "flat"}
            aria-pressed={soloSuben}
            startContent={<Filter size={14} aria-hidden />}
            onPress={() => setSoloSuben((v) => !v)}
            className={soloSuben ? "bg-[#FF6100] text-white" : "bg-[#FF6100]/15 font-bold text-[#a53c00]"}
          >
            {textoSuben_}
          </Button>
        )}
        {textoSuben_ && soloSuben && (
          <Button size="sm" variant="light" onPress={() => setSoloSuben(false)}>
            Ver todos
          </Button>
        )}
        {textoBajan_ && (
          <Chip size="sm" variant="flat" className="bg-sky-100 font-bold text-sky-800">
            {textoBajan_}
          </Chip>
        )}
        {resumen.preciosDistintos > 0 && (
          <Chip size="sm" variant="flat" className="font-bold" color="warning">
            {resumen.preciosDistintos === 1
              ? "1 artículo se facturó a otro precio"
              : `${resumen.preciosDistintos} artículos se facturaron a otro precio`}
          </Chip>
        )}
      </section>

      {/* Renglones (D2) */}
      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4">
        <table data-testid="tabla-recepcion" className="w-full min-w-[980px] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-400">
              <th className="pb-2 pr-3 font-bold">Artículo del proveedor</th>
              <th className="px-2 pb-2 font-bold">Cantidades</th>
              <th className="px-2 pb-2 font-bold">Recibido</th>
              <th className="px-2 pb-2 font-bold">Tu artículo</th>
              <th className="pb-2 pl-2 font-bold">Costo y precios</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((r) => (
              <RenglonRecepcion
                key={r.detalleId}
                renglon={r}
                borrador={borradores[r.detalleId]}
                calculo={calculos[r.detalleId]}
                enReparto={pantalla.pedido.enReparto}
                editable={editable}
                puedeCrearArticulo={puedeCrearArticulo}
                onCambio={(c) => cambiar(r.detalleId, c)}
                onElegirArticulo={(a) => elegirArticulo(r.detalleId, a)}
                onCambiarPorcentaje={(lista, texto) => cambiarPorcentaje(r.detalleId, lista, texto)}
                onCrearArticulo={() => setCrearPara(r)}
              />
            ))}
            {visibles.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-sm text-slate-500">
                  Ningún artículo sube más del 10 %.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {!pantalla.pedido.recepcionConfirmada && (
        <PagoRecepcion formas={formas} total={total} validacion={pago} editable={editable} onChange={setFormas} />
      )}

      {/* Acciones */}
      {!pantalla.pedido.recepcionConfirmada && (
        <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4">
          {motivoSinConfirmar && (
            <p role="status" data-testid="motivo-no-confirma" className="text-sm font-medium text-amber-800">
              {motivoSinConfirmar}
            </p>
          )}
          {queFalta && editable && (
            <p role="status" data-testid="que-falta" className="text-sm text-slate-600">
              {queFalta}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {pantalla.puedeMarcarRecibido && (
              <Button variant="light" size="sm" onPress={() => setMarcando(true)} isDisabled={accion.isPending}>
                Marcar como recibido sin cargar la compra
              </Button>
            )}
            <Button
              variant="flat"
              startContent={<Save size={16} aria-hidden />}
              onPress={() => enviar("CONTAR")}
              isDisabled={!puedeGuardar}
              isLoading={accion.isPending && accion.variables?.accion === "CONTAR"}
            >
              Guardar conteo
            </Button>
            <Button
              color="primary"
              startContent={<PackageCheck size={16} aria-hidden />}
              onPress={() => enviar("CONFIRMAR")}
              isDisabled={!puedeConfirmarAhora}
              isLoading={accion.isPending && accion.variables?.accion === "CONFIRMAR"}
            >
              Confirmar recepción
            </Button>
          </div>
        </section>
      )}

      {crearPara && (
        <ModalCrearArticulo
          key={crearPara.detalleId}
          renglon={crearPara}
          costoNuevo={calculos[crearPara.detalleId].costoNuevo}
          onClose={() => setCrearPara(null)}
          onCreado={(articulo) => {
            elegirArticulo(crearPara.detalleId, articulo);
            setCrearPara(null);
          }}
        />
      )}

      <ModalMarcarRecibido
        abierto={marcando}
        guardando={accion.isPending && accion.variables?.accion === "MARCAR_RECIBIDO"}
        onConfirmar={() => enviar("MARCAR_RECIBIDO")}
        onClose={() => setMarcando(false)}
      />
    </div>
  );
}

export default function PantallaRecepcion({ id }: { id: number }) {
  const { data, isLoading, isError, error } = usePantallaRecepcion(id);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Cargando la recepción">
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="flex flex-col items-start gap-3">
        <VolverAlPedido id={id} />
        <p role="alert" className="text-sm font-medium text-rose-600">
          {error?.status === 404 ? "No encontramos este pedido." : (error?.message ?? "No se pudo cargar la recepción")}
        </p>
      </div>
    );
  }
  return <RecepcionCargada key={id} id={id} pantalla={data.pantalla} />;
}
