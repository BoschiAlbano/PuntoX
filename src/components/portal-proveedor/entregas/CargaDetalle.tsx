"use client";

/**
 * Detalle de una carga (SPEC-PROV-008, D2 a D4, D11, D12, §5.4): la hoja con sus pestañas "Carga"
 * (total por artículo, por rubro o por ubicación), "Paradas" (orden, subir y bajar, quitar, agregar,
 * marcar y corregir) y "Cerrar carga" (D11), y los botones "Imprimir A4", "Imprimir ticket" y "Salió".
 * Escribir pide `entregas:set`.
 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Button, Chip, Select, SelectItem, Tab, Tabs, addToast } from "@heroui/react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCheck,
  FileText,
  PackagePlus,
  Printer,
  Send,
  Trash2,
  Undo2,
} from "lucide-react";
import { formatearCantidad, formatearFechaHora } from "@/components/portal-proveedor/pedidos/tipos";
import { AgregarPedidosModal } from "./AgregarPedidosModal";
import { CambiarChoferModal } from "./CambiarChoferModal";
import { CerrarCarga } from "./CerrarCarga";
import { ConfirmarAccionModal } from "./ConfirmarAccionModal";
import type { ResultadoFormulario } from "./cuerpoEntrega";
import { FormularioEntregaModal, type DestinoEntrega, type EntregaConfirmada } from "./FormularioEntrega";
import {
  COLOR_ESTADO_CARGA,
  COLOR_RESULTADO,
  TEXTO_CONDICION_PAGO,
  TEXTO_ESTADO_CARGA,
  TEXTO_RESULTADO,
  formatearDia,
  hayMenosQueLoFacturado,
  moverEn,
  plural,
  textoCobrar,
  textoTiendaConfirmo,
  type DatosHoja,
  type OrdenHoja,
  type ParadaHoja,
} from "./tipos";
import { useCobrosDeLaCarga } from "./useCobrosDeLaCarga";
import {
  urlImprimirHoja,
  useCargaDetalle,
  useCorregirParada,
  useModificarCarga,
  usePermisoEntregas,
} from "./useEntregas";

const TEXTO_ORDEN: Record<OrdenHoja, string> = {
  rubro: "Por rubro",
  ubicacion: "Por ubicación en el depósito",
};

/** Enlace con forma de botón que abre la hoja en una pestaña nueva (no en un iframe: el ticket llama a `window.print()`). */
function EnlaceImprimir({ href, icono, children }: { href: string; icono: ReactNode; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
    >
      {icono}
      {children}
    </a>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor?: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{etiqueta}</p>
      <p className="mt-0.5 break-words text-sm font-medium text-slate-700">{valor?.trim() ? valor : "—"}</p>
    </div>
  );
}

/** Pestaña "Carga": el total por artículo para cargar el vehículo. */
function TabCarga({
  datos,
  orden,
  onOrden,
}: {
  datos: DatosHoja;
  orden: OrdenHoja;
  onOrden: (o: OrdenHoja) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          Lo facturado de todos los pedidos de la carga: {plural(datos.totalPorArticulo.length, "artículo", "artículos")}.
        </p>
        <Select
          size="sm"
          variant="bordered"
          aria-label="Orden del total por artículo"
          className="w-64"
          disallowEmptySelection
          selectedKeys={[orden]}
          onSelectionChange={(keys) => {
            const clave = [...keys][0];
            if (clave) onOrden(String(clave) as OrdenHoja);
          }}
        >
          {(Object.keys(TEXTO_ORDEN) as OrdenHoja[]).map((o) => (
            <SelectItem key={o}>{TEXTO_ORDEN[o]}</SelectItem>
          ))}
        </Select>
      </div>
      {datos.totalPorArticulo.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-400">La carga no tiene artículos todavía.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm" data-testid="total-por-articulo">
            <thead>
              <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                <th className="py-2 pr-3">Artículo</th>
                <th className="px-3 py-2">Rubro</th>
                <th className="px-3 py-2">Ubicación</th>
                <th className="py-2 pl-3 text-right">Cantidad</th>
              </tr>
            </thead>
            <tbody>
              {datos.totalPorArticulo.map((a) => (
                <tr key={a.articuloId} className="border-b border-slate-50">
                  <td className="py-2 pr-3">
                    <span className="font-semibold text-slate-800">{a.descripcion}</span>
                    <span className="block text-[11px] text-slate-400">Cód. {a.codigo}</span>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{a.rubro ?? "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{a.ubicacion ?? "—"}</td>
                  <td className="py-2 pl-3 text-right font-bold text-slate-900">
                    {formatearCantidad(a.cantidad)} <span className="font-normal text-slate-400">{a.unidad.toLowerCase()}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

interface TabParadasProps {
  datos: DatosHoja;
  puedeEscribir: boolean;
  onMarcar: (parada: ParadaHoja, resultado: ResultadoFormulario) => void;
}

/** Pestaña "Paradas": el orden de la hoja, con lo que se puede hacer según el estado de la carga. */
function TabParadas({ datos, puedeEscribir, onMarcar }: TabParadasProps) {
  const modificar = useModificarCarga();
  const corregir = useCorregirParada();
  const [agregando, setAgregando] = useState(false);
  const [aQuitar, setAQuitar] = useState<ParadaHoja | null>(null);
  const [errorQuitar, setErrorQuitar] = useState<string | null>(null);
  const armada = datos.carga.estado === "ARMADO";
  const enCurso = datos.carga.estado === "EN_CURSO";
  const ordenIds = datos.paradas.map((p) => p.pedido.id);

  const mover = async (indice: number, delta: -1 | 1) => {
    try {
      await modificar.mutateAsync({
        id: datos.carga.id,
        accion: "ORDENAR",
        ordenIds: moverEn(ordenIds, indice, delta),
      });
    } catch (e) {
      addToast({
        title: "No se pudo cambiar el orden",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  const quitar = async () => {
    if (!aQuitar) return;
    setErrorQuitar(null);
    try {
      await modificar.mutateAsync({ id: datos.carga.id, accion: "QUITAR", pedidoId: aQuitar.pedido.id });
      addToast({
        title: "Pedido quitado de la carga",
        description: `${aQuitar.pedido.numero} vuelve a "Para entregar".`,
        color: "success",
      });
      setAQuitar(null);
    } catch (e) {
      setErrorQuitar(e instanceof Error ? e.message : "No se pudo quitar el pedido");
    }
  };

  const corregirParada = async (p: ParadaHoja) => {
    try {
      await corregir.mutateAsync(p.paradaId);
      addToast({ title: "Parada corregida", description: `${p.pedido.numero} volvió a estar pendiente.`, color: "success" });
    } catch (e) {
      addToast({
        title: "No se pudo corregir la parada",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {armada && puedeEscribir && (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="flat"
            startContent={<PackagePlus size={14} aria-hidden />}
            onPress={() => setAgregando(true)}
          >
            Agregar pedidos
          </Button>
        </div>
      )}
      {datos.paradas.length === 0 && (
        <p className="py-6 text-center text-sm text-slate-400">La carga no tiene paradas.</p>
      )}
      <ol className="flex flex-col gap-3">
        {datos.paradas.map((p, i) => (
          <li
            key={p.paradaId}
            data-testid={`parada-${p.paradaId}`}
            className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4"
          >
            <div className="flex min-w-0 flex-1 gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-extrabold text-slate-700">
                {p.orden}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-extrabold text-slate-900">{p.cliente.nombre}</span>
                  <Chip size="sm" variant="flat" color={COLOR_RESULTADO[p.resultado]}>
                    {TEXTO_RESULTADO[p.resultado]}
                  </Chip>
                </div>
                <p className="text-sm text-slate-600">
                  {[p.direccion, p.localidad].filter(Boolean).join(", ") || "Sin dirección"}
                  {p.telefono ? ` · Tel. ${p.telefono}` : ""}
                </p>
                <p className="text-xs text-slate-400">
                  <Link href={`/portal-proveedor/pedidos/${p.pedido.id}`} className="font-bold text-[#0066FF] hover:underline">
                    {p.pedido.numero}
                  </Link>
                  {p.comprobante ? ` · ${p.comprobante.tipo} ${p.comprobante.numero}` : ""} · {formatearCantidad(p.bultos)} bultos ·{" "}
                  {TEXTO_CONDICION_PAGO[p.condicionPago]}
                </p>
                <p
                  className={`mt-1 text-sm font-bold ${p.montoACobrar > 0 ? "text-[#FF6100]" : "text-slate-400"}`}
                  data-testid={`cobrar-${p.paradaId}`}
                >
                  {textoCobrar(p)}
                </p>
                {p.notas && <p className="mt-1 text-xs text-slate-500">Notas: {p.notas}</p>}
                {p.recepcionTienda && (
                  <p
                    data-testid={`tienda-confirmo-${p.paradaId}`}
                    className={`mt-1 text-xs font-semibold ${
                      hayMenosQueLoFacturado(p.recepcionTienda, p.renglones) ? "text-amber-700" : "text-slate-500"
                    }`}
                  >
                    {textoTiendaConfirmo(p.recepcionTienda, p.renglones)}
                  </p>
                )}
              </div>
            </div>

            {puedeEscribir && (
              <div className="flex flex-wrap items-center gap-1.5">
                {armada && (
                  <>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="flat"
                      aria-label={`Subir la parada ${p.orden}`}
                      isDisabled={i === 0 || modificar.isPending}
                      onPress={() => mover(i, -1)}
                    >
                      <ArrowUp size={14} aria-hidden />
                    </Button>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="flat"
                      aria-label={`Bajar la parada ${p.orden}`}
                      isDisabled={i === datos.paradas.length - 1 || modificar.isPending}
                      onPress={() => mover(i, 1)}
                    >
                      <ArrowDown size={14} aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="flat"
                      color="danger"
                      startContent={<Trash2 size={14} aria-hidden />}
                      aria-label={`Quitar ${p.pedido.numero} de la carga`}
                      onPress={() => setAQuitar(p)}
                    >
                      Quitar
                    </Button>
                  </>
                )}
                {enCurso && p.resultado === "PENDIENTE" && (
                  <Button
                    size="sm"
                    color="primary"
                    startContent={<CheckCheck size={14} aria-hidden />}
                    aria-label={`Marcar la parada ${p.orden}`}
                    onPress={() => onMarcar(p, "ENTREGADO")}
                  >
                    Marcar
                  </Button>
                )}
                {enCurso && p.resultado !== "PENDIENTE" && (
                  <Button
                    size="sm"
                    variant="flat"
                    startContent={<Undo2 size={14} aria-hidden />}
                    aria-label={`Corregir la parada ${p.orden}`}
                    isLoading={corregir.isPending && corregir.variables === p.paradaId}
                    isDisabled={corregir.isPending}
                    onPress={() => corregirParada(p)}
                  >
                    Corregir
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>

      <AgregarPedidosModal
        isOpen={agregando}
        cargaId={datos.carga.id}
        pedidoIdsEnCarga={ordenIds}
        onClose={() => setAgregando(false)}
      />
      <ConfirmarAccionModal
        isOpen={aQuitar !== null}
        titulo="Quitar de la carga"
        descripcion={`${aQuitar?.pedido.numero ?? ""} · ${aQuitar?.cliente.nombre ?? ""} vuelve a "Para entregar" y deja de salir en esta hoja.`}
        textoConfirmar="Quitar"
        isLoading={modificar.isPending}
        error={errorQuitar}
        onConfirmar={quitar}
        onClose={() => {
          setAQuitar(null);
          setErrorQuitar(null);
        }}
      />
    </div>
  );
}

export function CargaDetalle({ id }: { id: number }) {
  const [orden, setOrden] = useState<OrdenHoja>("rubro");
  const [pestana, setPestana] = useState("carga");
  const { data: datos, isLoading, isError, error, refetch } = useCargaDetalle(id, orden);
  const { puedeEscribir } = usePermisoEntregas();
  const modificar = useModificarCarga();
  const { cobros, registrar } = useCobrosDeLaCarga(id);
  const [confirmandoSalida, setConfirmandoSalida] = useState(false);
  const [cambiandoChofer, setCambiandoChofer] = useState(false);
  const [errorSalida, setErrorSalida] = useState<string | null>(null);
  const [marcando, setMarcando] = useState<{ parada: ParadaHoja; resultado: ResultadoFormulario } | null>(null);

  if (isLoading) {
    return (
      <p className="py-10 text-center text-sm text-slate-500" role="status">
        Cargando la carga…
      </p>
    );
  }
  if (isError || !datos) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <p className="text-sm text-red-600" role="alert">
          {error instanceof Error ? error.message : "No se pudo cargar la carga"}
        </p>
        <Button size="sm" variant="flat" onPress={() => refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }

  const { carga } = datos;
  const armada = carga.estado === "ARMADO";
  const enCurso = carga.estado === "EN_CURSO";

  const salio = async () => {
    setErrorSalida(null);
    try {
      await modificar.mutateAsync({ id: carga.id, accion: "SALIR" });
      addToast({ title: `La carga N.º ${carga.numero} salió`, description: "Ya se pueden marcar las paradas.", color: "success" });
      setConfirmandoSalida(false);
    } catch (e) {
      setErrorSalida(e instanceof Error ? e.message : "No se pudo marcar la salida");
    }
  };

  const destino: DestinoEntrega | null = marcando
    ? {
        tipo: "PARADA",
        paradaId: marcando.parada.paradaId,
        pedidoId: marcando.parada.pedido.id,
        numero: marcando.parada.pedido.numero,
        cliente: marcando.parada.cliente.nombre,
        condicionPago: marcando.parada.condicionPago,
        montoACobrar: marcando.parada.montoACobrar,
      }
    : null;

  const alConfirmar = (e: EntregaConfirmada) => {
    if (e.cobro && e.destino.paradaId !== undefined) {
      registrar({ paradaId: e.destino.paradaId, formasPago: e.cobro.formasPago });
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pb-8 sm:px-6">
      <Link
        href="/portal-proveedor/entregas"
        className="inline-flex w-fit items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline"
      >
        <ArrowLeft size={16} aria-hidden /> Volver a entregas
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Carga N.º {carga.numero}</h1>
            <Chip size="sm" variant="flat" color={COLOR_ESTADO_CARGA[carga.estado]}>
              {TEXTO_ESTADO_CARGA[carga.estado]}
            </Chip>
          </div>
          <p className="text-xs text-slate-400">
            {plural(datos.paradas.length, "parada", "paradas")} · {datos.totalPorArticulo.length} artículos
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <EnlaceImprimir href={urlImprimirHoja(carga.id, "a4", orden)} icono={<FileText size={16} aria-hidden />}>
            Imprimir A4
          </EnlaceImprimir>
          {/* El ticket es un HTML que llama a window.print(): va en una pestaña nueva, no en un iframe */}
          <EnlaceImprimir href={urlImprimirHoja(carga.id, "ticket", orden)} icono={<Printer size={16} aria-hidden />}>
            Imprimir ticket
          </EnlaceImprimir>
          {puedeEscribir && armada && (
            <Button
              className="bg-[#FF6100] font-bold text-white"
              startContent={<Send size={16} aria-hidden />}
              isDisabled={datos.paradas.length === 0}
              onPress={() => setConfirmandoSalida(true)}
            >
              Salió
            </Button>
          )}
          {enCurso && (
            <Button color="primary" className="font-bold" onPress={() => setPestana("cerrar")}>
              Cerrar carga
            </Button>
          )}
        </div>
      </header>

      <section className="grid grid-cols-2 gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-4">
        <Dato etiqueta="Fecha" valor={formatearDia(carga.fecha)} />
        <Dato etiqueta="Depósito" valor={carga.deposito.nombre} />
        <Dato etiqueta="Zona" valor={carga.zona?.nombre} />
        <Dato etiqueta="Vehículo" valor={carga.vehiculo} />
        <div className="min-w-0">
          <Dato etiqueta="Chofer" valor={carga.chofer} />
          {puedeEscribir && carga.estado !== "CERRADO" && (
            <button
              type="button"
              onClick={() => setCambiandoChofer(true)}
              className="text-sm font-bold text-[#0066FF] hover:underline"
            >
              {carga.chofer ? "Cambiar chofer" : "Elegir chofer"}
            </button>
          )}
        </div>
        <Dato etiqueta="Salió" valor={carga.fechaSalida ? formatearFechaHora(carga.fechaSalida) : null} />
        <Dato etiqueta="Cerró" valor={carga.fechaCierre ? formatearFechaHora(carga.fechaCierre) : null} />
        <Dato etiqueta="Observaciones" valor={carga.observaciones} />
      </section>

      <Tabs
        aria-label="Detalle de la carga"
        selectedKey={pestana}
        onSelectionChange={(k) => setPestana(String(k))}
        variant="underlined"
      >
        <Tab key="carga" title="Carga">
          <TabCarga datos={datos} orden={orden} onOrden={setOrden} />
        </Tab>
        <Tab key="paradas" title={`Paradas (${datos.paradas.length})`}>
          <TabParadas
            datos={datos}
            puedeEscribir={puedeEscribir}
            onMarcar={(parada, resultado) => setMarcando({ parada, resultado })}
          />
        </Tab>
        {carga.estado !== "ARMADO" ? (
          <Tab key="cerrar" title="Cerrar carga">
            <CerrarCarga
              datos={datos}
              puedeEscribir={puedeEscribir}
              cobros={cobros}
              onCargarDetalle={(parada, resultado) => setMarcando({ parada, resultado })}
              onCobro={registrar}
            />
          </Tab>
        ) : null}
      </Tabs>

      <ConfirmarAccionModal
        isOpen={confirmandoSalida}
        titulo="La carga salió"
        descripcion={`Después de marcar la salida ya no se pueden sumar, quitar ni reordenar los pedidos de la carga N.º ${carga.numero}.`}
        textoConfirmar="Salió"
        isLoading={modificar.isPending}
        error={errorSalida}
        onConfirmar={salio}
        onClose={() => {
          setConfirmandoSalida(false);
          setErrorSalida(null);
        }}
      />
      {cambiandoChofer && <CambiarChoferModal carga={carga} onClose={() => setCambiandoChofer(false)} />}
      <FormularioEntregaModal
        destino={destino}
        renglones={marcando?.parada.renglones}
        resultadoInicial={marcando?.resultado}
        recepcionTienda={marcando?.parada.recepcionTienda}
        onClose={() => setMarcando(null)}
        onHecho={alConfirmar}
      />
    </div>
  );
}
