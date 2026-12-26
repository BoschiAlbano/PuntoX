"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  addToast,
} from "@heroui/react";
import { ImageUploadField } from "@/components/shared/ImageUploadField";
import type { EntradaPanel } from "@/lib/articulosBase/panel";
import { modalMotionProps } from "@/lib/motionConfig";
import { RUTA_API, pedir, type OpcionCategoria } from "./api";

interface Props {
  /** `null`: agregar una nueva. */
  entrada: EntradaPanel | null;
  categorias: OpcionCategoria[];
  onClose: () => void;
  onGuardada: () => void;
}

const deEntrada = (e: EntradaPanel | null) => ({
  CodigoBarra: e?.CodigoBarra ?? "",
  Descripcion: e?.Descripcion ?? "",
  Marca: e?.Marca ?? "",
  Contenido: e?.Contenido ?? "",
  UnidadMedida: e?.UnidadMedida ?? "",
  CategoriaId: e?.Categoria ? String(e.Categoria.Id) : "",
  IvaPorcentaje: e?.IvaPorcentaje == null ? "" : String(e.IvaPorcentaje),
  TipoVenta: e?.TipoVenta ?? "",
});
type Campos = ReturnType<typeof deEntrada>;

const TEXTOS: [keyof Campos, string, number, string?][] = [
  ["CodigoBarra", "Código de barras", 100],
  ["Descripcion", "Descripción", 250],
  ["Marca", "Marca", 250],
  ["Contenido", "Contenido", 40, "Ej.: 118 g"],
  ["UnidadMedida", "Unidad de medida", 250, "Ej.: Unidad"],
];

/** Se envía solo lo que cambió: así no se pisa lo que un comercio completó mientras tanto. */
function cambios(inicial: Campos, actual: Campos) {
  const esNumero = (campo: string) => campo === "CategoriaId" || campo === "IvaPorcentaje";
  return Object.fromEntries(
    Object.entries(actual)
      .filter(([campo, valor]) => valor !== inicial[campo as keyof Campos])
      .map(([campo, valor]) => [campo, valor ? (esNumero(campo) ? Number(valor) : valor) : null]),
  );
}

export default function EntradaModal({ entrada, categorias, onClose, onGuardada }: Props) {
  const [inicial] = useState(() => deEntrada(entrada));
  const [datos, setDatos] = useState(inicial);
  const [fotoNueva, setFotoNueva] = useState("");
  const [quitarFoto, setQuitarFoto] = useState(false);

  const { data: ivas = [] } = useQuery({
    queryKey: ["admin-articulos-base", "ivas"],
    queryFn: async () =>
      (
        await pedir<{ data: { Id: number; Descripcion: string; Porcentaje: string; EstaEliminado: boolean }[] }>(
          "/api/ivas?limit=100",
        )
      ).data.filter((i) => !i.EstaEliminado),
  });
  // Un porcentaje por opción: es lo que se guarda en la base
  const porcentajes = [...new Set(ivas.map((i) => Number(i.Porcentaje)))].sort((a, b) => a - b);

  const guardar = useMutation({
    mutationFn: (aprobar: boolean) =>
      pedir(RUTA_API, entrada ? "PATCH" : "POST", {
        ...cambios(inicial, datos),
        ...(entrada ? { Id: entrada.Id } : {}),
        ...(fotoNueva ? { Foto: fotoNueva } : quitarFoto ? { Foto: null } : {}),
        ...(aprobar ? { Aprobar: true } : {}),
      }),
    onSuccess: (_, aprobar) => {
      addToast({ title: aprobar ? "Guardada y aprobada" : "Guardada", color: "success", timeout: 3000 });
      onGuardada();
    },
  });

  const poner = (campo: keyof Campos) => (valor: string) => setDatos((d) => ({ ...d, [campo]: valor }));
  const listo = !!datos.CodigoBarra.trim();
  const categoriaDeshabilitada = entrada?.Categoria?.EstaEliminado ? entrada.Categoria : null;

  return (
    <Modal
      isOpen
      onClose={onClose}
      placement="center"
      backdrop="opaque"
      size="2xl"
      scrollBehavior="inside"
      isDismissable={!guardar.isPending}
      motionProps={modalMotionProps}
      classNames={{ backdrop: "bg-slate-900/50", base: "bg-white" }}
    >
      <ModalContent>
        <ModalHeader>{entrada ? "Editar artículo de la base" : "Agregar a la base"}</ModalHeader>
        <ModalBody className="gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {TEXTOS.map(([campo, label, max, placeholder]) => (
              <Input
                key={campo}
                label={label}
                placeholder={placeholder}
                value={datos[campo]}
                onValueChange={poner(campo)}
                maxLength={max}
                variant="bordered"
                isRequired={campo === "CodigoBarra"}
                className={campo === "Descripcion" ? "sm:col-span-2 sm:order-first" : undefined}
              />
            ))}
            <Select
              label="Categoría"
              variant="bordered"
              selectedKeys={datos.CategoriaId ? [datos.CategoriaId] : []}
              onChange={(e) => poner("CategoriaId")(e.target.value)}
              description={
                categoriaDeshabilitada && `Tiene «${categoriaDeshabilitada.Nombre}», que está deshabilitada.`
              }
            >
              {categorias.map((c) => (
                <SelectItem key={String(c.Id)}>{c.Nombre}</SelectItem>
              ))}
            </Select>
            <Select
              label="IVA"
              variant="bordered"
              selectedKeys={datos.IvaPorcentaje ? [datos.IvaPorcentaje] : []}
              onChange={(e) => poner("IvaPorcentaje")(e.target.value)}
            >
              {porcentajes.map((p) => (
                <SelectItem key={String(p)}>{`${p.toLocaleString("es-AR")}%`}</SelectItem>
              ))}
            </Select>
            <Select
              label="Tipo de venta"
              variant="bordered"
              selectedKeys={datos.TipoVenta ? [datos.TipoVenta] : []}
              onChange={(e) => poner("TipoVenta")(e.target.value)}
            >
              <SelectItem key="UNIDAD">Por unidad</SelectItem>
              <SelectItem key="PESO">Por peso</SelectItem>
            </Select>
          </div>
          <ImageUploadField
            label="Foto"
            existingImageUrl={quitarFoto ? null : entrada?.ImageUrl}
            previewUrl={fotoNueva}
            onChange={(archivo, base64) => {
              // Quitar: primero la recién elegida; si no hay, la guardada
              if (!archivo && !fotoNueva) setQuitarFoto(true);
              setFotoNueva(base64);
            }}
            disabled={guardar.isPending}
          />
          {guardar.isError && (
            <p role="alert" className="text-sm text-danger">
              {guardar.error.message}
            </p>
          )}
        </ModalBody>
        <ModalFooter className="flex-wrap">
          <Button variant="light" onPress={onClose} isDisabled={guardar.isPending}>
            Cancelar
          </Button>
          <Button
            variant="flat"
            onPress={() => guardar.mutate(false)}
            isDisabled={!listo || guardar.isPending}
            isLoading={guardar.isPending && !guardar.variables}
          >
            Guardar
          </Button>
          {entrada?.Estado !== "REVISADO" && (
            <Button
              className="bg-[#0066ff] text-white font-medium"
              onPress={() => guardar.mutate(true)}
              isDisabled={!listo || guardar.isPending}
              isLoading={guardar.isPending && guardar.variables}
            >
              Guardar y aprobar
            </Button>
          )}
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
