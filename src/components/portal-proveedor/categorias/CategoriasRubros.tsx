"use client";

/**
 * Categorías del Marketplace por rubro (SPEC-PROV-011, D8, A2). Tabla rubro → selector de
 * categoría con su estado; se guarda en lote (todo o nada). Quitar la categoría de un rubro
 * con publicaciones públicas se avisa antes y, si el servidor lo rechaza (409), por rubro.
 */
import { useState } from "react";
import {
  Button,
  Chip,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  addToast,
} from "@heroui/react";
import { Save } from "lucide-react";
import {
  ErrorGuardarCategorias,
  useCategorias,
  usePermisoCategorias,
  type Asignacion,
  type EstadoCategoriaRubro,
  type RubroBloqueado,
} from "./useCategorias";

const SIN_CATEGORIA = "__sin__";

const ESTADOS: Record<
  EstadoCategoriaRubro,
  { texto: string; color: "success" | "default" | "warning" }
> = {
  VALIDA: { texto: "Válida", color: "success" },
  SIN_CATEGORIA: { texto: "Sin categoría", color: "default" },
  CATEGORIA_DESHABILITADA: { texto: "Categoría deshabilitada", color: "warning" },
  RUBRO_ELIMINADO: { texto: "Rubro dado de baja", color: "default" },
};

const textoPublicas = (n: number) =>
  n === 1 ? "1 publicación pública" : `${n} publicaciones públicas`;

export function CategoriasRubros() {
  const { query, guardar } = useCategorias();
  const { puedeEscribir } = usePermisoCategorias();
  // Borrador: rubroId → categoriaId elegida (null = quitar); lo no tocado no está
  const [borrador, setBorrador] = useState<Record<number, number | null>>({});
  const [bloqueados, setBloqueados] = useState<RubroBloqueado[]>([]);
  const { data } = query;

  if (query.isLoading) {
    return (
      <p className="py-10 text-center text-sm text-slate-500" role="status">
        Cargando las categorías…
      </p>
    );
  }

  if (query.isError || !data) {
    return (
      <div className="py-10 flex flex-col items-center gap-3 text-center">
        <p className="text-sm text-red-600" role="alert">
          {query.error instanceof Error
            ? query.error.message
            : "No se pudieron cargar las categorías"}
        </p>
        <Button size="sm" variant="flat" onPress={() => query.refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }

  const actual = (rubroId: number, guardada: number | null) =>
    rubroId in borrador ? borrador[rubroId] : guardada;

  const cambios: Asignacion[] = data.rubros.flatMap((r) => {
    if (!(r.rubroId in borrador)) return [];
    const elegida = borrador[r.rubroId];
    return elegida === (r.categoria?.id ?? null) ? [] : [{ rubroId: r.rubroId, categoriaId: elegida }];
  });

  const handleGuardar = () => {
    setBloqueados([]);
    guardar.mutate(cambios, {
      onSuccess: () => {
        setBorrador({});
        addToast({
          title: "Categorías guardadas",
          description: "Los cambios se guardaron correctamente.",
          color: "success",
        });
      },
      onError: (error) => {
        if (error instanceof ErrorGuardarCategorias && error.bloqueados.length > 0) {
          setBloqueados(error.bloqueados);
        }
        addToast({ title: "No se pudo guardar", description: error.message, color: "danger" });
      },
    });
  };

  return (
    <div className="pt-4 max-w-screen-2xl mx-auto flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-extrabold text-slate-800">Categorías del Marketplace</h1>
        <p className="mt-1 text-sm text-slate-500">
          Elegí en qué categoría del Marketplace aparece cada uno de tus rubros. Para hacer
          pública una publicación, su rubro necesita una categoría válida.
        </p>
      </div>

      {bloqueados.length > 0 && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-bold">No se quitaron categorías porque hay publicaciones públicas:</p>
          <ul className="mt-1 list-disc pl-5">
            {bloqueados.map((b) => (
              <li key={b.rubroId}>
                {b.rubro}: {textoPublicas(b.publicacionesPublicas)}. Elegí otra categoría o pasalas a
                «Solo clientes».
              </li>
            ))}
          </ul>
        </div>
      )}

      <Table aria-label="Categorías por rubro" removeWrapper>
        <TableHeader>
          <TableColumn>RUBRO</TableColumn>
          <TableColumn>CATEGORÍA</TableColumn>
          <TableColumn>ESTADO</TableColumn>
          <TableColumn>PÚBLICAS</TableColumn>
        </TableHeader>
        <TableBody emptyContent="Todavía no tenés rubros cargados.">
          {data.rubros.map((r) => {
            const elegida = actual(r.rubroId, r.categoria?.id ?? null);
            const quita = elegida === null && r.categoria !== null && r.publicacionesPublicas > 0;
            const estado = ESTADOS[r.estado];
            // La categoría actual puede estar deshabilitada: se muestra igual, sin poder re-elegirla
            const opciones =
              r.categoria && !data.categorias.some((c) => c.id === r.categoria?.id)
                ? [...data.categorias, { id: r.categoria.id, nombre: `${r.categoria.nombre} (deshabilitada)` }]
                : data.categorias;
            const deshabilitadas =
              r.categoria && !data.categorias.some((c) => c.id === r.categoria?.id)
                ? [String(r.categoria.id)]
                : [];
            return (
              <TableRow key={r.rubroId}>
                <TableCell>{r.nombre}</TableCell>
                <TableCell>
                  <Select
                    aria-label={`Categoría del rubro ${r.nombre}`}
                    size="sm"
                    variant="bordered"
                    className="min-w-56"
                    placeholder="Sin categoría"
                    isDisabled={!puedeEscribir}
                    selectedKeys={[elegida === null ? SIN_CATEGORIA : String(elegida)]}
                    disabledKeys={deshabilitadas}
                    disallowEmptySelection
                    onSelectionChange={(keys) => {
                      const clave = [...keys][0];
                      if (clave === undefined) return;
                      setBloqueados([]);
                      setBorrador((previo) => ({
                        ...previo,
                        [r.rubroId]: clave === SIN_CATEGORIA ? null : Number(clave),
                      }));
                    }}
                    description={
                      quita
                        ? `Tiene ${textoPublicas(r.publicacionesPublicas)}: no se puede quitar la categoría.`
                        : undefined
                    }
                  >
                    {[
                      <SelectItem key={SIN_CATEGORIA}>Sin categoría</SelectItem>,
                      ...opciones.map((c) => <SelectItem key={String(c.id)}>{c.nombre}</SelectItem>),
                    ]}
                  </Select>
                </TableCell>
                <TableCell>
                  <Chip size="sm" variant="flat" color={estado.color}>
                    {estado.texto}
                  </Chip>
                </TableCell>
                <TableCell>{r.publicacionesPublicas}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {puedeEscribir && (
        <div className="flex justify-end pb-6">
          <Button
            onPress={handleGuardar}
            isLoading={guardar.isPending}
            isDisabled={cambios.length === 0}
            className="bg-linear-to-r from-[#0066ff] to-[#0050cb] text-white font-bold px-8 h-11 shadow-lg shadow-[#0066ff]/30 rounded-xl transform transition-all active:scale-95 hover:shadow-xl gap-2"
            startContent={!guardar.isPending && <Save size={16} />}
          >
            Guardar
          </Button>
        </div>
      )}
    </div>
  );
}
