"use client";

import React, {
  useState,
  useRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
} from "react";
import { Input, Button, Spinner, addToast } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { Search, ScanBarcode } from "lucide-react";
import { fetchProductosVentas } from "@/hooks/useProductos";
import { Producto } from "@/lib/validations/producto.schema";
import { useConfiguracion } from "@/hooks/useConfiguracion";
import { parseScaleBarcode } from "@/lib/utils/barcode";
import CameraScannerModal from "./CameraScannerModal";
import { useVentaStore, OrigenPrecio } from "@/store/ventaStore";

/** De dónde salió el artículo elegido. Una etiqueta de balanza es siempre "etiqueta". */
export type OrigenProducto = "busqueda" | "etiqueta" | "camara";

/** Cómo terminó una búsqueda. "varios": hay resultados en el panel para elegir. */
export type ResultadoBusqueda = "encontrado" | "varios" | "ninguno" | "error";

export interface ProductSearchHandle {
  /** Igual que Enter en el buscador. Si ya hay una búsqueda en curso, no hace nada. */
  buscar: (codigo: string) => Promise<void>;
  enfocar: () => void;
}

interface ProductSearchProps {
  ref?: React.Ref<ProductSearchHandle>;
  onProductSelect: (
    p: Producto,
    cantidad: number,
    precioOverride: number | undefined,
    origenPrecio: OrigenPrecio | undefined,
    ingresadoPorBalanza: boolean | undefined,
    origen: OrigenProducto,
  ) => void;
  /** Se llama en el mismo tick que arranca la búsqueda (no con el término vacío). */
  onSearchStart?: (desdeCamara: boolean) => void;
  /** Una vez por cada onSearchStart, con el buscador ya libre para otra búsqueda. */
  onSearchEnd?: (resultado: ResultadoBusqueda) => void;
  /** El padre maneja el foco: el buscador no se lo toma solo (salvo al montar). */
  controlaFoco?: boolean;
  /** Solo con controlaFoco: la cámara se cerró y ya se puede mover el foco. */
  onScannerClose?: () => void;
  /** Llamado cuando la búsqueda es ambigua o no hay match exacto.
   *  Recibe los resultados y el término buscado para que el padre
   *  los muestre en el panel de búsqueda y active la pestaña correspondiente. */
  onAmbiguousSearch?: (results: Producto[], query: string) => void;
}

export default function ProductSearch({
  ref,
  onProductSelect,
  onAmbiguousSearch,
  onSearchStart,
  onSearchEnd,
  controlaFoco = false,
  onScannerClose,
}: ProductSearchProps) {
  const [inputValue, setInputValue] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  const { listaPrecios } = useVentaStore();

  const inputRef = useRef<HTMLInputElement>(null);
  const isSearchingRef = useRef(false);
  const seAbrioEscanerRef = useRef(false);
  const queryClient = useQueryClient();

  // Configuración para báscula
  const { configuracion } = useConfiguracion({ enableConfiguracion: true });

  // Una búsqueda encadenada desde onSearchEnd arranca antes del re-render:
  // los avisos se leen de acá para no llamar a funciones con estado viejo.
  const avisosRef = useRef({
    onProductSelect,
    onAmbiguousSearch,
    onSearchStart,
    onSearchEnd,
    onScannerClose,
  });
  useLayoutEffect(() => {
    avisosRef.current = {
      onProductSelect,
      onAmbiguousSearch,
      onSearchStart,
      onSearchEnd,
      onScannerClose,
    };
  });

  const setSearchingState = (value: boolean) => {
    isSearchingRef.current = value;
    setIsSearching(value);
  };

  const mostrarEnPanel = (
    results: Producto[],
    term: string,
  ): ResultadoBusqueda => {
    avisosRef.current.onAmbiguousSearch?.(results, term);
    return results.length > 0 ? "varios" : "ninguno";
  };

  const processSearchTerm = async (rawTerm: string, desdeCamara = false) => {
    const term = rawTerm.trim();
    if (!term) {
      // Búsqueda vacía → mostrar panel sin resultados
      avisosRef.current.onAmbiguousSearch?.([], "");
      return;
    }

    if (isSearchingRef.current) return;

    setSearchingState(true);
    let resultado: ResultadoBusqueda = "error";
    try {
      avisosRef.current.onSearchStart?.(desdeCamara);
      resultado = await buscarTermino(
        term,
        desdeCamara ? "camara" : "busqueda",
      );
    } catch (err) {
      console.error("Error searching product:", err);
    } finally {
      setSearchingState(false);
    }
    avisosRef.current.onSearchEnd?.(resultado);
  };

  const buscarTermino = async (
    term: string,
    origen: OrigenProducto,
  ): Promise<ResultadoBusqueda> => {
    // ── Parsear sintaxis código*precio ──
    const altPriceMatch = term.match(/^(\d+)\*(\d+\.?\d*)$/);
    if (altPriceMatch) {
      const codigo = altPriceMatch[1];
      const precioAlternativo = parseFloat(altPriceMatch[2]);

      if (precioAlternativo <= 0) {
        addToast({
          title: "Precio inválido",
          description: "El precio alternativo debe ser mayor a 0.",
          color: "warning",
        });
        return "error";
      }

      const result = await queryClient.fetchQuery({
        queryKey: ["productos-ventas-exact", codigo],
        queryFn: ({ signal }) =>
          fetchProductosVentas({
            signal,
            search: codigo,
            page: 1,
            limit: 5,
          }),
        staleTime: 10 * 1000,
      });

      const codigoNum = parseInt(codigo, 10);
      const found = result.data.find((p) => p.Codigo === codigoNum);

      if (found) {
        handleSelectProduct(found, origen, 1, precioAlternativo, "alternativo");
        return "encontrado";
      } else {
        addToast({
          title: "Producto no encontrado",
          description: `No se encontró un producto con código ${codigo}.`,
          color: "warning",
        });
        return "ninguno";
      }
    }

    // 1. Validar si es código de báscula pero está desactivada
    if (
      configuracion?.codigoBascula &&
      term.length === 13 &&
      term.startsWith(configuracion.codigoBascula) &&
      !configuracion.activarBascula
    ) {
      addToast({
        title: "Báscula desactivada",
        description:
          "Se detectó un código de báscula, pero la función está desactivada en la configuración.",
        color: "warning",
      });
      return "error";
    }

    // 2. Intentar parsear como código de balanza
    let scaleResult = null;
    if (
      configuracion?.activarBascula &&
      configuracion.codigoBascula &&
      term.length === 13 &&
      term.startsWith(configuracion.codigoBascula)
    ) {
      scaleResult = parseScaleBarcode(term, {
        active: true,
        prefix: configuracion.codigoBascula,
        isWeight: configuracion.etiquetaPorPeso ?? false,
        priceDecimals: configuracion.precioDecimales ?? 0,
      });

      if (!scaleResult) {
        addToast({
          title: "Error al leer código",
          description: "No se pudo leer el código de báscula.",
          color: "danger",
        });
        return "error";
      }
    }

    if (scaleResult) {
      // Buscar producto por PLU (usando el código parseado)
      const result = await queryClient.fetchQuery({
        queryKey: ["productos-ventas-scale", scaleResult.plu],
        queryFn: ({ signal }) =>
          fetchProductosVentas({
            signal,
            search: scaleResult.plu,
            page: 1,
            limit: 5,
          }),
        staleTime: 0,
      });

      const pluInt = parseInt(scaleResult.plu, 10);
      const found = result.data.find((p) => p.Codigo === pluInt);

      if (found) {
        let cantidad = 1;

        if (found.TipoVenta === "UNIDAD") {
          cantidad = scaleResult.valueRaw;
          if (cantidad === 0) cantidad = 1;
        } else {
          if (scaleResult.type === "weight") {
            cantidad = scaleResult.value;
          } else if (scaleResult.type === "price") {
            const pl = found.PreciosLista?.find(
              (p) => Number(p.ListaPrecioId) === Number(listaPrecios),
            );
            const price = pl
              ? Number(pl.PrecioFinal)
              : Number(found.PrecioCosto || 0);
            if (price > 0) {
              cantidad = Number((scaleResult.value / price).toFixed(3));
            }
          }
        }

        handleSelectProduct(
          found,
          "etiqueta",
          cantidad,
          undefined,
          undefined,
          true,
        );
        return "encontrado";
      }
    }

    // 3. Búsqueda normal si no es báscula o no se encontró
    const isNumeric = /^\d+$/.test(term);

    if (isNumeric) {
      const result = await queryClient.fetchQuery({
        queryKey: ["productos-ventas-exact", term],
        queryFn: ({ signal }) =>
          fetchProductosVentas({
            signal,
            search: term,
            page: 1,
            limit: 5,
          }),
        staleTime: 10 * 1000,
      });

      if (result.data && result.data.length === 1) {
        // Producto exacto encontrado
        handleSelectProduct(result.data[0], origen);
        return "encontrado";
      } else if (result.data && result.data.length > 1) {
        const codeNum = parseInt(term, 10);
        const exactMatch = result.data.find((p) => p.Codigo === codeNum);
        if (exactMatch) {
          handleSelectProduct(exactMatch, origen);
          return "encontrado";
        } else {
          // Múltiples sin código exacto → panel de búsqueda
          return mostrarEnPanel(result.data, term);
        }
      } else {
        // Sin coincidencias → buscar con más resultados y mostrar en panel
        const broadResult = await queryClient.fetchQuery({
          queryKey: ["productos-ventas-ambiguous", term],
          queryFn: ({ signal }) =>
            fetchProductosVentas({
              signal,
              search: term,
              page: 1,
              limit: 50,
            }),
          staleTime: 10 * 1000,
        });
        return mostrarEnPanel(broadResult.data, term);
      }
    } else {
      // Contiene letras → buscar y mostrar en panel
      const result = await queryClient.fetchQuery({
        queryKey: ["productos-ventas-text", term],
        queryFn: ({ signal }) =>
          fetchProductosVentas({
            signal,
            search: term,
            page: 1,
            limit: 50,
          }),
        staleTime: 10 * 1000,
      });
      return mostrarEnPanel(result.data, term);
    }
  };

  const handleInputKeyDown = async (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      await processSearchTerm(inputValue);
      setInputValue("");
    }
  };

  // Al cerrarse el escáner, reafirmar foco en el input (o avisar al padre)
  useEffect(() => {
    if (isScannerOpen) {
      seAbrioEscanerRef.current = true;
      return;
    }
    const raf = requestAnimationFrame(() => {
      if (controlaFoco && seAbrioEscanerRef.current) {
        seAbrioEscanerRef.current = false;
        avisosRef.current.onScannerClose?.();
        return;
      }
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [isScannerOpen, controlaFoco]);

  const handleSelectProduct = (
    product: Producto,
    origen: OrigenProducto,
    cantidad: number = 1,
    precioOverride?: number,
    origenPrecio?: OrigenPrecio,
    ingresadoPorBalanza?: boolean,
  ) => {
    avisosRef.current.onProductSelect(
      product,
      cantidad,
      precioOverride,
      origenPrecio,
      ingresadoPorBalanza,
      origen,
    );
    setInputValue("");
    if (controlaFoco) {
      // D8: un artículo por peso leído con la cámara pasa al campo de peso
      if (origen === "camara" && product.TipoVenta === "PESO") {
        setIsScannerOpen(false);
      }
    } else if (!isScannerOpen) {
      inputRef.current?.focus();
    }
  };

  const handleCameraScan = async (decodedText: string) => {
    await processSearchTerm(decodedText, true);
  };

  useImperativeHandle(ref, () => ({
    buscar: (codigo: string) => processSearchTerm(codigo),
    enfocar: () => inputRef.current?.focus(),
  }));

  return (
    <div className="flex-1 h-10 relative">
      <Input
        ref={inputRef}
        id="product-search-input"
        classNames={{
          base: "w-full h-10",
          mainWrapper: "h-full",
          input: "text-xs",
          inputWrapper:
            "h-10 min-h-[40px] font-normal text-default-500 bg-white outline-none hover:border-[#0066ff] focus-within:border-[#0066ff] data-[hover=true]:bg-white rounded-lg border border-[#CBD5E1] shadow-none transition-colors focus-within:ring-2 focus-within:ring-[#0066ff]/15",
        }}
        placeholder="Código, nombre o código*precio (ej: 2*350)"
        size="sm"
        autoFocus
        value={inputValue}
        onValueChange={(value) => {
          if (isSearchingRef.current) return;
          setInputValue(value);
        }}
        onKeyDown={handleInputKeyDown}
        startContent={
          <Button
            isIconOnly
            variant="light"
            size="sm"
            isDisabled={isSearching}
            onPress={() => {
              processSearchTerm(inputValue);
              setInputValue("");
            }}
          >
            {isSearching ? (
              <Spinner size="sm" className="text-[#0066ff]" color="current" />
            ) : (
              <Search className="text-[#0050cb] hover:text-[#003fa4] transition-colors" />
            )}
          </Button>
        }
        endContent={
          <Button
            isIconOnly
            variant="light"
            size="sm"
            isDisabled={isSearching}
            onPress={() => setIsScannerOpen(true)}
            title="Escanear con cámara"
          >
            <ScanBarcode
              className="text-slate-400 hover:text-[#0050cb] transition-colors"
              size={18}
            />
          </Button>
        }
      />

      <CameraScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={handleCameraScan}
      />
    </div>
  );
}
