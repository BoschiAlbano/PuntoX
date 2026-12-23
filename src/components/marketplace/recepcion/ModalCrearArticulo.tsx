"use client";

/**
 * "Crear artículo" desde la recepción (SPEC-PROV-009, D20): vienen cargados la descripción, el código de
 * barras (si el del proveedor no es autogenerado), el IVA y el costo; la tienda elige rubro, marca y
 * unidad de medida. El código interno es el siguiente de la tienda. Se crea con el alta de siempre
 * (`POST /api/productos`), así que solo lo ve quien tiene `productos:set`.
 */
import { useState } from "react";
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
import { modalMotionProps } from "@/lib/motionConfig";
import { redondear2 } from "@/lib/marketplace/importes";
import { precioDeLista } from "@/lib/marketplace/recepcion/comun";
import { modalClassNames } from "../modalEstilos";
import { leerNumero, numeroATexto } from "./presentacion";
import {
  useCatalogosArticulo,
  useCrearArticulo,
  usePuedeCrearArticulos,
  type OpcionCatalogo,
} from "./useRecepcion";
import type { ArticuloElegido, RenglonRecepcionDto } from "./tipos";

/** Código de barras propio de la app ("100" + 9 dígitos, como `ProductoForm`) para cuando el del proveedor no sirve. */
function generarCodigoDeBarras(): string {
  return "100" + Math.floor(Math.random() * 1_000_000_000).toString().padStart(9, "0");
}

interface Props {
  renglon: RenglonRecepcionDto;
  /** Costo por unidad de la tienda calculado en la pantalla (D5). */
  costoNuevo: number;
  onClose: () => void;
  onCreado: (articulo: ArticuloElegido) => void;
}

const selectClassNames = { trigger: "bg-white border border-slate-200 shadow-none" } as const;
const inputClassNames = { inputWrapper: "bg-white border border-slate-200 shadow-none" } as const;

function CampoSelect({
  etiqueta,
  opciones,
  valor,
  onCambio,
  cargando,
}: {
  etiqueta: string;
  opciones: OpcionCatalogo[];
  valor: string;
  onCambio: (valor: string) => void;
  cargando: boolean;
}) {
  return (
    <Select
      label={etiqueta}
      aria-label={etiqueta}
      size="sm"
      isRequired
      isLoading={cargando}
      selectedKeys={valor ? [valor] : []}
      onSelectionChange={(claves) => onCambio(String([...claves][0] ?? ""))}
      classNames={selectClassNames}
    >
      {opciones.map((o) => (
        <SelectItem key={String(o.id)} textValue={o.texto}>
          {o.texto}
        </SelectItem>
      ))}
    </Select>
  );
}

export function ModalCrearArticulo({ renglon, costoNuevo, onClose, onCreado }: Props) {
  const puedeCrear = usePuedeCrearArticulos();
  const catalogos = useCatalogosArticulo(puedeCrear);
  const crear = useCrearArticulo();

  const codigoProveedor = renglon.articuloProveedor.codigoBarra.trim();
  // El servidor dice si el código lo inventó el sistema del proveedor (`CodigoBarraGeneradoSnapshot`)
  const generadoPorElProveedor = renglon.articuloProveedor.codigoBarraGenerado;
  const [{ codigoInicial, generadoInicial }] = useState(() => {
    const real = codigoProveedor !== "" && !generadoPorElProveedor;
    return { codigoInicial: real ? codigoProveedor : generarCodigoDeBarras(), generadoInicial: !real };
  });

  const [descripcion, setDescripcion] = useState(renglon.articuloProveedor.descripcion);
  const [codigoBarra, setCodigoBarra] = useState(codigoInicial);
  const [generado, setGenerado] = useState(generadoInicial);
  const [rubroId, setRubroId] = useState("");
  const [marcaId, setMarcaId] = useState("");
  const [unidadId, setUnidadId] = useState("");
  const [ivaElegido, setIvaElegido] = useState("");
  const [costo, setCosto] = useState(numeroATexto(costoNuevo));
  const [ganancia, setGanancia] = useState("0");
  const [error, setError] = useState<string | null>(null);

  if (!puedeCrear) return null;

  const ivas = catalogos.ivas.data ?? [];
  // Se precarga la alícuota de la factura del proveedor (el servidor manda el porcentaje y acá se busca
  // el IVA de la tienda que le corresponde); la tienda puede cambiarla. Sin dato del servidor, 21 %.
  const porcentajeFactura = renglon.articuloProveedor.ivaPorcentaje ?? 21;
  const ivaDeLaFactura = ivas.find((i) => Math.abs((i.porcentaje ?? -1) - porcentajeFactura) < 0.001);
  const ivaId = ivaElegido || String(ivaDeLaFactura?.id ?? "");
  const listas = catalogos.listas.data ?? [];
  const costoNumero = leerNumero(costo);
  const gananciaNumero = leerNumero(ganancia);
  const codigoInterno = catalogos.codigo.data;

  const faltan =
    descripcion.trim() === "" ||
    codigoBarra.trim() === "" ||
    !rubroId ||
    !marcaId ||
    !unidadId ||
    !ivaId ||
    costoNumero === null ||
    costoNumero < 0 ||
    gananciaNumero === null ||
    gananciaNumero < 0 ||
    codigoInterno === undefined;

  const guardar = () => {
    if (faltan || costoNumero === null || gananciaNumero === null || codigoInterno === undefined) return;
    setError(null);
    const precios = listas.map((l) => ({
      ListaPrecioId: l.id,
      PorcentajeGanancia: gananciaNumero,
      PrecioFinal: precioDeLista(costoNumero, gananciaNumero),
    }));
    crear.mutate(
      {
        MarcaId: Number(marcaId),
        RubroId: Number(rubroId),
        UnidadMedidaId: Number(unidadId),
        IvaId: Number(ivaId),
        Codigo: codigoInterno,
        CodigoBarra: codigoBarra.trim(),
        CodigoBarraGenerado: generado,
        Descripcion: descripcion.trim(),
        PrecioCosto: redondear2(costoNumero),
        PreciosLista: precios,
      },
      {
        onSuccess: ({ id }) => {
          addToast({ title: "Artículo creado", description: `Creaste "${descripcion.trim()}".`, color: "success" });
          onCreado({
            id,
            codigo: codigoInterno,
            descripcion: descripcion.trim(),
            codigoBarra: codigoBarra.trim(),
            precioCosto: redondear2(costoNumero),
            precios: listas.map((l, i) => ({
              listaPrecioId: l.id,
              lista: l.texto,
              porcentajeGanancia: gananciaNumero,
              precioActual: precios[i].PrecioFinal,
            })),
          });
        },
        onError: (e) => setError(e.message),
      },
    );
  };

  return (
    <Modal
      isOpen
      onOpenChange={(abierto) => {
        if (!abierto) onClose();
      }}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader className="text-lg font-extrabold text-slate-800">Crear artículo</ModalHeader>
            <ModalBody>
              <p className="text-sm text-slate-500">
                Se crea con los datos de la factura. Elegí el rubro, la marca y la unidad de medida.
              </p>
              <Input
                size="sm"
                label="Descripción"
                isRequired
                maxLength={250}
                value={descripcion}
                onValueChange={setDescripcion}
                classNames={inputClassNames}
              />
              <Input
                size="sm"
                label="Código de barras"
                isRequired
                maxLength={100}
                value={codigoBarra}
                onValueChange={(valor) => {
                  setCodigoBarra(valor);
                  setGenerado(false);
                }}
                description={
                  generado
                    ? "El proveedor no tiene un código real: te armamos uno automático."
                    : "Es el código de barras del proveedor."
                }
                classNames={inputClassNames}
              />
              <p className="text-xs text-slate-500">
                Código interno:{" "}
                <strong className="text-slate-700">{codigoInterno === undefined ? "cargando…" : codigoInterno}</strong>
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <CampoSelect
                  etiqueta="Rubro"
                  opciones={catalogos.rubros.data ?? []}
                  valor={rubroId}
                  onCambio={setRubroId}
                  cargando={catalogos.rubros.isLoading}
                />
                <CampoSelect
                  etiqueta="Marca"
                  opciones={catalogos.marcas.data ?? []}
                  valor={marcaId}
                  onCambio={setMarcaId}
                  cargando={catalogos.marcas.isLoading}
                />
                <CampoSelect
                  etiqueta="Unidad de medida"
                  opciones={catalogos.unidades.data ?? []}
                  valor={unidadId}
                  onCambio={setUnidadId}
                  cargando={catalogos.unidades.isLoading}
                />
                <CampoSelect
                  etiqueta="IVA"
                  opciones={ivas}
                  valor={ivaId}
                  onCambio={setIvaElegido}
                  cargando={catalogos.ivas.isLoading}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  size="sm"
                  // Texto y no "number": un campo numérico muestra vacío un valor con coma
                  type="text"
                  inputMode="decimal"
                  label="Costo por unidad"
                  value={costo}
                  onValueChange={setCosto}
                  startContent={<span className="text-xs text-slate-400">$</span>}
                  classNames={inputClassNames}
                />
                <Input
                  size="sm"
                  // Texto y no "number": un campo numérico muestra vacío un valor con coma
                  type="text"
                  inputMode="decimal"
                  label="Ganancia en tus listas"
                  value={ganancia}
                  onValueChange={setGanancia}
                  endContent={<span className="text-xs text-slate-400">%</span>}
                  description="Después lo cambiás por lista en el renglón."
                  classNames={inputClassNames}
                />
              </div>
              {catalogos.error && (
                <p role="alert" className="text-sm font-medium text-rose-600">
                  {catalogos.error.message}
                </p>
              )}
              {error && (
                <p role="alert" className="text-sm font-medium text-rose-600">
                  {error}
                </p>
              )}
            </ModalBody>
            <ModalFooter>
              <Button variant="light" onPress={onClose} isDisabled={crear.isPending}>
                Volver
              </Button>
              <Button color="primary" onPress={guardar} isLoading={crear.isPending} isDisabled={faltan}>
                Crear artículo
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
