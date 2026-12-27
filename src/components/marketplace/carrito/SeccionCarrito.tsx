"use client";

/**
 * Carrito de un proveedor (SPEC-PROV-005, §5.4, D3, D5, D13, D17, D22, D23): los renglones
 * con el precio y los errores que devuelve el servidor en cada cambio, la barra hacia el
 * monto mínimo, lo que debe la tienda "Según {proveedor}", la condición de pago, la
 * sucursal de entrega, la forma de entrega (solo si el proveedor ofrece retiro), las notas y
 * "Enviar pedido", deshabilitado con el motivo. No hay percepción: se calcula en la factura.
 * SPEC-PROV-013 (D7): muestra lo que ahorra y manda el total que se ve. Si subió, el servidor no
 * crea el pedido: se avisa, se vuelve a validar y la tienda decide si lo envía de nuevo.
 */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Radio, RadioGroup, Select, SelectItem, Skeleton, Textarea, addToast } from "@heroui/react";
import { AlertTriangle, Send, Store, Trash2, Truck } from "lucide-react";
import {
  useEnviarPedido,
  usePuedeEscribirMarketplace,
  useValidarCarrito,
  type CondicionPagoDto,
  type FormaEntregaDto,
} from "@/hooks/useMarketplace";
import { useCarritoB2B } from "@/store/useCarritoB2BStore";
import { formatearPesos } from "@/lib/pedidos/numero";
import { SelectorSucursalEntrega } from "../SelectorSucursalEntrega";
import { textoCondicionPago } from "../pedidos/presentacion";
import { BarraMinimo } from "./BarraMinimo";
import { DeudaConProveedor } from "./DeudaConProveedor";
import { FilaCarrito } from "./FilaCarrito";

/** Largo máximo de las notas (igual que el servidor). */
export const NOTAS_MAX = 500;

export function SeccionCarrito({ proveedorId }: { proveedorId: number }) {
  const router = useRouter();
  const { de, fijarCantidad, quitar, vaciarProveedor } = useCarritoB2B();
  const puedeEscribir = usePuedeEscribirMarketplace();
  const enviar = useEnviarPedido();

  const renglones = de(proveedorId);
  const [condicionElegida, setCondicionElegida] = useState<CondicionPagoDto | null>(null);
  const [sucursalElegida, setSucursalElegida] = useState<number | null>(null);
  const [formaEntrega, setFormaEntrega] = useState<FormaEntregaDto>("REPARTO");
  // La sucursal y la forma de entrega elegidas cambian la fecha: se mandan al validar (SPEC-PROV-007)
  const { data, error, isLoading, validando, refetch } = useValidarCarrito(proveedorId, renglones, {
    sucursalEntregaId: sucursalElegida,
    formaEntrega,
  });
  const [notas, setNotas] = useState("");
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);

  const validadoPorArticulo = useMemo(
    () => new Map((data?.renglones ?? []).map((r) => [r.articuloId, r])),
    [data],
  );

  const nombre = data?.proveedor.nombre ?? "Proveedor";

  // Lo elegido solo vale si el servidor lo ofrece; si no, la primera opción
  const condiciones = data?.condicionesPago ?? [];
  const condicion =
    condicionElegida && condiciones.includes(condicionElegida)
      ? condicionElegida
      : (condiciones[0] ?? null);
  const sucursalId = sucursalElegida ?? data?.sucursalEntregaId ?? null;
  const entrega: FormaEntregaDto = data?.ofreceRetiro ? formaEntrega : "REPARTO";

  // Por qué no se puede enviar (mostrado bajo el botón)
  const motivoBloqueo: string | null = (() => {
    if (error) return error.message;
    if (!puedeEscribir) return "No tenés permiso para enviar pedidos";
    if (!data) return "Validando el carrito...";
    if (validando) return "Validando el carrito...";
    if (!data.puedeEnviar) return data.motivoNoEnviar ?? "El pedido no se puede enviar todavía";
    if (!condicion) return "El proveedor no tiene una condición de pago disponible para vos";
    if (!sucursalId) return "Elegí la sucursal de entrega";
    return null;
  })();

  const enviarPedido = () => {
    if (motivoBloqueo || !data || !condicion || !sucursalId) return;
    setErrorEnvio(null);
    enviar.mutate(
      {
        proveedorId,
        renglones: renglones.map((r) => ({ articuloId: r.articuloId, cantidad: r.cantidad })),
        condicionPago: condicion,
        sucursalEntregaId: sucursalId,
        notas: notas.trim() || undefined,
        formaEntrega: entrega,
        // Sin una validación pendiente (`motivoBloqueo`), es el de estos renglones
        totalVisto: data.total,
      },
      {
        onSuccess: ({ pedido }) => {
          vaciarProveedor(proveedorId);
          addToast({
            title: `Pedido ${pedido.numeroTexto} enviado`,
            description: pedido.enRevision
              ? `${nombre} lo tiene que revisar antes de aceptarlo.`
              : `${nombre} ya lo recibió.`,
            color: "success",
          });
          router.push(`/compras/marketplace/pedidos/${pedido.id}`);
        },
        onError: (e) => {
          // Cambió algo entre la validación y el envío (precio, stock, mínimo): se vuelve a mirar
          setErrorEnvio(e.message);
          void refetch();
        },
      },
    );
  };

  return (
    <section
      aria-label={`Carrito de ${nombre}`}
      data-testid={`carrito-${proveedorId}`}
      className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 break-words text-base font-extrabold text-slate-800">{nombre}</h2>
        <Button
          size="sm"
          variant="light"
          color="danger"
          startContent={<Trash2 size={14} aria-hidden />}
          aria-label={`Vaciar el carrito de ${nombre}`}
          onPress={() => vaciarProveedor(proveedorId)}
        >
          Vaciar
        </Button>
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>{error.message}</span>
        </div>
      )}

      <ul aria-label={`Artículos de ${nombre}`} className="flex flex-col">
        {renglones.map((r) => (
          <FilaCarrito
            key={r.articuloId}
            articuloId={r.articuloId}
            cantidad={r.cantidad}
            validado={validadoPorArticulo.get(r.articuloId)}
            onCantidad={(cantidad) => {
              // El aviso del envío anterior nombra un total que ya no es el de este carrito
              setErrorEnvio(null);
              fijarCantidad(proveedorId, r.articuloId, cantidad);
            }}
            onQuitar={() => {
              setErrorEnvio(null);
              quitar(proveedorId, r.articuloId);
            }}
          />
        ))}
      </ul>

      {isLoading && <Skeleton className="h-24 rounded-xl" />}

      {data && (
        <>
          <div className="flex flex-col gap-3 rounded-xl bg-slate-50 p-3">
            <BarraMinimo total={data.total} montoMinimo={data.montoMinimo} faltante={data.faltante} />
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-bold text-slate-600">Total con IVA</span>
              <span data-testid="total-carrito" className="text-xl font-extrabold text-[#0066FF]">
                {formatearPesos(data.total)}
              </span>
            </div>
            {(data.ahorroTotal ?? 0) > 0 && (
              <p data-testid="ahorro-carrito" className="text-right text-sm font-bold text-emerald-700">
                Ahorrás {formatearPesos(data.ahorroTotal ?? 0)}
              </p>
            )}
            {data.entrega?.texto && (
              <p
                data-testid="entrega-carrito"
                className="flex items-start gap-1.5 text-sm font-medium text-slate-600"
              >
                {data.entrega.tipo === "RETIRO" ? (
                  <Store size={14} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
                ) : (
                  <Truck size={14} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
                )}
                <span>{data.entrega.texto}</span>
              </p>
            )}
            <p className="text-xs text-slate-500">
              Las percepciones, si corresponden, se calculan en la factura.
            </p>
          </div>

          <DeudaConProveedor deuda={data.deuda} />

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Condición de pago"
              variant="bordered"
              isDisabled={condiciones.length === 0}
              selectedKeys={condicion ? [condicion] : []}
              onSelectionChange={(claves) => {
                const clave = [...claves][0];
                if (clave !== undefined) setCondicionElegida(String(clave) as CondicionPagoDto);
              }}
              disallowEmptySelection
            >
              {condiciones.map((c) => (
                <SelectItem key={c}>{textoCondicionPago(c)}</SelectItem>
              ))}
            </Select>
            <SelectorSucursalEntrega value={sucursalId} onChange={setSucursalElegida} />
          </div>

          {data.ofreceRetiro && (
            <RadioGroup
              label="¿Cómo lo recibís?"
              value={entrega}
              onValueChange={(v) => setFormaEntrega(v as FormaEntregaDto)}
            >
              <Radio value="REPARTO">Que me lo traigan</Radio>
              <Radio
                value="RETIRO"
                description={data.deposito?.direccion ?? undefined}
              >
                {data.deposito ? `Lo retiro en ${data.deposito.nombre}` : "Lo retiro en el local"}
              </Radio>
            </RadioGroup>
          )}

          <Textarea
            label="Notas para el proveedor (opcional)"
            variant="bordered"
            minRows={2}
            maxLength={NOTAS_MAX}
            value={notas}
            onValueChange={setNotas}
          />
        </>
      )}

      {errorEnvio && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>{errorEnvio}</span>
        </div>
      )}

      <div className="flex flex-col items-stretch gap-2 sm:items-end">
        <Button
          color="secondary"
          className="bg-[#FF6100] font-bold text-white"
          startContent={<Send size={16} aria-hidden />}
          isDisabled={motivoBloqueo !== null}
          isLoading={enviar.isPending}
          onPress={enviarPedido}
        >
          Enviar pedido
        </Button>
        {motivoBloqueo && (
          <p data-testid="motivo-no-enviar" className="text-xs font-medium text-amber-700 sm:text-right">
            {motivoBloqueo}
          </p>
        )}
      </div>
    </section>
  );
}
