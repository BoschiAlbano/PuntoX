import React from "react";
import { Caja } from "@/hooks/useCaja";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { TIPO_MOVIMIENTO, TIPO_PAGO_LABELS } from "@/lib/constants/comprobantes";
import {
  type CamposCajaCierre,
  type EntradaResumenCierre,
  type LineaMedio,
  presentarCierre,
  resumenDesdeCaja,
  textoDiferenciaCierre,
} from "@/lib/caja/presentacionCierre";

/** Campos del cierre (T12) que devuelve `GET /api/caja?id=`; todos opcionales por compatibilidad. */
type CajaConCierre = Caja & CamposCajaCierre;

interface ReporteCajaImprimibleProps {
  cajaActual: CajaConCierre;
  nombreEmpresa?: string;
  /**
   * `resumenFinanciero` de `GET /api/caja` (misma fuente que la pantalla). Si no
   * viene y la caja está cerrada, se lee del snapshot de `cajaActual`; si está
   * abierta, sólo se muestran los acumulados como referencia.
   */
  resumenFinanciero?: EntradaResumenCierre | null;
  /** `listaMovimientos` de la API: avisa cuando el detalle está acotado a los últimos movimientos. */
  listaMovimientos?: { total: number; mostrados: number; truncada: boolean } | null;
}

const imp = (valor: string | number | null | undefined) => formatCurrency(Number(valor ?? 0));

function TablaMedios({ medios, titulo }: { medios: LineaMedio[]; titulo?: string }) {
  return (
    <table className="w-full text-left border-collapse mb-3">
      <thead>
        <tr className="bg-gray-100">
          <th className="py-1 px-3 border border-gray-300">{titulo ?? "Medio de pago"}</th>
          <th className="py-1 px-3 border border-gray-300 text-right">Entradas</th>
          <th className="py-1 px-3 border border-gray-300 text-right">Salidas</th>
          <th className="py-1 px-3 border border-gray-300 text-right">Neto</th>
        </tr>
      </thead>
      <tbody>
        {medios.map((m) => (
          <tr key={m.tipoPago}>
            <td className="py-1 px-3 border border-gray-300">{m.medio}</td>
            <td className="py-1 px-3 border border-gray-300 text-right text-green-700">
              {imp(m.entradas)}
            </td>
            <td className="py-1 px-3 border border-gray-300 text-right text-red-700">
              {imp(m.salidas)}
            </td>
            <td className="py-1 px-3 border border-gray-300 text-right font-medium">
              {imp(m.neto)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export const ReporteCajaImprimible = React.forwardRef<
  HTMLDivElement,
  ReporteCajaImprimibleProps
>(({ cajaActual, nombreEmpresa, resumenFinanciero, listaMovimientos }, ref) => {
  if (!cajaActual) return null;

  // Un único resumen: el DTO de la API o el snapshot guardado. Nunca se vuelve a
  // sumar FormaPago / Movimiento / DetalleCaja ni se recalcula el efectivo esperado.
  const resumen = resumenFinanciero ?? resumenDesdeCaja(cajaActual);
  const cierre = presentarCierre(resumen, cajaActual);
  const arqueo = cierre.arqueo;
  const gananciaVentas = Number(cajaActual.GananciaVentas ?? 0);

  return (
    <div
      ref={ref}
      className="p-8 font-sans text-sm text-black bg-white min-h-[297mm]"
    >
      {/* Encabezado */}
      <div className="text-center mb-6 border-b-2 border-black pb-4">
        <h1 className="text-2xl font-bold uppercase tracking-wider mb-2">
          {nombreEmpresa || "Punto X"}
        </h1>
        <h2 className="text-xl font-semibold">Reporte de Caja</h2>
        <div className="flex justify-center space-x-8 mt-4 text-gray-700">
          <div>
            <p>
              <strong>Apertura:</strong>{" "}
              {new Date(cajaActual.FechaApertura).toLocaleString("es-AR")}
            </p>
            <p>
              <strong>Por:</strong>{" "}
              {cajaActual.UsuarioApertura?.NombreCompleto ||
                cajaActual.UsuarioApertura?.Nombre ||
                "-"}
            </p>
          </div>
          {cajaActual.FechaCierre && (
            <div>
              <p>
                <strong>Cierre:</strong>{" "}
                {new Date(cajaActual.FechaCierre).toLocaleString("es-AR")}
              </p>
              <p>
                <strong>Por:</strong>{" "}
                {cajaActual.UsuarioCierre?.NombreCompleto ||
                  cajaActual.UsuarioCierre?.Nombre ||
                  "-"}
              </p>
            </div>
          )}
        </div>
      </div>

      {cierre.aviso && (
        <div
          role="note"
          data-testid="aviso-cierre"
          className="mb-6 border border-gray-400 bg-gray-50 p-3 text-gray-800"
        >
          {cierre.aviso}
        </div>
      )}

      {/* Resumen de Totales */}
      <div className="mb-8">
        <h3 className="text-lg font-bold border-b border-gray-300 mb-3 pb-1">
          Resumen del Turno
        </h3>
        <div className="grid grid-cols-2 gap-x-12 gap-y-2">
          <div className="flex justify-between">
            <span>Monto Inicial:</span>
            <span className="font-semibold">{imp(cierre.montoInicial)}</span>
          </div>
          {cierre.totales && (
            <>
              <div className="flex justify-between">
                <span>Total Entradas (dinero):</span>
                <span className="font-semibold text-green-700">
                  {imp(cierre.totales.entradas)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Total Salidas (dinero):</span>
                <span className="font-semibold text-red-700">
                  {imp(cierre.totales.salidas)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Neto del turno:</span>
                <span className="font-semibold">{imp(cierre.totales.neto)}</span>
              </div>
            </>
          )}
          {cierre.legacyDatos?.montoCierre != null && (
            <div className="flex justify-between">
              <span>Efectivo Contado (Cierre):</span>
              <span className="font-bold">{imp(cierre.legacyDatos.montoCierre)}</span>
            </div>
          )}
          {gananciaVentas !== 0 && (
            <div className="flex justify-between">
              <span>Ganancia comercial de ventas (informativa, no es efectivo):</span>
              <span className="font-semibold text-blue-700">{imp(gananciaVentas)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Arqueo de efectivo (sólo con resumen versionado) */}
      {arqueo && (
        <div className="mb-8" data-testid="arqueo">
          <h3 className="text-lg font-bold border-b border-gray-300 mb-3 pb-1">
            Arqueo de Efectivo
          </h3>
          <div className="grid grid-cols-2 gap-x-12 gap-y-2">
            {arqueo.esperado !== null && (
              <div className="flex justify-between">
                <span>Efectivo Esperado:</span>
                <span className="font-semibold">{imp(arqueo.esperado)}</span>
              </div>
            )}
            {arqueo.contado !== null && (
              <div className="flex justify-between">
                <span>Efectivo Contado:</span>
                <span className="font-semibold">{imp(arqueo.contado)}</span>
              </div>
            )}
            {arqueo.diferencia !== null && (
              <div className="flex justify-between">
                <span>Diferencia:</span>
                <span className="font-bold">{textoDiferenciaCierre(arqueo.diferencia)}</span>
              </div>
            )}
            {arqueo.tipoCierre && (
              <div className="flex justify-between">
                <span>Tipo de cierre:</span>
                <span className="font-semibold">
                  {arqueo.tipoCierre === "EXCEPCIONAL" ? "Excepcional" : "Ordinario"}
                </span>
              </div>
            )}
          </div>
          {arqueo.motivoDiferencia && (
            <p className="mt-2">
              <strong>Motivo de la diferencia:</strong> {arqueo.motivoDiferencia}
            </p>
          )}
          {arqueo.motivoCierreExcepcional && (
            <p className="mt-1">
              <strong>Motivo del cierre excepcional:</strong> {arqueo.motivoCierreExcepcional}
            </p>
          )}
        </div>
      )}

      {/* Entradas y salidas por medio de pago */}
      {cierre.porMedio && cierre.porMedio.length > 0 && (
        <div className="mb-8">
          <h3 className="text-lg font-bold border-b border-gray-300 mb-3 pb-1">
            Entradas y Salidas por Medio de Pago
          </h3>
          <TablaMedios medios={cierre.porMedio} />
        </div>
      )}

      {/* Por usuario */}
      {cierre.porUsuario && cierre.porUsuario.length > 0 && (
        <div className="mb-8" data-testid="por-usuario">
          <h3 className="text-lg font-bold border-b border-gray-300 mb-3 pb-1">
            Detalle por Usuario
          </h3>
          {cierre.porUsuario.map((u) => (
            <div key={u.usuarioId ?? "sin-autor"} className="mb-4 break-inside-avoid">
              <p className="font-semibold mb-1">
                {u.nombre}
                <span className="ml-3 font-normal text-gray-700">
                  Entradas {imp(u.entradas)} · Salidas {imp(u.salidas)}
                </span>
              </p>
              <TablaMedios medios={u.medios} />
            </div>
          ))}
        </div>
      )}

      {/* Cuenta corriente: crédito, no dinero */}
      {cierre.cuentaCorriente && (
        <div className="mb-8">
          <h3 className="text-lg font-bold border-b border-gray-300 mb-3 pb-1">
            Cuenta Corriente (crédito, no es dinero)
          </h3>
          <div className="grid grid-cols-2 gap-x-12 gap-y-2">
            <div className="flex justify-between">
              <span>Crédito otorgado:</span>
              <span className="font-semibold">{imp(cierre.cuentaCorriente.creditoOtorgado)}</span>
            </div>
            <div className="flex justify-between">
              <span>Crédito recibido:</span>
              <span className="font-semibold">{imp(cierre.cuentaCorriente.creditoRecibido)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Importes guardados (caja sin snapshot o sin resumen) */}
      {cierre.legacyDatos && cierre.legacyDatos.acumuladores.length > 0 && (
        <div className="mb-8" data-testid="acumuladores">
          <h3 className="text-lg font-bold border-b border-gray-300 mb-3 pb-1">
            Acumulados de la Caja (referencia)
          </h3>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-100">
                <th className="py-1 px-3 border border-gray-300">Concepto</th>
                <th className="py-1 px-3 border border-gray-300 text-right">Entradas</th>
                <th className="py-1 px-3 border border-gray-300 text-right">Salidas</th>
              </tr>
            </thead>
            <tbody>
              {cierre.legacyDatos.acumuladores.map((a) => (
                <tr key={a.medio}>
                  <td className="py-1 px-3 border border-gray-300">{a.medio}</td>
                  <td className="py-1 px-3 border border-gray-300 text-right">
                    {a.entradas === null ? "-" : imp(a.entradas)}
                  </td>
                  <td className="py-1 px-3 border border-gray-300 text-right">
                    {a.salidas === null ? "-" : imp(a.salidas)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Detalle de Movimientos */}
      <div className="mb-4">
        <h3 className="text-lg font-bold border-b border-gray-300 mb-3 pb-1">
          Detalle de Movimientos
        </h3>
        <p className="mb-2 text-xs text-gray-600">
          Listado informativo de operaciones (importe del comprobante). Los importes por medio
          de pago y por usuario son los del resumen de arriba.
          {listaMovimientos?.truncada &&
            ` Se muestran los últimos ${listaMovimientos.mostrados} de ${listaMovimientos.total} movimientos.`}
        </p>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-gray-100">
              <th className="py-2 px-3 border border-gray-300">Hora</th>
              <th className="py-2 px-3 border border-gray-300">Tipo</th>
              <th className="py-2 px-3 border border-gray-300">Descripción</th>
              <th className="py-2 px-3 border border-gray-300">Usuario</th>
              <th className="py-2 px-3 border border-gray-300 text-right">
                Ingreso
              </th>
              <th className="py-2 px-3 border border-gray-300 text-right">
                Egreso
              </th>
            </tr>
          </thead>
          <tbody>
            {cajaActual.Movimiento && cajaActual.Movimiento.length > 0 ? (
              cajaActual.Movimiento.map((mov) => {
                const isEntrada =
                  mov.TipoMovimiento === TIPO_MOVIMIENTO.ENTRADA;
                return (
                  <tr key={mov.Id} className="border-b border-gray-200">
                    <td className="py-1 px-3 border-x border-gray-300">
                      {new Date(mov.Fecha).toLocaleTimeString("es-AR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="py-1 px-3 border-x border-gray-300">
                      {isEntrada ? "Entrada" : "Salida"}
                    </td>
                    <td
                      className="py-1 px-3 border-x border-gray-300 truncate max-w-[200px]"
                      title={mov.Descripcion}
                    >
                      {mov.Descripcion}
                    </td>
                    <td className="py-1 px-3 border-x border-gray-300">
                      {mov.Usuario?.Nombre || "-"}
                    </td>
                    <td className="py-1 px-3 border-x border-gray-300 text-right font-medium text-green-700">
                      {isEntrada ? formatCurrency(mov.Monto) : ""}
                    </td>
                    <td className="py-1 px-3 border-x border-gray-300 text-right font-medium text-red-700">
                      {!isEntrada ? formatCurrency(mov.Monto) : ""}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={6}
                  className="py-4 text-center text-gray-500 border border-gray-300"
                >
                  No hay movimientos registrados en este turno.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Gastos */}
      {cajaActual.Gasto && cajaActual.Gasto.length > 0 && (
        <div className="mb-4">
          <h3 className="text-lg font-bold border-b border-gray-300 mb-3 pb-1">
            Gastos del Turno
          </h3>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-100">
                <th className="py-2 px-3 border border-gray-300">Hora</th>
                <th className="py-2 px-3 border border-gray-300">Concepto</th>
                <th className="py-2 px-3 border border-gray-300">Descripción</th>
                <th className="py-2 px-3 border border-gray-300">Forma de Pago</th>
                <th className="py-2 px-3 border border-gray-300 text-right">
                  Monto
                </th>
              </tr>
            </thead>
            <tbody>
              {cajaActual.Gasto.map((gasto) => (
                <tr key={gasto.Id} className="border-b border-gray-200">
                  <td className="py-1 px-3 border-x border-gray-300">
                    {new Date(gasto.Fecha).toLocaleTimeString("es-AR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </td>
                  <td className="py-1 px-3 border-x border-gray-300">
                    {gasto.ConceptoGastos?.Descripcion || "Gasto"}
                  </td>
                  <td className="py-1 px-3 border-x border-gray-300 truncate max-w-[200px]">
                    {gasto.Descripcion}
                  </td>
                  <td className="py-1 px-3 border-x border-gray-300">
                    {gasto.FormaPago?.map((fp) => TIPO_PAGO_LABELS[fp.TipoPago] || fp.TipoPago).join(", ") || "-"}
                  </td>
                  <td className="py-1 px-3 border-x border-gray-300 text-right font-medium text-red-700">
                    {formatCurrency(gasto.Monto)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pie de página */}
      <div className="mt-8 text-center text-gray-500 text-xs">
        Generado el {new Date().toLocaleString("es-AR")} por Punto X
      </div>
    </div>
  );
});

ReporteCajaImprimible.displayName = "ReporteCajaImprimible";
