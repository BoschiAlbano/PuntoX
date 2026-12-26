"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  CardBody,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  Spinner,
  addToast,
} from "@heroui/react";
import { Plus, Pencil, Ban, RotateCcw, Shuffle } from "lucide-react";

type Categoria = {
  Id: number;
  Nombre: string;
  Orden: number;
  EstaEliminado: boolean;
  /** Rubros de proveedores que apuntan a esta categoría. */
  relaciones: number;
};

type Impacto = {
  deshabilitada: boolean;
  rubros: number;
  comercios: number;
  publicacionesPublicas: number;
};

type ResultadoDeshabilitar = {
  comerciosConAvisoNuevo: number;
  comerciosConAvisoPendiente: number;
  comerciosConFalloDeAviso: number;
  comerciosConAvisoNuevoIds: number[];
  comerciosConAvisoPendienteIds: number[];
  comerciosConFalloDeAvisoIds: number[];
  reasignadas: boolean;
};

/** Modo del diálogo de impacto: deshabilitar (categoría activa) o reasignar lo pendiente. */
type Modo = "DESHABILITAR" | "REASIGNAR";

const QUERY_KEY = ["admin-categorias-marketplace"];
const API = "/api/admin/categorias-marketplace";

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "No se pudo completar la acción");
  return data as T;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Categorías del Marketplace: lista común administrada por el superadmin (SPEC-PROV-011, A1). */
export default function CategoriasMarketplacePage() {
  const queryClient = useQueryClient();
  const [formulario, setFormulario] = useState<Categoria | "nueva" | null>(null);
  const [dialogo, setDialogo] = useState<{ categoria: Categoria; modo: Modo } | null>(null);
  const [resultado, setResultado] = useState<{
    nombre: string;
    datos: ResultadoDeshabilitar;
  } | null>(null);

  const { data, isLoading, isError } = useQuery<Categoria[]>({
    queryKey: QUERY_KEY,
    queryFn: async () => (await pedir<{ data: Categoria[] }>(API)).data,
  });
  const categorias = data ?? [];

  const refrescar = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  const alFallar = (e: Error) => addToast({ title: "Error", description: e.message, color: "danger" });

  const rehabilitar = useMutation({
    mutationFn: (c: Categoria) => pedir(`${API}?Id=${c.Id}`, { method: "DELETE" }),
    onSuccess: () => {
      addToast({ title: "Categoría rehabilitada", color: "success" });
      refrescar();
    },
    onError: alFallar,
  });

  return (
    <main className="min-h-screen sm:p-6 space-y-6">
      <section className="bg-white rounded-xl shadow-lg p-4 md:p-6 space-y-4">
        <div className="flex justify-between items-center">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Categorías del Marketplace</h2>
            <p className="text-sm text-slate-500">
              Lista común con la que los proveedores clasifican sus rubros.
            </p>
          </div>
          <Button
            color="primary"
            className="font-medium bg-[#0066ff] hover:bg-[#0050cb]"
            startContent={<Plus className="w-4 h-4" />}
            onPress={() => setFormulario("nueva")}
          >
            Nueva categoría
          </Button>
        </div>

        {resultado && <PanelResultado {...resultado} onCerrar={() => setResultado(null)} />}

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner size="lg" />
          </div>
        ) : isError ? (
          <p className="text-sm text-danger">No se pudieron cargar las categorías.</p>
        ) : categorias.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">Todavía no hay categorías.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  {["Orden", "Nombre", "Estado", "Rubros", "Acciones"].map((t) => (
                    <th
                      key={t}
                      className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-600"
                    >
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categorias.map((c) => (
                  <tr key={c.Id}>
                    <td className="px-4 py-3 text-sm">{c.Orden}</td>
                    <td className="px-4 py-3 text-sm font-semibold text-slate-900">{c.Nombre}</td>
                    <td className="px-4 py-3">
                      <Chip size="sm" variant="flat" color={c.EstaEliminado ? "default" : "success"}>
                        {c.EstaEliminado ? "Deshabilitada" : "Habilitada"}
                      </Chip>
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {c.relaciones}
                      {c.EstaEliminado && c.relaciones > 0 && (
                        <span className="ml-2 text-xs text-amber-600">pendientes de reasignar</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Button
                          size="sm"
                          variant="light"
                          startContent={<Pencil className="w-4 h-4" />}
                          onPress={() => setFormulario(c)}
                        >
                          Editar
                        </Button>
                        {c.EstaEliminado ? (
                          <>
                            <Button
                              size="sm"
                              variant="light"
                              startContent={<RotateCcw className="w-4 h-4" />}
                              isLoading={rehabilitar.isPending}
                              onPress={() => rehabilitar.mutate(c)}
                            >
                              Rehabilitar
                            </Button>
                            {c.relaciones > 0 && (
                              <Button
                                size="sm"
                                variant="light"
                                startContent={<Shuffle className="w-4 h-4" />}
                                onPress={() => setDialogo({ categoria: c, modo: "REASIGNAR" })}
                              >
                                Reasignar pendientes
                              </Button>
                            )}
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="light"
                            color="danger"
                            startContent={<Ban className="w-4 h-4" />}
                            onPress={() => setDialogo({ categoria: c, modo: "DESHABILITAR" })}
                          >
                            Deshabilitar
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {formulario && (
        <FormularioCategoria
          categoria={formulario === "nueva" ? null : formulario}
          onClose={() => setFormulario(null)}
          onGuardada={() => {
            setFormulario(null);
            refrescar();
          }}
        />
      )}

      {dialogo && (
        <DialogoImpacto
          categoria={dialogo.categoria}
          modo={dialogo.modo}
          reemplazos={categorias.filter((c) => !c.EstaEliminado && c.Id !== dialogo.categoria.Id)}
          onClose={() => setDialogo(null)}
          onListo={(datos) => {
            if (datos) setResultado({ nombre: dialogo.categoria.Nombre, datos });
            setDialogo(null);
            refrescar();
          }}
        />
      )}
    </main>
  );
}

/** Alta o edición (nombre y orden). */
function FormularioCategoria({
  categoria,
  onClose,
  onGuardada,
}: {
  categoria: Categoria | null;
  onClose: () => void;
  onGuardada: () => void;
}) {
  const [nombre, setNombre] = useState(categoria?.Nombre ?? "");
  const [orden, setOrden] = useState(categoria ? String(categoria.Orden) : "");
  const [error, setError] = useState("");

  const guardar = useMutation({
    mutationFn: () => {
      const cuerpo: Record<string, unknown> = { Nombre: nombre.trim() };
      if (orden.trim() !== "") cuerpo.Orden = Number(orden);
      return categoria
        ? pedir(API, { method: "PATCH", body: JSON.stringify({ Id: categoria.Id, ...cuerpo }) })
        : pedir(API, { method: "POST", body: JSON.stringify(cuerpo) });
    },
    onSuccess: () => {
      addToast({ title: categoria ? "Categoría actualizada" : "Categoría creada", color: "success" });
      onGuardada();
    },
    onError: (e: Error) => setError(e.message),
  });

  const enviar = () => {
    if (!nombre.trim()) {
      setError("El nombre es obligatorio.");
      return;
    }
    setError("");
    guardar.mutate();
  };

  return (
    <Modal isOpen onClose={onClose} placement="center" backdrop="opaque">
      <ModalContent>
        <ModalHeader>{categoria ? "Editar categoría" : "Nueva categoría"}</ModalHeader>
        <ModalBody>
          <Input label="Nombre" value={nombre} onValueChange={setNombre} maxLength={80} />
          <Input
            label="Orden"
            type="number"
            min={0}
            value={orden}
            onValueChange={setOrden}
            description={categoria ? undefined : "Vacío: queda al final."}
          />
          {error && <p className="text-sm text-danger">{error}</p>}
        </ModalBody>
        <ModalFooter>
          <Button variant="light" onPress={onClose}>
            Cancelar
          </Button>
          <Button color="primary" onPress={enviar} isLoading={guardar.isPending}>
            Guardar
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

/** Muestra el alcance (rubros, comercios, publicaciones públicas) y pide el reemplazo opcional. */
function DialogoImpacto({
  categoria,
  modo,
  reemplazos,
  onClose,
  onListo,
}: {
  categoria: Categoria;
  modo: Modo;
  reemplazos: Categoria[];
  onClose: () => void;
  onListo: (resultado: ResultadoDeshabilitar | null) => void;
}) {
  const [reemplazoId, setReemplazoId] = useState("");
  const [error, setError] = useState("");

  const { data: impacto, isLoading } = useQuery<Impacto>({
    queryKey: [...QUERY_KEY, "impacto", categoria.Id],
    queryFn: () => pedir<Impacto>(`${API}?Id=${categoria.Id}&impacto=true`),
    gcTime: 0,
  });

  const confirmar = useMutation({
    mutationFn: async () => {
      if (modo === "REASIGNAR") {
        await pedir(API, {
          method: "PATCH",
          body: JSON.stringify({ Id: categoria.Id, accion: "REASIGNAR", reemplazoId: Number(reemplazoId) }),
        });
        return null;
      }
      const url = `${API}?Id=${categoria.Id}${reemplazoId ? `&reemplazoId=${reemplazoId}` : ""}`;
      return pedir<ResultadoDeshabilitar>(url, { method: "DELETE" });
    },
    onSuccess: (datos) => {
      addToast({
        title: modo === "REASIGNAR" ? "Pendientes reasignados" : "Categoría deshabilitada",
        color: "success",
      });
      onListo(datos);
    },
    onError: (e: Error) => setError(e.message),
  });

  const sinReemplazo = reemplazoId === "";
  const exigeReemplazo = modo === "REASIGNAR";

  return (
    <Modal isOpen onClose={onClose} placement="center" backdrop="opaque">
      <ModalContent>
        <ModalHeader>
          {modo === "REASIGNAR" ? "Reasignar pendientes" : "Deshabilitar"} «{categoria.Nombre}»
        </ModalHeader>
        <ModalBody>
          {isLoading || !impacto ? (
            <Spinner />
          ) : (
            <>
              <ul className="text-sm space-y-1">
                <li>{plural(impacto.rubros, "rubro", "rubros")}</li>
                <li>{plural(impacto.comercios, "comercio", "comercios")}</li>
                <li>
                  {plural(impacto.publicacionesPublicas, "publicación pública", "publicaciones públicas")}
                </li>
              </ul>
              <Select
                label={exigeReemplazo ? "Categoría de reemplazo" : "Categoría de reemplazo (opcional)"}
                selectedKeys={reemplazoId ? new Set([reemplazoId]) : new Set<string>()}
                onSelectionChange={(keys) => {
                  const v = Array.from(keys)[0];
                  setReemplazoId(v ? String(v) : "");
                }}
              >
                {reemplazos.map((c) => (
                  <SelectItem key={String(c.Id)} textValue={c.Nombre}>
                    {c.Nombre}
                  </SelectItem>
                ))}
              </Select>
              <p className="text-xs text-slate-500">
                {sinReemplazo
                  ? "Sin reemplazo, los rubros siguen apuntando a la categoría deshabilitada, sus productos públicos dejan de mostrarse y se avisa a los proveedores para que elijan otra."
                  : "Los rubros pasan a la categoría elegida y los productos siguen apareciendo; no se avisa a los proveedores."}
              </p>
            </>
          )}
          {error && <p className="text-sm text-danger">{error}</p>}
        </ModalBody>
        <ModalFooter>
          <Button variant="light" onPress={onClose}>
            Cancelar
          </Button>
          <Button
            color={modo === "DESHABILITAR" ? "danger" : "primary"}
            isDisabled={!impacto || (exigeReemplazo && sinReemplazo)}
            isLoading={confirmar.isPending}
            onPress={() => {
              setError("");
              confirmar.mutate();
            }}
          >
            {modo === "REASIGNAR" ? "Reasignar" : "Deshabilitar"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

/**
 * Resultado de deshabilitar: comercios con aviso nuevo, comercios que ya tenían un aviso
 * pendiente (sin leer; no se les generó otro) y comercios a los que no se pudo avisar.
 */
function PanelResultado({
  nombre,
  datos,
  onCerrar,
}: {
  nombre: string;
  datos: ResultadoDeshabilitar;
  onCerrar: () => void;
}) {
  return (
    <Card className="border border-amber-200 bg-amber-50 shadow-none" role="status">
      <CardBody className="space-y-1 text-sm">
        <p className="font-semibold">«{nombre}» quedó deshabilitada.</p>
        {datos.reasignadas ? (
          <p>Los rubros se reasignaron a la categoría de reemplazo; no se avisó a ningún comercio.</p>
        ) : (
          <>
            <p>Avisos nuevos: {plural(datos.comerciosConAvisoNuevo, "comercio", "comercios")}.</p>
            <p>
              Ya tenían un aviso pendiente:{" "}
              {plural(datos.comerciosConAvisoPendiente, "comercio", "comercios")}.
            </p>
            {datos.comerciosConFalloDeAviso > 0 ? (
              <p className="text-danger">
                No se pudo avisar: {plural(datos.comerciosConFalloDeAviso, "comercio", "comercios")} (ids{" "}
                {datos.comerciosConFalloDeAvisoIds.join(", ")}). Conviene contactarlos aparte.
              </p>
            ) : (
              <p>No hubo fallos al generar los avisos.</p>
            )}
          </>
        )}
        <div>
          <Button size="sm" variant="light" onPress={onCerrar}>
            Cerrar
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
