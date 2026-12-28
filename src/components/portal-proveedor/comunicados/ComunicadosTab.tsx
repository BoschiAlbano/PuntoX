"use client";

/**
 * Pestaña "Comunicados" (SPEC-PROV-012, D5, D6, D8, D13): el listado con estado, fecha y métricas,
 * el cupo de hoy y las acciones de cada uno. Un automático solo se puede retirar.
 */
import { useState } from "react";
import { Button, Chip, Select, SelectItem, addToast } from "@heroui/react";
import { ConfirmarAccionModal } from "@/components/portal-proveedor/entregas/ConfirmarAccionModal";
import { formatearFecha } from "@/components/portal-proveedor/vinculos/formato";
import GenericCrud from "@/components/shared/GenericCrud";
import { ComunicadoModal } from "./ComunicadoModal";
import {
  TEXTO_ESTADO,
  TEXTO_TIPO,
  plural,
  textoAudiencia,
  textoCupo,
  textoDia,
  type Comunicado,
  type ComunicadoRow,
  type EstadoComunicado,
  type TipoComunicado,
} from "./tipos";
import {
  COMUNICADOS_QUERY_KEY,
  URL_COMUNICADOS,
  accionComunicado,
  borrarComunicado,
  useCupo,
  usePermisoComunicados,
  useRefrescarComunicados,
} from "./useComunicados";
import { VistaPreviaComunicado } from "./VistaPreviaComunicado";

const aFilas = (data: unknown): ComunicadoRow[] =>
  Array.isArray(data) ? data.map((c: Comunicado) => ({ ...c, Id: c.id })) : [];

const COLUMNAS = [
  { uid: "titulo", name: "COMUNICADO" },
  { uid: "estado", name: "ESTADO" },
  { uid: "fecha", name: "FECHA" },
  { uid: "alcanzados", name: "ALCANZADOS" },
  { uid: "leidos", name: "LEÍDOS" },
  { uid: "clics", name: "CLICS" },
  { uid: "pedidos", name: "PEDIDOS (7 DÍAS)" },
  { uid: "acciones", name: "ACCIONES" },
];

const COLOR_ESTADO = {
  BORRADOR: "default",
  PROGRAMADO: "warning",
  ENVIADO: "success",
  RETIRADO: "danger",
} as const satisfies Record<EstadoComunicado, string>;

const ESTADOS = Object.keys(TEXTO_ESTADO) as EstadoComunicado[];
/** `VISITA` todavía no existe para el proveedor. */
const TIPOS = (Object.keys(TEXTO_TIPO) as TipoComunicado[]).filter((t) => t !== "VISITA");

function textoFecha(c: Comunicado): string {
  if (c.estado === "PROGRAMADO" && c.fechaProgramada) return `Sale el ${textoDia(c.fechaProgramada)}`;
  return c.fechaEnvio ? formatearFecha(c.fechaEnvio) : "—";
}

type Accion = "CANCELAR" | "RETIRAR" | "BORRAR";

const TEXTOS_ACCION: Record<Accion, { titulo: string; boton: string; listo: string }> = {
  CANCELAR: { titulo: "¿No enviarlo ese día?", boton: "Volver a borrador", listo: "Volvió a borrador" },
  RETIRAR: { titulo: "Retirar comunicado", boton: "Retirar", listo: "Comunicado retirado" },
  BORRAR: { titulo: "Borrar borrador", boton: "Borrar", listo: "Borrador borrado" },
};

function descripcionAccion(accion: Accion, c: Comunicado): string {
  if (accion === "CANCELAR") return `"${c.titulo}" no sale y queda como borrador, para que lo uses cuando quieras.`;
  if (accion === "BORRAR") return `"${c.titulo}" se borra y no se puede recuperar.`;
  return (
    `"${c.titulo}" deja de verse en Novedades y desaparece de la campanita de las tiendas.` +
    (c.automatico ? "" : " Sigue contando para el cupo del día en que lo enviaste.")
  );
}

function Filtro<T extends string>(p: {
  etiqueta: string;
  todos: string;
  valor: T | null;
  opciones: T[];
  textos: Record<T, string>;
  onChange: (v: T | null) => void;
}) {
  return (
    <Select
      aria-label={p.etiqueta}
      placeholder={p.todos}
      size="sm"
      variant="bordered"
      className="w-44"
      selectedKeys={p.valor ? [p.valor] : []}
      onSelectionChange={(keys) => p.onChange(([...keys][0] as T | undefined) ?? null)}
    >
      {p.opciones.map((o) => (
        <SelectItem key={o}>{p.textos[o]}</SelectItem>
      ))}
    </Select>
  );
}

export function ComunicadosTab() {
  const { puedeEscribir } = usePermisoComunicados();
  const { data: cupo } = useCupo();
  const refrescar = useRefrescarComunicados();
  const [estado, setEstado] = useState<EstadoComunicado | null>(null);
  const [tipo, setTipo] = useState<TipoComunicado | null>(null);
  /** `"nuevo"`, el id que se edita o `null` (cerrado). */
  const [abierto, setAbierto] = useState<"nuevo" | number | null>(null);
  const [pedida, setPedida] = useState<{ accion: Accion; comunicado: Comunicado } | null>(null);
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sinManuales = cupo !== undefined && cupo.limite <= 0;

  const pedirAccion = (accion: Accion, comunicado: Comunicado) => {
    setError(null);
    setPedida({ accion, comunicado });
  };

  const confirmar = async () => {
    if (!pedida || enCurso) return;
    const { accion, comunicado } = pedida;
    setEnCurso(true);
    setError(null);
    try {
      if (accion === "BORRAR") await borrarComunicado(comunicado.id);
      else await accionComunicado({ id: comunicado.id, accion });
      addToast({ title: TEXTOS_ACCION[accion].listo, color: "success" });
      setPedida(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar la acción");
    } finally {
      setEnCurso(false);
      refrescar();
    }
  };

  const acciones = (c: ComunicadoRow) => {
    if (!puedeEscribir) return null;
    const boton = (texto: string, onPress: () => void, peligro = false) => (
      <Button
        size="sm"
        variant="flat"
        color={peligro ? "danger" : "default"}
        onPress={onPress}
        aria-label={`${texto}: ${c.titulo}`}
      >
        {texto}
      </Button>
    );
    if (c.estado === "ENVIADO") return boton("Retirar", () => pedirAccion("RETIRAR", c), true);
    if (c.automatico || c.estado === "RETIRADO") return null;
    return (
      <>
        {boton(c.estado === "PROGRAMADO" ? "Editar o cambiar día" : "Editar", () => setAbierto(c.id))}
        {c.estado === "PROGRAMADO"
          ? boton("Cancelar envío", () => pedirAccion("CANCELAR", c), true)
          : boton("Borrar", () => pedirAccion("BORRAR", c), true)}
      </>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {cupo && (
        <p className="text-sm text-slate-600">
          <strong className="text-slate-900">{textoCupo(cupo)}</strong>
          {cupo.limite > 0
            ? ` · Tu plan incluye ${plural(cupo.limite, "comunicado", "comunicados")} por día.`
            : ": productos nuevos y reposición."}
        </p>
      )}

      <GenericCrud<ComunicadoRow>
        apiPath={URL_COMUNICADOS}
        queryKey={COMUNICADOS_QUERY_KEY}
        searchPlaceholder="Buscar por título"
        transformer={aFilas}
        columns={COLUMNAS}
        defaultVisibleUidsMobile={["titulo", "estado", "acciones"]}
        showNewButton={puedeEscribir}
        newButtonText="Nuevo comunicado"
        newButtonDisabled={sinManuales}
        newButtonDisabledMessage="Tu plan solo incluye avisos automáticos"
        onNewClick={() => setAbierto("nuevo")}
        showEditInPreview={false}
        getApiExtraParams={() => ({ ...(estado ? { estado } : {}), ...(tipo ? { tipo } : {}) })}
        toolbarExtraContent={
          <div className="flex flex-wrap items-center gap-2">
            <Filtro
              etiqueta="Filtrar por estado"
              todos="Todos los estados"
              valor={estado}
              opciones={ESTADOS}
              textos={TEXTO_ESTADO}
              onChange={setEstado}
            />
            <Filtro
              etiqueta="Filtrar por tipo"
              todos="Todos los tipos"
              valor={tipo}
              opciones={TIPOS}
              textos={TEXTO_TIPO}
              onChange={setTipo}
            />
          </div>
        }
        getRowPreviewTitle={() => "Comunicado"}
        renderRowPreview={(c) => (
          <div className="flex flex-col gap-3">
            <VistaPreviaComunicado
              tipo={c.tipo}
              titulo={c.titulo}
              mensaje={c.mensaje}
              imagenUrl={c.imagenUrl}
              articulos={c.articulos}
            />
            <p className="text-sm text-slate-600">
              {TEXTO_ESTADO[c.estado]} · {textoAudiencia(c.audiencia, c.audienciaRefs)}
            </p>
            {c.estado === "PROGRAMADO" && (
              <p className="text-sm text-slate-600">{textoFecha(c)} a la mañana, desde las 8:00.</p>
            )}
            {c.metricas && (
              <p className="text-sm text-slate-600">
                {plural(c.metricas.alcanzados, "alcanzado", "alcanzados")} ·{" "}
                {plural(c.metricas.leidos, "leído", "leídos")} · {plural(c.metricas.clics, "clic", "clics")} ·{" "}
                {plural(c.metricas.pedidos, "pedido", "pedidos")} en 7 días
              </p>
            )}
          </div>
        )}
        renderCell={(c, columna, { onPreview }) => {
          switch (columna) {
            case "titulo":
              return (
                <div className="flex min-w-[140px] flex-col whitespace-normal">
                  <span className="break-words font-semibold text-slate-800">{c.titulo}</span>
                  <span className="text-[11px] text-slate-400">
                    {TEXTO_TIPO[c.tipo]}
                    {c.automatico && " · Automático"}
                  </span>
                </div>
              );
            case "estado":
              return (
                <Chip size="sm" variant="flat" color={COLOR_ESTADO[c.estado]}>
                  {TEXTO_ESTADO[c.estado]}
                </Chip>
              );
            case "fecha":
              return <span className="text-sm text-slate-600">{textoFecha(c)}</span>;
            case "alcanzados":
            case "leidos":
            case "clics":
            case "pedidos":
              return <span className="text-sm text-slate-600">{c.metricas?.[columna] ?? "—"}</span>;
            case "acciones":
              return (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button size="sm" variant="flat" onPress={() => onPreview?.(c)} aria-label={`Ver: ${c.titulo}`}>
                    Ver
                  </Button>
                  {acciones(c)}
                </div>
              );
            default:
              return null;
          }
        }}
      />

      <ComunicadoModal
        isOpen={abierto !== null}
        comunicadoId={typeof abierto === "number" ? abierto : null}
        onClose={() => setAbierto(null)}
      />

      <ConfirmarAccionModal
        isOpen={pedida !== null}
        titulo={pedida ? TEXTOS_ACCION[pedida.accion].titulo : ""}
        descripcion={pedida ? descripcionAccion(pedida.accion, pedida.comunicado) : ""}
        textoConfirmar={pedida ? TEXTOS_ACCION[pedida.accion].boton : ""}
        isLoading={enCurso}
        error={error}
        onConfirmar={confirmar}
        onClose={() => setPedida(null)}
      />
    </div>
  );
}
