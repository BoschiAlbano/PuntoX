"use client";

/**
 * Marcar una parada desde el teléfono (SPEC-CALLE-003 D5, D6). Arma el mismo cuerpo que la oficina
 * con `armarEntrega()`; un error o un corte no borran lo cargado.
 */
import { useState } from "react";
import { Checkbox, Input, Select, SelectItem, Textarea } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import {
  armarEntrega,
  cantidadEntregadaDe,
  lineaDe,
  lineasPrecargadas,
  type LineaFormulario,
  type ResultadoFormulario,
} from "@/components/portal-proveedor/entregas/cuerpoEntrega";
import {
  hayMenosQueLoFacturado,
  MOTIVOS_DIFERENCIA,
  MOTIVOS_NO_ENTREGA,
  TEXTO_MOTIVO_DIFERENCIA,
  TEXTO_MOTIVO_NO_ENTREGA,
  TEXTO_NO_ENTREGADO_CON_RECEPCION,
  textoTiendaConfirmo,
  type CuerpoMarcarParada,
  type MotivoDiferencia,
  type MotivoNoEntrega,
  type ResultadoEntrega,
} from "@/components/portal-proveedor/entregas/tipos";
import { formatearCantidad } from "@/components/portal-proveedor/pedidos/tipos";
import { useDebounce } from "@/hooks/useDebounce";
import { milesimas } from "@/lib/stock/cantidad";
import { conFoto, pedirCalle, type Parada } from "./api";
import { CampoFoto } from "./CampoFoto";
import { CamposCobro, useCobro } from "./Cobro";
import { PieEnvio } from "./PieEnvio";
import { Opciones, TARJETA } from "./Piezas";
import { useEnvio } from "./useEnvio";
import { useFoto } from "./useFoto";

const TEXTO_OPCION: Record<ResultadoFormulario, string> = {
  ENTREGADO: "Entregado completo",
  ENTREGADO_PARCIAL: "Entregado parcial",
  NO_ENTREGADO: "No entregado",
};
const RESULTADOS = Object.keys(TEXTO_OPCION) as ResultadoFormulario[];
const FALTA_COMPROBANTE = "Sacá una foto del remito firmado o pedí la firma";

/** Cuánto cobrar con lo que se entregó: en un parcial lo calcula el servidor. */
function useMontoACobrar(p: Parada, renglones: CuerpoMarcarParada["renglones"] | null) {
  const actual = JSON.stringify(renglones);
  const consultado = useDebounce(actual, 400);
  const consulta = useQuery({
    networkMode: "always",
    staleTime: 0,
    retry: false,
    placeholderData: undefined,
    enabled: consultado !== "null" && renglones !== null,
    queryKey: ["calle", "monto-parada", p.paradaId, consultado],
    queryFn: () =>
      pedirCalle<{ aCobrar: number }>(`paradas/${p.paradaId}?validar=true`, {
        metodo: "PATCH",
        cuerpo: { resultado: "ENTREGADO_PARCIAL", renglones: JSON.parse(consultado) },
      }),
  });
  const alDia = actual === consultado;
  return {
    monto: alDia && consulta.data ? consulta.data.aCobrar : null,
    calculando: renglones !== null && (!alDia || consulta.isFetching),
  };
}

export function FormularioParada({
  parada: p,
  onHecho,
}: {
  parada: Parada;
  onHecho: (r: ResultadoEntrega) => void;
}) {
  const recepcion = p.recepcionTienda;
  const [resultado, setResultado] = useState<ResultadoFormulario | null>(
    hayMenosQueLoFacturado(recepcion, p.renglones) ? "ENTREGADO_PARCIAL" : null,
  );
  const [lineas, setLineas] = useState<Record<number, LineaFormulario>>(() =>
    lineasPrecargadas(p.renglones, recepcion),
  );
  const [motivoNoEntrega, setMotivoNoEntrega] = useState<MotivoNoEntrega | null>(null);
  const [detalle, setDetalle] = useState("");
  const [cobrarElegido, setCobrar] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const foto = useFoto();

  const entrada = {
    renglones: p.renglones,
    lineas,
    motivoNoEntrega: motivoNoEntrega ?? ("" as const),
    detalle,
    condicionPago: p.condicionPago,
  };
  const sinCobro = { cobrar: false, efectivo: "", transferencia: "", cheque: "" };
  const esParcial = resultado === "ENTREGADO_PARCIAL";
  const parcial = esParcial ? armarEntrega({ ...entrada, ...sinCobro, resultado }) : null;
  const calculo = useMontoACobrar(p, parcial?.ok ? (parcial.renglones ?? null) : null);
  const cobro = useCobro(esParcial ? calculo.monto : p.montoACobrar);

  const puedeCobrar = resultado !== null && resultado !== "NO_ENTREGADO" && p.condicionPago !== "ANTICIPADO";
  const cobrar = cobrarElegido ?? (p.condicionPago === "CONTRA_ENTREGA" && p.montoACobrar > 0);
  // Con el monto sugerido hay que esperar el cálculo; si se escribió otro, no
  const esperaMonto = puedeCobrar && cobrar && esParcial && cobro.sugerido && calculo.calculando;

  const envio = useEnvio(
    (datos: Omit<CuerpoMarcarParada, "paradaId">, clave) =>
      pedirCalle<ResultadoEntrega>(`paradas/${p.paradaId}`, {
        metodo: "PATCH",
        cuerpo: conFoto({ ...datos, clave }, foto.foto),
      }),
    onHecho,
  );

  const confirmar = () => {
    if (!resultado) return;
    const armada = armarEntrega({ ...entrada, resultado, cobrar, ...cobro.medios });
    const falta = !armada.ok
      ? armada.error
      : resultado !== "NO_ENTREGADO" && p.pedirComprobante && !foto.foto
        ? FALTA_COMPROBANTE
        : null;
    setError(falta);
    if (falta || !armada.ok) return;
    const { ok: _ok, ...datos } = armada;
    envio.enviar(datos);
  };

  const cambiarLinea = (r: Parada["renglones"][number], cambio: Partial<LineaFormulario>) =>
    setLineas((antes) => ({ ...antes, [r.detalleId]: { ...lineaDe(r, antes), ...cambio } }));

  return (
    <section className={`${TARJETA} flex flex-col gap-5`} aria-label="Marcar la parada">
      <fieldset disabled={envio.fijo} className="contents">
        {recepcion && (
          <p className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900">
            <strong>{textoTiendaConfirmo(recepcion, p.renglones)}.</strong> {TEXTO_NO_ENTREGADO_CON_RECEPCION}
          </p>
        )}
        <Opciones
          titulo="¿Cómo fue la entrega?"
          opciones={RESULTADOS.filter((r) => r !== "NO_ENTREGADO" || !recepcion)}
          textos={TEXTO_OPCION}
          valor={resultado}
          onElegir={(r) => {
            setResultado(r);
            setError(null);
          }}
        />

        {esParcial && (
          <ul className="flex flex-col gap-3" aria-label="Lo que se entregó">
            {p.renglones.map((r) => {
              const linea = lineaDe(r, lineas);
              const cantidad = cantidadEntregadaDe(r, lineas);
              const hayDiferencia =
                cantidad !== null && cantidad >= 0 && milesimas(cantidad) < milesimas(r.cantidadFacturada);
              return (
                <li key={r.detalleId} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
                  <p className="text-sm font-semibold wrap-anywhere text-slate-900">
                    {r.descripcion}
                    <span className="block font-normal text-slate-600">
                      Facturado: {formatearCantidad(r.cantidadFacturada)} {r.unidad.toLowerCase()}
                    </span>
                  </p>
                  <Input
                    label="Entregué"
                    aria-label={`Entregué de ${r.descripcion}`}
                    inputMode="decimal"
                    value={linea.cantidad}
                    onValueChange={(v) => cambiarLinea(r, { cantidad: v })}
                    classNames={{ input: "text-base" }}
                  />
                  {hayDiferencia && (
                    <Select
                      label="Por qué falta"
                      aria-label={`Por qué falta ${r.descripcion}`}
                      selectedKeys={linea.motivo ? [linea.motivo] : []}
                      onSelectionChange={(claves) =>
                        cambiarLinea(r, { motivo: ([...claves][0] as MotivoDiferencia | undefined) ?? "" })
                      }
                    >
                      {MOTIVOS_DIFERENCIA.map((m) => (
                        <SelectItem key={m}>{TEXTO_MOTIVO_DIFERENCIA[m]}</SelectItem>
                      ))}
                    </Select>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {resultado === "NO_ENTREGADO" && (
          <Opciones
            titulo="¿Por qué?"
            opciones={MOTIVOS_NO_ENTREGA}
            textos={TEXTO_MOTIVO_NO_ENTREGA}
            valor={motivoNoEntrega}
            onElegir={setMotivoNoEntrega}
          />
        )}

        {puedeCobrar && (
          <div className="flex flex-col gap-3">
            <Checkbox size="lg" className="min-h-11" isSelected={cobrar} onValueChange={setCobrar}>
              Cobré
            </Checkbox>
            {cobrar ? (
              <CamposCobro cobro={cobro} />
            ) : (
              <p className="text-sm text-slate-600">Lo que falta queda en la cuenta corriente del cliente.</p>
            )}
            {esperaMonto && <p className="text-sm text-slate-600">Calculando cuánto cobrar…</p>}
          </div>
        )}

        {resultado !== null && (
          <>
            {resultado !== "NO_ENTREGADO" && (
              <CampoFoto
                campo={foto}
                conFirma
                etiqueta={`Foto del remito firmado${p.pedirComprobante ? "" : " (opcional)"}`}
              />
            )}
            <Textarea
              label="Detalle (opcional)"
              value={detalle}
              onValueChange={setDetalle}
              maxLength={500}
              minRows={2}
              classNames={{ input: "text-base" }}
            />
          </>
        )}
      </fieldset>
      <PieEnvio
        envio={envio}
        texto={resultado === "NO_ENTREGADO" ? "Marcar no entregado" : "Confirmar entrega"}
        error={error}
        isDisabled={resultado === null || foto.preparando || esperaMonto}
        onEnviar={confirmar}
      />
    </section>
  );
}
