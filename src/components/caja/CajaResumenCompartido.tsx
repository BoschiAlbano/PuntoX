import React from "react";
import { Card, CardBody, Chip, Skeleton } from "@heroui/react";
import {
  AlertTriangle,
  Banknote,
  Coins,
  FileText,
  Info,
  Scale,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import StatCard from "../dashboard/StatCard";
import type {
  Caja,
  ListaMovimientosInfo,
  ResumenFinancieroCaja,
} from "@/hooks/useCaja";
import {
  type PresentacionCierre,
  formatearImporteCierre as imp,
  presentarCierre,
  resumenDesdeCaja,
  textoDiferenciaCierre,
  aCentavos,
} from "@/lib/caja/presentacionCierre";

/**
 * Presentación única del resumen de una caja para pantalla (Caja actual e
 * historial). Sale siempre del mismo `resumenFinanciero` que arma el backend
 * (ledger si está abierta, snapshot v1 si está cerrada, legacy si es anterior):
 * acá no se suma ninguna FormaPago, Movimiento ni acumulador.
 */
export function presentarResumenCaja(
  caja: Caja,
  resumenFinanciero?: ResumenFinancieroCaja | null,
): PresentacionCierre {
  const resumen = resumenFinanciero ?? resumenDesdeCaja(caja);
  return presentarCierre(resumen, caja);
}

function formatDate(date: string | null | undefined) {
  if (!date) return "-";
  return new Date(date).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const nombreUsuario = (
  u: { NombreCompleto?: string | null; Nombre?: string } | null | undefined,
) => u?.NombreCompleto || u?.Nombre || "Usuario";

/** Aviso de que la tabla muestra sólo los últimos movimientos (los importes siempre son completos). */
export function AvisoListaTruncada({
  listaMovimientos,
}: {
  listaMovimientos?: ListaMovimientosInfo | null;
}) {
  if (!listaMovimientos?.truncada) return null;
  return (
    <p
      role="note"
      className="flex items-start gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
    >
      <Info size={14} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
      <span>
        Se listan los últimos {listaMovimientos.mostrados} de{" "}
        {listaMovimientos.total} movimientos. Los importes del resumen incluyen
        todos.
      </span>
    </p>
  );
}

function Seccion({
  titulo,
  icono,
  children,
}: {
  titulo: string;
  icono: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = React.useId();
  return (
    <Card
      as="section"
      aria-labelledby={id}
      className="shadow-sm border-none bg-white rounded-2xl"
    >
      <CardBody className="p-5 flex flex-col gap-4">
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          {icono}
          <h3 id={id} className="text-lg font-semibold text-slate-800">
            {titulo}
          </h3>
        </div>
        {children}
      </CardBody>
    </Card>
  );
}

function Fila({
  etiqueta,
  valor,
  destacado,
  className,
}: {
  etiqueta: string;
  valor: React.ReactNode;
  destacado?: boolean;
  className?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="text-slate-500">{etiqueta}</dt>
      <dd
        className={`text-right ${destacado ? "font-bold text-slate-900" : "font-medium text-slate-700"} ${className ?? ""}`}
      >
        {valor}
      </dd>
    </div>
  );
}

/** Arqueo: esperado, contado, diferencia, motivos, tipo de cierre y actor (desde los campos guardados). */
function ArqueoCard({
  cierre,
  caja,
}: {
  cierre: PresentacionCierre;
  caja: Caja;
}) {
  const arqueo = cierre.arqueo;
  if (!arqueo) return null;
  const cerrada = !!caja.FechaCierre;
  const diferenciaCentavos =
    arqueo.diferencia !== null ? aCentavos(arqueo.diferencia) : null;

  return (
    <Seccion
      titulo="Arqueo"
      icono={<Scale size={20} className="text-[#67afc3]" aria-hidden />}
    >
      <dl className="flex flex-col gap-2">
        <Fila
          etiqueta="Efectivo esperado"
          valor={imp(arqueo.esperado)}
          destacado
        />
        {cerrada && arqueo.contado !== null && (
          <Fila etiqueta="Efectivo contado" valor={imp(arqueo.contado)} destacado />
        )}
        {cerrada && arqueo.diferencia !== null && (
          <Fila
            etiqueta="Diferencia"
            valor={textoDiferenciaCierre(arqueo.diferencia)}
            destacado
            className={
              diferenciaCentavos === 0
                ? "text-emerald-600"
                : diferenciaCentavos! > 0
                  ? "text-sky-600"
                  : "text-rose-600"
            }
          />
        )}
        {cerrada && arqueo.motivoDiferencia && (
          <div className="text-sm">
            <dt className="text-slate-500">Motivo de la diferencia</dt>
            <dd className="mt-0.5 text-slate-700 break-words">
              {arqueo.motivoDiferencia}
            </dd>
          </div>
        )}
        {cerrada && arqueo.tipoCierre && (
          <Fila
            etiqueta="Tipo de cierre"
            valor={
              <Chip
                size="sm"
                variant="flat"
                color={arqueo.tipoCierre === "EXCEPCIONAL" ? "warning" : "default"}
              >
                {arqueo.tipoCierre === "EXCEPCIONAL" ? "Excepcional" : "Ordinario"}
              </Chip>
            }
          />
        )}
        {cerrada && arqueo.tipoCierre === "EXCEPCIONAL" && (
          <>
            <Fila
              etiqueta="Cerrada por (supervisión)"
              valor={nombreUsuario(caja.UsuarioCierre)}
            />
            <Fila
              etiqueta="Responsable de la caja"
              valor={nombreUsuario(caja.UsuarioApertura)}
            />
            {arqueo.motivoCierreExcepcional && (
              <div className="text-sm">
                <dt className="text-slate-500">Motivo del cierre excepcional</dt>
                <dd className="mt-0.5 text-slate-700 break-words">
                  {arqueo.motivoCierreExcepcional}
                </dd>
              </div>
            )}
          </>
        )}
        {cerrada && arqueo.tipoCierre === "ORDINARIO" && (
          <Fila etiqueta="Cerrada por" valor={nombreUsuario(caja.UsuarioCierre)} />
        )}
      </dl>
      {!cerrada && (
        <p className="text-xs text-slate-400">
          El contado y la diferencia se registran al cerrar la caja.
        </p>
      )}
    </Seccion>
  );
}

/** Caja sin resumen versionado: importes guardados, marcados como tales; sin esperado ni diferencia. */
function LegacyCard({ cierre }: { cierre: PresentacionCierre }) {
  const datos = cierre.legacyDatos;
  if (!datos) return null;
  return (
    <Seccion
      titulo="Importes guardados"
      icono={<Banknote size={20} className="text-amber-500" aria-hidden />}
    >
      {cierre.legacy && (
        <Chip size="sm" variant="flat" color="warning" className="self-start">
          Cierre anterior al resumen (legacy)
        </Chip>
      )}
      <dl className="flex flex-col gap-2">
        {datos.montoCierre !== null && (
          <Fila
            etiqueta="Efectivo contado"
            valor={imp(datos.montoCierre)}
            destacado
          />
        )}
      </dl>
      {datos.acumuladores.length > 0 && (
        <ul
          aria-label="Acumulados guardados de la caja"
          className="flex flex-col gap-2"
        >
          {datos.acumuladores.map((a) => (
            <li
              key={a.medio}
              className="bg-slate-50 rounded-xl p-3 flex flex-col gap-1"
            >
              <span className="text-sm font-medium text-slate-700">
                {a.medio}
              </span>
              <span className="flex items-center gap-4 text-[11px]">
                <span className="text-emerald-600 font-semibold">
                  ↑ {a.entradas !== null ? imp(a.entradas) : "-"}
                </span>
                <span className="text-red-500 font-semibold">
                  ↓ {a.salidas !== null ? imp(a.salidas) : "-"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-400">
        No se calcula el efectivo esperado ni la diferencia: este cierre no
        guardó ese detalle.
      </p>
    </Seccion>
  );
}

function PorMedioCard({ cierre }: { cierre: PresentacionCierre }) {
  if (!cierre.porMedio) return null;
  return (
    <Seccion
      titulo="Resumen de la Caja"
      icono={<FileText size={20} className="text-[#67afc3]" aria-hidden />}
    >
      {cierre.porMedio.length === 0 ? (
        <p className="text-sm text-slate-500">
          Todavía no hay movimientos de dinero.
        </p>
      ) : (
        <ul aria-label="Entradas y salidas por medio de pago" className="flex flex-col gap-3">
          {cierre.porMedio.map((m) => (
            <li key={m.tipoPago} className="bg-slate-50 rounded-xl overflow-hidden">
              <div className="p-4 flex items-center justify-between gap-3">
                <span className="font-medium text-slate-700">{m.medio}</span>
                <span className="font-bold text-slate-900">{imp(m.neto)}</span>
              </div>
              <div className="px-4 pb-3 flex items-center justify-end gap-4 text-[11px]">
                <span className="text-emerald-600 font-semibold">
                  <span aria-hidden>↑ </span>
                  <span className="sr-only">Entradas </span>
                  {imp(m.entradas)}
                </span>
                <span className="text-red-500 font-semibold">
                  <span aria-hidden>↓ </span>
                  <span className="sr-only">Salidas </span>
                  {imp(m.salidas)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {cierre.cuentaCorriente && (
        <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 flex flex-col gap-1">
          <span className="text-sm font-medium text-amber-800">
            Cuenta corriente (crédito, no es dinero)
          </span>
          <dl className="flex flex-col gap-1">
            <Fila
              etiqueta="Crédito otorgado"
              valor={imp(cierre.cuentaCorriente.creditoOtorgado)}
            />
            <Fila
              etiqueta="Crédito recibido"
              valor={imp(cierre.cuentaCorriente.creditoRecibido)}
            />
          </dl>
        </div>
      )}
    </Seccion>
  );
}

function PorUsuarioCard({ cierre }: { cierre: PresentacionCierre }) {
  if (!cierre.porUsuario || cierre.porUsuario.length === 0) return null;
  return (
    <Seccion
      titulo="Por usuario"
      icono={<Users size={20} className="text-[#67afc3]" aria-hidden />}
    >
      <ul aria-label="Entradas y salidas por usuario" className="flex flex-col gap-3">
        {cierre.porUsuario.map((u) => (
          <li
            key={u.usuarioId ?? "sin-autor"}
            className="bg-slate-50 rounded-xl p-4 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-3">
              <span
                className={`font-medium ${u.desconocido ? "text-slate-500 italic" : "text-slate-700"}`}
              >
                {u.nombre}
              </span>
              <span className="font-bold text-slate-900">{imp(u.neto)}</span>
            </div>
            <div className="flex items-center justify-end gap-4 text-[11px]">
              <span className="text-emerald-600 font-semibold">
                <span aria-hidden>↑ </span>
                <span className="sr-only">Entradas </span>
                {imp(u.entradas)}
              </span>
              <span className="text-red-500 font-semibold">
                <span aria-hidden>↓ </span>
                <span className="sr-only">Salidas </span>
                {imp(u.salidas)}
              </span>
            </div>
            <ul className="flex flex-col gap-1 border-t border-slate-200 pt-2">
              {u.medios.map((m) => (
                <li
                  key={m.tipoPago}
                  className="flex items-center justify-between gap-2 text-xs text-slate-600"
                >
                  <span>{m.medio}</span>
                  <span className="flex gap-3">
                    <span className="text-emerald-600">+{imp(m.entradas)}</span>
                    <span className="text-red-500">-{imp(m.salidas)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Seccion>
  );
}

export default function CajaResumenCompartido({
  caja,
  resumenFinanciero,
  isLoading,
  children,
}: {
  caja: Caja | null | undefined;
  /** `resumenFinanciero` de la API; si falta y la caja está cerrada se lee del snapshot de `caja`. */
  resumenFinanciero?: ResumenFinancieroCaja | null;
  isLoading: boolean;
  children?: React.ReactNode;
}) {
  const cierre = React.useMemo(
    () => (caja ? presentarResumenCaja(caja, resumenFinanciero) : null),
    [caja, resumenFinanciero],
  );

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="rounded-2xl h-28" />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-6">
          <Skeleton className="rounded-2xl h-96" />
        </div>
      </div>
    );
  }

  if (!caja || !cierre) return null;

  const cerrada = !!caja.FechaCierre;
  const conDesglose = cierre.totales !== null;
  // Abierta: esperado del ledger. Cerrada: lo contado en el arqueo guardado.
  const efectivoPrincipal = cerrada
    ? (cierre.arqueo?.contado ?? cierre.legacyDatos?.montoCierre ?? null)
    : (cierre.arqueo?.esperado ?? null);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      {/* Columna principal: avisos, indicadores y contenido de cada pantalla */}
      <div className="xl:col-span-2 flex flex-col gap-6 min-w-0">
        {cierre.aviso && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
          >
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
            <span>{cierre.aviso}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title="Monto Inicial"
            value={imp(cierre.montoInicial)}
            icon={Wallet}
            colorScheme="blue"
            delay={0.1}
            subtitle={`Abierta: ${formatDate(caja.FechaApertura)}`}
          />
          {conDesglose && cierre.totales && (
            <>
              <StatCard
                title="Entradas"
                value={imp(cierre.totales.entradas)}
                icon={TrendingUp}
                colorScheme="emerald"
                delay={0.2}
                subtitle="Dinero que entró"
              />
              <StatCard
                title="Salidas"
                value={imp(cierre.totales.salidas)}
                icon={TrendingDown}
                colorScheme="red"
                delay={0.3}
                subtitle="Gastos, compras y devoluciones"
              />
            </>
          )}
          {efectivoPrincipal !== null && (
            <StatCard
              title={cerrada ? "Efectivo contado" : "Efectivo esperado"}
              value={imp(efectivoPrincipal)}
              icon={Coins}
              colorScheme="orange"
              delay={0.4}
              subtitle={
                cerrada
                  ? `Cerrada: ${formatDate(caja.FechaCierre)}`
                  : "En curso"
              }
            />
          )}
        </div>

        {children}
      </div>

      {/* Columna lateral: arqueo y resúmenes por medio y por usuario */}
      <div className="flex flex-col gap-6 min-w-0">
        <ArqueoCard cierre={cierre} caja={caja} />
        <LegacyCard cierre={cierre} />
        <PorMedioCard cierre={cierre} />
        <PorUsuarioCard cierre={cierre} />
        {typeof caja.GananciaVentas === "number" && !cierre.legacy && (
          <p className="text-xs text-slate-400 px-1">
            Ganancia de ventas (informativa, no es efectivo):{" "}
            {imp(caja.GananciaVentas)}
          </p>
        )}
      </div>
    </div>
  );
}
