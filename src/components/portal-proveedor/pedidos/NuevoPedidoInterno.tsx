"use client";

/**
 * Pedido interno del proveedor (SPEC-PROV-005, D10, D17, §5.4): se elige un cliente suyo
 * y los artículos, con la condición de pago y la forma de entrega. "Revisar pedido" lo
 * valida en el servidor sin guardar (`?validar=true`) y muestra los errores, los avisos de
 * D7 ("Debe $85.000 vencidos…", "a reponer") y el total contra el monto mínimo; con los
 * avisos el proveedor decide si lo guarda igual (Q3). Los precios y totales siempre los
 * calcula el servidor (R2): acá solo se mandan artículos y cantidades.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select, SelectItem, Textarea, addToast } from "@heroui/react";
import { AlertTriangle, CheckCircle2, Trash2 } from "lucide-react";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { usePerfilProveedor } from "@/components/portal-proveedor/usePerfilProveedor";
import { BuscadorArticulo, type ArticuloElegido } from "./BuscadorArticulo";
import { BuscadorCliente, type ClienteElegido } from "./BuscadorCliente";
import {
  TEXTO_CONDICION_PAGO,
  TEXTO_FORMA_ENTREGA,
  formatearCantidad,
  type CondicionPago,
  type CuerpoPedidoInterno,
  type FormaEntrega,
  type ValidacionInterna,
} from "./tipos";
import { useCrearPedidoInterno, useValidarPedidoInterno } from "./usePedidosProveedor";

interface RenglonEditable extends ArticuloElegido {
  cantidad: number;
}

const labelCls = "text-slate-500 font-bold uppercase text-[10px] tracking-widest ml-0.5";

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className={labelCls}>{titulo}</h2>
      {children}
    </section>
  );
}

/** Resultado de revisar el pedido: errores, avisos, renglones con precio y total contra el mínimo. */
function Revision({ validacion }: { validacion: ValidacionInterna }) {
  const currency = useCurrency();
  const { errores, avisos, renglones } = validacion;
  return (
    <section
      aria-label="Revisión del pedido"
      className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5"
    >
      <h2 className={labelCls}>Revisión del pedido</h2>

      {errores.length > 0 && (
        <ul role="alert" className="flex flex-col gap-1.5 rounded-xl border border-red-200 bg-red-50 p-3">
          {errores.map((e, i) => (
            <li key={`${e.codigo}-${e.articuloId ?? i}`} className="text-sm font-medium text-red-700">
              {e.texto}
            </li>
          ))}
        </ul>
      )}

      {avisos.length > 0 && (
        <div role="status" className="flex flex-col gap-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="flex items-center gap-2 text-sm font-bold text-amber-900">
            <AlertTriangle size={16} aria-hidden /> Antes de guardar, fijate esto
          </p>
          <ul className="flex flex-col gap-1">
            {avisos.map((a, i) => (
              <li key={`${a.codigo}-${a.articuloId ?? i}`} className="text-sm text-amber-900">
                {a.texto}
              </li>
            ))}
          </ul>
        </div>
      )}

      {errores.length === 0 && avisos.length === 0 && (
        <p className="flex items-center gap-2 text-sm font-medium text-emerald-700">
          <CheckCircle2 size={16} aria-hidden /> Todo en orden: se puede guardar.
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
              <th className="py-2 pr-3">Artículo</th>
              <th className="px-3 py-2 text-right">Cantidad</th>
              <th className="px-3 py-2 text-right">Precio</th>
              <th className="py-2 pl-3 text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {renglones.map((r) => (
              <tr key={r.articuloId} className="border-b border-slate-50 align-top">
                <td className="py-2 pr-3">
                  <span className="font-semibold text-slate-800">{r.descripcion}</span>
                  {r.error && <span className="block text-[11px] font-medium text-red-600">{r.error}</span>}
                  {!r.error && r.aReponer > 0 && (
                    <span className="block text-[11px] font-medium text-amber-600">
                      A reponer: {formatearCantidad(r.aReponer)}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right text-slate-700">{formatearCantidad(r.cantidad)}</td>
                <td className="px-3 py-2 text-right text-slate-700">
                  {r.precioUnitario === null ? "—" : formatCurrency(r.precioUnitario, currency)}
                </td>
                <td className="py-2 pl-3 text-right font-medium text-slate-800">
                  {formatCurrency(r.subtotal, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col items-end gap-1">
        <p className="text-base font-extrabold text-slate-900">
          Total (con IVA): {formatCurrency(validacion.total, currency)}
        </p>
        {validacion.montoMinimo > 0 && (
          <p className={`text-sm ${validacion.faltante > 0 ? "font-semibold text-red-600" : "text-slate-500"}`}>
            {validacion.faltante > 0
              ? `Te faltan ${formatCurrency(validacion.faltante, currency)} para el mínimo de ${formatCurrency(validacion.montoMinimo, currency)}`
              : `Supera el mínimo de ${formatCurrency(validacion.montoMinimo, currency)}`}
          </p>
        )}
        {validacion.tiendaVinculada && (
          <p className="text-xs text-slate-400">
            {validacion.cliente.nombre} usa PuntoX: lo va a ver en &ldquo;Mis pedidos&rdquo;.
          </p>
        )}
      </div>
    </section>
  );
}

export function NuevoPedidoInterno() {
  const router = useRouter();
  const perfil = usePerfilProveedor().query;
  const validar = useValidarPedidoInterno();
  const crear = useCrearPedidoInterno();

  const [cliente, setCliente] = useState<ClienteElegido | null>(null);
  const [renglones, setRenglones] = useState<RenglonEditable[]>([]);
  const [condicionElegida, setCondicionElegida] = useState<CondicionPago | null>(null);
  const [formaEntrega, setFormaEntrega] = useState<FormaEntrega>("REPARTO");
  const [notas, setNotas] = useState("");
  const [validacion, setValidacion] = useState<ValidacionInterna | null>(null);
  const [mensajeError, setMensajeError] = useState<string | null>(null);

  const datosPerfil = perfil.data?.perfil;
  // Si no se puede leer el perfil (es solo del administrador) se ofrecen todas: el servidor valida (D6)
  const perfilDesconocido = perfil.isError;
  const permiteRetiro = perfilDesconocido || datosPerfil?.permiteRetiro === true;

  // Condiciones que se pueden elegir: cuenta corriente si el cliente la tiene, el resto según el perfil (D6)
  const condiciones: CondicionPago[] = [];
  if (cliente?.activarCtaCte) condiciones.push("CTA_CTE");
  if (perfilDesconocido || datosPerfil?.aceptaContraEntrega) condiciones.push("CONTRA_ENTREGA");
  if (perfilDesconocido || datosPerfil?.aceptaAnticipado) condiciones.push("ANTICIPADO");
  const condicion =
    condicionElegida && condiciones.includes(condicionElegida) ? condicionElegida : (condiciones[0] ?? null);
  const forma: FormaEntrega = permiteRetiro ? formaEntrega : "REPARTO";

  // Cualquier cambio en el pedido invalida la revisión hecha
  const cambio = <T,>(fijar: (v: T) => void) => (valor: T) => {
    setValidacion(null);
    setMensajeError(null);
    fijar(valor);
  };

  const cuerpo = (): CuerpoPedidoInterno | null => {
    if (!cliente || !condicion || renglones.length === 0) return null;
    return {
      clienteId: cliente.id,
      renglones: renglones.map((r) => ({ articuloId: r.id, cantidad: r.cantidad })),
      condicionPago: condicion,
      ...(permiteRetiro ? { formaEntrega: forma } : {}),
      ...(notas.trim() ? { notas: notas.trim() } : {}),
    };
  };

  const cantidadesValidas = renglones.every((r) => Number.isInteger(r.cantidad) && r.cantidad >= 1);
  const listoParaRevisar = cuerpo() !== null && cantidadesValidas;

  const revisar = async () => {
    const datos = cuerpo();
    if (!datos) return;
    setMensajeError(null);
    try {
      setValidacion(await validar.mutateAsync(datos));
    } catch (e) {
      setValidacion(null);
      setMensajeError(e instanceof Error ? e.message : "No se pudo revisar el pedido");
    }
  };

  const guardar = async () => {
    const datos = cuerpo();
    if (!datos) return;
    setMensajeError(null);
    try {
      const { pedido } = await crear.mutateAsync(datos);
      addToast({
        title: "Pedido guardado",
        description: `${pedido.numeroTexto} quedó pendiente${pedido.hayAReponer ? ", con artículos a reponer" : ""}.`,
        color: pedido.hayAReponer ? "warning" : "success",
      });
      router.push(`/portal-proveedor/pedidos/${pedido.id}`);
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudo guardar el pedido");
    }
  };

  const agregar = (a: ArticuloElegido) =>
    cambio<RenglonEditable[]>(setRenglones)([...renglones, { ...a, cantidad: 1 }]);

  const conAvisos = (validacion?.avisos.length ?? 0) > 0;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 pb-8 sm:px-6">
      <Seccion titulo="Cliente">
        <BuscadorCliente
          value={cliente}
          onChange={cambio<ClienteElegido | null>(setCliente)}
          etiqueta="Buscar cliente"
        />
        {cliente?.vinculado && (
          <p className="text-xs text-slate-400">Usa PuntoX: lo va a ver en &ldquo;Mis pedidos&rdquo;.</p>
        )}
      </Seccion>

      <Seccion titulo="Artículos">
        <BuscadorArticulo onElegir={agregar} excluirIds={renglones.map((r) => r.id)} />
        {renglones.length === 0 ? (
          <p className="text-sm text-slate-500">Todavía no agregaste artículos.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {renglones.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/50 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">{r.descripcion}</p>
                  {r.codigoBarra && <p className="text-[11px] text-slate-400">{r.codigoBarra}</p>}
                </div>
                <Input
                  type="number"
                  min={1}
                  step={1}
                  size="sm"
                  variant="bordered"
                  className="w-28"
                  aria-label={`Cantidad de ${r.descripcion}`}
                  value={String(r.cantidad)}
                  isInvalid={!Number.isInteger(r.cantidad) || r.cantidad < 1}
                  onValueChange={(v) =>
                    cambio<RenglonEditable[]>(setRenglones)(
                      renglones.map((x) => (x.id === r.id ? { ...x, cantidad: Number(v) } : x)),
                    )
                  }
                />
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  color="danger"
                  aria-label={`Quitar ${r.descripcion}`}
                  onPress={() => cambio<RenglonEditable[]>(setRenglones)(renglones.filter((x) => x.id !== r.id))}
                >
                  <Trash2 size={16} aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Seccion>

      <Seccion titulo="Pago y entrega">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Condición de pago"
            labelPlacement="outside"
            placeholder={cliente ? "Elegí una condición" : "Elegí primero el cliente"}
            variant="bordered"
            isDisabled={!cliente || condiciones.length === 0}
            selectedKeys={condicion ? [condicion] : []}
            disallowEmptySelection
            onSelectionChange={(keys) => {
              const clave = [...keys][0];
              if (clave) cambio<CondicionPago | null>(setCondicionElegida)(String(clave) as CondicionPago);
            }}
            classNames={{ label: labelCls }}
          >
            {condiciones.map((c) => (
              <SelectItem key={c}>{TEXTO_CONDICION_PAGO[c]}</SelectItem>
            ))}
          </Select>
          {permiteRetiro && (
            <Select
              label="Forma de entrega"
              labelPlacement="outside"
              variant="bordered"
              selectedKeys={[forma]}
              disallowEmptySelection
              onSelectionChange={(keys) => {
                const clave = [...keys][0];
                if (clave) cambio<FormaEntrega>(setFormaEntrega)(String(clave) as FormaEntrega);
              }}
              classNames={{ label: labelCls }}
            >
              {(["REPARTO", "RETIRO"] as const).map((f) => (
                <SelectItem key={f}>{TEXTO_FORMA_ENTREGA[f]}</SelectItem>
              ))}
            </Select>
          )}
        </div>
        <Textarea
          label="Notas"
          labelPlacement="outside"
          placeholder="Algo que tengas que recordar de este pedido (opcional)"
          variant="bordered"
          minRows={2}
          maxLength={500}
          value={notas}
          onValueChange={cambio<string>(setNotas)}
          classNames={{ label: labelCls }}
        />
      </Seccion>

      {validacion && <Revision validacion={validacion} />}

      {mensajeError && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {mensajeError}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="flat" onPress={() => router.push("/portal-proveedor/pedidos")}>
          Cancelar
        </Button>
        <Button
          variant={validacion ? "flat" : "solid"}
          className={validacion ? undefined : "bg-linear-to-r from-[#0066ff] to-[#0050cb] font-bold text-white"}
          isDisabled={!listoParaRevisar}
          isLoading={validar.isPending}
          onPress={revisar}
        >
          {validacion ? "Revisar de nuevo" : "Revisar pedido"}
        </Button>
        {validacion && (
          <Button
            className="bg-linear-to-r from-[#0066ff] to-[#0050cb] font-bold text-white"
            isDisabled={!validacion.puedeGuardar}
            isLoading={crear.isPending}
            onPress={guardar}
          >
            {conAvisos ? "Guardar igual" : "Guardar pedido"}
          </Button>
        )}
      </div>
    </div>
  );
}
