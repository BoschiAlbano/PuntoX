"use client";

/**
 * Tomar un pedido, o agregarle a uno que ya existe (SPEC-CALLE-002 D7, D8, D12). El borrador vive
 * en el teléfono; precios, disponible y motivos los da el servidor en cada cambio.
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Textarea } from "@heroui/react";
import { CheckCircle2, History } from "lucide-react";
import { TEXTO_CONDICION_PAGO } from "@/components/portal-proveedor/pedidos/tipos";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { useBorradorCalle } from "@/store/useBorradorCalle";
import { ErrorCalle, useFicha, usePedidoCalle, type Articulo, type Ficha } from "./api";
import { AvisoLejos } from "./AvisoLejos";
import { PedidoBuscador, aRenglon } from "./PedidoBuscador";
import { PedidoRenglon } from "./PedidoRenglon";
import { BOTON, Encabezado, EstadoCalle, LINK_BOTON, PRINCIPAL, TARJETA } from "./Piezas";
import { useConexion } from "./useConexion";
import { useEnviar, useRepetir, useValidacion, type Enviado, type Validacion } from "./usePedidoCalle";
import { useUbicacion } from "./useUbicacion";

const PEDIDO_APARTE = "PEDIDO_APARTE";

function Listo({ enviado, agregado }: { enviado: Enviado; agregado: boolean }) {
  const moneda = useCurrency();
  const { data: pedido } = usePedidoCalle(enviado.id);
  return (
    <div className={`${TARJETA} my-auto flex flex-col items-center gap-3 text-center`} role="status">
      <CheckCircle2 size={48} className={enviado.enRevision ? "text-amber-600" : "text-emerald-600"} aria-hidden />
      <h2 className="text-xl font-bold text-slate-900">
        {agregado ? `Agregado al pedido ${enviado.numeroTexto}` : `Pedido ${enviado.numeroTexto} enviado`}
      </h2>
      <p className="text-lg font-bold">Total {formatCurrency(enviado.total, moneda)}</p>
      {enviado.enRevision && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">
          Quedó en revisión: lo decide la administración.
          {enviado.detalleRevision && ` ${enviado.detalleRevision}`}
        </p>
      )}
      {enviado.hayAReponer && <p className="text-sm text-slate-700">Algunos artículos quedaron a reponer.</p>}
      {pedido?.entregar && (
        <Link href={`/calle/pedidos/${enviado.id}`} className={`${LINK_BOTON} w-full bg-emerald-700 text-white`}>
          Entregar en el momento
        </Link>
      )}
      <Link href="/calle" className={`${LINK_BOTON} w-full bg-[#0066FF] text-white`}>
        Seguir con la ruta
      </Link>
      <Link href="/calle/mas" className={`${LINK_BOTON} w-full bg-slate-100 text-slate-800`}>
        Ver mis pedidos
      </Link>
    </div>
  );
}

function RepetirUltimo({ clienteId, onAgregar }: { clienteId: number; onAgregar: (a: Articulo[]) => void }) {
  const repetir = useRepetir(clienteId);
  return (
    <>
      <Button
        variant="flat"
        className={BOTON}
        isLoading={repetir.isPending}
        startContent={!repetir.isPending && <History size={18} aria-hidden />}
        onPress={() => repetir.mutate(undefined, { onSuccess: (r) => onAgregar(r.articulos) })}
      >
        Repetir último pedido
      </Button>
      {repetir.data?.pedido === null && (
        <p role="status" className="text-center text-sm text-slate-600">
          Este cliente todavía no tiene un pedido facturado para repetir
        </p>
      )}
      {repetir.error && <MensajeError>{repetir.error.message}</MensajeError>}
    </>
  );
}

const SIN_CONFIRMAR =
  "No sabemos si el pedido llegó. Volvé a enviarlo tal como está: si ya había llegado, no se duplica";

/** Por qué falló el envío, y qué hacer. */
function textoDelError(e: Error): string {
  if (!(e instanceof ErrorCalle) || e.status === 0 || e.status >= 500) return SIN_CONFIRMAR;
  if (e.code === "PRECIOS_CAMBIARON") {
    return "Cambió un precio mientras armabas el pedido. Mirá el total nuevo y volvé a enviarlo";
  }
  if (e.motivo === "CLAVE_USADA") {
    return "El envío anterior sí había llegado. Miralo en Más › Mis pedidos antes de enviar este, que sería otro pedido";
  }
  return e.message;
}

function Totales({ v, agregando }: { v: Validacion | undefined; agregando: boolean }) {
  const moneda = useCurrency();
  const pesos = (n: number) => formatCurrency(n, moneda);
  return (
    <div>
      <p className="flex items-baseline justify-between gap-2 text-lg font-bold text-slate-900">
        <span>{agregando ? "Lo que agregás" : "Total"}</span>
        <span>{v ? pesos(v.total) : "—"}</span>
      </p>
      {v?.totalPedido !== undefined && (
        <p className="flex justify-between gap-2 text-sm text-slate-700">
          <span>El pedido queda en</span>
          <span>{pesos(v.totalPedido)}</span>
        </p>
      )}
      {v && v.montoMinimo > 0 && (
        <p className={`text-sm ${v.faltante > 0 ? "font-semibold text-rose-700" : "text-slate-600"}`}>
          Pedido mínimo {pesos(v.montoMinimo)}
          {v.faltante > 0 && ` · faltan ${pesos(v.faltante)}`}
        </p>
      )}
    </div>
  );
}

function Armado({
  ficha,
  agregarA,
}: {
  ficha: Ficha;
  agregarA: { id: number; numeroTexto: string } | null;
}) {
  const router = useRouter();
  const hayConexion = useConexion();
  const pedidoId = agregarA?.id ?? null;
  const borrador = useBorradorCalle(ficha.id, pedidoId);
  const { ubicacion, paraGuardar } = useUbicacion();
  const [paraRevisar, setParaRevisar] = useState<Articulo[]>([]);
  const [enviado, setEnviado] = useState<Enviado | null>(null);

  const condiciones: string[] = ficha.cuenta.condicionesPago;
  const elegida = borrador.borrador?.condicionPago;
  const condicion = elegida && condiciones.includes(elegida) ? elegida : (condiciones[0] ?? null);
  const validacion = useValidacion(ficha.id, pedidoId, borrador, pedidoId === null ? condicion : null);
  const enviar = useEnviar(ficha.id, pedidoId, borrador, paraGuardar);
  const v = validacion.datos;
  const porArticulo = new Map(v?.renglones.map((r) => [r.articuloId, r]));
  const hayRenglones = borrador.renglones.length > 0;
  const sinConfirmar = borrador.borrador?.sinConfirmar ?? false;

  if (enviado) return <Listo enviado={enviado} agregado={agregarA !== null} />;

  const repetir = (articulos: Articulo[]) => {
    // Lo que hoy no se puede vender o no tiene nada de stock se avisa y no frena al resto (PD8)
    const sirve = (a: Articulo) =>
      a.sePuedeVender &&
      (a.permitePedirSinStock || a.disponible === null || a.disponible > 0 || a.enTuCarga > 0);
    borrador.agregar(articulos.filter(sirve).map(aRenglon));
    setParaRevisar(articulos.filter((a) => !sirve(a)));
  };

  const generales = (v?.errores ?? []).filter(
    (e) => e.articuloId === undefined && e.codigo !== "MONTO_MINIMO_NO_ALCANZADO" && e.codigo !== PEDIDO_APARTE,
  );
  const superaCredito =
    v?.errores.find((e) => e.codigo === PEDIDO_APARTE)?.texto ??
    (enviar.error instanceof ErrorCalle && enviar.error.motivo === PEDIDO_APARTE ? enviar.error.message : null);

  // Un envío sin respuesta se puede repetir tal cual: el servidor sabe si ya lo tiene
  const puedeEnviar =
    hayConexion && hayRenglones && !enviar.isPending && (sinConfirmar || (validacion.vigente && !!v?.puedeGuardar));

  // También al volver a abrir la pantalla después de un corte
  const problema = enviar.error ? textoDelError(enviar.error) : sinConfirmar ? SIN_CONFIRMAR : null;

  return (
    // Mientras se envía no se cambia: lo que llega es lo que se ve
    <fieldset disabled={enviar.isPending} className="contents">
      <AvisoLejos telefono={ubicacion} cliente={ficha} />
      <PedidoBuscador
        clienteId={ficha.id}
        agregados={new Set(borrador.renglones.map((r) => r.articuloId))}
        onAgregar={(r) => borrador.agregar([r])}
      />
      {!hayRenglones && !agregarA && <RepetirUltimo clienteId={ficha.id} onAgregar={repetir} />}
      {paraRevisar.length > 0 && (
        <div role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-bold">Del último pedido no se agregó:</p>
          <ul className="list-disc pl-5">
            {paraRevisar.map((a) => (
              <li key={a.id} className="wrap-anywhere">
                {a.sePuedeVender ? `${a.descripcion}: sin stock` : (a.problema ?? a.descripcion)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {hayRenglones ? (
        <ul className="flex flex-col gap-2" aria-label="Artículos del pedido">
          {borrador.renglones.map((r) => (
            <PedidoRenglon
              key={r.articuloId}
              renglon={r}
              validado={porArticulo.get(r.articuloId)}
              onCambiar={(n) => borrador.fijarCantidad(r.articuloId, n)}
              onQuitar={() => borrador.quitar(r.articuloId)}
            />
          ))}
        </ul>
      ) : (
        <p className="py-4 text-center text-slate-600">Buscá un artículo para empezar</p>
      )}
      {!agregarA && hayRenglones && (
        <section className={`${TARJETA} flex flex-col gap-3`} aria-label="Pago y notas">
          <div role="radiogroup" aria-label="Condición de pago" className="flex flex-col gap-2">
            <p className="font-semibold text-slate-900">¿Cómo paga?</p>
            {condiciones.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={condicion === c}
                onClick={() => borrador.guardar({ condicionPago: c })}
                className={`min-h-12 rounded-xl border-2 px-4 text-left font-semibold ${
                  condicion === c ? "border-[#0066FF] bg-blue-50 text-[#0050cb]" : "border-slate-200 text-slate-800"
                }`}
              >
                {TEXTO_CONDICION_PAGO[c as keyof typeof TEXTO_CONDICION_PAGO]}
              </button>
            ))}
            {condiciones.length === 0 && (
              <p className="text-sm text-rose-700">
                Este cliente no tiene una forma de pago habilitada. Avisale a la administración.
              </p>
            )}
          </div>
          <Textarea
            label="Notas para el pedido (opcional)"
            value={borrador.borrador?.notas ?? ""}
            onValueChange={(notas) => borrador.guardar({ notas })}
            maxLength={500}
            minRows={2}
            classNames={{ input: "text-base" }}
          />
        </section>
      )}
      <footer className="sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col gap-2 border-t border-slate-200 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <Totales v={v} agregando={agregarA !== null} />
        {v?.detalleRevision && v.puedeGuardar && (
          <p className="rounded-lg bg-amber-50 p-2 text-sm font-medium text-amber-900">
            Queda en revisión: {v.detalleRevision}
          </p>
        )}
        {generales.map((e) => (
          <p key={e.codigo} role="alert" className="text-sm font-semibold text-rose-700">
            {e.texto}
          </p>
        ))}
        {superaCredito && (
          <>
            <p role="alert" className="rounded-lg bg-amber-50 p-2 text-sm font-medium text-amber-900">
              {superaCredito}
            </p>
            <Button
              variant="bordered"
              className={BOTON}
              onPress={() => {
                borrador.pasarAPedidoAparte();
                router.replace(`/calle/clientes/${ficha.id}/pedido`);
              }}
            >
              Cargarlo como un pedido aparte
            </Button>
          </>
        )}
        {hayConexion && !enviar.error && validacion.error && (
          <div className="flex items-center justify-between gap-2">
            <p role="alert" className="text-sm font-semibold text-rose-700">
              {validacion.error.message}
            </p>
            <Button size="lg" variant="flat" onPress={() => void validacion.reintentar()}>
              Reintentar
            </Button>
          </div>
        )}
        {problema && !enviar.isPending && !superaCredito && <MensajeError>{problema}</MensajeError>}
        {!hayConexion && (
          <p role="alert" className="text-sm font-semibold text-amber-900">
            Sin conexión: no se puede enviar. El pedido queda guardado en el teléfono.
          </p>
        )}
        <Button
          className={PRINCIPAL}
          isDisabled={!puedeEnviar}
          isLoading={enviar.isPending}
          onPress={() =>
            enviar.mutate(
              { condicionPago: condicion, totalVisto: validacion.vigente ? v?.total : undefined },
              { onSuccess: setEnviado },
            )
          }
        >
          {validacion.calculando && !sinConfirmar
            ? "Calculando…"
            : agregarA
              ? `Agregar al pedido ${agregarA.numeroTexto}`
              : "Enviar pedido"}
        </Button>
      </footer>
    </fieldset>
  );
}

export function Pedido({ clienteId, agregarA }: { clienteId: number; agregarA: number | null }) {
  const fichaConsulta = useFicha(clienteId);
  const pedidoConsulta = usePedidoCalle(agregarA);
  const ficha = fichaConsulta.data;
  const pedido = pedidoConsulta.data;
  const volver = { href: `/calle/clientes/${clienteId}`, etiqueta: "Volver al cliente" };
  const sirve = pedido === undefined || pedido.clienteId === clienteId;

  return (
    <>
      <Encabezado
        titulo={agregarA === null ? "Tomar pedido" : `Agregar al pedido ${pedido?.numeroTexto ?? ""}`}
        detalle={ficha?.nombre}
        volver={volver}
      />
      <EstadoCalle consulta={fichaConsulta}>
        {ficha &&
          (agregarA === null ? (
            ficha.motivoSinPedido ? (
              <MensajeError>{ficha.motivoSinPedido}</MensajeError>
            ) : (
              <Armado key="nuevo" ficha={ficha} agregarA={null} />
            )
          ) : (
            <EstadoCalle consulta={pedidoConsulta}>
              {pedido && !sirve && <MensajeError>Ese pedido es de otro cliente</MensajeError>}
              {pedido && sirve && <Armado key={pedido.id} ficha={ficha} agregarA={pedido} />}
            </EstadoCalle>
          ))}
      </EstadoCalle>
    </>
  );
}
