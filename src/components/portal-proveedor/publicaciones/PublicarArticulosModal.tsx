"use client";

/**
 * "Publicar artículos" (SPEC-PROV-004, D9, PD8): se buscan y eligen varios artículos y se
 * publican con una configuración común. Con `preseleccion` (la acción masiva de la tabla
 * de Artículos) no hay buscador: se publican esos. Al terminar, un toast con lo publicado
 * y, si hay artículos rechazados, su lista con el motivo dentro del modal. "Avisar a mis
 * seguidores" (SPEC-PROV-012, D9) arranca siempre apagada.
 */
import { useState } from "react";
import {
  Button,
  Checkbox,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
  addToast,
} from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, PackagePlus, Search } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { modalMotionProps } from "@/lib/motionConfig";
import { MAXIMO_POR_LOTE, MOTIVOS } from "@/lib/marketplace/publicacion";
import { ConfiguracionPublicacionForm } from "./ConfiguracionPublicacionForm";
import {
  CONFIGURACION_INICIAL,
  aConfiguracionApi,
  erroresConfiguracion,
  hayErrores,
  type ValoresConfiguracion,
} from "./configuracion";
import { inputClassNames, modalClassNames } from "./modalEstilos";
import { usePublicarArticulos, type ResultadoAlta } from "./usePublicaciones";

/** Un artículo para publicar: lo mínimo para mostrarlo y mandar su id. */
export interface ArticuloElegible {
  id: number;
  descripcion: string;
}

/** Artículo del listado de `/api/productos` (solo lo que se usa acá). */
interface ArticuloBuscado {
  Id: number;
  Descripcion: string;
  CodigoBarra?: string | null;
  Foto?: string | null;
  TipoVenta?: string;
  EsCombo?: boolean;
  Marca?: { Descripcion: string } | null;
}

const LIMITE_BUSQUEDA = 20;

async function buscarArticulos(q: string): Promise<ArticuloBuscado[]> {
  const params = new URLSearchParams({ limit: String(LIMITE_BUSQUEDA), page: "1", tipo: "articulo" });
  if (q) params.set("q", q);
  const res = await fetch(`/api/productos?${params.toString()}`);
  if (!res.ok) throw new Error("No pudimos cargar tus artículos");
  const json = await res.json();
  return Array.isArray(json.data) ? json.data : [];
}

/** Por peso o combo no se publica todavía (Q2). */
const noSePublica = (a: ArticuloBuscado) => (a.TipoVenta ?? "UNIDAD") !== "UNIDAD" || !!a.EsCombo;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Artículos ya elegidos (desde la tabla de Artículos): sin buscador. */
  preseleccion?: ArticuloElegible[];
  /** Se llama al terminar con al menos una publicación (p. ej. para limpiar la selección). */
  onPublicado?: () => void;
}

function Contenido({
  onClose,
  preseleccion,
  onPublicado,
}: Omit<Props, "isOpen">) {
  const publicar = usePublicarArticulos();
  const [busqueda, setBusqueda] = useState("");
  const q = useDebounce(busqueda.trim(), 300);
  const [elegidos, setElegidos] = useState<ArticuloElegible[]>(preseleccion ?? []);
  const [valores, setValores] = useState<ValoresConfiguracion>(CONFIGURACION_INICIAL);
  const [avisar, setAvisar] = useState(false);
  const [resultado, setResultado] = useState<ResultadoAlta | null>(null);
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const conBuscador = preseleccion === undefined;

  const { data: encontrados = [], isLoading, isError } = useQuery({
    queryKey: ["publicaciones-buscar-articulos", q],
    queryFn: () => buscarArticulos(q),
    enabled: conBuscador,
  });

  const estaElegido = (id: number) => elegidos.some((e) => e.id === id);
  const alternar = (a: ArticuloBuscado) =>
    setElegidos((previos) =>
      previos.some((e) => e.id === a.Id)
        ? previos.filter((e) => e.id !== a.Id)
        : [...previos, { id: a.Id, descripcion: a.Descripcion }],
    );

  const excedeLote = elegidos.length > MAXIMO_POR_LOTE;
  const puedePublicar =
    elegidos.length > 0 && !excedeLote && !hayErrores(erroresConfiguracion(valores));

  const confirmar = async () => {
    setMensajeError(null);
    try {
      const datos = {
        articuloIds: elegidos.map((e) => e.id),
        configuracion: aConfiguracionApi(valores),
        ...(avisar ? { avisarSeguidores: true } : {}),
      };
      const r = await publicar.mutateAsync(datos);
      addToast({
        title: plural(r.publicadas, "publicado", "publicados"),
        description:
          r.yaPublicadas > 0
            ? `${plural(r.yaPublicadas, "ya estaba publicado", "ya estaban publicados")}.`
            : undefined,
        color: r.publicadas > 0 ? "success" : "warning",
      });
      if (r.publicadas > 0) onPublicado?.();
      if (r.rechazadas.length > 0) setResultado(r);
      else onClose();
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudieron publicar los artículos");
    }
  };

  if (resultado) {
    return (
      <>
        <ModalHeader className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 shrink-0">
            <AlertTriangle size={18} strokeWidth={2.5} aria-hidden />
          </div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">
            Resultado de la publicación
          </span>
        </ModalHeader>
        <ModalBody>
          <p className="text-sm text-slate-700">
            {plural(resultado.publicadas, "publicado", "publicados")}
            {resultado.yaPublicadas > 0 &&
              ` · ${plural(resultado.yaPublicadas, "ya estaba publicado", "ya estaban publicados")}`}
          </p>
          <div>
            <p className="text-sm font-bold text-slate-800">
              {plural(resultado.rechazadas.length, "artículo no se pudo publicar", "artículos no se pudieron publicar")}
            </p>
            <ul aria-label="Artículos rechazados" className="mt-2 flex flex-col gap-1.5">
              {resultado.rechazadas.map((r) => (
                <li
                  key={r.articuloId}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm"
                >
                  <span className="font-semibold text-slate-800">
                    {r.descripcion ?? `Artículo ${r.articuloId}`}
                  </span>
                  <span className="block text-xs text-amber-700">{r.motivo}</span>
                </li>
              ))}
            </ul>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button className="modal-primary-action font-semibold" onPress={onClose}>
            Listo
          </Button>
        </ModalFooter>
      </>
    );
  }

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-[#67afc3]/15 text-[#67afc3] shrink-0">
          <PackagePlus size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">
            {conBuscador ? "Publicar artículos" : "Publicar para clientes"}
          </span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            {conBuscador
              ? "Elegí los artículos y cómo los ven tus tiendas."
              : `${plural(elegidos.length, "artículo elegido", "artículos elegidos")}. Elegí cómo los ven tus tiendas.`}
          </p>
        </div>
      </ModalHeader>

      <ModalBody className="gap-5">
        {conBuscador && (
          <section aria-label="Artículos" className="flex flex-col gap-3">
            <Input
              aria-label="Buscar artículos"
              placeholder="Buscar por nombre o código de barras…"
              startContent={<Search size={16} className="text-slate-400" aria-hidden />}
              value={busqueda}
              onValueChange={setBusqueda}
              isClearable
              onClear={() => setBusqueda("")}
              classNames={inputClassNames}
            />

            {elegidos.length > 0 && (
              <div className="flex flex-wrap gap-1.5" aria-label="Artículos elegidos">
                {elegidos.map((e) => (
                  <Chip
                    key={e.id}
                    size="sm"
                    variant="flat"
                    color="primary"
                    onClose={() => setElegidos((previos) => previos.filter((x) => x.id !== e.id))}
                  >
                    {e.descripcion}
                  </Chip>
                ))}
              </div>
            )}

            <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
              {isLoading && (
                <div className="flex justify-center p-4">
                  <Spinner size="sm" aria-label="Cargando artículos" />
                </div>
              )}
              {isError && (
                <p role="alert" className="p-3 text-sm text-red-600">
                  No pudimos cargar tus artículos. Probá de nuevo.
                </p>
              )}
              {!isLoading && !isError && encontrados.length === 0 && (
                <p className="p-3 text-sm text-slate-500">No encontramos artículos con esa búsqueda.</p>
              )}
              {encontrados.map((a) => {
                const bloqueado = noSePublica(a);
                return (
                  <div key={a.Id} className="px-3 py-2">
                    <Checkbox
                      isSelected={estaElegido(a.Id)}
                      onValueChange={() => alternar(a)}
                      isDisabled={bloqueado}
                      size="sm"
                    >
                      <span className="text-sm font-medium text-slate-800">{a.Descripcion}</span>
                      <span className="block text-[11px] text-slate-400">
                        {[a.Marca?.Descripcion, a.CodigoBarra].filter(Boolean).join(" · ")}
                      </span>
                      {bloqueado && (
                        <span className="block text-[11px] text-amber-600">{MOTIVOS.SOLO_UNIDAD}</span>
                      )}
                    </Checkbox>
                  </div>
                );
              })}
            </div>
            {excedeLote && (
              <p role="alert" className="text-sm text-red-600">
                Podés publicar hasta {MAXIMO_POR_LOTE} artículos a la vez.
              </p>
            )}
          </section>
        )}

        <section aria-label="Configuración">
          <p className="mb-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Configuración común
          </p>
          <ConfiguracionPublicacionForm valores={valores} onChange={setValores} isDisabled={publicar.isPending} />
        </section>

        <Checkbox
          isSelected={avisar}
          onValueChange={setAvisar}
          isDisabled={publicar.isPending}
          classNames={{ base: "items-start", label: "text-sm" }}
        >
          <span className="font-semibold text-slate-800">Avisar a mis seguidores</span>
          <span className="block text-xs text-slate-500">
            Mañana a la mañana les llega un solo aviso con todos los productos nuevos. Los pausados
            esperan a que los actives.
          </span>
        </Checkbox>

        {mensajeError && (
          <p role="alert" className="text-sm text-red-600">
            {mensajeError}
          </p>
        )}
      </ModalBody>

      <ModalFooter>
        <Button variant="flat" onPress={onClose} isDisabled={publicar.isPending}>
          Cancelar
        </Button>
        <Button
          className="modal-primary-action font-semibold"
          onPress={confirmar}
          isLoading={publicar.isPending}
          isDisabled={!puedePublicar}
        >
          {elegidos.length > 0
            ? `Publicar ${plural(elegidos.length, "artículo", "artículos")}`
            : "Publicar"}
        </Button>
      </ModalFooter>
    </>
  );
}

export function PublicarArticulosModal({ isOpen, onClose, preseleccion, onPublicado }: Props) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames()}
    >
      <ModalContent>
        <Contenido onClose={onClose} preseleccion={preseleccion} onPublicado={onPublicado} />
      </ModalContent>
    </Modal>
  );
}
