"use client";

/**
 * "Cerrar carga" (SPEC-PROV-008, D11, R1, §5.4): una fila por parada para marcarlas rápido (por
 * defecto "Entregado" y, en contra entrega, "Efectivo por el total"), y abajo los totales por medio y
 * lo no cobrado. Cada fila se confirma por separado: si una NC o un cobro fallan, las demás siguen.
 * Un parcial o un no entregado se cargan con el formulario completo ("Cargar detalle").
 */
import { Fragment, useState } from "react";
import { Button, Chip, Select, SelectItem } from "@heroui/react";
import { formatearPesos } from "@/lib/pedidos/numero";
import type { ResultadoFormulario } from "./cuerpoEntrega";
import { ResultadoEntregaAviso } from "./ResultadoEntregaAviso";
import {
  COLOR_RESULTADO,
  TEXTO_RESULTADO,
  TEXTO_NO_ENTREGADO_CON_RECEPCION,
  aCentavos,
  hayMenosQueLoFacturado,
  plural,
  textoCobrar,
  textoTiendaConfirmo,
  totalesPorMedio,
  type CobroDeParada,
  type DatosHoja,
  type ParadaHoja,
  type ResultadoEntrega,
  TIPO_PAGO_CHEQUE,
  TIPO_PAGO_EFECTIVO,
  TIPO_PAGO_TRANSFERENCIA,
} from "./tipos";
import { useMarcarParada } from "./useEntregas";
import { useMediosPago } from "@/hooks/useMediosPago";

type CobroRapido = "NO" | "EFECTIVO" | "TRANSFERENCIA" | "CHEQUE";

const TEXTO_COBRO_RAPIDO: Record<CobroRapido, string> = {
  NO: "No cobrado",
  EFECTIVO: "Efectivo por el total",
  TRANSFERENCIA: "Transferencia por el total",
  CHEQUE: "Cheque por el total",
};

const TIPO_PAGO_RAPIDO: Record<Exclude<CobroRapido, "NO">, number> = {
  EFECTIVO: TIPO_PAGO_EFECTIVO,
  TRANSFERENCIA: TIPO_PAGO_TRANSFERENCIA,
  CHEQUE: TIPO_PAGO_CHEQUE,
};

const TEXTO_RESULTADO_FORMULARIO: Record<ResultadoFormulario, string> = {
  ENTREGADO: "Entregado",
  ENTREGADO_PARCIAL: "Entregado parcial",
  NO_ENTREGADO: "No entregado",
};

/** ¿Hay algo para cobrar en la entrega de esta parada? */
const seCobra = (p: ParadaHoja) => p.condicionPago !== "ANTICIPADO" && p.montoACobrar > 0;

interface EstadoFila {
  resultado: ResultadoFormulario;
  cobro: CobroRapido;
}

interface Props {
  datos: DatosHoja;
  puedeEscribir: boolean;
  /** Lo cobrado en esta pantalla (para los totales por medio). */
  cobros: CobroDeParada[];
  /** Abre el formulario completo de la parada. */
  onCargarDetalle: (parada: ParadaHoja, resultado: ResultadoFormulario) => void;
  /** Una fila se confirmó con el servidor: se suma su cobro a los totales. */
  onCobro: (cobro: CobroDeParada) => void;
}

export function CerrarCarga({ datos, puedeEscribir, cobros, onCargarDetalle, onCobro }: Props) {
  const marcar = useMarcarParada();
  const { habilitados } = useMediosPago();
  const seOfrece = (c: CobroRapido) => c === "NO" || habilitados.includes(TIPO_PAGO_RAPIDO[c]);
  const enCurso = datos.carga.estado === "EN_CURSO";
  const [filas, setFilas] = useState<Record<number, EstadoFila>>({});
  const [enviando, setEnviando] = useState<number | null>(null);
  const [errores, setErrores] = useState<Record<number, string>>({});
  const [resultados, setResultados] = useState<Record<number, ResultadoEntrega>>({});

  // Si la tienda ya contó menos de lo facturado (SPEC-PROV-009, D22), la fila propone un parcial: se
  // carga con el formulario, que viene con lo que contó la tienda
  const estadoDe = (p: ParadaHoja): EstadoFila =>
    filas[p.paradaId] ?? {
      resultado: hayMenosQueLoFacturado(p.recepcionTienda, p.renglones) ? "ENTREGADO_PARCIAL" : "ENTREGADO",
      cobro: p.condicionPago === "CONTRA_ENTREGA" && seCobra(p) && seOfrece("EFECTIVO") ? "EFECTIVO" : "NO",
    };
  const cambiar = (p: ParadaHoja, cambio: Partial<EstadoFila>) =>
    setFilas((prev) => ({ ...prev, [p.paradaId]: { ...estadoDe(p), ...cambio } }));

  const confirmar = async (p: ParadaHoja) => {
    const estado = estadoDe(p);
    setErrores((prev) => ({ ...prev, [p.paradaId]: "" }));
    setEnviando(p.paradaId);
    try {
      const formasPago =
        estado.cobro === "NO" || !seCobra(p)
          ? []
          : [
              {
                tipoPago: TIPO_PAGO_RAPIDO[estado.cobro],
                monto: p.montoACobrar,
              },
            ];
      const r = await marcar.mutateAsync({
        paradaId: p.paradaId,
        resultado: "ENTREGADO",
        ...(formasPago.length > 0 ? { cobro: { monto: p.montoACobrar, formasPago } } : {}),
      });
      setResultados((prev) => ({ ...prev, [p.paradaId]: r }));
      if (formasPago.length > 0) onCobro({ paradaId: p.paradaId, formasPago });
    } catch (e) {
      // Una fila que falla no frena a las demás (D11)
      setErrores((prev) => ({
        ...prev,
        [p.paradaId]: e instanceof Error ? e.message : "No se pudo marcar la parada",
      }));
    } finally {
      setEnviando(null);
    }
  };

  const marcadas = datos.paradas.filter((p) => p.resultado !== "PENDIENTE");
  const sinMarcar = datos.paradas.filter((p) => p.resultado === "PENDIENTE");
  const porCobrarMarcadas =
    marcadas
      .filter((p) => p.resultado === "ENTREGADO" || p.resultado === "ENTREGADO_PARCIAL")
      .reduce((s, p) => s + aCentavos(p.montoACobrar), 0) / 100;
  const porCobrarSinMarcar = sinMarcar.reduce((s, p) => s + (seCobra(p) ? aCentavos(p.montoACobrar) : 0), 0) / 100;
  const medios = totalesPorMedio(cobros);

  return (
    <div className="flex flex-col gap-4" data-testid="cerrar-carga">
      {!enCurso && datos.carga.estado === "ARMADO" && (
        <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          La carga todavía no salió: marcala como &quot;Salió&quot; antes de cerrar las paradas.
        </p>
      )}
      {datos.carga.estado === "CERRADO" && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          La carga está cerrada: todas las paradas tienen resultado.
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
              <th className="py-2 pr-3">Parada</th>
              <th className="px-3 py-2">Cobro</th>
              <th className="px-3 py-2">Resultado</th>
              <th className="px-3 py-2">Cobrado</th>
              <th className="py-2 pl-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody>
            {datos.paradas.map((p) => {
              const estado = estadoDe(p);
              const pendiente = p.resultado === "PENDIENTE" && !resultados[p.paradaId];
              const rapido = estado.resultado === "ENTREGADO";
              // Recién marcada en esta pantalla: hasta que llegue la lista nueva, figura como entregada
              const resultadoMostrado = p.resultado === "PENDIENTE" && resultados[p.paradaId] ? "ENTREGADO" : p.resultado;
              return (
                <Fragment key={p.paradaId}>
                <tr data-testid={`fila-cierre-${p.paradaId}`} className="border-b border-slate-50 align-middle">
                  <td className="py-2 pr-3">
                    <span className="font-semibold text-slate-800">
                      {p.orden}. {p.cliente.nombre}
                    </span>
                    <span className="block text-[11px] text-slate-400">{p.pedido.numero}</span>
                    {p.recepcionTienda && pendiente && (
                      <span
                        data-testid={`cierre-tienda-confirmo-${p.paradaId}`}
                        className="block text-[11px] font-semibold text-amber-700"
                      >
                        {textoTiendaConfirmo(p.recepcionTienda, p.renglones)}. {TEXTO_NO_ENTREGADO_CON_RECEPCION}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{textoCobrar(p)}</td>
                  <td className="px-3 py-2">
                    {pendiente ? (
                      <Select
                        size="sm"
                        aria-label={`Resultado de la parada ${p.orden}`}
                        className="w-44"
                        disallowEmptySelection
                        isDisabled={!puedeEscribir || !enCurso}
                        // Con la recepción confirmada la mercadería llegó: no se puede marcar no entregado (D17)
                        disabledKeys={p.recepcionTienda ? ["NO_ENTREGADO"] : []}
                        selectedKeys={[estado.resultado]}
                        onSelectionChange={(keys) => {
                          const clave = [...keys][0];
                          if (clave) cambiar(p, { resultado: String(clave) as ResultadoFormulario });
                        }}
                      >
                        {(Object.keys(TEXTO_RESULTADO_FORMULARIO) as ResultadoFormulario[]).map((r) => (
                          <SelectItem key={r}>{TEXTO_RESULTADO_FORMULARIO[r]}</SelectItem>
                        ))}
                      </Select>
                    ) : (
                      <Chip size="sm" variant="flat" color={COLOR_RESULTADO[resultadoMostrado]}>
                        {TEXTO_RESULTADO[resultadoMostrado]}
                      </Chip>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {pendiente && rapido && seCobra(p) ? (
                      <Select
                        size="sm"
                        aria-label={`Cobro de la parada ${p.orden}`}
                        className="w-52"
                        disallowEmptySelection
                        isDisabled={!puedeEscribir || !enCurso}
                        selectedKeys={[estado.cobro]}
                        onSelectionChange={(keys) => {
                          const clave = [...keys][0];
                          if (clave) cambiar(p, { cobro: String(clave) as CobroRapido });
                        }}
                      >
                        {(Object.keys(TEXTO_COBRO_RAPIDO) as CobroRapido[]).filter(seOfrece).map((c) => (
                          <SelectItem key={c}>{TEXTO_COBRO_RAPIDO[c]}</SelectItem>
                        ))}
                      </Select>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="py-2 pl-3 text-right">
                    {pendiente ? (
                      rapido ? (
                        <Button
                          size="sm"
                          color="primary"
                          isLoading={enviando === p.paradaId}
                          isDisabled={!puedeEscribir || !enCurso || enviando !== null}
                          onPress={() => confirmar(p)}
                          aria-label={`Confirmar la parada ${p.orden}`}
                        >
                          Confirmar
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="flat"
                          isDisabled={!puedeEscribir || !enCurso}
                          onPress={() => onCargarDetalle(p, estado.resultado)}
                          aria-label={`Cargar el detalle de la parada ${p.orden}`}
                        >
                          Cargar detalle
                        </Button>
                      )
                    ) : (
                      <span className="text-xs text-slate-400">Listo</span>
                    )}
                  </td>
                </tr>
                {(errores[p.paradaId] || resultados[p.paradaId]) && (
                  <tr className="border-b border-slate-50">
                    <td colSpan={5} className="pb-3">
                      {errores[p.paradaId] && (
                        <p role="alert" className="text-sm text-red-600">
                          {p.orden}. {p.cliente.nombre}: {errores[p.paradaId]}
                        </p>
                      )}
                      {resultados[p.paradaId] && <ResultadoEntregaAviso resultado={resultados[p.paradaId]} />}
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <section
        aria-label="Totales de la carga"
        data-testid="totales-carga"
        className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3"
      >
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Efectivo a rendir</p>
          <p className="text-lg font-extrabold text-slate-900">{formatearPesos(medios.efectivo)}</p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Transferencias</p>
          <p className="text-lg font-extrabold text-slate-900">{formatearPesos(medios.transferencia)}</p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Cheques</p>
          <p className="text-lg font-extrabold text-slate-900">{formatearPesos(medios.cheque)}</p>
          {medios.cantidadCheques > 0 && (
            <p className="text-[11px] text-slate-400">{plural(medios.cantidadCheques, "cheque", "cheques")}</p>
          )}
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Sin cobrar (paradas entregadas)</p>
          <p className="text-lg font-extrabold text-slate-900">{formatearPesos(porCobrarMarcadas)}</p>
          <p className="text-[11px] text-slate-400">Queda en la cuenta corriente de cada cliente.</p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Paradas sin resultado</p>
          <p className="text-lg font-extrabold text-slate-900">{plural(sinMarcar.length, "parada", "paradas")}</p>
          {porCobrarSinMarcar > 0 && (
            <p className="text-[11px] text-slate-400">A cobrar: {formatearPesos(porCobrarSinMarcar)}</p>
          )}
        </div>
        <p className="text-[11px] text-slate-400 sm:col-span-3">
          Los totales por medio cuentan lo cobrado desde esta pantalla.
        </p>
      </section>
    </div>
  );
}

