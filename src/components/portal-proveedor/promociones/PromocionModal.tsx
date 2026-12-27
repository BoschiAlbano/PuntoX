"use client";

/**
 * Crear o editar una promoción (SPEC-PROV-013, §5.4). Ya empezada solo se cambian el último día, los
 * topes y el aviso (D10): el resto se ve, bloqueado, y se manda tal como estaba.
 *
 * Un error nunca borra lo escrito. Si la promoción se guardó pero el aviso no salió, el modal lo dice
 * antes de cerrarse.
 */
import { useRef, useState, type RefObject } from "react";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Radio,
  RadioGroup,
  Spinner,
  addToast,
} from "@heroui/react";
import { BadgePercent, TriangleAlert } from "lucide-react";
import {
  SelectorAudiencia,
  type RefsPorAudiencia,
} from "@/components/portal-proveedor/comunicados/SelectorAudiencia";
import { inputClassNames, modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { modalMotionProps } from "@/lib/motionConfig";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import { NOMBRE_PROMOCION_MAX } from "@/lib/validations/promociones.schema";
import { ArticulosPromocion, type ArticuloElegido } from "./ArticulosPromocion";
import { AvisoPromocion } from "./AvisoPromocion";
import {
  SIN_ERRORES,
  numeroONull,
  puedeAvisar,
  validarPromocion,
  type CampoConError,
  type CuerpoPromocion,
  type Errores,
} from "./formulario";
import {
  DIAS_MAX_INICIO,
  OPCIONES_AUDIENCIA,
  formatearNumero,
  textoAviso,
  textoVigencia,
  type AudienciaPromocion,
  type PromocionDetalle,
  type Superposicion,
  type TipoPromocion,
} from "./tipos";
import {
  guardarPromocion,
  usePromocion,
  useRefrescarPromociones,
  useSuperposiciones,
} from "./usePromociones";

const SUPERPOSICIONES_A_LA_VISTA = 5;

interface PropsContenido {
  onClose: () => void;
  /** Mientras guarda, el modal no se puede cerrar con la cruz. */
  trabajando: RefObject<boolean>;
}

function Encabezado({ children }: { children: string }) {
  return (
    <ModalHeader className="flex items-center gap-3">
      <div className="shrink-0 rounded-xl bg-[#67afc3]/15 p-2 text-[#67afc3]">
        <BadgePercent size={18} strokeWidth={2.5} aria-hidden />
      </div>
      <span className="text-lg font-extrabold leading-none text-slate-800">{children}</span>
    </ModalHeader>
  );
}

function AvisoSuperposicion({ superposiciones, hoy }: { superposiciones: Superposicion[]; hoy: string }) {
  if (superposiciones.length === 0) return null;
  const resto = superposiciones.length - SUPERPOSICIONES_A_LA_VISTA;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0">
        <ul className="flex flex-col gap-0.5">
          {superposiciones.slice(0, SUPERPOSICIONES_A_LA_VISTA).map((s) => (
            <li key={`${s.promocionId}-${s.articuloId}`} className="break-words">
              {s.articulo} ya está en &quot;{s.nombre}&quot; {textoVigencia(s, hoy)}
            </li>
          ))}
          {resto > 0 && <li>y {resto} más</li>}
        </ul>
        <p className="mt-1">Podés guardarla igual: cada cliente paga el menor precio, no se suman.</p>
      </div>
    </div>
  );
}

function Formulario({ inicial, onClose, trabajando }: PropsContenido & { inicial: PromocionDetalle | null }) {
  const refrescar = useRefrescarPromociones();
  const hoy = fechaArgentina(new Date());
  const empezada = inicial?.empezada ?? false;
  const avisoGuardado = inicial?.aviso ?? null;

  const [nombre, setNombre] = useState(inicial?.nombre ?? "");
  const [tipo, setTipo] = useState<TipoPromocion>(inicial?.tipo ?? "PORCENTAJE");
  const [porcentaje, setPorcentaje] = useState(String(inicial?.porcentaje ?? ""));
  const [elegidos, setElegidos] = useState<ArticuloElegido[]>(
    () =>
      inicial?.articulos.map((a) => ({
        id: a.id,
        descripcion: a.descripcion,
        precioEspecial: String(a.precioEspecial ?? ""),
        lista: a.publicado
          ? { precio: a.precioLista, lista: inicial.listaPrecio, nombreUnidadVenta: a.nombreUnidadVenta ?? "Unidad" }
          : null,
      })) ?? [],
  );
  const [desde, setDesde] = useState(inicial?.fechaDesde ?? "");
  const [hasta, setHasta] = useState(inicial?.fechaHasta ?? "");
  const [audiencia, setAudiencia] = useState<AudienciaPromocion>(
    (inicial?.audiencia as AudienciaPromocion | undefined) ?? "CLIENTES",
  );
  const [refs, setRefs] = useState<RefsPorAudiencia>(() => {
    const de = (a: AudienciaPromocion) =>
      inicial?.audiencia === a ? inicial.audienciaRefs.map((r) => ({ id: r.id, nombre: r.nombre ?? "Ya no existe" })) : [];
    return { LOCALIDADES: de("LOCALIDADES"), ZONAS: de("ZONAS"), LISTA_PRECIO: de("LISTA_PRECIO") };
  });
  const [topePorPedido, setTopePorPedido] = useState(String(inicial?.topePorPedido ?? ""));
  const [topeTotal, setTopeTotal] = useState(String(inicial?.topeTotal ?? ""));

  const [avisar, setAvisar] = useState(avisoGuardado?.estado === "PROGRAMADO");
  /** `null` = el día por defecto. */
  const [diaElegido, setDiaElegido] = useState<string | null>(null);
  /** Si no se toca, el servidor deja el aviso como está (y lo mueve si cambia el inicio). */
  const [avisoTocado, setAvisoTocado] = useState(false);

  const [errores, setErrores] = useState<Errores>(SIN_ERRORES);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  /** Se guardó, pero el aviso no salió. */
  const [problema, setProblema] = useState<string | null>(null);

  const refIds = audiencia === "CLIENTES" ? [] : refs[audiencia].map((r) => r.id);
  const audienciaCompleta = audiencia === "CLIENTES" || refIds.length > 0;

  const diaProgramado =
    avisoGuardado?.estado === "PROGRAMADO" && desde === inicial?.fechaDesde ? avisoGuardado.fecha : null;
  const dia = diaElegido ?? diaProgramado ?? (desde > hoy ? desde : hoy);
  const avisoCerrado = avisoGuardado?.estado === "ENVIADO" || avisoGuardado?.estado === "RETIRADO";

  const cuerpo: CuerpoPromocion = {
    nombre: nombre.trim(),
    tipo,
    porcentaje: tipo === "PORCENTAJE" ? numeroONull(porcentaje) : null,
    articulos: elegidos.map((a) => ({
      articuloId: a.id,
      precioEspecial: tipo === "PRECIO_ESPECIAL" ? numeroONull(a.precioEspecial) : null,
    })),
    fechaDesde: desde,
    fechaHasta: hasta,
    audiencia,
    audienciaRefIds: refIds,
    topePorPedido: numeroONull(topePorPedido),
    topeTotal: numeroONull(topeTotal),
    ...((inicial === null || (avisoTocado && !avisoCerrado)) && { avisarEl: avisar ? dia : null }),
  };

  const superposiciones = useSuperposiciones(
    elegidos.length > 0 && desde && hasta >= desde && audienciaCompleta
      ? {
          articuloIds: cuerpo.articulos.map((a) => a.articuloId),
          fechaDesde: desde,
          fechaHasta: hasta,
          audiencia,
          audienciaRefIds: refIds,
          excluirId: inicial?.Id ?? null,
        }
      : null,
  );

  const limpiarError = (...campos: CampoConError[]) => {
    setErrores((previos) => ({
      ...previos,
      campos: { ...previos.campos, ...Object.fromEntries(campos.map((c) => [c, undefined])) },
    }));
    setError(null);
  };

  const guardar = async () => {
    if (guardando) return;
    const { valido, ...nuevos } = validarPromocion(cuerpo, {
      inicial,
      hoy,
      diaAviso: avisar && !avisoCerrado ? dia : null,
    });
    setErrores(nuevos);
    setError(valido ? null : "Revisá los datos marcados");
    if (!valido) return;

    setGuardando(true);
    trabajando.current = true;
    try {
      const { aviso } = await guardarPromocion(inicial?.Id ?? null, cuerpo);
      refrescar();
      if (aviso?.problema) {
        setProblema(aviso.problema);
        return;
      }
      addToast({
        title: inicial ? "Cambios guardados" : "Promoción creada",
        description: textoAviso(aviso, hoy) ?? undefined,
        color: "success",
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la promoción");
      // Puede haber fallado porque cambió algo: la tabla y el cupo se ponen al día
      refrescar();
    } finally {
      setGuardando(false);
      trabajando.current = false;
    }
  };

  if (problema) {
    return (
      <>
        <Encabezado>La promoción se guardó</Encabezado>
        <ModalBody>
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden />
            <p>{problema.replace(/\.$/, "")}.</p>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button className="modal-primary-action font-semibold" onPress={onClose}>
            Entendido
          </Button>
        </ModalFooter>
      </>
    );
  }

  const fijo = guardando || empezada;
  const { campos } = errores;
  const mensaje = (texto?: string) =>
    texto && (
      <p role="alert" className="text-sm text-red-600">
        {texto}
      </p>
    );
  const usadas = inicial?.resultados.unidadesUsadas ?? 0;

  return (
    <>
      <Encabezado>{inicial ? "Editar promoción" : "Nueva promoción"}</Encabezado>
      <ModalBody className="gap-5">
        {empezada && (
          <p role="note" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            La promoción ya empezó: solo podés cambiar el último día, los topes y el aviso.
          </p>
        )}
        <Input
          label="Nombre"
          placeholder="Semana de la galletita"
          value={nombre}
          onValueChange={(v) => {
            setNombre(v);
            limpiarError("nombre");
          }}
          maxLength={NOMBRE_PROMOCION_MAX}
          description={`${nombre.length}/${NOMBRE_PROMOCION_MAX}`}
          isInvalid={!!campos.nombre}
          errorMessage={campos.nombre}
          isDisabled={fijo}
          classNames={inputClassNames}
        />

        <section aria-label="Descuento" className="flex flex-col gap-3">
          <RadioGroup
            label="Tipo de promoción"
            value={tipo}
            onValueChange={(v) => {
              setTipo(v as TipoPromocion);
              setErrores((previos) => ({ ...previos, precios: {} }));
              limpiarError("porcentaje");
            }}
            isDisabled={fijo}
            classNames={{
              label: "text-sm font-semibold text-slate-700",
              wrapper: "grid grid-cols-1 sm:grid-cols-2",
            }}
          >
            <Radio value="PORCENTAJE" description="El mismo descuento para todos los artículos">
              Porcentaje
            </Radio>
            <Radio value="PRECIO_ESPECIAL" description="Un precio para cada artículo">
              Precio especial
            </Radio>
          </RadioGroup>
          {tipo === "PORCENTAJE" && (
            <Input
              type="number"
              inputMode="decimal"
              label="Porcentaje de descuento"
              min={1}
              max={90}
              step="0.01"
              value={porcentaje}
              onValueChange={(v) => {
                setPorcentaje(v);
                limpiarError("porcentaje");
              }}
              endContent={<span className="text-sm text-slate-400">%</span>}
              isInvalid={!!campos.porcentaje}
              errorMessage={campos.porcentaje}
              isDisabled={fijo}
              className="sm:max-w-xs"
              classNames={inputClassNames}
            />
          )}
        </section>

        <section aria-label="Artículos">
          <ArticulosPromocion
            tipo={tipo}
            articulos={elegidos}
            errores={errores.precios}
            isDisabled={fijo}
            onAgregar={(a) => {
              setElegidos((previos) => [...previos, a]);
              limpiarError("articulos");
            }}
            onQuitar={(id) => {
              setElegidos((previos) => previos.filter((a) => a.id !== id));
              limpiarError("articulos");
            }}
            onPrecio={(id, precioEspecial) => {
              setElegidos((previos) => previos.map((a) => (a.id === id ? { ...a, precioEspecial } : a)));
              setErrores((previos) => {
                const precios = { ...previos.precios };
                delete precios[id];
                return { ...previos, precios };
              });
              setError(null);
            }}
          />
          {mensaje(campos.articulos)}
        </section>

        <section aria-label="Vigencia" className="flex flex-col gap-2">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              type="date"
              label="Primer día"
              labelPlacement="outside"
              value={desde}
              onValueChange={(v) => {
                setDesde(v);
                limpiarError("fechaDesde", "fechaHasta", "avisarEl");
              }}
              min={hoy}
              max={sumarDias(hoy, DIAS_MAX_INICIO)}
              isInvalid={!!campos.fechaDesde}
              errorMessage={campos.fechaDesde}
              isDisabled={fijo}
              classNames={inputClassNames}
            />
            <Input
              type="date"
              label="Último día"
              labelPlacement="outside"
              value={hasta}
              onValueChange={(v) => {
                setHasta(v);
                limpiarError("fechaHasta", "avisarEl");
              }}
              min={desde > hoy ? desde : hoy}
              isInvalid={!!campos.fechaHasta}
              errorMessage={campos.fechaHasta}
              isDisabled={guardando}
              classNames={inputClassNames}
            />
          </div>
          <p className="text-xs text-slate-500">
            Vale desde las 00:00 del primer día hasta las 23:59 del último, en hora de Argentina.
          </p>
        </section>

        <section aria-label="Audiencia" className="flex flex-col gap-3">
          <SelectorAudiencia
            etiqueta="¿Para quién es?"
            opciones={OPCIONES_AUDIENCIA}
            audiencia={audiencia}
            refs={refs}
            onAudiencia={(a) => {
              setAudiencia(a as AudienciaPromocion);
              limpiarError("audienciaRefIds");
            }}
            onRefs={(a, r) => {
              setRefs((previas) => ({ ...previas, [a]: r }));
              limpiarError("audienciaRefIds");
            }}
            isDisabled={fijo}
          />
          {mensaje(campos.audienciaRefIds)}
        </section>

        <AvisoSuperposicion superposiciones={superposiciones} hoy={hoy} />

        <section aria-label="Topes" className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-slate-700">Topes (opcional)</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              label="Por pedido"
              description="Unidades de cada artículo con promoción en un pedido"
              value={topePorPedido}
              onValueChange={(v) => {
                setTopePorPedido(v);
                limpiarError("topePorPedido");
              }}
              isInvalid={!!campos.topePorPedido}
              errorMessage={campos.topePorPedido}
              isDisabled={guardando}
              classNames={inputClassNames}
            />
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              label="Total"
              description={
                "Unidades entre todos los pedidos" + (usadas > 0 ? `. Ya se usaron ${formatearNumero(usadas)}` : "")
              }
              value={topeTotal}
              onValueChange={(v) => {
                setTopeTotal(v);
                limpiarError("topeTotal", "avisarEl");
              }}
              isInvalid={!!campos.topeTotal}
              errorMessage={campos.topeTotal}
              isDisabled={guardando}
              classNames={inputClassNames}
            />
          </div>
          <p className="text-xs text-slate-500">Lo que pasa el tope se vende al precio de siempre.</p>
        </section>

        <section aria-label="Aviso">
          <AvisoPromocion
            aviso={avisoGuardado}
            avisar={avisar}
            dia={dia}
            hoy={hoy}
            permitido={puedeAvisar(inicial, cuerpo.topeTotal)}
            audiencia={audiencia}
            refIds={refIds}
            error={campos.avisarEl}
            isDisabled={guardando}
            onAvisar={(v) => {
              setAvisar(v);
              setAvisoTocado(true);
              limpiarError("avisarEl");
            }}
            onDia={(v) => {
              setDiaElegido(v);
              setAvisoTocado(true);
              limpiarError("avisarEl");
            }}
          />
        </section>
      </ModalBody>
      <ModalFooter className="flex-wrap">
        {/* En el pie, que siempre está a la vista: el cuerpo se desplaza */}
        {error && (
          <p role="alert" className="w-full text-sm text-red-600">
            {error}
          </p>
        )}
        <Button variant="light" onPress={onClose} isDisabled={guardando}>
          Cerrar
        </Button>
        <Button className="modal-primary-action font-semibold" onPress={guardar} isLoading={guardando}>
          {inicial ? "Guardar cambios" : "Crear promoción"}
        </Button>
      </ModalFooter>
    </>
  );
}

/** Al editar se relee la promoción: guardar reemplaza todo y la fila de la tabla puede estar vieja. */
function Contenido({ promocionId, ...resto }: PropsContenido & { promocionId: number | null }) {
  const { data, error, refetch, isFetching } = usePromocion(promocionId);
  if (promocionId === null) return <Formulario inicial={null} {...resto} />;
  if (data) return <Formulario inicial={data} {...resto} />;
  return (
    <>
      <Encabezado>Editar promoción</Encabezado>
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
          <Spinner aria-label="Abriendo la promoción" />
        )}
      </ModalBody>
    </>
  );
}

interface Props {
  isOpen: boolean;
  /** `null` = nueva. */
  promocionId: number | null;
  onClose: () => void;
}

export function PromocionModal({ isOpen, promocionId, onClose }: Props) {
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
        <Contenido promocionId={promocionId} onClose={onClose} trabajando={trabajando} />
      </ModalContent>
    </Modal>
  );
}
