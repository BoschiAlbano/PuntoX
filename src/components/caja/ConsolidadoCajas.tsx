"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Chip,
  Input,
  Select,
  SelectItem,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  Tooltip,
} from "@heroui/react";
import { AlertTriangle, CalendarDays, Eye } from "lucide-react";
import {
  useConsolidadoCajas,
  type ConsolidadoDto,
} from "@/hooks/useSupervisionCaja";
import { useUserStore } from "@/store/useUserStore";
import { TIPO_PAGO_LABELS } from "@/lib/constants/comprobantes";
import {
  formatearImporteCierre as imp,
  textoDiferenciaCierre,
} from "@/lib/caja/presentacionCierre";

type TotalesMedio = ConsolidadoDto["cajasAbiertas"]["total"]["porMedio"][number];

const ZONA_AR = "America/Argentina/Buenos_Aires";

const soloFecha = (fecha: Date) =>
  fecha.toLocaleDateString("es-AR", {
    timeZone: ZONA_AR,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", {
    timeZone: ZONA_AR,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** `hasta` llega exclusivo (medianoche siguiente): para mostrarlo se resta 1 ms. */
const textoPeriodo = (periodo: ConsolidadoDto["periodo"]) => {
  const desde = new Date(periodo.desde);
  const hasta = new Date(new Date(periodo.hasta).getTime() - 1);
  const a = soloFecha(desde);
  const b = soloFecha(hasta);
  return a === b ? a : `${a} al ${b}`;
};

const nombreMedio = (tipoPago: number) =>
  TIPO_PAGO_LABELS[tipoPago] ?? `Medio ${tipoPago}`;

// ---------------------------------------------------------------------------
// Piezas visuales
// ---------------------------------------------------------------------------

function Tile({
  etiqueta,
  valor,
  destacado = false,
}: {
  etiqueta: string;
  valor: string;
  destacado?: boolean;
}) {
  return (
    <div
      className={`flex flex-col gap-1 rounded-2xl border p-3 ${
        destacado ? "border-[#67afc3]/30 bg-[#67afc3]/10" : "border-slate-200 bg-slate-50"
      }`}
    >
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{etiqueta}</p>
      <p className="truncate text-base font-extrabold text-slate-800">{valor}</p>
    </div>
  );
}

function Bloque({
  id,
  titulo,
  descripcion,
  children,
}: {
  id: string;
  titulo: string;
  descripcion: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4"
    >
      <header className="flex flex-col gap-0.5">
        <h3 id={id} className="text-base font-extrabold text-slate-800">
          {titulo}
        </h3>
        <p className="text-xs text-slate-500">{descripcion}</p>
      </header>
      {children}
    </section>
  );
}

function Aviso({ children, tono = "info" }: { children: React.ReactNode; tono?: "info" | "alerta" }) {
  return (
    <p
      role={tono === "alerta" ? "alert" : "note"}
      className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
        tono === "alerta"
          ? "border-amber-200 bg-amber-50 text-amber-800"
          : "border-slate-200 bg-slate-50 text-slate-600"
      }`}
    >
      {tono === "alerta" && <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />}
      <span>{children}</span>
    </p>
  );
}

const CLASES_TABLA = {
  wrapper: "p-0 shadow-none border border-slate-200 rounded-xl",
  th: "text-[11px] font-bold uppercase tracking-wide text-slate-500",
};

function TablaMedios({ etiqueta, medios }: { etiqueta: string; medios: TotalesMedio[] }) {
  return (
    <Table aria-label={etiqueta} removeWrapper={false} classNames={CLASES_TABLA}>
      <TableHeader>
        <TableColumn>Medio</TableColumn>
        <TableColumn align="end">Entradas</TableColumn>
        <TableColumn align="end">Salidas</TableColumn>
        <TableColumn align="end">Neto</TableColumn>
      </TableHeader>
      <TableBody emptyContent="Sin movimientos de dinero">
        {medios.map((m) => (
          <TableRow key={m.tipoPago}>
            <TableCell>{nombreMedio(m.tipoPago)}</TableCell>
            <TableCell>{imp(m.entradas)}</TableCell>
            <TableCell>{imp(m.salidas)}</TableCell>
            <TableCell className="font-semibold">{imp(m.neto)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function CuentaCorriente({ otorgado, recibido }: { otorgado: number; recibido: number }) {
  return (
    <Aviso>
      Cuenta corriente (crédito, no es dinero y no suma al total de caja): otorgado{" "}
      <strong>{imp(otorgado)}</strong> · recibido <strong>{imp(recibido)}</strong>.
    </Aviso>
  );
}

// ---------------------------------------------------------------------------
// Bloques
// ---------------------------------------------------------------------------

function BloqueAbiertas({ datos }: { datos: ConsolidadoDto["cajasAbiertas"] }) {
  const t = datos.total;
  return (
    <Bloque
      id="consolidado-abiertas"
      titulo="A. Cajas abiertas ahora"
      descripcion="Estado actual de las cajas que siguen abiertas. No depende del período elegido."
    >
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <Tile etiqueta="Cajas abiertas" valor={String(t.cantidad)} />
        <Tile etiqueta="Fondo inicial" valor={imp(t.fondoInicial)} />
        <Tile etiqueta="Entradas en efectivo" valor={imp(t.entradasEfectivo)} />
        <Tile etiqueta="Salidas en efectivo" valor={imp(t.salidasEfectivo)} />
        <Tile etiqueta="Efectivo esperado" valor={imp(t.efectivoEsperado)} destacado />
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile etiqueta="Tarjeta" valor={imp(t.tarjeta)} />
        <Tile etiqueta="Cheque" valor={imp(t.cheque)} />
        <Tile etiqueta="Transferencia" valor={imp(t.transferencia)} />
        <Tile etiqueta="Total de caja" valor={imp(t.totalCaja)} destacado />
      </div>
      <CuentaCorriente
        otorgado={t.cuentaCorriente.creditoOtorgado}
        recibido={t.cuentaCorriente.creditoRecibido}
      />
      {datos.porSucursal.length > 1 && (
        <Table aria-label="Cajas abiertas por sucursal" classNames={CLASES_TABLA}>
          <TableHeader>
            <TableColumn>Sucursal</TableColumn>
            <TableColumn align="end">Cajas</TableColumn>
            <TableColumn align="end">Fondo inicial</TableColumn>
            <TableColumn align="end">Efectivo esperado</TableColumn>
            <TableColumn align="end">Total de caja</TableColumn>
          </TableHeader>
          <TableBody>
            {datos.porSucursal.map((s) => (
              <TableRow key={s.sucursalId}>
                <TableCell>{s.sucursalNombre}</TableCell>
                <TableCell>{s.cantidad}</TableCell>
                <TableCell>{imp(s.fondoInicial)}</TableCell>
                <TableCell>{imp(s.efectivoEsperado)}</TableCell>
                <TableCell className="font-semibold">{imp(s.totalCaja)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Bloque>
  );
}

function BloqueFlujos({
  datos,
  periodo,
}: {
  datos: ConsolidadoDto["flujosPeriodo"];
  periodo: string;
}) {
  const t = datos.total;
  return (
    <Bloque
      id="consolidado-flujos"
      titulo="B. Flujos del período"
      descripcion={`Dinero que entró y salió entre ${periodo}, de cajas abiertas y cerradas. No incluye el fondo inicial.`}
    >
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile etiqueta="Entradas" valor={imp(t.entradas)} />
        <Tile etiqueta="Salidas" valor={imp(t.salidas)} />
        <Tile etiqueta="Neto" valor={imp(t.neto)} destacado />
        <Tile etiqueta="Efectivo neto" valor={imp(t.efectivoNeto)} />
      </div>
      {t.inconsistencias > 0 && (
        <Aviso tono="alerta">
          Hay {t.inconsistencias} {t.inconsistencias === 1 ? "pago excluido" : "pagos excluidos"} por
          una asociación inconsistente: no entran en estos importes.
        </Aviso>
      )}
      <TablaMedios etiqueta="Flujos del período por medio de pago" medios={t.porMedio} />
      <CuentaCorriente
        otorgado={t.cuentaCorriente.creditoOtorgado}
        recibido={t.cuentaCorriente.creditoRecibido}
      />
      {datos.porSucursal.length > 1 && (
        <Table aria-label="Flujos del período por sucursal" classNames={CLASES_TABLA}>
          <TableHeader>
            <TableColumn>Sucursal</TableColumn>
            <TableColumn align="end">Entradas</TableColumn>
            <TableColumn align="end">Salidas</TableColumn>
            <TableColumn align="end">Neto</TableColumn>
            <TableColumn align="end">Efectivo neto</TableColumn>
          </TableHeader>
          <TableBody>
            {datos.porSucursal.map((s) => (
              <TableRow key={s.sucursalId}>
                <TableCell>{s.sucursalNombre}</TableCell>
                <TableCell>{imp(s.entradas)}</TableCell>
                <TableCell>{imp(s.salidas)}</TableCell>
                <TableCell className="font-semibold">{imp(s.neto)}</TableCell>
                <TableCell>{imp(s.efectivoNeto)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Bloque>
  );
}

function BloqueArqueos({
  datos,
  periodo,
  onVer,
}: {
  datos: ConsolidadoDto["arqueosCerrados"];
  periodo: string;
  onVer: (cajaId: number) => void;
}) {
  const t = datos.total;
  return (
    <Bloque
      id="consolidado-arqueos"
      titulo="C. Arqueos de cajas cerradas"
      descripcion={`Cajas cerradas entre ${periodo}, con los valores guardados al cerrar (no se recalculan).`}
    >
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <Tile etiqueta="Cierres" valor={String(t.cantidad)} />
        <Tile etiqueta="Fondo inicial" valor={imp(t.fondoInicial)} />
        <Tile etiqueta="Efectivo esperado" valor={imp(t.efectivoEsperado)} />
        <Tile etiqueta="Efectivo contado" valor={imp(t.montoContado)} />
        <Tile etiqueta="Diferencia" valor={textoDiferenciaCierre(t.diferencia)} destacado />
      </div>
      {t.cantidadLegacy > 0 && (
        <Aviso>
          {t.cantidadLegacy}{" "}
          {t.cantidadLegacy === 1
            ? "cierre es anterior al arqueo (legacy)"
            : "cierres son anteriores al arqueo (legacy)"}
          : no tienen efectivo esperado ni diferencia guardados y no suman a esos totales.
        </Aviso>
      )}
      <div className="w-full overflow-x-auto">
        <Table aria-label="Arqueos de cajas cerradas" classNames={CLASES_TABLA}>
          <TableHeader>
            <TableColumn>Caja</TableColumn>
            <TableColumn>Sucursal</TableColumn>
            <TableColumn>Responsable</TableColumn>
            <TableColumn>Cierre</TableColumn>
            <TableColumn align="end">Esperado</TableColumn>
            <TableColumn align="end">Contado</TableColumn>
            <TableColumn>Arqueo</TableColumn>
            <TableColumn align="center">Detalle</TableColumn>
          </TableHeader>
          <TableBody emptyContent="No hubo cajas cerradas en el período">
            {datos.arqueos.map((a) => (
              <TableRow key={a.cajaId}>
                <TableCell>#{a.cajaId}</TableCell>
                <TableCell>{a.sucursalNombre ?? "-"}</TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    <span>{a.titular.nombre ?? `Usuario ${a.titular.id}`}</span>
                    {a.tipoCierre === "EXCEPCIONAL" && (
                      <span className="text-tiny text-default-400">
                        Cierre excepcional
                        {a.usuarioCierre?.nombre ? ` · ${a.usuarioCierre.nombre}` : ""}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell>{fechaHora(a.fechaCierre)}</TableCell>
                <TableCell>{a.efectivoEsperado === null ? "-" : imp(a.efectivoEsperado)}</TableCell>
                <TableCell>{a.montoContado === null ? "-" : imp(a.montoContado)}</TableCell>
                <TableCell>
                  {a.legacy || a.diferencia === null ? (
                    <Chip size="sm" variant="flat" color="default">
                      Legacy: sin arqueo
                    </Chip>
                  ) : (
                    <Chip size="sm" variant="flat" color={a.diferencia === 0 ? "success" : "warning"}>
                      {textoDiferenciaCierre(a.diferencia)}
                    </Chip>
                  )}
                </TableCell>
                <TableCell>
                  <Tooltip content="Ver detalle (sólo lectura)">
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      onPress={() => onVer(a.cajaId)}
                      aria-label={`Ver la caja ${a.cajaId}`}
                    >
                      <Eye size={18} className="text-default-500" />
                    </Button>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Bloque>
  );
}

// ---------------------------------------------------------------------------
// Pantalla
// ---------------------------------------------------------------------------

const CLASES_INPUT_FECHA = {
  inputWrapper: "bg-white border border-slate-200 shadow-none h-9 min-h-9 px-3 rounded-lg",
};

/**
 * Consolidados de sólo lectura (SPEC-CAJA-002 T13): tres bloques rotulados que no se
 * mezclan (cajas abiertas ahora, flujos del período y arqueos cerrados), con selector
 * de sucursal y de período. Sin fechas, el servidor toma el día de hoy.
 */
export default function ConsolidadoCajas() {
  const router = useRouter();
  const { branches } = useUserStore();

  const [sucursalId, setSucursalId] = useState("todas");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");

  const rangoInvertido = !!desde && !!hasta && desde > hasta;
  const { data, isLoading, isError, error } = useConsolidadoCajas(
    { sucursalId: sucursalId === "todas" ? undefined : sucursalId, desde, hasta },
    { enabled: !rangoInvertido },
  );

  const periodo = useMemo(() => (data ? textoPeriodo(data.periodo) : ""), [data]);
  const hayFiltroFecha = !!desde || !!hasta;

  return (
    <div className="flex w-full flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
        {branches.length > 1 && (
          <Select
            aria-label="Sucursal"
            className="sm:w-[220px]"
            size="sm"
            selectedKeys={[sucursalId]}
            disallowEmptySelection
            onSelectionChange={(keys) => setSucursalId(String(Array.from(keys)[0] ?? "todas"))}
            classNames={{ trigger: "bg-white border border-slate-200 shadow-none h-9 min-h-9" }}
          >
            {[
              <SelectItem key="todas">Todas las sucursales</SelectItem>,
              ...branches.map((b) => <SelectItem key={String(b.Id)}>{b.Nombre}</SelectItem>),
            ]}
          </Select>
        )}
        <Input
          type="date"
          size="sm"
          className="sm:w-[160px]"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
          startContent={<CalendarDays size={13} className="shrink-0 text-slate-400" aria-hidden />}
          classNames={CLASES_INPUT_FECHA}
          aria-label="Período desde"
        />
        <Input
          type="date"
          size="sm"
          className="sm:w-[160px]"
          value={hasta}
          onChange={(e) => setHasta(e.target.value)}
          startContent={<CalendarDays size={13} className="shrink-0 text-slate-400" aria-hidden />}
          classNames={CLASES_INPUT_FECHA}
          aria-label="Período hasta"
        />
        {hayFiltroFecha && (
          <Button
            size="sm"
            variant="flat"
            className="h-9"
            onPress={() => {
              setDesde("");
              setHasta("");
            }}
          >
            Hoy
          </Button>
        )}
        {data && (
          <p className="text-xs text-slate-500 sm:ml-auto" data-testid="periodo-consolidado">
            Período: <strong>{periodo}</strong>
            {" · "}
            {data.alcance.todasLasAutorizadas
              ? "todas las sucursales"
              : data.alcance.sucursales.map((s) => s.nombre).join(", ")}
          </p>
        )}
      </div>

      {rangoInvertido && (
        <Aviso tono="alerta">La fecha desde tiene que ser anterior o igual a la fecha hasta.</Aviso>
      )}

      {isError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>{error instanceof Error ? error.message : "No se pudo obtener el consolidado"}</span>
        </div>
      )}

      {isLoading && !rangoInvertido && (
        <div className="flex flex-col gap-3" role="status" aria-label="Cargando consolidado">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      )}

      {data && !rangoInvertido && (
        <>
          <BloqueAbiertas datos={data.cajasAbiertas} />
          <BloqueFlujos datos={data.flujosPeriodo} periodo={periodo} />
          <BloqueArqueos
            datos={data.arqueosCerrados}
            periodo={periodo}
            onVer={(cajaId) => router.push(`/caja/historial/${cajaId}`)}
          />
        </>
      )}
    </div>
  );
}
