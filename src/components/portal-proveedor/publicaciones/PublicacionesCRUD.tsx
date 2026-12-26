"use client";

/**
 * Tabla de publicaciones del proveedor (SPEC-PROV-004, D9, PD8): `GenericCrud` con foto,
 * artículo, unidad de venta, mínimo y múltiplo, visibilidad, disponible, precio y avisos.
 * Filtros rápidos "Con avisos" y "Mostrar quitadas"; acciones masivas: pausar, reanudar,
 * cambiar mínimo y múltiplo, cambiar unidad y quitar. El botón de la fila quita o vuelve a
 * publicar (DELETE alterna la baja lógica); escribir pide `publicaciones:set`.
 */
import { useState } from "react";
import Link from "next/link";
import { Button, Chip, addToast } from "@heroui/react";
import { AlertTriangle, Archive, Package } from "lucide-react";
import GenericCrud, { type BulkSelectionContext } from "@/components/shared/GenericCrud";
import ConfirmModal from "@/components/shared/ConfirmModal";
import { EditButton, ToggleStatusButton } from "@/components/shared/TableActions";
import { nombreUnidadVenta } from "@/components/marketplace/TarjetaCatalogo";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { AccionMasivaModal, type DestinoAccionMasiva } from "./AccionMasivaModal";
import { EditarPublicacionModal } from "./EditarPublicacionModal";
import { PublicarArticulosModal } from "./PublicarArticulosModal";
import {
  PUBLICACIONES_QUERY_KEY,
  RUTA_CATEGORIAS,
  useAccionMasiva,
  useAlternarPublicacion,
  usePermisoPublicar,
  type PublicacionFila,
  type PublicacionRow,
  type VisibilidadPublicacion,
} from "./usePublicaciones";

const aFilas = (data: unknown): PublicacionRow[] =>
  Array.isArray(data) ? data.map((p: PublicacionFila) => ({ ...p, Id: p.id })) : [];

const COLUMNAS = [
  { uid: "foto", name: "FOTO" },
  { uid: "Descripcion", name: "ARTÍCULO", sortable: true, sortKey: "articulo.descripcion" },
  { uid: "unidad", name: "UNIDAD" },
  { uid: "cantidades", name: "MÍNIMO Y MÚLTIPLO" },
  { uid: "visibilidad", name: "VISIBILIDAD" },
  { uid: "disponible", name: "DISPONIBLE" },
  { uid: "precio", name: "PRECIO" },
  { uid: "avisos", name: "AVISOS" },
  { uid: "acciones", name: "ACCIONES" },
];

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const formatearNumero = (n: number) => String(parseFloat(n.toFixed(3)));

/** Chip de visibilidad: "Para clientes", "Pausada" o "Quitada" (la baja gana). */
function VisibilidadChip({ fila }: { fila: PublicacionFila }) {
  if (fila.quitada) {
    return (
      <Chip size="sm" variant="flat" color="default">
        Quitada
      </Chip>
    );
  }
  if (fila.visibilidad === "PUBLICA") {
    return (
      <Chip size="sm" variant="flat" color="primary">
        Pública
      </Chip>
    );
  }
  return fila.visibilidad === "PAUSADA" ? (
    <Chip size="sm" variant="flat" color="warning">
      Pausada
    </Chip>
  ) : (
    <Chip size="sm" variant="flat" color="success">
      Para clientes
    </Chip>
  );
}

/** Qué se va a quitar: una fila (DELETE alterna) o la selección (PATCH masivo). */
type PorQuitar =
  | { tipo: "fila"; id: number; descripcion: string }
  | { tipo: "masiva"; ids: number[]; clearSelection?: () => void };

export default function PublicacionesCRUD() {
  const currency = useCurrency();
  const { puedePublicar } = usePermisoPublicar();
  const accionMasiva = useAccionMasiva();
  const alternar = useAlternarPublicacion();

  const [soloAvisos, setSoloAvisos] = useState(false);
  const [verQuitadas, setVerQuitadas] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const [masiva, setMasiva] = useState<DestinoAccionMasiva | null>(null);
  const [porQuitar, setPorQuitar] = useState<PorQuitar | null>(null);
  const [quitando, setQuitando] = useState(false);

  const idsDe = (ctx: BulkSelectionContext<PublicacionRow>) => ctx.ids.map(Number);

  const cambiarVisibilidad = async (
    ctx: BulkSelectionContext<PublicacionRow>,
    visibilidad: VisibilidadPublicacion,
  ) => {
    try {
      const r = await accionMasiva.mutateAsync({ ids: idsDe(ctx), cambios: { visibilidad } });
      addToast({
        title:
          visibilidad === "PAUSADA"
            ? "Publicaciones pausadas"
            : visibilidad === "PUBLICA"
              ? "Publicaciones hechas públicas"
              : "Publicaciones reanudadas",
        description: plural(r.actualizadas, "publicación actualizada", "publicaciones actualizadas"),
        color: "success",
      });
      ctx.clearSelection();
    } catch (e) {
      addToast({
        title: "No se pudo aplicar el cambio",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  const confirmarQuitar = async () => {
    if (!porQuitar) return;
    setQuitando(true);
    try {
      if (porQuitar.tipo === "fila") {
        await alternar.mutateAsync(porQuitar.id);
        addToast({ title: "Publicación quitada", description: porQuitar.descripcion, color: "success" });
      } else {
        const r = await accionMasiva.mutateAsync({ ids: porQuitar.ids, cambios: { quitar: true } });
        addToast({
          title: "Publicaciones quitadas",
          description: plural(r.actualizadas, "publicación quitada", "publicaciones quitadas"),
          color: "success",
        });
        porQuitar.clearSelection?.();
      }
      setPorQuitar(null);
    } catch (e) {
      addToast({
        title: "No se pudo quitar",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    } finally {
      setQuitando(false);
    }
  };

  const volverAPublicar = async (fila: PublicacionRow) => {
    try {
      await alternar.mutateAsync(fila.id);
      addToast({ title: "Publicación publicada de nuevo", description: fila.articulo.descripcion, color: "success" });
    } catch (e) {
      addToast({
        title: "No se pudo volver a publicar",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  const textoQuitar =
    porQuitar?.tipo === "masiva"
      ? `${plural(porQuitar.ids.length, "publicación", "publicaciones")} dejarán de verse en el catálogo de tus tiendas. Podés volver a publicarlas cuando quieras.`
      : `"${porQuitar?.descripcion ?? ""}" dejará de verse en el catálogo de tus tiendas. Podés volver a publicarla cuando quieras.`;

  return (
    <>
      <GenericCrud<PublicacionRow>
        apiPath="/api/portal-proveedor/publicaciones"
        queryKey={PUBLICACIONES_QUERY_KEY}
        searchPlaceholder="Buscar por nombre o código de barras..."
        transformer={aFilas}
        columns={COLUMNAS}
        showNewButton={puedePublicar}
        newButtonText="Publicar artículos"
        onNewClick={() => setPublicando(true)}
        FormComponent={EditarPublicacionModal}
        enableBulkActions={puedePublicar}
        showBulkSoftDelete={false}
        getApiExtraParams={() => ({
          ...(soloAvisos ? { aviso: "con_avisos" } : {}),
          ...(verQuitadas ? { incluirQuitadas: true } : {}),
        })}
        toolbarExtraContent={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={soloAvisos ? "solid" : "flat"}
              color={soloAvisos ? "warning" : "default"}
              aria-pressed={soloAvisos}
              startContent={<AlertTriangle size={14} aria-hidden />}
              onPress={() => setSoloAvisos((v) => !v)}
            >
              Con avisos
            </Button>
            <Button
              size="sm"
              variant={verQuitadas ? "solid" : "flat"}
              aria-pressed={verQuitadas}
              startContent={<Archive size={14} aria-hidden />}
              onPress={() => setVerQuitadas((v) => !v)}
            >
              Mostrar quitadas
            </Button>
          </div>
        }
        bulkActionsDropdown={[
          {
            key: "pausar",
            label: "Pausar",
            onAction: (ctx) => cambiarVisibilidad(ctx, "PAUSADA"),
          },
          {
            key: "reanudar",
            label: "Reanudar",
            onAction: (ctx) => cambiarVisibilidad(ctx, "SOLO_CLIENTES"),
          },
          {
            key: "publica",
            label: "Hacer pública",
            onAction: (ctx) => cambiarVisibilidad(ctx, "PUBLICA"),
          },
          {
            key: "cantidades",
            label: "Cambiar mínimo y múltiplo",
            onAction: (ctx) =>
              setMasiva({ tipo: "CANTIDADES", ids: idsDe(ctx), clearSelection: ctx.clearSelection }),
          },
          {
            key: "unidad",
            label: "Cambiar unidad",
            onAction: (ctx) =>
              setMasiva({ tipo: "UNIDAD", ids: idsDe(ctx), clearSelection: ctx.clearSelection }),
          },
          {
            key: "quitar",
            label: "Quitar",
            onAction: (ctx) =>
              setPorQuitar({ tipo: "masiva", ids: idsDe(ctx), clearSelection: ctx.clearSelection }),
          },
        ]}
        exportConfig={{
          filename: "publicaciones",
          columns: [
            { key: "Codigo", header: "Código de barras" },
            { key: "Articulo", header: "Artículo" },
            { key: "Unidad", header: "Unidad de venta" },
            { key: "Minimo", header: "Mínimo" },
            { key: "Multiplo", header: "Múltiplo" },
            { key: "Visibilidad", header: "Visibilidad" },
            { key: "Disponible", header: "Disponible" },
            { key: "Precio", header: "Precio" },
            { key: "Avisos", header: "Avisos" },
          ],
          mapItem: (p) => ({
            Codigo: p.articulo.codigoBarra ?? "",
            Articulo: p.articulo.descripcion,
            Unidad: nombreUnidadVenta({ nombre: p.nombreUnidadVenta, unidades: p.unidadesPorBulto }),
            Minimo: p.cantidadMinima,
            Multiplo: p.multiploVenta,
            Visibilidad: p.quitada
              ? "Quitada"
              : p.visibilidad === "PAUSADA"
                ? "Pausada"
                : p.visibilidad === "PUBLICA"
                  ? "Pública"
                  : "Para clientes",
            Disponible: p.disponible ?? "",
            Precio: p.precio ?? "",
            Avisos: p.avisos.map((a) => a.texto).join(" | "),
          }),
        }}
        printConfig={{ title: "Publicaciones para clientes", orientation: "landscape" }}
        renderCell={(item, columnKey, actions) => {
          switch (columnKey) {
            case "foto":
              return item.articulo.foto ? (
                // La URL es de Supabase Storage: un <img> común alcanza
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.articulo.foto}
                  alt={item.articulo.descripcion}
                  loading="lazy"
                  className="h-10 w-10 rounded-lg border border-slate-100 bg-white object-contain"
                />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-50 text-slate-300">
                  <Package size={18} aria-label="Sin foto" role="img" />
                </div>
              );
            case "Descripcion":
              return (
                <div className="flex min-w-[160px] flex-col">
                  <span className="font-semibold text-slate-800">{item.articulo.descripcion}</span>
                  <span className="text-[11px] text-slate-400">
                    {[item.articulo.marca, item.articulo.codigoBarra].filter(Boolean).join(" · ")}
                  </span>
                </div>
              );
            case "unidad":
              return (
                <span className="text-sm font-medium text-slate-700">
                  {nombreUnidadVenta({ nombre: item.nombreUnidadVenta, unidades: item.unidadesPorBulto })}
                </span>
              );
            case "cantidades":
              return (
                <span className="text-sm text-slate-600">
                  Mín. {item.cantidadMinima} · De a {item.multiploVenta}
                </span>
              );
            case "visibilidad":
              return <VisibilidadChip fila={item} />;
            case "disponible":
              if (item.disponible === null) return <span className="text-slate-400">—</span>;
              return item.articulo.descuentaStock ? (
                <span className="text-sm font-medium text-slate-700">{formatearNumero(item.disponible)}</span>
              ) : (
                <span className="text-[11px] text-slate-400">No descuenta stock</span>
              );
            case "precio":
              if (item.precio === null) return <span className="text-slate-400">—</span>;
              return (
                <div className="flex flex-col">
                  <span className="text-sm font-medium text-slate-700">
                    {formatCurrency(item.precio, currency)}
                  </span>
                  {item.lista && <span className="text-[11px] text-slate-400">{item.lista.nombre}</span>}
                </div>
              );
            case "avisos":
              return item.avisos.length === 0 ? (
                <span className="text-slate-300">—</span>
              ) : (
                <div className="flex flex-col items-start gap-1">
                  {item.avisos.map((a) => (
                    <Chip
                      key={`${a.tipo}-${a.listaId ?? ""}`}
                      size="sm"
                      variant="flat"
                      color="warning"
                      classNames={{ base: "h-auto max-w-[220px] py-0.5", content: "whitespace-normal text-[11px]" }}
                    >
                      {a.texto}
                      {a.tipo === "SIN_CATEGORIA" && (
                        <>
                          {" "}
                          <Link href={RUTA_CATEGORIAS} className="font-semibold underline">
                            Completar categoría
                          </Link>
                        </>
                      )}
                    </Chip>
                  ))}
                </div>
              );
            case "acciones":
              if (!puedePublicar) return null;
              return (
                <div className="flex w-full items-center justify-center gap-0 sm:gap-2">
                  <EditButton
                    onPress={() => actions.onEdit(item)}
                    label={`Editar ${item.articulo.descripcion}`}
                  />
                  <ToggleStatusButton
                    isInactive={item.quitada}
                    isDisabled={alternar.isPending}
                    onPress={() =>
                      item.quitada
                        ? volverAPublicar(item)
                        : setPorQuitar({ tipo: "fila", id: item.id, descripcion: item.articulo.descripcion })
                    }
                    label={`${item.quitada ? "Volver a publicar" : "Quitar"} ${item.articulo.descripcion}`}
                  />
                </div>
              );
            default:
              return null;
          }
        }}
      />

      <PublicarArticulosModal isOpen={publicando} onClose={() => setPublicando(false)} />
      <AccionMasivaModal destino={masiva} onClose={() => setMasiva(null)} />

      <ConfirmModal
        isOpen={porQuitar !== null}
        onClose={() => setPorQuitar(null)}
        onConfirm={confirmarQuitar}
        title={porQuitar?.tipo === "masiva" ? "Quitar publicaciones" : "Quitar publicación"}
        description={textoQuitar}
        confirmLabel="Quitar"
        variant="primary"
        isLoading={quitando}
      />
    </>
  );
}
