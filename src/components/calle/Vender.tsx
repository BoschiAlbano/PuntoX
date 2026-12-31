"use client";

/**
 * "Vender" (SPEC-CALLE-004 D6, §5.4): cliente, artículos de la carga y cobro. La venta queda en el
 * teléfono: cerrar la pantalla no la borra y, si no se sabe si llegó, solo se puede reintentar.
 */
import { useState } from "react";
import { Button } from "@heroui/react";
import { CheckCircle2 } from "lucide-react";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import type { ClienteParaVender } from "@/lib/calle/autoventa";
import { formatearPesos } from "@/lib/pedidos/numero";
import { useVentaCalle, type VentaEnCurso } from "@/store/useVentaCalle";
import { useCargaPropia, usePermisoCalle } from "./api";
import { ClienteNuevo } from "./ClienteNuevo";
import { recibosDe } from "./CobrarDeuda";
import { CompartirPapel } from "./CompartirPapel";
import { CompartirRecibo } from "./CompartirRecibo";
import { BOTON, Encabezado, EstadoCalle, PRINCIPAL, TARJETA } from "./Piezas";
import { useConexion } from "./useConexion";
import { useUbicacion } from "./useUbicacion";
import { paraEnviar, useRegistrarVenta, useValidarVenta, type VentaHecha } from "./useVender";
import { VenderArticulos } from "./VenderArticulos";
import { MarcasCliente, VenderCliente } from "./VenderCliente";
import { usePago, VenderCobro } from "./VenderCobro";

type Venta = ReturnType<typeof useVentaCalle>;
type Hecha = { venta: VentaHecha; cliente: ClienteParaVender };

function Lista({ venta: v, cliente, onOtra }: Hecha & { onOtra: () => void }) {
  const cobrado = v.cobro ? v.cobro.aplicado + v.cobro.excedente : 0;
  return (
    <>
      <div role="status" className="flex flex-col gap-1 rounded-2xl bg-emerald-50 p-4 text-emerald-900">
        <p className="flex items-center gap-2 text-lg font-bold">
          <CheckCircle2 size={22} aria-hidden /> Venta registrada · Remito N.º {v.remitoNumero}
        </p>
        <p className="wrap-anywhere">
          {v.cliente} · {formatearPesos(v.total)}
        </p>
        {v.cobro && (
          <p>
            Cobraste {formatearPesos(cobrado)}: queda en tu rendición
            {v.cobro.excedente > 0 && `, con ${formatearPesos(v.cobro.excedente)} a cuenta del cliente`}
          </p>
        )}
        <p>La caja la factura y te avisamos.</p>
      </div>
      <CompartirPapel pedidoId={v.pedidoId} papel="REMITO" cliente={v.cliente} telefono={cliente.telefono} />
      {v.cobro && <CompartirRecibo ids={recibosDe(v.cobro)} cliente={v.cliente} telefono={cliente.telefono} />}
      <Button className={PRINCIPAL} onPress={onOtra}>
        Hacer otra venta
      </Button>
    </>
  );
}

/** No se sabe si llegó: ni cambiar nada ni empezar otra, solo mandar lo mismo. */
function SinConfirmar({
  venta,
  enviada,
  registrar,
}: {
  venta: VentaEnCurso;
  enviada: NonNullable<VentaEnCurso["enviada"]>;
  registrar: ReturnType<typeof useRegistrarVenta>;
}) {
  return (
    <section className={`${TARJETA} flex flex-col gap-3`} aria-label="Venta sin confirmar">
      <h2 className="text-lg font-bold text-slate-900">No sabemos si la venta llegó</h2>
      <p className="wrap-anywhere text-slate-700">
        {venta.cliente.nombre} · {formatearPesos(enviada.totalVisto)}. Reintentá: si ya estaba guardada, no se
        repite.
      </p>
      {registrar.error && !registrar.isPending && <MensajeError>{registrar.error.message}</MensajeError>}
      <Button
        className={PRINCIPAL}
        isLoading={registrar.isPending}
        onPress={() => registrar.mutate({ datos: enviada, esReintento: true })}
      >
        Reintentar
      </Button>
    </section>
  );
}

function Armado({
  venta,
  acciones,
  registrar,
}: {
  venta: VentaEnCurso;
  acciones: Venta;
  registrar: ReturnType<typeof useRegistrarVenta>;
}) {
  const { cliente, renglones } = venta;
  const hayConexion = useConexion();
  const { paraGuardar } = useUbicacion();
  const [cobrando, setCobrando] = useState(false);
  const [preparando, setPreparando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clave] = useState(acciones.claveNueva);
  const validacion = useValidarVenta(cliente.id, renglones);
  const v = validacion.datos;
  const pago = usePago(v);
  const listo = hayConexion && validacion.vigente && !!v?.puedeGuardar;
  const enPago = cobrando && renglones.length > 0 && v !== undefined;
  const ocupado = preparando || registrar.isPending;

  const confirmar = async () => {
    const elegido = pago.armar();
    setError(elegido.ok ? null : elegido.error);
    if (!elegido.ok || !v) return;
    setPreparando(true);
    const ubicacion = await paraGuardar();
    setPreparando(false);
    const { condicion, cobro, quierePapeles } = elegido;
    registrar.mutate({
      esReintento: false,
      datos: {
        clave,
        clienteId: cliente.id,
        renglones: paraEnviar(renglones),
        condicion,
        cobro,
        quierePapeles,
        totalVisto: v.total,
        ...(ubicacion && { ubicacion }),
      },
    });
  };

  const generales = (v?.errores ?? []).filter((e) => e.articuloId === undefined);
  const mensaje = error ?? registrar.error?.message;

  return (
    <fieldset disabled={ocupado} className="contents">
      <div className={`${TARJETA} flex items-center gap-3`}>
        <p className="min-w-0 flex-1">
          <span className="block font-semibold wrap-anywhere text-slate-900">{cliente.nombre}</span>
          <MarcasCliente cliente={cliente} />
        </p>
        <Button variant="flat" className="min-h-11 shrink-0" isDisabled={ocupado} onPress={acciones.borrar}>
          Cancelar venta
        </Button>
      </div>
      {enPago ? (
        <VenderCobro renglones={renglones} validacion={v} pago={pago} />
      ) : (
        <VenderArticulos
          clienteId={cliente.id}
          renglones={renglones}
          validacion={v}
          onCambiar={acciones.fijarCantidad}
        />
      )}
      <footer className="sticky bottom-0 z-10 -mx-4 -mb-8 mt-auto flex flex-col gap-2 border-t border-slate-200 bg-white p-4">
        <p className="flex justify-between gap-3 text-lg font-bold text-slate-900">
          <span>Total</span>
          <span data-testid="total-venta">{v ? formatearPesos(v.total) : "—"}</span>
        </p>
        {generales.map((e) => (
          <p key={e.codigo} role="alert" className="text-sm font-semibold text-rose-700">
            {e.texto}
          </p>
        ))}
        {validacion.error && (
          <>
            <MensajeError>{validacion.error.message}</MensajeError>
            <Button variant="flat" className={BOTON} onPress={() => void validacion.reintentar()}>
              Reintentar
            </Button>
          </>
        )}
        {mensaje && !ocupado && <MensajeError>{mensaje}</MensajeError>}
        {enPago ? (
          <>
            <Button
              className={PRINCIPAL}
              isDisabled={!listo || pago.condicion === null}
              isLoading={ocupado}
              onPress={() => void confirmar()}
            >
              Confirmar venta
            </Button>
            <Button variant="flat" className={BOTON} isDisabled={ocupado} onPress={() => setCobrando(false)}>
              Cambiar artículos
            </Button>
          </>
        ) : (
          <Button className={PRINCIPAL} isDisabled={!listo} onPress={() => setCobrando(true)}>
            {validacion.calculando ? "Calculando…" : "Seguir al cobro"}
          </Button>
        )}
      </footer>
    </fieldset>
  );
}

function Contenido() {
  const { puedeVender } = usePermisoCalle();
  const carga = useCargaPropia();
  const acciones = useVentaCalle();
  const { venta } = acciones;
  const [hecha, setHecha] = useState<Hecha | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const registrar = useRegistrarVenta(acciones, (v) => setHecha({ venta: v, cliente: venta!.cliente }));

  const elegir = (c: ClienteParaVender) => {
    registrar.reset();
    acciones.elegirCliente(c);
    setNuevo(false);
  };

  if (hecha) return <Lista {...hecha} onOtra={() => setHecha(null)} />;
  // Mientras se manda por primera vez se sigue viendo la venta, con el botón girando
  const primerEnvio = registrar.isPending && !registrar.variables.esReintento;
  if (venta?.enviada && !primerEnvio) {
    return <SinConfirmar venta={venta} enviada={venta.enviada} registrar={registrar} />;
  }
  return (
    <EstadoCalle consulta={carga}>
      {!puedeVender || !carga.data?.autoventa ? (
        <p className={`${TARJETA} text-center text-slate-700`}>
          La venta desde el vehículo está apagada en este comercio.
        </p>
      ) : !carga.data.carga ? (
        <p className={`${TARJETA} text-center font-semibold text-slate-900`}>
          Pedí tu carga en el depósito para vender
        </p>
      ) : venta ? (
        <Armado key={venta.cliente.id} venta={venta} acciones={acciones} registrar={registrar} />
      ) : nuevo ? (
        <ClienteNuevo onListo={elegir} onCancelar={() => setNuevo(false)} />
      ) : (
        <VenderCliente onElegir={elegir} onNuevo={() => setNuevo(true)} />
      )}
    </EstadoCalle>
  );
}

export function Vender() {
  return (
    <>
      <Encabezado titulo="Vender" detalle="De lo que llevás en tu carga" />
      <Contenido />
    </>
  );
}
