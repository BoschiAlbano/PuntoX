"use client";

/**
 * Crear o editar un comunicado (SPEC-PROV-012, D4 a D6, D8). Dos pasos en el mismo modal: se
 * escribe y se revisa. La revisión muestra cómo lo ve la tienda, a cuántas llega y el cupo, y es
 * la confirmación del envío, porque después no se edita.
 *
 * Enviar y programar son dos pedidos (guardar y después la acción): si falla el segundo se recuerda
 * el id del borrador, así reintentar no crea otro. Un error nunca borra lo escrito.
 */
import { useId, useRef, useState, type RefObject } from "react";
import Image from "next/image";
import {
  Button,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Radio,
  RadioGroup,
  Select,
  SelectItem,
  Spinner,
  Textarea,
  addToast,
} from "@heroui/react";
import { ImagePlus, Megaphone, Users } from "lucide-react";
import { BuscadorAsync } from "@/components/portal-proveedor/pedidos/BuscadorAsync";
import { inputClassNames, modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import type { PublicacionFila } from "@/components/portal-proveedor/publicaciones/usePublicaciones";
import { modalMotionProps } from "@/lib/motionConfig";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import {
  ARTICULOS_COMUNICADO_MAX,
  MENSAJE_COMUNICADO_MAX,
  TIPOS_COMUNICADO_MANUAL,
  TITULO_COMUNICADO_MAX,
  borradorComunicadoSchema,
} from "@/lib/validations/comunicados.schema";
import { SelectorAudiencia, type RefsPorAudiencia } from "./SelectorAudiencia";
import {
  DIAS_MAX_PROGRAMAR,
  MOTIVO_SIN_CLIENTES,
  MOTIVO_SIN_TIENDAS,
  TEXTO_TIPO,
  plural,
  textoAudiencia,
  textoCupo,
  textoDia,
  type ArticuloEnlazado,
  type AudienciaManual,
  type Comunicado,
  type EstadoComunicado,
  type TipoManual,
} from "./tipos";
import {
  accionComunicado,
  guardarComunicado,
  subirImagen,
  useAlcance,
  useComunicado,
  useCupo,
  useRefrescarComunicados,
  type CuerpoComunicado,
} from "./useComunicados";
import { VistaPreviaComunicado } from "./VistaPreviaComunicado";

const TIPOS_IMAGEN = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES_IMAGEN = 4 * 1024 * 1024;

type Cuando = "ENVIAR" | "PROGRAMAR";
type CampoConError = "titulo" | "mensaje" | "audienciaRefIds" | "fecha";

/** Solo lo que una tienda puede ver: ni pausados ni dados de baja. */
async function buscarPublicados(q: string): Promise<PublicacionFila[]> {
  const params = new URLSearchParams({ limit: "30", page: "1" });
  if (q) params.set("q", q);
  const res = await fetch(`/api/portal-proveedor/publicaciones?${params.toString()}`, { credentials: "include" });
  if (!res.ok) throw new Error("No se pudieron cargar los artículos");
  const { data } = (await res.json()) as { data?: PublicacionFila[] };
  return (data ?? []).filter((p) => p.visibilidad !== "PAUSADA" && !p.articulo.dadoDeBaja);
}

interface PropsContenido {
  onClose: () => void;
  /** Mientras guarda o envía, el modal no se puede cerrar con la cruz. */
  trabajando: RefObject<boolean>;
}

function Formulario({ inicial, onClose, trabajando }: PropsContenido & { inicial: Comunicado | null }) {
  const refrescar = useRefrescarComunicados();
  const cupoQuery = useCupo();
  const inputImagen = useRef<HTMLInputElement>(null);
  const idAyudaImagen = useId();

  const [tipo, setTipo] = useState<TipoManual>((inicial?.tipo as TipoManual | undefined) ?? "AVISO");
  const [titulo, setTitulo] = useState(inicial?.titulo ?? "");
  const [mensaje, setMensaje] = useState(inicial?.mensaje ?? "");
  const [imagen, setImagen] = useState<{ path: string; url: string } | null>(
    inicial?.imagenPath ? { path: inicial.imagenPath, url: inicial.imagenUrl ?? "" } : null,
  );
  const [subiendo, setSubiendo] = useState(false);
  const [errorImagen, setErrorImagen] = useState<string | null>(null);
  const [articulos, setArticulos] = useState<ArticuloEnlazado[]>(inicial?.articulos ?? []);
  const [audiencia, setAudiencia] = useState<AudienciaManual>(
    (inicial?.audiencia as AudienciaManual | undefined) ?? "SEGUIDORES",
  );
  const [refs, setRefs] = useState<RefsPorAudiencia>(() => ({
    LOCALIDADES: inicial?.audiencia === "LOCALIDADES" ? inicial.audienciaRefs : [],
    ZONAS: inicial?.audiencia === "ZONAS" ? inicial.audienciaRefs : [],
    LISTA_PRECIO: inicial?.audiencia === "LISTA_PRECIO" ? inicial.audienciaRefs : [],
  }));
  const [fecha, setFecha] = useState(inicial?.fechaProgramada ?? "");
  const [cuandoElegido, setCuandoElegido] = useState<Cuando>(
    inicial?.estado === "PROGRAMADO" ? "PROGRAMAR" : "ENVIAR",
  );

  /** Lo que ya está en el servidor. Se completa al guardar, aunque después falle el envío. */
  const [guardado, setGuardado] = useState<{ id: number; estado: EstadoComunicado; fecha: string | null } | null>(
    inicial && { id: inicial.id, estado: inicial.estado, fecha: inicial.fechaProgramada },
  );
  /** Qué se está revisando; `null` = escribiendo. */
  const [revisando, setRevisando] = useState<Cuando | null>(null);
  const [enCurso, setEnCurso] = useState<Cuando | "BORRADOR" | null>(null);
  const [errores, setErrores] = useState<Partial<Record<CampoConError, string>>>({});
  const [error, setError] = useState<string | null>(null);

  const hoy = fechaArgentina(new Date());
  const desde = sumarDias(hoy, 1);
  const hasta = sumarDias(hoy, DIAS_MAX_PROGRAMAR);
  const programado = guardado?.estado === "PROGRAMADO";
  const mismaFecha = programado && fecha === guardado.fecha;

  // Uno programado para hoy ya ocupa su lugar en el cupo: el servidor no lo cuenta contra sí mismo
  const cupo = cupoQuery.data && {
    limite: cupoQuery.data.limite,
    quedan: Math.max(
      0,
      cupoQuery.data.limite - cupoQuery.data.usados + (programado && guardado.fecha === hoy ? 1 : 0),
    ),
  };
  const sinManuales = cupo !== undefined && cupo.limite <= 0;
  const sinCupoHoy = cupo !== undefined && cupo.quedan <= 0;
  const cuando: Cuando = sinCupoHoy ? "PROGRAMAR" : cuandoElegido;

  const refsElegidas = audiencia === "SEGUIDORES" || audiencia === "CLIENTES" ? [] : refs[audiencia];
  const audienciaCompleta = audiencia === "SEGUIDORES" || audiencia === "CLIENTES" || refsElegidas.length > 0;
  const alcance = useAlcance({ tipo, audiencia, refIds: refsElegidas.map((r) => r.id) }, audienciaCompleta);
  // El aviso de una promoción les llega solo a clientes, igual que en el envío (SPEC-PROV-013 D11)
  const dePromocion = inicial?.dePromocion ?? false;
  const tiendas = dePromocion ? alcance.data?.clientes : alcance.data?.tiendas;
  const motivoSinTiendas = dePromocion ? MOTIVO_SIN_CLIENTES : MOTIVO_SIN_TIENDAS[audiencia];
  const alcanceListo = tiendas !== undefined && !alcance.isFetching && !alcance.isError;

  const cuerpo: CuerpoComunicado = {
    tipo,
    titulo: titulo.trim(),
    mensaje: mensaje.trim(),
    imagenPath: imagen?.path ?? null,
    articuloIds: articulos.map((a) => a.id),
    audiencia,
    audienciaRefIds: refsElegidas.map((r) => r.id),
  };

  const limpiarError = (campo: CampoConError) => {
    setErrores((previos) => ({ ...previos, [campo]: undefined }));
    setError(null);
  };

  /** Marca los campos con problemas. `true` si se puede guardar. */
  const validar = (conFecha: boolean): boolean => {
    const nuevos: Partial<Record<CampoConError, string>> = {};
    let general: string | null = null;
    const r = borradorComunicadoSchema.safeParse(cuerpo);
    for (const problema of r.success ? [] : r.error.issues) {
      const campo = problema.path[0];
      if (campo === "titulo" || campo === "mensaje") nuevos[campo] ??= problema.message;
      else if (campo === "audienciaRefIds") {
        nuevos.audienciaRefIds ??= refsElegidas.length === 0 ? "Elegí al menos una opción" : problema.message;
      } else general ??= problema.message;
    }
    if (conFecha && !mismaFecha && (!fecha || fecha < desde || fecha > hasta)) {
      nuevos.fecha = `Elegí un día desde mañana y hasta ${DIAS_MAX_PROGRAMAR} días para adelante`;
    }
    setErrores(nuevos);
    const valido = Object.keys(nuevos).length === 0 && general === null;
    setError(valido ? null : (general ?? "Revisá los datos marcados"));
    return valido;
  };

  const elegirImagen = async (archivo: File | undefined) => {
    if (!archivo) return;
    setErrorImagen(null);
    if (!TIPOS_IMAGEN.includes(archivo.type)) {
      setErrorImagen("La imagen tiene que ser PNG, JPG o WebP");
      return;
    }
    if (archivo.size > MAX_BYTES_IMAGEN) {
      setErrorImagen("La imagen no puede superar los 4 MB");
      return;
    }
    setSubiendo(true);
    try {
      setImagen(await subirImagen(archivo));
    } catch (e) {
      setErrorImagen(e instanceof Error ? e.message : "No se pudo subir la imagen");
    } finally {
      setSubiendo(false);
    }
  };

  const revisar = () => {
    if (!validar(cuando === "PROGRAMAR")) return;
    if (cuando === "ENVIAR" && tiendas === 0) {
      setError(`No le llega a ninguna tienda. ${motivoSinTiendas}`);
      return;
    }
    // El número que se confirma es el de este momento
    void alcance.refetch();
    void cupoQuery.refetch();
    setRevisando(cuando);
  };

  const ejecutar = async (que: Cuando | "BORRADOR") => {
    if (enCurso || (que === "BORRADOR" && !validar(false))) return;
    setEnCurso(que);
    trabajando.current = true;
    setError(null);
    let seGuardo = false;
    try {
      const { id, estado } = await guardarComunicado(guardado?.id ?? null, cuerpo);
      seGuardo = true;
      setGuardado({ id, estado, fecha: guardado?.fecha ?? null });

      if (que === "ENVIAR") {
        const { alcanzados = 0, pendientes = 0 } = await accionComunicado({ id, accion: "ENVIAR" });
        addToast({
          title: "Comunicado enviado",
          description:
            `Le llega a ${plural(alcanzados, "tienda", "tiendas")}.` +
            (pendientes > 0 ? ` Faltan ${plural(pendientes, "aviso", "avisos")}: se completan solos.` : ""),
          color: "success",
        });
      } else if (que === "PROGRAMAR") {
        if (!mismaFecha) await accionComunicado({ id, accion: "PROGRAMAR", fecha });
        addToast({
          title: programado ? "Cambios guardados" : "Comunicado programado",
          description: `Sale el ${textoDia(fecha)} a la mañana, desde las 8:00.`,
          color: "success",
        });
      } else {
        addToast({ title: "Borrador guardado", color: "success" });
      }
      refrescar();
      onClose();
    } catch (e) {
      const motivo = e instanceof Error ? e.message : "No se pudo completar la acción";
      setError(seGuardo ? `${motivo.replace(/\.$/, "")}. Lo que escribiste quedó guardado.` : motivo);
      setRevisando(null);
      setEnCurso(null);
      refrescar();
    } finally {
      trabajando.current = false;
    }
  };

  const bloqueAlcance = (
    <div
      aria-live="polite"
      className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700"
    >
      <Users size={18} className="mt-0.5 shrink-0 text-[#67afc3]" aria-hidden />
      <div className="min-w-0">
        {!audienciaCompleta ? (
          <p>Elegí al menos una opción para ver a cuántas tiendas llega.</p>
        ) : alcance.isFetching ? (
          <p>Calculando a cuántas tiendas llega…</p>
        ) : alcance.isError || tiendas === undefined ? (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert">{alcance.error?.message ?? "No pudimos calcular a cuántas tiendas llega"}.</p>
            <Button size="sm" variant="flat" onPress={() => void alcance.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : tiendas === 0 ? (
          <>
            <p className="font-bold text-amber-700">No le llega a ninguna tienda</p>
            <p>{motivoSinTiendas}</p>
          </>
        ) : (
          <p>
            <strong>Le llega a {plural(tiendas, "tienda", "tiendas")}</strong>
            {` (${plural(alcance.data?.clientes ?? 0, "cliente", "clientes")})`}
          </p>
        )}
        {cupo ? (
          <p className="text-slate-500">{textoCupo(cupo)}</p>
        ) : cupoQuery.isError ? (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert">{cupoQuery.error.message}.</p>
            <Button size="sm" variant="flat" onPress={() => void cupoQuery.refetch()}>
              Ver mi cupo
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );

  const encabezado = (texto: string) => (
    <ModalHeader className="flex items-center gap-3">
      <div className="shrink-0 rounded-xl bg-[#67afc3]/15 p-2 text-[#67afc3]">
        <Megaphone size={18} strokeWidth={2.5} aria-hidden />
      </div>
      <span className="text-lg font-extrabold leading-none text-slate-800">{texto}</span>
    </ModalHeader>
  );

  /** Va en el pie, que siempre está a la vista: el cuerpo se desplaza. */
  const mensajeError = error && (
    <p role="alert" className="w-full text-sm text-red-600">
      {error}
    </p>
  );

  if (revisando) {
    const envia = revisando === "ENVIAR";
    return (
      <>
        {encabezado(envia ? "¿Enviar el comunicado?" : "Revisá el comunicado")}
        <ModalBody className="gap-4">
          <VistaPreviaComunicado
            tipo={tipo}
            titulo={cuerpo.titulo}
            mensaje={cuerpo.mensaje}
            imagenUrl={imagen?.url || null}
            articulos={articulos}
          />
          <p className="text-sm text-slate-600">{textoAudiencia(audiencia, refsElegidas)}</p>
          {bloqueAlcance}
          <p className="text-sm font-semibold text-slate-800">
            {envia
              ? "Una vez enviado no se puede editar: solo retirarlo."
              : `Sale el ${textoDia(fecha)} a la mañana, desde las 8:00. Hasta que salga lo podés editar o cancelar.`}
          </p>
        </ModalBody>
        <ModalFooter className="flex-wrap">
          {mensajeError}
          <Button variant="flat" onPress={() => setRevisando(null)} isDisabled={enCurso !== null}>
            Volver a editar
          </Button>
          <Button
            className="modal-primary-action font-semibold"
            onPress={() => ejecutar(revisando)}
            isLoading={enCurso !== null}
            isDisabled={!alcanceListo || (envia && (tiendas === 0 || !cupo || sinCupoHoy))}
          >
            {envia ? "Enviar ahora" : mismaFecha ? "Guardar cambios" : "Programar"}
          </Button>
        </ModalFooter>
      </>
    );
  }

  const ocupado = enCurso !== null;
  return (
    <>
      {encabezado(inicial ? "Editar comunicado" : "Nuevo comunicado")}
      <ModalBody className="gap-5">
        <Select
          label="Tipo"
          variant="bordered"
          disallowEmptySelection
          selectedKeys={[tipo]}
          onSelectionChange={(keys) => {
            const clave = [...keys][0];
            if (clave) setTipo(String(clave) as TipoManual);
          }}
          isDisabled={ocupado}
        >
          {TIPOS_COMUNICADO_MANUAL.map((t) => (
            <SelectItem key={t}>{TEXTO_TIPO[t]}</SelectItem>
          ))}
        </Select>
        <Input
          label="Título"
          placeholder="No hay reparto el lunes"
          value={titulo}
          onValueChange={(v) => {
            setTitulo(v);
            limpiarError("titulo");
          }}
          maxLength={TITULO_COMUNICADO_MAX}
          description={`${titulo.length}/${TITULO_COMUNICADO_MAX}`}
          isInvalid={!!errores.titulo}
          errorMessage={errores.titulo}
          isDisabled={ocupado}
          classNames={inputClassNames}
        />
        <Textarea
          label="Mensaje"
          placeholder="Contales a tus tiendas la novedad"
          value={mensaje}
          onValueChange={(v) => {
            setMensaje(v);
            limpiarError("mensaje");
          }}
          maxLength={MENSAJE_COMUNICADO_MAX}
          description={`${mensaje.length}/${MENSAJE_COMUNICADO_MAX}`}
          minRows={3}
          isInvalid={!!errores.mensaje}
          errorMessage={errores.mensaje}
          isDisabled={ocupado}
          classNames={inputClassNames}
        />

        <section aria-label="Imagen" className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-slate-700">Imagen (opcional)</p>
          <div className="flex flex-wrap items-center gap-3">
            {imagen && (
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                {imagen.url && (
                  <Image src={imagen.url} alt="Imagen elegida" fill unoptimized className="object-contain" />
                )}
              </div>
            )}
            <input
              ref={inputImagen}
              type="file"
              accept={TIPOS_IMAGEN.join(",")}
              aria-label="Elegir imagen"
              aria-describedby={idAyudaImagen}
              className="hidden"
              onChange={(e) => {
                const archivo = e.target.files?.[0];
                // Permite volver a elegir el mismo archivo después de un error
                e.target.value = "";
                void elegirImagen(archivo);
              }}
            />
            <Button
              size="sm"
              variant="flat"
              startContent={subiendo ? undefined : <ImagePlus size={16} aria-hidden />}
              isLoading={subiendo}
              isDisabled={ocupado}
              onPress={() => inputImagen.current?.click()}
            >
              {imagen ? "Cambiar imagen" : "Subir imagen"}
            </Button>
            {imagen && !subiendo && (
              <Button size="sm" variant="light" color="danger" isDisabled={ocupado} onPress={() => setImagen(null)}>
                Quitar imagen
              </Button>
            )}
          </div>
          <p id={idAyudaImagen} className="text-xs text-slate-500">
            PNG, JPG o WebP, hasta 4 MB.
          </p>
          {errorImagen && (
            <p role="alert" className="text-sm text-red-600">
              {errorImagen}
            </p>
          )}
        </section>

        <section aria-label="Artículos" className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-slate-700">
            Artículos (opcional, {articulos.length} de {ARTICULOS_COMUNICADO_MAX})
          </p>
          <BuscadorAsync<PublicacionFila>
            etiqueta="Buscar artículo publicado"
            placeholder="Buscar por nombre o código de barras"
            queryKey="comunicados-buscar-publicaciones"
            buscar={buscarPublicados}
            idDe={(p) => p.articulo.id}
            excluirIds={articulos.map((a) => a.id)}
            isDisabled={ocupado || articulos.length >= ARTICULOS_COMUNICADO_MAX}
            renderOpcion={(p) => (
              <span className="flex flex-col">
                <span className="font-semibold text-slate-800">{p.articulo.descripcion}</span>
                <span className="text-[11px] text-slate-400">
                  {p.visibilidad === "PUBLICA" ? "Público" : "Solo para clientes"}
                </span>
              </span>
            )}
            onElegir={(p) =>
              setArticulos((previos) => [
                ...previos,
                { id: p.articulo.id, descripcion: p.articulo.descripcion },
              ])
            }
          />
          {articulos.length > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Artículos elegidos">
              {articulos.map((a) => (
                <Chip
                  key={a.id}
                  size="sm"
                  variant="flat"
                  color="primary"
                  onClose={
                    ocupado ? undefined : () => setArticulos((previos) => previos.filter((x) => x.id !== a.id))
                  }
                >
                  {a.descripcion}
                </Chip>
              ))}
            </div>
          )}
          <p className="text-xs text-slate-500">A quien no es tu cliente solo le aparecen los públicos.</p>
        </section>

        <section aria-label="Audiencia" className="flex flex-col gap-3">
          <SelectorAudiencia
            audiencia={audiencia}
            refs={refs}
            onAudiencia={(a) => {
              setAudiencia(a);
              limpiarError("audienciaRefIds");
            }}
            onRefs={(a, r) => {
              setRefs((previas) => ({ ...previas, [a]: r }));
              limpiarError("audienciaRefIds");
            }}
            isDisabled={ocupado}
          />
          {dePromocion && (
            <p className="text-xs text-slate-500">
              Es el aviso de una promoción: les llega solo a tus clientes, aunque elijas todos tus seguidores.
            </p>
          )}
          {errores.audienciaRefIds && (
            <p role="alert" className="text-sm text-red-600">
              {errores.audienciaRefIds}
            </p>
          )}
          {bloqueAlcance}
        </section>

        {!sinManuales && (
          <section aria-label="Cuándo sale" className="flex flex-col gap-3">
            <RadioGroup
              label="¿Cuándo sale?"
              value={cuando}
              onValueChange={(v) => {
                setCuandoElegido(v as Cuando);
                limpiarError("fecha");
              }}
              isDisabled={ocupado}
              classNames={{ label: "text-sm font-semibold text-slate-700" }}
            >
              <Radio
                value="ENVIAR"
                isDisabled={sinCupoHoy}
                description={sinCupoHoy ? "Ya no te quedan por hoy: programalo para otro día" : undefined}
              >
                Enviar ahora
              </Radio>
              <Radio value="PROGRAMAR" description="Sale a la mañana, desde las 8:00">
                Programar para un día
              </Radio>
            </RadioGroup>
            {cuando === "PROGRAMAR" && (
              <Input
                type="date"
                label="Día"
                labelPlacement="outside"
                value={fecha}
                onValueChange={(v) => {
                  setFecha(v);
                  limpiarError("fecha");
                }}
                min={desde}
                max={hasta}
                isInvalid={!!errores.fecha}
                errorMessage={errores.fecha}
                isDisabled={ocupado}
                className="sm:max-w-xs"
                classNames={inputClassNames}
              />
            )}
          </section>
        )}
      </ModalBody>
      <ModalFooter className="flex-wrap">
        {mensajeError}
        <Button variant="light" onPress={onClose} isDisabled={ocupado}>
          Cerrar
        </Button>
        {(!programado || sinManuales) && (
          <Button
            variant="flat"
            onPress={() => ejecutar("BORRADOR")}
            isLoading={ocupado}
            isDisabled={subiendo}
          >
            {programado ? "Guardar cambios" : "Guardar borrador"}
          </Button>
        )}
        {!sinManuales && (
          <Button
            className="modal-primary-action font-semibold"
            onPress={revisar}
            isDisabled={ocupado || subiendo || !cupo}
          >
            Continuar
          </Button>
        )}
      </ModalFooter>
    </>
  );
}

/** Al editar se relee el comunicado: guardar reemplaza todo y la fila de la tabla puede estar vieja. */
function Contenido({ comunicadoId, ...resto }: PropsContenido & { comunicadoId: number | null }) {
  const { data, error, refetch, isFetching } = useComunicado(comunicadoId);
  if (comunicadoId === null) return <Formulario inicial={null} {...resto} />;
  if (data) return <Formulario inicial={data} {...resto} />;
  return (
    <>
      <ModalHeader>Editar comunicado</ModalHeader>
      <ModalBody className="items-center">
        {error && !isFetching ? (
          <>
            <p role="alert" className="text-sm text-red-600">
              {error.message}
            </p>
            <Button size="sm" variant="flat" onPress={() => void refetch()}>
              Reintentar
            </Button>
          </>
        ) : (
          <Spinner aria-label="Abriendo el comunicado" />
        )}
      </ModalBody>
    </>
  );
}

interface Props {
  isOpen: boolean;
  /** `null` = nuevo. */
  comunicadoId: number | null;
  onClose: () => void;
}

export function ComunicadoModal({ isOpen, comunicadoId, onClose }: Props) {
  const trabajando = useRef(false);
  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!trabajando.current) onClose();
      }}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      // Un toque afuera o Escape no pueden borrar lo escrito
      isDismissable={false}
      isKeyboardDismissDisabled
      motionProps={modalMotionProps}
      classNames={modalClassNames()}
    >
      <ModalContent>
        <Contenido comunicadoId={comunicadoId} onClose={onClose} trabajando={trabajando} />
      </ModalContent>
    </Modal>
  );
}
