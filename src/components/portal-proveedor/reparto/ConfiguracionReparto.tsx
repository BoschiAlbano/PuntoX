"use client";

/**
 * Pestaña "Configuración" del reparto (SPEC-PROV-007, D2, D9, D13, §5.4): horario de corte,
 * días de preparación, días estimados fuera de zona y fechas sin reparto, con la vista previa.
 * Guardar manda los cuatro campos juntos (PUT). Sin zonas avisa que la tienda no verá fecha
 * (D13); sin perfil comercial no deja guardar.
 */
import { useState } from "react";
import Link from "next/link";
import { Button, Input, addToast } from "@heroui/react";
import { AlertTriangle, CalendarOff, Plus, Trash2 } from "lucide-react";
import { inputClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { textoDia } from "@/lib/reparto/fechaEntrega";
import {
  MOTIVO_FECHA_MAX,
  formatearFechaCorta,
  type ConfiguracionReparto,
  type FechaSinReparto,
} from "./tipos";
import { VistaPreviaReparto } from "./VistaPreviaReparto";
import { useConfiguracionReparto, useGuardarConfiguracion, usePermisoReparto } from "./useReparto";

/** Valores de los campos tal como se escriben (texto), para poder dejarlos vacíos. */
interface Valores {
  horarioCorte: string;
  diasPreparacion: string;
  /** Opción de entrega fuera de zona: en el día (0), plazo de 1 a 60 días o sin plazo (null). */
  modoFueraZona: ModoFueraZona;
  /** Días del plazo; solo se usa con `modoFueraZona === "PLAZO"`. */
  diasEntregaFueraZona: string;
  fechas: FechaSinReparto[];
}

type ModoFueraZona = "EN_EL_DIA" | "PLAZO" | "SIN_PLAZO";

const OPCIONES_FUERA_ZONA: { valor: ModoFueraZona; texto: string }[] = [
  { valor: "EN_EL_DIA", texto: "Entrega estimada en el día" },
  { valor: "PLAZO", texto: "Plazo estimado de 1 a 60 días" },
  { valor: "SIN_PLAZO", texto: "Sin plazo estimado" },
];

const desdeConfiguracion = (c: ConfiguracionReparto): Valores => ({
  horarioCorte: c.horarioCorte ?? "",
  diasPreparacion: String(c.diasPreparacion),
  modoFueraZona:
    c.diasEntregaFueraZona === null ? "SIN_PLAZO" : c.diasEntregaFueraZona === 0 ? "EN_EL_DIA" : "PLAZO",
  diasEntregaFueraZona: c.diasEntregaFueraZona ? String(c.diasEntregaFueraZona) : "",
  fechas: c.fechasSinReparto,
});

/** Valor a enviar: 0, el plazo o null según la opción elegida. */
const diasParaEnviar = (v: Valores): number | null =>
  v.modoFueraZona === "EN_EL_DIA" ? 0 : v.modoFueraZona === "SIN_PLAZO" ? null : Number(v.diasEntregaFueraZona);

/** Errores por campo; vacío si todo está bien. */
function validar(v: Valores): Partial<Record<"horarioCorte" | "diasPreparacion" | "diasEntregaFueraZona", string>> {
  const errores: ReturnType<typeof validar> = {};
  if (v.horarioCorte !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.horarioCorte)) {
    errores.horarioCorte = "El horario tiene que ser HH:mm (por ejemplo 18:00)";
  }
  const prep = Number(v.diasPreparacion);
  if (v.diasPreparacion.trim() === "" || !Number.isInteger(prep) || prep < 0 || prep > 30) {
    errores.diasPreparacion = "Tiene que ser un número entero entre 0 y 30";
  }
  if (v.modoFueraZona === "PLAZO") {
    const fuera = Number(v.diasEntregaFueraZona);
    if (v.diasEntregaFueraZona.trim() === "" || !Number.isInteger(fuera) || fuera < 1 || fuera > 60) {
      errores.diasEntregaFueraZona = "Poné un número entero de días entre 1 y 60";
    }
  }
  return errores;
}

/** "2026-12-25" → "viernes 25/12/2026". */
const textoFecha = (fecha: string) => `${textoDia(fecha)}/${fecha.slice(0, 4)}`;

function Formulario({ inicial, hayZonas, tienePerfil }: { inicial: ConfiguracionReparto; hayZonas: boolean; tienePerfil: boolean }) {
  const { puedeEscribir } = usePermisoReparto();
  const guardar = useGuardarConfiguracion();
  const [valores, setValores] = useState<Valores>(() => desdeConfiguracion(inicial));
  const [intentado, setIntentado] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);

  // Alta de una fecha sin reparto
  const [nuevaFecha, setNuevaFecha] = useState("");
  const [nuevoMotivo, setNuevoMotivo] = useState("");
  const [errorFecha, setErrorFecha] = useState<string | null>(null);

  const errores = validar(valores);
  const hayErrores = Object.keys(errores).length > 0;
  const deshabilitado = !puedeEscribir || guardar.isPending;
  const hoy = fechaArgentina(new Date());

  const cambiar = (cambios: Partial<Valores>) => setValores((v) => ({ ...v, ...cambios }));

  const agregarFecha = () => {
    if (!nuevaFecha) {
      setErrorFecha("Elegí la fecha");
      return;
    }
    if (nuevaFecha < hoy) {
      setErrorFecha("La fecha ya pasó");
      return;
    }
    if (valores.fechas.some((f) => f.fecha === nuevaFecha)) {
      setErrorFecha("Esa fecha ya está en la lista");
      return;
    }
    const fechas = [...valores.fechas, { fecha: nuevaFecha, motivo: nuevoMotivo.trim() || null }].sort(
      (a, b) => a.fecha.localeCompare(b.fecha),
    );
    cambiar({ fechas });
    setNuevaFecha("");
    setNuevoMotivo("");
    setErrorFecha(null);
  };

  const quitarFecha = (fecha: string) => cambiar({ fechas: valores.fechas.filter((f) => f.fecha !== fecha) });

  const enviar = async () => {
    setIntentado(true);
    setErrorApi(null);
    if (hayErrores) return;
    try {
      await guardar.mutateAsync({
        horarioCorte: valores.horarioCorte === "" ? null : valores.horarioCorte,
        diasPreparacion: Number(valores.diasPreparacion),
        diasEntregaFueraZona: diasParaEnviar(valores),
        fechasSinReparto: valores.fechas,
      });
      addToast({ title: "Configuración guardada", color: "success" });
    } catch (e) {
      setErrorApi(e instanceof Error ? e.message : "No se pudo guardar la configuración");
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {!hayZonas && (
        <div
          role="note"
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900"
        >
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
          <p className="text-sm">Cargá al menos una zona para que tus clientes vean la fecha.</p>
        </div>
      )}
      {!tienePerfil && (
        <div
          role="note"
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900"
        >
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
          <p className="text-sm">
            Completá primero tu perfil comercial para guardar la configuración.{" "}
            <Link href="/portal-proveedor/perfil" className="font-bold underline">
              Ir al perfil
            </Link>
          </p>
        </div>
      )}

      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-extrabold text-slate-900">Plazos de entrega</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Input
            type="time"
            label="Horario de corte"
            description="Hora de Argentina. Los pedidos que entran a esa hora o después cuentan como del día siguiente. Vacío = sin corte."
            value={valores.horarioCorte}
            onValueChange={(v) => cambiar({ horarioCorte: v })}
            isInvalid={intentado && !!errores.horarioCorte}
            errorMessage={intentado ? errores.horarioCorte : undefined}
            isDisabled={deshabilitado}
            classNames={inputClassNames}
          />
          <Input
            type="number"
            label="Días de preparación"
            description="Días corridos entre el pedido y el primer reparto posible (0 a 30)."
            min={0}
            max={30}
            step={1}
            value={valores.diasPreparacion}
            onValueChange={(v) => cambiar({ diasPreparacion: v })}
            isInvalid={intentado && !!errores.diasPreparacion}
            errorMessage={intentado ? errores.diasPreparacion : undefined}
            isDisabled={deshabilitado}
            classNames={inputClassNames}
          />
        </div>
        <fieldset className="flex flex-col gap-2" disabled={deshabilitado}>
          <legend className="text-sm font-bold text-slate-800">Entrega fuera de zona</legend>
          <p className="text-sm text-slate-500">
            Para localidades que no están en ninguna zona de reparto. Informarla cuenta para pedir la verificación.
          </p>
          {OPCIONES_FUERA_ZONA.map((o) => (
            <label key={o.valor} className="flex items-center gap-2 text-sm text-slate-800">
              <input
                type="radio"
                name="modoFueraZona"
                value={o.valor}
                checked={valores.modoFueraZona === o.valor}
                onChange={() => cambiar({ modoFueraZona: o.valor })}
              />
              {o.texto}
            </label>
          ))}
          {valores.modoFueraZona === "PLAZO" && (
            <div className="max-w-xs">
              <Input
                type="number"
                label="Días fuera de zona"
                description="Entre 1 y 60 días."
                min={1}
                max={60}
                step={1}
                value={valores.diasEntregaFueraZona}
                onValueChange={(v) => cambiar({ diasEntregaFueraZona: v })}
                isInvalid={intentado && !!errores.diasEntregaFueraZona}
                errorMessage={intentado ? errores.diasEntregaFueraZona : undefined}
                isDisabled={deshabilitado}
                classNames={inputClassNames}
              />
            </div>
          )}
        </fieldset>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Fechas sin reparto</h2>
          <p className="text-sm text-slate-500">
            Feriados, vacaciones o cierres: esos días no se reparte y el pedido se corre al siguiente día de reparto.
          </p>
        </div>

        {valores.fechas.length === 0 ? (
          <p className="text-sm text-slate-400">No cargaste fechas sin reparto.</p>
        ) : (
          <ul aria-label="Fechas sin reparto" className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {valores.fechas.map((f) => (
              <li key={f.fecha} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="flex min-w-0 items-center gap-2 text-sm">
                  <CalendarOff size={16} className="shrink-0 text-slate-400" aria-hidden />
                  <span className="font-semibold text-slate-800" title={formatearFechaCorta(f.fecha)}>
                    {textoFecha(f.fecha)}
                  </span>
                  {f.motivo && <span className="truncate text-slate-500">· {f.motivo}</span>}
                </span>
                {puedeEscribir && (
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    color="danger"
                    aria-label={`Quitar ${textoFecha(f.fecha)}`}
                    isDisabled={guardar.isPending}
                    onPress={() => quitarFecha(f.fecha)}
                  >
                    <Trash2 size={16} aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {puedeEscribir && (
          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[180px_1fr_auto]">
            <Input
              type="date"
              label="Fecha"
              min={hoy}
              value={nuevaFecha}
              onValueChange={(v) => {
                setNuevaFecha(v);
                setErrorFecha(null);
              }}
              isInvalid={errorFecha !== null}
              errorMessage={errorFecha ?? undefined}
              isDisabled={guardar.isPending}
              classNames={inputClassNames}
            />
            <Input
              label="Motivo (opcional)"
              placeholder="Feriado, vacaciones…"
              maxLength={MOTIVO_FECHA_MAX}
              value={nuevoMotivo}
              onValueChange={setNuevoMotivo}
              isDisabled={guardar.isPending}
              classNames={inputClassNames}
            />
            <Button
              variant="flat"
              className="h-14 font-bold"
              startContent={<Plus size={16} aria-hidden />}
              onPress={agregarFecha}
              isDisabled={guardar.isPending}
            >
              Agregar fecha
            </Button>
          </div>
        )}
      </section>

      {errorApi && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
          {errorApi}
        </p>
      )}

      {puedeEscribir && (
        <div className="flex justify-end">
          <Button
            className="bg-linear-to-r from-[#0066ff] to-[#0050cb] font-bold text-white"
            onPress={enviar}
            isLoading={guardar.isPending}
            isDisabled={!tienePerfil}
          >
            Guardar configuración
          </Button>
        </div>
      )}

      <VistaPreviaReparto />
    </div>
  );
}

export function ConfiguracionRepartoTab() {
  const { data, isLoading, isError, error, refetch } = useConfiguracionReparto();

  if (isLoading) {
    return (
      <p className="py-10 text-center text-sm text-slate-500" role="status">
        Cargando la configuración…
      </p>
    );
  }
  if (isError || !data) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <p className="text-sm text-red-600" role="alert">
          {error instanceof Error ? error.message : "No se pudo cargar la configuración"}
        </p>
        <Button size="sm" variant="flat" onPress={() => refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }

  // Los valores de los campos se toman una vez; los avisos siguen a los datos (crear una zona los saca)
  return <Formulario inicial={data} hayZonas={data.hayZonas} tienePerfil={data.tienePerfil} />;
}
