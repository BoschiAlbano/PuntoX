"use client";

/**
 * El pago de la compra (SPEC-PROV-009, D8): viene sugerido con lo que el proveedor ya cobró y el resto
 * a cuenta corriente; la tienda lo puede corregir, pero tiene que sumar el total de la factura.
 */
import { Button, Input } from "@heroui/react";
import { Plus, Trash2 } from "lucide-react";
import { useMediosPago } from "@/hooks/useMediosPago";
import { formatearPesos } from "@/lib/pedidos/numero";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { MEDIOS_DE_PAGO, numeroATexto, textoMedioDePago, type ValidacionPago } from "./presentacion";
import type { FormaPagoEditable } from "./tipos";

interface Props {
  formas: FormaPagoEditable[];
  /** Total de la factura: lo que tiene que sumar el pago. */
  total: number;
  validacion: ValidacionPago;
  editable: boolean;
  onChange: (formas: FormaPagoEditable[]) => void;
}

export function PagoRecepcion({ formas, total, validacion, editable, onChange }: Props) {
  const { habilitados } = useMediosPago();
  const ofrecidos = MEDIOS_DE_PAGO.filter((m) => habilitados.includes(m));

  const cambiar = (indice: number, cambios: Partial<FormaPagoEditable>) =>
    onChange(formas.map((f, i) => (i === indice ? { ...f, ...cambios } : f)));

  const agregar = () => {
    const falta = validacion.diferencia > 0 ? validacion.diferencia : 0;
    const medio =
      ofrecidos.find((m) => !formas.some((f) => f.tipoPago === m)) ?? ofrecidos[0] ?? TIPO_PAGO.EFECTIVO;
    onChange([...formas, { tipoPago: medio, monto: falta > 0 ? numeroATexto(falta) : "" }]);
  };

  return (
    <section
      data-testid="pago-recepcion"
      aria-label="Pago de la compra"
      className="rounded-2xl border border-slate-200 bg-white p-4"
    >
      <h2 className="text-base font-extrabold text-slate-800">Cómo se paga</h2>
      <p className="text-sm text-slate-500">
        Total de la factura: <strong className="text-slate-800">{formatearPesos(total)}</strong>. Lo que se paga en
        efectivo sale de tu caja.
      </p>

      <ul className="mt-3 space-y-2">
        {formas.map((f, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <select
              aria-label={`Medio de pago ${i + 1}`}
              value={f.tipoPago}
              onChange={(e) => cambiar(i, { tipoPago: Number(e.target.value) })}
              disabled={!editable}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800"
            >
              {[...new Set<number>([...ofrecidos, f.tipoPago])].map((m) => (
                <option key={m} value={m}>
                  {textoMedioDePago(m)}
                </option>
              ))}
            </select>
            <Input
              size="sm"
              // Texto y no "number": un campo numérico muestra vacío un valor con coma
              type="text"
              inputMode="decimal"
              aria-label={`Monto del medio de pago ${i + 1}`}
              value={f.monto}
              onValueChange={(monto) => cambiar(i, { monto })}
              isDisabled={!editable}
              startContent={<span className="text-xs text-slate-400">$</span>}
              classNames={{
                base: "w-[150px]",
                inputWrapper: "bg-white border border-slate-200 shadow-none",
              }}
            />
            {formas.length > 1 && editable && (
              <Button
                isIconOnly
                size="sm"
                variant="light"
                aria-label={`Sacar el medio de pago ${i + 1}`}
                onPress={() => onChange(formas.filter((_, j) => j !== i))}
              >
                <Trash2 size={15} aria-hidden />
              </Button>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {editable && (
          <Button size="sm" variant="flat" startContent={<Plus size={14} aria-hidden />} onPress={agregar}>
            Agregar un medio
          </Button>
        )}
        <p
          data-testid="suma-pago"
          role={validacion.ok ? undefined : "alert"}
          className={`text-sm font-bold ${validacion.ok ? "text-emerald-700" : "text-rose-600"}`}
        >
          {validacion.error
            ? validacion.error
            : validacion.ok
              ? `Suma ${formatearPesos(validacion.suma)}: está completo`
              : validacion.diferencia > 0
                ? `Faltan ${formatearPesos(validacion.diferencia)} para llegar al total`
                : `Sobran ${formatearPesos(-validacion.diferencia)} sobre el total`}
        </p>
      </div>
    </section>
  );
}
