"use client";

/**
 * Armado de una transferencia: nueva o borrador (SPEC-STOCK-001, D3, D4, D9, D15, §5.4).
 * "Enviar" guarda el borrador y después lo envía: si no alcanza el stock, queda guardado y se
 * marca cada renglón con lo que hay disponible.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select, SelectItem, Textarea, addToast } from "@heroui/react";
import { ListPlus, Save, Send, Trash2 } from "lucide-react";
import { ConfirmarAccionModal } from "@/components/portal-proveedor/entregas/ConfirmarAccionModal";
import { milesimas, redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";
import { MAX_RENGLONES_TRANSFERENCIA } from "@/lib/validations/transferenciaStock.schema";
import { BuscadorTransferibles } from "./BuscadorTransferibles";
import {
  AVISO_UNA_SUCURSAL,
  conUnidad,
  leerCantidad,
  textoArticulos,
  type ArticuloTransferible,
  type Transferencia,
} from "./tipos";
import {
  ErrorTransferencia,
  RUTA_TRANSFERENCIAS,
  useAccionTransferencia,
  useCrearTransferencia,
  useDestinos,
  useSesionTransferencias,
  useSugerencia,
} from "./useTransferencias";

/** `stockDestino` es `null` después de cambiar el destino: el que había era de otra sucursal. */
type Renglon = Omit<ArticuloTransferible, "stockDestino"> & { stockDestino: number | null; cantidad: string };

const mensaje = (e: unknown, porDefecto: string) => (e instanceof Error ? e.message : porDefecto);

export function TransferenciaForm({ borrador }: { borrador?: Transferencia }) {
  const router = useRouter();
  const { sucursal } = useSesionTransferencias();
  const { data: destinos, isError: errorDestinos, refetch } = useDestinos();
  const crear = useCrearTransferencia();
  const accion = useAccionTransferencia();
  const sugerir = useSugerencia();

  const [borradorId, setBorradorId] = useState<number | null>(borrador?.id ?? null);
  const [destinoElegido, setDestinoElegido] = useState<number | null>(borrador?.destino.id ?? null);
  const [observacion, setObservacion] = useState(borrador?.observacion ?? "");
  const [renglones, setRenglones] = useState<Renglon[]>(
    () => borrador?.renglones.map((r) => ({ ...r, cantidad: textoCantidad(r.enviada) })) ?? [],
  );
  const [revisado, setRevisado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sinStock, setSinStock] = useState<string[]>([]);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  // Un destino que dejó de estar activo no se puede usar: hay que elegir otro
  const destino =
    destinos?.find((d) => d.id === destinoElegido) ??
    (destinoElegido === null && destinos?.length === 1 ? destinos[0] : null);
  const destinoId = destino?.id ?? null;
  const ocupado = crear.isPending || accion.isPending || enviando;

  if (errorDestinos) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <p role="alert" className="text-sm text-red-600">
          No se pudieron cargar las sucursales
        </p>
        <Button size="sm" variant="flat" onPress={() => refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }
  if (destinos?.length === 0) {
    return (
      <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
        {AVISO_UNA_SUCURSAL}
      </p>
    );
  }

  const errorCantidad = (r: Renglon) => ((leerCantidad(r.cantidad) ?? 0) > 0 ? null : "Poné una cantidad mayor a 0");
  const noAlcanza = (r: Renglon) => milesimas(leerCantidad(r.cantidad) ?? 0) > milesimas(Math.max(r.disponibleOrigen, 0));

  const agregar = (a: ArticuloTransferible) => {
    if (renglones.length >= MAX_RENGLONES_TRANSFERENCIA && !renglones.some((r) => r.articuloId === a.articuloId)) {
      setError(`Una transferencia puede tener hasta ${MAX_RENGLONES_TRANSFERENCIA} artículos`);
      return;
    }
    setRenglones((antes) => {
      if (!antes.some((r) => r.articuloId === a.articuloId)) {
        return [...antes, { ...a, cantidad: a.tipoVenta === "PESO" ? "" : "1" }];
      }
      // Ya estaba: suma una unidad (leer dos veces el mismo código); al peso lo carga la persona
      return antes.map((r) =>
        r.articuloId !== a.articuloId
          ? r
          : {
              ...r,
              disponibleOrigen: a.disponibleOrigen,
              stockDestino: a.stockDestino,
              cantidad:
                a.tipoVenta === "PESO" ? r.cantidad : textoCantidad(redondearCantidad((leerCantidad(r.cantidad) ?? 0) + 1)),
            },
      );
    });
  };

  const completar = async () => {
    if (destinoId === null) return;
    setError(null);
    try {
      const s = await sugerir.mutateAsync(destinoId);
      const ya = new Set(renglones.map((r) => r.articuloId));
      const faltan = s.articulos.filter((a) => !ya.has(a.articuloId));
      const nuevos = faltan.slice(0, MAX_RENGLONES_TRANSFERENCIA - renglones.length);
      setRenglones((antes) => {
        const estan = new Set(antes.map((r) => r.articuloId));
        return [
          ...antes,
          ...nuevos.filter((a) => !estan.has(a.articuloId)).map((a) => ({ ...a, cantidad: textoCantidad(a.cantidad) })),
        ];
      });
      setSinStock(s.sinStock.map((a) => a.descripcion));
      if (nuevos.length < faltan.length) {
        setError(
          `Quedaron ${textoArticulos(faltan.length - nuevos.length)} sin agregar: el máximo es ${MAX_RENGLONES_TRANSFERENCIA} por transferencia.`,
        );
      }
      addToast({
        title: nuevos.length > 0 ? `Se agregaron ${textoArticulos(nuevos.length)}` : "No hay nada más para agregar",
        color: nuevos.length > 0 ? "success" : "default",
      });
    } catch (e) {
      setError(mensaje(e, "No se pudo completar con lo que falta"));
    }
  };

  /** Devuelve `true` si se puede guardar; si no, marca lo que falta. */
  const validar = (): boolean => {
    setRevisado(true);
    const problema =
      destinoId === null
        ? "Elegí la sucursal de destino"
        : renglones.length === 0
          ? "Agregá al menos un artículo"
          : renglones.some(errorCantidad)
            ? "Revisá las cantidades marcadas"
            : null;
    setError(problema);
    return problema === null;
  };

  const guardar = async (): Promise<number> => {
    const cuerpo = {
      sucursalDestinoId: destinoId!,
      observacion: observacion.trim() || null,
      renglones: renglones.map((r) => ({ articuloId: r.articuloId, cantidad: leerCantidad(r.cantidad)! })),
    };
    if (borradorId !== null) {
      await accion.mutateAsync({ id: borradorId, accion: "EDITAR", ...cuerpo });
      return borradorId;
    }
    const { id } = await crear.mutateAsync(cuerpo);
    setBorradorId(id);
    return id;
  };

  const guardarBorrador = async () => {
    if (!validar()) return;
    try {
      const id = await guardar();
      addToast({ title: "Borrador guardado", description: "El stock no cambia hasta que lo envíes.", color: "success" });
      if (!borrador) router.replace(`${RUTA_TRANSFERENCIAS}/${id}`);
    } catch (e) {
      setError(mensaje(e, "No se pudo guardar el borrador"));
    }
  };

  const enviar = async () => {
    setEnviando(true);
    setError(null);
    try {
      const id = await guardar();
      const { numero } = await accion.mutateAsync({ id, accion: "ENVIAR" });
      addToast({ title: `Transferencia N.º ${numero} enviada`, description: `Va en camino a ${destino?.nombre}.`, color: "success" });
      if (!borrador) router.replace(`${RUTA_TRANSFERENCIAS}/${id}`);
    } catch (e) {
      if (e instanceof ErrorTransferencia && e.faltantes.length > 0) {
        const hay = new Map(e.faltantes.map((f) => [f.articuloId, f.disponible]));
        setRenglones((antes) =>
          antes.map((r) => ({ ...r, disponibleOrigen: hay.get(r.articuloId) ?? r.disponibleOrigen })),
        );
        setError("No alcanza el stock: revisá los artículos marcados. El borrador quedó guardado.");
      } else setError(mensaje(e, "No se pudo enviar la transferencia"));
    } finally {
      setEnviando(false);
      setConfirmando(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Origen</p>
          <p className="mt-1 text-sm font-bold text-slate-800">{sucursal}</p>
        </div>
        <Select
          label="Destino"
          labelPlacement="outside"
          placeholder="Elegí la sucursal"
          variant="bordered"
          isLoading={!destinos}
          selectedKeys={destinoId !== null ? [String(destinoId)] : []}
          isInvalid={revisado && destinoId === null}
          disallowEmptySelection
          onSelectionChange={(keys) => {
            const id = Number([...keys][0]) || null;
            if (id === null || id === destinoId) return;
            setDestinoElegido(id);
            setSinStock([]);
            setRenglones((antes) => antes.map((r) => ({ ...r, stockDestino: null })));
          }}
        >
          {(destinos ?? []).map((d) => (
            <SelectItem key={String(d.id)}>{d.nombre}</SelectItem>
          ))}
        </Select>
        <Textarea
          className="sm:col-span-2"
          label="Observación"
          labelPlacement="outside"
          placeholder="Opcional"
          variant="bordered"
          minRows={1}
          maxLength={500}
          value={observacion}
          onValueChange={setObservacion}
        />
      </section>

      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex-1">
            <BuscadorTransferibles destinoId={destinoId} onElegir={agregar} />
          </div>
          <Button
            variant="flat"
            startContent={<ListPlus size={16} aria-hidden />}
            isDisabled={destinoId === null || ocupado}
            isLoading={sugerir.isPending}
            onPress={completar}
          >
            Completar con lo que le falta al destino
          </Button>
        </div>
        {sinStock.length > 0 && (
          <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Al destino también le falta esto, pero {sucursal} no tiene: {sinStock.join(", ")}.
          </p>
        )}

        {renglones.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">Todavía no agregaste artículos.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  <th className="py-2 pr-3">Artículo</th>
                  <th className="px-3 py-2 text-right">Disponible</th>
                  <th className="px-3 py-2 text-right">Stock destino</th>
                  <th className="px-3 py-2">Cantidad</th>
                  <th className="py-2 pl-3">
                    <span className="sr-only">Quitar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {renglones.map((r) => {
                  const invalida = revisado ? errorCantidad(r) : null;
                  const falta = noAlcanza(r);
                  return (
                    <tr
                      key={r.articuloId}
                      data-testid={`renglon-${r.articuloId}`}
                      className={`border-b border-slate-50 align-top ${falta ? "bg-red-50" : ""}`}
                    >
                      <td className="py-2 pr-3">
                        <span className="font-semibold text-slate-800">{r.descripcion}</span>
                        <span className="block text-[11px] text-slate-400">Cód. {r.codigo}</span>
                      </td>
                      <td className="px-3 py-2 text-right text-slate-600">{conUnidad(r.disponibleOrigen, r.tipoVenta)}</td>
                      <td className="px-3 py-2 text-right text-slate-600">
                        {r.stockDestino === null ? "—" : conUnidad(r.stockDestino, r.tipoVenta)}
                      </td>
                      <td className="w-52 px-3 py-2">
                        <Input
                          size="sm"
                          // Texto y no "number": un campo numérico muestra vacío un valor con coma
                          type="text"
                          inputMode="decimal"
                          aria-label={`Cantidad de ${r.descripcion}`}
                          value={r.cantidad}
                          onValueChange={(cantidad) =>
                            setRenglones((antes) =>
                              antes.map((x) => (x.articuloId === r.articuloId ? { ...x, cantidad } : x)),
                            )
                          }
                          isDisabled={ocupado}
                          isInvalid={falta || invalida !== null}
                          errorMessage={
                            invalida ??
                            (falta ? `Hay ${conUnidad(Math.max(r.disponibleOrigen, 0), r.tipoVenta)} disponibles` : undefined)
                          }
                          endContent={r.tipoVenta === "PESO" ? <span className="text-xs text-slate-400">kg</span> : null}
                          classNames={{ inputWrapper: "bg-white border border-slate-200 shadow-none" }}
                        />
                      </td>
                      <td className="py-2 pl-3 text-right">
                        <Button
                          isIconOnly
                          size="sm"
                          variant="light"
                          color="danger"
                          isDisabled={ocupado}
                          aria-label={`Quitar ${r.descripcion}`}
                          onPress={() => setRenglones((antes) => antes.filter((x) => x.articuloId !== r.articuloId))}
                        >
                          <Trash2 size={14} aria-hidden />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {error && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="flat"
          startContent={<Save size={16} aria-hidden />}
          isDisabled={ocupado}
          onPress={guardarBorrador}
        >
          Guardar borrador
        </Button>
        <Button
          className="bg-[#FF6100] font-bold text-white"
          startContent={<Send size={16} aria-hidden />}
          isDisabled={ocupado}
          onPress={() => validar() && setConfirmando(true)}
        >
          Enviar
        </Button>
      </div>

      <ConfirmarAccionModal
        isOpen={confirmando}
        titulo="Enviar la transferencia"
        descripcion={`Se van a descontar ${textoArticulos(renglones.length)} de ${sucursal}. ${destino?.nombre ?? "El destino"} los suma cuando los reciba.`}
        textoConfirmar="Enviar"
        isLoading={ocupado}
        onConfirmar={enviar}
        onClose={() => setConfirmando(false)}
      />
    </div>
  );
}
