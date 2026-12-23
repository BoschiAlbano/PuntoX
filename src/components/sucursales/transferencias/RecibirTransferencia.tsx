"use client";

/**
 * Recibir una transferencia (SPEC-STOCK-001, D6, D7, §5.4): lo recibido viene precargado con lo
 * enviado y los renglones con diferencia se resaltan antes de confirmar.
 */
import { useState } from "react";
import { Button, Input, Textarea, addToast } from "@heroui/react";
import { PackageCheck } from "lucide-react";
import { ConfirmarAccionModal } from "@/components/portal-proveedor/entregas/ConfirmarAccionModal";
import { milesimas, redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";
import { conUnidad, errorRecibida, leerCantidad, textoArticulos, type Transferencia } from "./tipos";
import { useAccionTransferencia } from "./useTransferencias";

export function RecibirTransferencia({
  transferencia: t,
  onCancelar,
}: {
  transferencia: Transferencia;
  onCancelar: () => void;
}) {
  const accion = useAccionTransferencia();
  const [recibidas, setRecibidas] = useState<Record<number, string>>(() =>
    Object.fromEntries(t.renglones.map((r) => [r.articuloId, textoCantidad(r.enviada)])),
  );
  const [observacion, setObservacion] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filas = t.renglones.map((r) => {
    const texto = recibidas[r.articuloId] ?? "";
    const problema = errorRecibida(texto, r.enviada);
    const falta = problema ? 0 : redondearCantidad(r.enviada - leerCantidad(texto)!);
    return { ...r, texto, problema, falta };
  });
  const conDiferencia = filas.filter((f) => milesimas(f.falta) > 0).length;

  const recibir = async () => {
    setError(null);
    try {
      await accion.mutateAsync({
        id: t.id,
        accion: "RECIBIR",
        observacion: observacion.trim() || null,
        renglones: filas.map((f) => ({ articuloId: f.articuloId, cantidadRecibida: leerCantidad(f.texto)! })),
      });
      addToast({ title: `Transferencia N.º ${t.numero} recibida`, description: `El stock ya está en ${t.destino.nombre}.`, color: "success" });
      onCancelar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo recibir la transferencia");
    }
  };

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-[#0066FF]/30 bg-white p-5">
      <div>
        <h2 className="text-lg font-extrabold text-slate-900">Recibir la mercadería</h2>
        <p className="text-sm text-slate-500">Si de algo llegó menos, corregí la cantidad. Se recibe una sola vez.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
              <th className="py-2 pr-3">Artículo</th>
              <th className="px-3 py-2 text-right">Enviada</th>
              <th className="px-3 py-2">Recibida</th>
              <th className="py-2 pl-3 text-right">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr
                key={f.articuloId}
                data-testid={`recibir-${f.articuloId}`}
                data-diferencia={f.falta > 0 || undefined}
                className={`border-b border-slate-50 align-top ${f.falta > 0 ? "bg-amber-50" : ""}`}
              >
                <td className="py-2 pr-3">
                  <span className="font-semibold text-slate-800">{f.descripcion}</span>
                  <span className="block text-[11px] text-slate-400">Cód. {f.codigo}</span>
                </td>
                <td className="px-3 py-2 text-right text-slate-600">{conUnidad(f.enviada, f.tipoVenta)}</td>
                <td className="w-48 px-3 py-2">
                  <Input
                    size="sm"
                    // Texto y no "number": un campo numérico muestra vacío un valor con coma
                    type="text"
                    inputMode="decimal"
                    aria-label={`Recibida de ${f.descripcion}`}
                    value={f.texto}
                    onValueChange={(v) => setRecibidas((antes) => ({ ...antes, [f.articuloId]: v }))}
                    isInvalid={f.problema !== null}
                    errorMessage={f.problema ?? undefined}
                    endContent={f.tipoVenta === "PESO" ? <span className="text-xs text-slate-400">kg</span> : null}
                    classNames={{ inputWrapper: "bg-white border border-slate-200 shadow-none" }}
                  />
                </td>
                <td className="py-2 pl-3 text-right font-semibold text-amber-800">
                  {f.falta > 0 ? `Falta ${conUnidad(f.falta, f.tipoVenta)}` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Textarea
        label="Observación"
        labelPlacement="outside"
        placeholder="Opcional: qué pasó con lo que faltó"
        variant="bordered"
        minRows={1}
        maxLength={500}
        value={observacion}
        onValueChange={setObservacion}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="flat" onPress={onCancelar}>
          Cancelar
        </Button>
        <Button
          color="primary"
          className="font-bold"
          startContent={<PackageCheck size={16} aria-hidden />}
          isDisabled={filas.some((f) => f.problema !== null)}
          onPress={() => setConfirmando(true)}
        >
          Confirmar recepción
        </Button>
      </div>
      <ConfirmarAccionModal
        isOpen={confirmando}
        titulo="Confirmar la recepción"
        descripcion={
          conDiferencia > 0
            ? `${textoArticulos(conDiferencia)} con diferencias: lo que falta no vuelve al stock de ${t.origen.nombre}. Lo recibido se suma en ${t.destino.nombre}.`
            : `Todo llegó completo: ${textoArticulos(filas.length)} se suman en ${t.destino.nombre}.`
        }
        textoConfirmar="Recibir"
        isLoading={accion.isPending}
        error={error}
        onConfirmar={recibir}
        onClose={() => {
          setConfirmando(false);
          setError(null);
        }}
      />
    </section>
  );
}
