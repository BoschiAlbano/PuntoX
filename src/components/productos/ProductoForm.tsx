import { modalMotionProps } from "@/lib/motionConfig";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import { useState, useEffect, useRef } from "react";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Card,
  CardBody,
  Button,
  Input,
  Textarea,
  Switch,
  Select,
  SelectItem,
  NumberInput,
  Chip,
  addToast,
  Autocomplete,
  AutocompleteItem,
  Tooltip,
} from "@heroui/react";
import { Producto } from "@/lib/validations/producto.schema";
import { useBreadcrumbStore } from "@/store/useBreadcrumbStore";
import { usePathname } from "next/navigation";
export interface ProductoFormProps {
  initialData: Producto | null;
  onSubmit: (data: Partial<Producto>) => void;
  isSaving: boolean;
  onCancel: () => void;
}
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  PlusIcon,
  FileText,
  Tags,
  DollarSign,
  Package,
  Settings,
  X,
  Percent,
  Trash2,
  Wand2,
  ScanBarcode,
  RotateCcw,
  Search,
} from "lucide-react";
import CameraScannerModal from "@/components/ventas/CameraScannerModal";
import { ImageUploadField } from "@/components/shared/ImageUploadField";
import BuscadorArticuloBase from "@/components/productos/BuscadorArticuloBase";
import { useCopiaArticuloBase } from "@/hooks/useArticuloBase";
import SeleccionarFotoModal, {
  FotoCandidato,
} from "@/components/productos/SeleccionarFotoModal";
import MarcaGenericForm from "../marcas/MarcaForm";
import RubroGenericForm from "../rubros/RubroForm";
import UnidadMedidaGenericForm from "../unidad-medida/UnidadMedidaForm";
import { TiposVenta } from "../../../prisma/generated/prisma";
import { LoadingComponent } from "../loading/loading";

const inputClassNames = {
  inputWrapper:
    "bg-white border border-slate-200 shadow-none hover:border-slate-300 focus-within:!border-[#67afc3] focus-within:ring-1 focus-within:ring-[#67afc3]/20",
};

function getSectionStatus(formData: Partial<Producto>) {
  const general =
    (formData.Codigo ?? 0) > 0 &&
    (formData.CodigoBarra?.trim() ?? "").length > 0 &&
    (formData.Descripcion?.trim() ?? "").length > 0;
  const categorizacion =
    (formData.MarcaId ?? 0) > 0 &&
    (formData.RubroId ?? 0) > 0 &&
    (formData.UnidadMedidaId ?? 0) > 0 &&
    (formData.IvaId ?? 0) > 0;
  const precios = (formData.PreciosLista ?? []).some(
    (p) => (p.PrecioFinal ?? 0) > 0,
  );
  const promociones = true;
  const stock = (formData.Stock ?? 0) > 0;
  return {
    general,
    categorizacion,
    precios,
    promociones,
    stock,
    configuracion: true,
  };
}

const defaultProducto: Producto = {
  Id: 0,
  MarcaId: 0,
  RubroId: 0,
  UnidadMedidaId: 0,
  IvaId: 0,
  Codigo: 0,
  CodigoBarra: "",
  Abreviatura: "",
  Descripcion: "",
  Detalle: "",
  Ubicacion: "",
  ActivarLimiteVenta: false,
  LimiteVenta: 0,
  ActivarHoraVenta: false,
  HoraLimiteVentaDesde: "00:00",
  HoraLimiteVentaHasta: "23:59",
  PermiteStockNegativo: false,
  DescuentaStock: true,
  StockMinimo: 0,
  VencimientoDias: 0,
  TipoVenta: TiposVenta.UNIDAD,
  EstaEliminado: false,
  PrecioCosto: 0,
  PreciosLista: [],
  PromocionesCantidad: [],
  Stock: 0,
  EsCombo: false,
  ComponentesCombo: [],
};

const fetchProductos = async () => {
  const res = await fetch("/api/productos");
  if (!res.ok) throw new Error("Error fetching productos");
  const data = await res.json();
  return data.data;
};

const fetchMarcas = async () => {
  const res = await fetch("/api/marcas");
  if (!res.ok) throw new Error("Error fetching marcas");
  const data = await res.json();
  return data.data;
};

const fetchRubros = async () => {
  const res = await fetch("/api/rubros");
  if (!res.ok) throw new Error("Error fetching rubros");
  const data = await res.json();
  return data.data;
};

const fetchUnidadesMedida = async () => {
  const res = await fetch("/api/unidades-medidas");
  if (!res.ok) throw new Error("Error fetching unidades");
  const data = await res.json();
  return data.data;
};

const fetchIvas = async () => {
  const res = await fetch("/api/ivas");
  if (!res.ok) throw new Error("Error fetching ivas");
  const data = await res.json();
  return data.data;
};

const fetchUltimoCodigo = async () => {
  const res = await fetch("/api/productos/ultimo-codigo");
  if (!res.ok) throw new Error("Error fetching ultimo codigo");
  const data = await res.json();
  return data;
};

const fetchListasPrecios = async () => {
  const res = await fetch("/api/listas-precios");
  if (!res.ok) throw new Error("Error fetching listas");
  const data = await res.json();
  return data.data;
};

type SectionKey =
  | "general"
  | "categorizacion"
  | "precios"
  | "promociones"
  | "stock"
  | "configuracion"
  | "componentes";

export default function ProductoForm({
  initialData,
  onSubmit,
  isSaving,
  onCancel,
}: ProductoFormProps) {
  const [formData, setFormData] = useState<Partial<Producto>>(defaultProducto);
  const stockAlAbrirRef = useRef<number | undefined>(undefined);
  const [activeSection, setActiveSection] = useState<SectionKey>("general");

  const queryClient = useQueryClient();
  const [isMarcaModalOpen, setIsMarcaModalOpen] = useState(false);
  const [isRubroModalOpen, setIsRubroModalOpen] = useState(false);
  const [isUnidadModalOpen, setIsUnidadModalOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = useState<string>("");
  const [isFotoModalOpen, setIsFotoModalOpen] = useState(false);
  const [candidatosFoto, setCandidatosFoto] = useState<FotoCandidato[]>([]);
  const isApplicandoCandidatoRef = useRef(false);

  const buscarFotoTextoMutation = useMutation({
    mutationFn: async (texto: string) => {
      const res = await fetch(
        `/api/productos/buscar-foto-texto?q=${encodeURIComponent(texto)}`,
      );
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error?.error?.message || "Error al buscar imágenes");
      }
      return res.json();
    },
    onSuccess: (data) => {
      setCandidatosFoto(data.results || []);
      if (!data.results || data.results.length === 0) {
        setIsFotoModalOpen(false);
        addToast({
          title: "Sin resultados",
          description:
            "No se encontró ninguna imagen para este producto en Open Food Facts",
          color: "warning",
          timeout: 4000,
        });
      }
    },
    onError: (error: any) => {
      setIsFotoModalOpen(false);
      addToast({
        title: "Error",
        description: error.message || "Error al buscar imágenes",
        color: "danger",
        timeout: 3000,
      });
    },
  });

  const buscarFotoMutation = useMutation({
    mutationFn: async (codigoBarra: string) => {
      const res = await fetch(
        `/api/productos/buscar-foto?codigoBarra=${encodeURIComponent(codigoBarra)}`,
      );
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error?.error?.message || "Error al buscar la foto");
      }
      return res.json();
    },
    onSuccess: (data) => {
      const esCandidato = isApplicandoCandidatoRef.current;
      isApplicandoCandidatoRef.current = false;

      if (data.found) {
        setFotoFile(null);
        setFotoPreview(data.imageBase64);
        setIsFotoModalOpen(false);
        const origen =
          data.fuente === "PUNTO_X" ? " (comunidad PuntoX)" : "";
        addToast({
          title: "Foto encontrada",
          description: data.productName
            ? `Se encontró una imagen para "${data.productName}"${origen}`
            : `Se encontró una imagen para este código de barra${origen}`,
          color: "success",
          timeout: 3000,
        });
        return;
      }

      if (esCandidato) {
        addToast({
          title: "Error",
          description: "No se pudo cargar esa imagen, probá con otra",
          color: "danger",
          timeout: 3000,
        });
        return;
      }

      // No hubo match por código de barra: probamos por descripción del producto
      if (formData.Descripcion) {
        setIsFotoModalOpen(true);
        buscarFotoTextoMutation.mutate(formData.Descripcion);
      } else {
        addToast({
          title: "Sin resultados",
          description:
            "No se encontró ninguna imagen para ese código de barra en Open Food Facts",
          color: "warning",
          timeout: 4000,
        });
      }
    },
    onError: (error: any) => {
      addToast({
        title: "Error",
        description: error.message || "Error al buscar la foto",
        color: "danger",
        timeout: 3000,
      });
    },
  });

  const handleBuscarFoto = () => {
    copia.fotoManual();
    // Un código autogenerado no identifica al producto real: no tiene sentido
    // buscarlo por código exacto, vamos directo a la búsqueda por descripción.
    if (formData.CodigoBarraGenerado) {
      if (formData.Descripcion) {
        setIsFotoModalOpen(true);
        buscarFotoTextoMutation.mutate(formData.Descripcion);
      } else {
        addToast({
          title: "Falta información",
          description:
            "Este código fue generado automáticamente. Cargá una descripción para poder buscar la foto.",
          color: "warning",
          timeout: 4000,
        });
      }
      return;
    }

    if (formData.CodigoBarra) {
      buscarFotoMutation.mutate(formData.CodigoBarra);
    }
  };

  const createMarcaMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/marcas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(extractErrorMessage(error, "Error al crear marca"));
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["marcas-generic"] });
      setFormData((prev) => ({ ...prev, MarcaId: data.Id, MarcaNueva: undefined }));
      setIsMarcaModalOpen(false);
      addToast({
        title: "Éxito",
        description: "Marca creada correctamente",
        color: "success",
        timeout: 3000,
      });
    },
    onError: (error: any) => {
      addToast({
        title: "Error",
        description: error.message || "Error al crear marca",
        color: "danger",
        timeout: 3000,
      });
    },
  });

  const createRubroMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/rubros", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(extractErrorMessage(error, "Error al crear rubro"));
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["rubros-generic"] });
      setFormData((prev) => ({ ...prev, RubroId: data.Id, RubroNuevo: undefined }));
      setIsRubroModalOpen(false);
      addToast({
        title: "Éxito",
        description: "Rubro creado correctamente",
        color: "success",
        timeout: 3000,
      });
    },
    onError: (error: any) => {
      addToast({
        title: "Error",
        description: error.message || "Error al crear rubro",
        color: "danger",
        timeout: 3000,
      });
    },
  });

  const createUnidadMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/unidades-medidas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(extractErrorMessage(error, "Error al crear unidad"));
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["unidades-medidas-generic"] });
      setFormData((prev) => ({ ...prev, UnidadMedidaId: data.Id, UnidadNueva: undefined }));
      setIsUnidadModalOpen(false);
      addToast({
        title: "Éxito",
        description: "Unidad creada correctamente",
        color: "success",
        timeout: 3000,
      });
    },
    onError: (error: any) => {
      addToast({
        title: "Error",
        description: error.message || "Error al crear unidad",
        color: "danger",
        timeout: 3000,
      });
    },
  });

  const { data: productos = [], isLoading: isLoadingProductos } = useQuery({
    queryKey: ["productos-generic"],
    queryFn: fetchProductos,
  });
  const { data: marcas = [], isLoading: isLoadingMarcas } = useQuery({
    queryKey: ["marcas-generic"],
    queryFn: fetchMarcas,
  });
  const { data: rubros = [], isLoading: isLoadingRubros } = useQuery({
    queryKey: ["rubros-generic"],
    queryFn: fetchRubros,
  });
  const { data: unidades = [], isLoading: isLoadingUnidades } = useQuery({
    queryKey: ["unidades-medidas-generic"],
    queryFn: fetchUnidadesMedida,
  });
  const { data: ivas = [], isLoading: isLoadingIvas } = useQuery({
    queryKey: ["ivas-generic"],
    queryFn: fetchIvas,
  });
  const { data: listasPrecios = [], isLoading: isLoadingListas } = useQuery({
    queryKey: ["listas-precios-generic"],
    queryFn: fetchListasPrecios,
    refetchOnMount: true,
    staleTime: 0,
  });

  const { data: nextCodeData } = useQuery({
    queryKey: ["ultimo-codigo"],
    queryFn: fetchUltimoCodigo,
    enabled: !initialData,
    refetchOnMount: "always",
  });

  const { data: fullProduct, isLoading: isLoadingFullProduct } = useQuery({
    queryKey: ["producto-detail", initialData?.Id],
    queryFn: async () => {
      const res = await fetch(`/api/productos/${initialData?.Id}`);
      if (!res.ok) throw new Error("Error loading product");
      return res.json();
    },
    enabled: !!initialData?.Id,
    refetchOnMount: "always",
    // Volver a la ventana no tiene que pisar lo que se está editando
    refetchOnWindowFocus: false,
  });

  const pathname = usePathname();
  const { setOverride } = useBreadcrumbStore();

  useEffect(() => {
    // Stock con el que se abrió el formulario: se manda como StockAnterior al editar
    stockAlAbrirRef.current = (fullProduct ?? initialData)?.Stock;
    if (fullProduct) {
      setFormData(fullProduct);
      if (pathname) {
        setOverride(pathname, fullProduct.Descripcion || "Producto");
      }
    } else if (initialData) {
      setFormData(initialData);
    } else {
      setFormData(defaultProducto);
    }
    setFotoFile(null);
    setFotoPreview("");
  }, [initialData, fullProduct, pathname, setOverride]);

  useEffect(() => {
    if (!initialData && nextCodeData?.ultimoCodigo) {
      setFormData((prev) => ({ ...prev, Codigo: nextCodeData.ultimoCodigo }));
    }
  }, [nextCodeData, initialData]);

  // Un artículo por peso carga el stock en pasos de 1 g (SPEC-STOCK-002, PD6)
  const pasoStock = formData.TipoVenta === TiposVenta.PESO ? "0.001" : "0.01";

  const costoRef = useRef<HTMLDivElement>(null);
  // Solo en el alta: copiar de la base común (SPEC-ART-001)
  const copia = useCopiaArticuloBase({
    datos: formData,
    setDatos: setFormData,
    foto: fotoPreview,
    setFoto: (base64) => {
      setFotoFile(null);
      setFotoPreview(base64);
    },
    catalogos: { marcas, rubros, unidades, ivas },
    // Se espera a que se cierre la cámara o la confirmación, que al cerrarse devuelven el foco
    onCopiado: () => {
      setTimeout(
        () => costoRef.current?.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus(),
        400,
      );
    },
  });

  const leerCodigo = (codigo: string) => {
    setFormData((prev) => ({ ...prev, CodigoBarra: codigo, CodigoBarraGenerado: false }));
    if (!initialData) void copia.leerCodigo(codigo);
  };

  const handleSubmit = () => {
    const dataToSubmit: Partial<Producto> = {
      ...formData,
      EsCombo: false,
      ComponentesCombo: [],
    };
    // Lo que se crea al guardar viaja por nombre, sin el Id
    if (dataToSubmit.MarcaNueva) delete dataToSubmit.MarcaId;
    if (dataToSubmit.RubroNuevo) delete dataToSubmit.RubroId;
    if (dataToSubmit.UnidadNueva) delete dataToSubmit.UnidadMedidaId;
    if (initialData && stockAlAbrirRef.current !== undefined) {
      dataToSubmit.StockAnterior = stockAlAbrirRef.current;
    }
    if (fotoPreview) dataToSubmit.Foto = fotoPreview;
    onSubmit(dataToSubmit);
  };

  const updatePrecio = (
    listaId: number | null,
    field: string,
    value: number,
  ) => {
    setFormData((prev) => {
      if (listaId === null && field === "PrecioCosto") {
        const newCosto = value;
        const newPreciosLista = (prev.PreciosLista || []).map((p) => ({
          ...p,
          PrecioFinal: parseFloat(
            (newCosto * (1 + (p.PorcentajeGanancia || 0) / 100)).toFixed(2),
          ),
        }));
        return {
          ...prev,
          PrecioCosto: newCosto,
          PreciosLista: newPreciosLista,
        };
      }

      const prevCosto = prev.PrecioCosto || 0;
      const currentListas = [...(prev.PreciosLista || [])];
      const listaIndex = currentListas.findIndex(
        (p) => p.ListaPrecioId === listaId,
      );

      const currentLista =
        listaIndex >= 0
          ? currentListas[listaIndex]
          : {
              ListaPrecioId: listaId as number,
              PorcentajeGanancia: 0,
              PrecioFinal: 0,
            };

      if (field === "PorcentajeGanancia") {
        currentLista.PorcentajeGanancia = value;
        currentLista.PrecioFinal = parseFloat(
          (prevCosto * (1 + value / 100)).toFixed(2),
        );
      } else if (field === "PrecioFinal") {
        currentLista.PrecioFinal = value;
        if (prevCosto > 0) {
          currentLista.PorcentajeGanancia = parseFloat(
            ((value / prevCosto - 1) * 100).toFixed(2),
          );
        }
      }

      if (listaIndex >= 0) {
        currentListas[listaIndex] = {
          ...currentLista,
          ListaPrecioId: currentLista.ListaPrecioId as number,
        };
      } else {
        currentListas.push({
          ...currentLista,
          ListaPrecioId: currentLista.ListaPrecioId as number,
        });
      }

      return { ...prev, PreciosLista: currentListas };
    });
  };

  const isEdit = !!initialData;
  return (
    <div className="w-full max-w-7xl mx-auto pb-20">
      {isLoadingFullProduct && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-white/80 backdrop-blur-sm">
          <LoadingComponent message="Cargando detalles..." />
        </div>
      )}

      {/* HEADER SECTION */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm mb-6">
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-xl bg-gradient-to-br from-[#0F2233] to-[#1a364d] shadow-sm flex-shrink-0">
            <Package className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-800 tracking-tight">
              {isEdit ? "Editar Producto" : "Nuevo Producto"}
            </h1>
            <p className="text-sm text-slate-500 font-medium mt-1">
              {isEdit
                ? "Actualiza la información del producto"
                : "Completa los datos para registrar un nuevo producto"}
            </p>
          </div>
        </div>
        <div className="flex gap-3 w-full sm:w-auto">
          <Button
            variant="flat"
            onPress={onCancel}
            isDisabled={isSaving}
            className="flex-1 sm:flex-none font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            Cancelar
          </Button>
          <Button
            onPress={handleSubmit}
            isLoading={isSaving}
            isDisabled={
              !formData.Codigo ||
              !formData.Descripcion ||
              (!formData.MarcaId && !formData.MarcaNueva) ||
              (!formData.RubroId && !formData.RubroNuevo) ||
              (!formData.UnidadMedidaId && !formData.UnidadNueva) ||
              copia.bloqueaGuardar
            }
            className="flex-1 sm:flex-none bg-[#0F2233] hover:bg-[#1a364d] text-white font-semibold shadow-md shadow-[#0F2233]/20"
          >
            {isEdit ? "Actualizar" : "Guardar"}
          </Button>
        </div>
      </div>

      {!isEdit && (
        <BuscadorArticuloBase
          copia={copia}
          datos={formData}
          onEscanear={() => setIsScannerOpen(true)}
          onCodigo={leerCodigo}
          isDisabled={isSaving}
        />
      )}

      {/* ── Grid Layout ───────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (Main Content) */}
        <div className="lg:col-span-2 space-y-6">
          {/* GENERAL */}
          <Card className="shadow-sm border border-slate-200/60 bg-white overflow-visible">
            <CardBody className="p-6">
              <h3 className="text-base font-semibold text-slate-800 mb-5 flex items-center gap-2">
                <FileText size={18} className="text-[#67afc3]" /> Información
                General
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <Input
                  label="Código"
                  placeholder="Ej: 1"
                  autoFocus
                  type="number"
                  value={formData.Codigo?.toString() || ""}
                  max={Number(process.env.MAX_ARTICLE_CODE || 999)}
                  min={1}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      Codigo: parseInt(e.target.value) || 0,
                    })
                  }
                  isRequired
                  isDisabled={isLoadingFullProduct || isSaving}
                  classNames={inputClassNames}
                  description={
                    !initialData &&
                    nextCodeData?.ultimoCodigo &&
                    formData.Codigo !== nextCodeData.ultimoCodigo
                      ? `Sugerido: ${nextCodeData.ultimoCodigo}`
                      : undefined
                  }
                  endContent={
                    !initialData && nextCodeData?.ultimoCodigo ? (
                      <Tooltip
                        content={`Usar código sugerido (${nextCodeData.ultimoCodigo})`}
                        placement="top"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              Codigo: nextCodeData.ultimoCodigo,
                            })
                          }
                          className="text-slate-400 hover:text-[#67afc3] transition-colors focus:outline-none disabled:opacity-30"
                          disabled={
                            isSaving ||
                            formData.Codigo === nextCodeData.ultimoCodigo
                          }
                        >
                          <RotateCcw size={18} />
                        </button>
                      </Tooltip>
                    ) : undefined
                  }
                />
                <Input
                  label="Código de Barras"
                  placeholder="Ej: 7790001234567"
                  value={formData.CodigoBarra || ""}
                  onChange={(e) => {
                    copia.descartar();
                    setFormData({
                      ...formData,
                      CodigoBarra: e.target.value,
                      CodigoBarraGenerado: false,
                    });
                  }}
                  // El lector de código de barras termina con Enter
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || !formData.CodigoBarra?.trim()) return;
                    e.preventDefault();
                    if (!formData.CodigoBarraGenerado) leerCodigo(formData.CodigoBarra.trim());
                  }}
                  type="text"
                  isRequired
                  isDisabled={isSaving}
                  classNames={inputClassNames}
                  endContent={
                    <div className="flex items-center gap-1">
                      <Tooltip content="Escanear código de barras" placement="top">
                        <button
                          type="button"
                          onClick={() => setIsScannerOpen(true)}
                          className="text-slate-400 hover:text-[#67afc3] transition-colors focus:outline-none"
                          disabled={isSaving}
                        >
                          <ScanBarcode size={18} />
                        </button>
                      </Tooltip>
                      <Tooltip
                        content="Generar código automático"
                        placement="top"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            copia.descartar();
                            // Generamos un código de 12 dígitos comenzando con '100'
                            // para evitar choques con balanzas (que usan 13 dígitos y empiezan con 20-29).
                            const randomCode =
                              "100" +
                              Math.floor(Math.random() * 1000000000)
                                .toString()
                                .padStart(9, "0");
                            setFormData({
                              ...formData,
                              CodigoBarra: randomCode,
                              CodigoBarraGenerado: true,
                            });
                          }}
                          className="text-slate-400 hover:text-[#67afc3] transition-colors focus:outline-none"
                          disabled={isSaving}
                        >
                          <Wand2 size={18} />
                        </button>
                      </Tooltip>
                    </div>
                  }
                />
                <Input
                  label="Abreviatura"
                  placeholder="Ej: PROD-001"
                  value={formData.Abreviatura || ""}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      Abreviatura: e.target.value,
                    })
                  }
                  isDisabled={isSaving}
                  classNames={inputClassNames}
                />
                <Input
                  label="Descripción"
                  placeholder="Nombre del producto"
                  value={formData.Descripcion || ""}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      Descripcion: e.target.value,
                    })
                  }
                  isRequired
                  isDisabled={isSaving}
                  classNames={inputClassNames}
                />
              </div>
              <Textarea
                label="Detalle"
                placeholder="Descripción detallada del producto"
                value={formData.Detalle || ""}
                onChange={(e) =>
                  setFormData({ ...formData, Detalle: e.target.value })
                }
                minRows={2}
                isDisabled={isSaving}
                classNames={{ ...inputClassNames, input: "resize-none" }}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
                <Input
                  label="Ubicación"
                  placeholder="Ej: Pasillo 2, Estante B"
                  value={formData.Ubicacion || ""}
                  onChange={(e) =>
                    setFormData({ ...formData, Ubicacion: e.target.value })
                  }
                  isDisabled={isSaving}
                  classNames={inputClassNames}
                />
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Si el código es de fábrica, la descripción, marca, rubro, IVA y foto ayudan a
                completar la base común que usan otros comercios. Tu costo, precio, stock y
                proveedores nunca se comparten.
              </p>
            </CardBody>
          </Card>

          {/* CATEGORIZACIÓN */}
          <Card className="shadow-sm border border-slate-200/60 bg-white overflow-visible">
            <CardBody className="p-6">
              <h3 className="text-base font-semibold text-slate-800 mb-5 flex items-center gap-2">
                <Tags size={18} className="text-[#67afc3]" /> Categorización
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex items-start gap-2">
                  <Autocomplete
                    label="Marca"
                    placeholder={formData.MarcaNueva || "Seleccione una marca"}
                    description={
                      formData.MarcaNueva
                        ? `Se va a crear «${formData.MarcaNueva}» al guardar. Si no, elegí otra opción.`
                        : undefined
                    }
                    selectedKey={
                      formData.MarcaId ? formData.MarcaId.toString() : null
                    }
                    onSelectionChange={(key) =>
                      setFormData((prev) => ({
                        ...prev,
                        MarcaId: key ? parseInt(key.toString()) : 0,
                        MarcaNueva: key ? undefined : prev.MarcaNueva,
                      }))
                    }
                    isRequired
                    isDisabled={isSaving}
                  >
                    {isLoadingMarcas ? (
                      <AutocompleteItem key="0" textValue="Cargando...">
                        Cargando...
                      </AutocompleteItem>
                    ) : (
                      marcas?.map((marca: any) => (
                        <AutocompleteItem
                          key={marca.Id.toString()}
                          textValue={marca.Descripcion}
                        >
                          {marca.Descripcion}
                        </AutocompleteItem>
                      ))
                    )}
                  </Autocomplete>
                  <Button
                    isIconOnly
                    variant="flat"
                    onPress={() => setIsMarcaModalOpen(true)}
                    className="h-14 min-w-12 bg-[#67afc3]/10 text-[#67afc3] hover:bg-[#67afc3]/20 border border-[#67afc3]/20"
                  >
                    <PlusIcon size={18} />
                  </Button>
                </div>

                <div className="flex items-start gap-2">
                  <Autocomplete
                    label="Rubro"
                    placeholder={formData.RubroNuevo || "Seleccione un rubro"}
                    description={
                      formData.RubroNuevo
                        ? `Se va a crear «${formData.RubroNuevo}» al guardar. Si no, elegí otra opción.`
                        : undefined
                    }
                    selectedKey={
                      formData.RubroId ? formData.RubroId.toString() : null
                    }
                    onSelectionChange={(key) =>
                      setFormData((prev) => ({
                        ...prev,
                        RubroId: key ? parseInt(key.toString()) : 0,
                        RubroNuevo: key ? undefined : prev.RubroNuevo,
                      }))
                    }
                    isRequired
                    isDisabled={isSaving}
                  >
                    {isLoadingRubros ? (
                      <AutocompleteItem key="0" textValue="Cargando...">
                        Cargando...
                      </AutocompleteItem>
                    ) : (
                      rubros?.map((rubro: any) => (
                        <AutocompleteItem
                          key={rubro.Id.toString()}
                          textValue={rubro.Descripcion}
                        >
                          {rubro.Descripcion}
                        </AutocompleteItem>
                      ))
                    )}
                  </Autocomplete>
                  <Button
                    isIconOnly
                    variant="flat"
                    onPress={() => setIsRubroModalOpen(true)}
                    className="h-14 min-w-12 bg-[#67afc3]/10 text-[#67afc3] hover:bg-[#67afc3]/20 border border-[#67afc3]/20"
                  >
                    <PlusIcon size={18} />
                  </Button>
                </div>

                <div className="flex items-start gap-2">
                  <Autocomplete
                    label="Unidad de Medida"
                    placeholder={formData.UnidadNueva || "Seleccione unidad"}
                    description={
                      formData.UnidadNueva
                        ? `Se va a crear «${formData.UnidadNueva}» al guardar. Si no, elegí otra opción.`
                        : undefined
                    }
                    selectedKey={
                      formData.UnidadMedidaId
                        ? formData.UnidadMedidaId.toString()
                        : null
                    }
                    onSelectionChange={(key) =>
                      setFormData((prev) => ({
                        ...prev,
                        UnidadMedidaId: key ? parseInt(key.toString()) : 0,
                        UnidadNueva: key ? undefined : prev.UnidadNueva,
                      }))
                    }
                    isRequired
                    isDisabled={isSaving}
                  >
                    {isLoadingUnidades ? (
                      <AutocompleteItem key="0" textValue="Cargando...">
                        Cargando...
                      </AutocompleteItem>
                    ) : (
                      unidades?.map((unidad: any) => (
                        <AutocompleteItem
                          key={unidad.Id.toString()}
                          textValue={unidad.Descripcion}
                        >
                          {unidad.Descripcion}
                        </AutocompleteItem>
                      ))
                    )}
                  </Autocomplete>
                  <Button
                    isIconOnly
                    variant="flat"
                    onPress={() => setIsUnidadModalOpen(true)}
                    className="h-14 min-w-12 bg-[#67afc3]/10 text-[#67afc3] hover:bg-[#67afc3]/20 border border-[#67afc3]/20"
                  >
                    <PlusIcon size={18} />
                  </Button>
                </div>

                <Select
                  label="Tipo de Venta"
                  placeholder="Seleccione tipo"
                  selectedKeys={formData.TipoVenta ? [formData.TipoVenta] : []}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      TipoVenta: e.target.value as TiposVenta,
                    })
                  }
                  isDisabled={isSaving}
                >
                  <SelectItem key={TiposVenta.PESO} textValue={TiposVenta.PESO}>
                    {TiposVenta.PESO}
                  </SelectItem>
                  <SelectItem
                    key={TiposVenta.UNIDAD}
                    textValue={TiposVenta.UNIDAD}
                  >
                    {TiposVenta.UNIDAD}
                  </SelectItem>
                </Select>
              </div>
            </CardBody>
          </Card>

          {/* PRECIOS E IMPUESTOS */}
          <Card className="shadow-sm border border-slate-200/60 bg-white">
            <CardBody className="p-6">
              <h3 className="text-base font-semibold text-slate-800 mb-5 flex items-center gap-2">
                <DollarSign size={18} className="text-[#67afc3]" /> Precios e
                Impuestos
              </h3>

              <div className="mb-5">
                <Select
                  label="IVA"
                  placeholder="Seleccione IVA"
                  selectedKeys={
                    formData.IvaId ? [formData.IvaId.toString()] : []
                  }
                  onChange={(e) => {
                    copia.confirmarIva();
                    setFormData({
                      ...formData,
                      IvaId: parseInt(e.target.value),
                    });
                  }}
                  isRequired
                  isDisabled={isSaving}
                  classNames={{
                    trigger: "bg-slate-50 shadow-none border border-slate-200",
                  }}
                >
                  {isLoadingIvas ? (
                    <SelectItem key="0" textValue="Cargando...">
                      Cargando...
                    </SelectItem>
                  ) : (
                    ivas?.map((iva: any) => (
                      <SelectItem
                        key={iva.Id.toString()}
                        textValue={iva.Descripcion}
                      >
                        {iva.Descripcion}
                      </SelectItem>
                    ))
                  )}
                </Select>
                {copia.ivaPorConfirmar && (
                  <div
                    role="alert"
                    className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
                  >
                    <p>
                      Este IVA lo cargó otro comercio y nadie lo revisó. Confirmalo o elegí otro
                      para poder guardar.
                    </p>
                    <Button
                      size="sm"
                      onPress={copia.confirmarIva}
                      isDisabled={isSaving}
                      className="bg-amber-600 text-white font-semibold self-start sm:self-auto shrink-0"
                    >
                      Confirmar IVA
                    </Button>
                  </div>
                )}
              </div>

              <div
                ref={costoRef}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50/80 mb-5"
              >
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3">
                  Costo Base
                </p>
                <NumberInput
                  label="Precio Costo"
                  classNames={inputClassNames}
                  placeholder="0,00"
                  value={Number(formData.PrecioCosto) || 0}
                  onValueChange={(value) =>
                    updatePrecio(null, "PrecioCosto", value)
                  }
                  isRequired
                  isDisabled={isSaving}
                  min={0}
                />
              </div>

              {isLoadingListas ? (
                <div className="text-center text-sm text-slate-400 py-4">
                  Cargando listas de precios...
                </div>
              ) : listasPrecios.length === 0 ? (
                <div className="text-center text-sm text-slate-400 py-4">
                  No hay listas de precios activas.
                </div>
              ) : (
                <div className="space-y-4">
                  {listasPrecios.map((lista: any) => {
                    const isDefault = lista.PorDefecto;
                    const listaData = formData.PreciosLista?.find(
                      (p) => Number(p.ListaPrecioId) === Number(lista.Id),
                    ) || { PorcentajeGanancia: 0, PrecioFinal: 0 };

                    return (
                      <div
                        key={lista.Id}
                        className={`space-y-3 p-4 rounded-xl border ${
                          isDefault
                            ? "bg-gradient-to-br from-[#67afc3]/5 to-[#4899b0]/5 border-[#67afc3]/30 shadow-sm"
                            : "bg-white border-slate-200"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <div
                            className={`w-1 h-4 rounded-full shrink-0 ${
                              isDefault ? "bg-[#67afc3]" : "bg-slate-300"
                            }`}
                          />
                          <h4 className="font-semibold text-slate-800 text-sm flex-1 truncate">
                            {lista.Nombre}
                          </h4>
                          {isDefault && (
                            <Chip
                              size="sm"
                              variant="flat"
                              className="h-5 text-[10px] bg-[#67afc3]/10 text-[#67afc3] font-semibold tracking-wide"
                            >
                              DEFECTO
                            </Chip>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <NumberInput
                            label="% Ganancia"
                            placeholder="0"
                            value={Number(listaData.PorcentajeGanancia) || 0}
                            onValueChange={(value) =>
                              updatePrecio(
                                lista.Id,
                                "PorcentajeGanancia",
                                value,
                              )
                            }
                            isRequired
                            isDisabled={isSaving}
                            classNames={inputClassNames}
                          />
                          <NumberInput
                            label="Precio Venta"
                            placeholder="0.00"
                            value={Number(listaData.PrecioFinal) || 0}
                            onValueChange={(value) =>
                              updatePrecio(lista.Id, "PrecioFinal", value)
                            }
                            isDisabled={isSaving}
                            classNames={{
                              ...inputClassNames,
                              input: `font-bold ${isDefault ? "text-[#67afc3]" : "text-slate-800"}`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardBody>
          </Card>

          {/* PROMOCIONES */}
          <Card className="shadow-sm border border-slate-200/60 bg-white">
            <CardBody className="p-6">
              <div className="flex items-center justify-between mb-5">
                <h3 className="text-base font-semibold text-slate-800 flex items-center gap-2">
                  <Percent size={18} className="text-[#67afc3]" /> Promociones
                  por Cantidad
                </h3>
                <Button
                  size="sm"
                  variant="flat"
                  className="bg-[#67afc3]/10 text-[#67afc3] font-semibold h-9 rounded-lg"
                  startContent={<PlusIcon size={16} />}
                  onPress={() => {
                    const isPeso = formData.TipoVenta === TiposVenta.PESO;
                    setFormData((prev) => ({
                      ...prev,
                      PromocionesCantidad: [
                        ...(prev.PromocionesCantidad || []),
                        {
                          Cantidad: isPeso ? 0.001 : 2,
                          DescuentoPorcentaje: 0,
                          EstaActiva: true,
                        },
                      ],
                    }));
                  }}
                >
                  Añadir Escala
                </Button>
              </div>

              {(formData.PromocionesCantidad || []).length === 0 ? (
                <div className="text-center py-8 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                  <Percent size={32} className="mx-auto text-slate-300 mb-3" />
                  <p className="text-sm text-slate-500 font-medium">
                    No hay promociones configuradas
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    Añadí escalas para aplicar descuentos por volumen
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {(formData.PromocionesCantidad || []).map((promo, index) => (
                    <div
                      key={index}
                      className="flex flex-col sm:flex-row gap-3 items-center bg-white p-4 rounded-xl border border-slate-200 shadow-sm relative group"
                    >
                      <div className="flex-1 w-full">
                        <NumberInput
                          label={
                            formData.TipoVenta === TiposVenta.PESO
                              ? "A partir de (kg)"
                              : "A partir de (cantidad)"
                          }
                          value={promo.Cantidad}
                          onValueChange={(val) => {
                            const newPromos = [
                              ...(formData.PromocionesCantidad || []),
                            ];
                            newPromos[index].Cantidad = val;
                            setFormData({
                              ...formData,
                              PromocionesCantidad: newPromos,
                            });
                          }}
                          minValue={
                            formData.TipoVenta === TiposVenta.PESO ? 0.001 : 1
                          }
                          step={
                            formData.TipoVenta === TiposVenta.PESO ? 0.001 : 1
                          }
                          formatOptions={
                            formData.TipoVenta === TiposVenta.PESO
                              ? {
                                  minimumFractionDigits: 3,
                                  maximumFractionDigits: 3,
                                }
                              : {
                                  minimumFractionDigits: 0,
                                  maximumFractionDigits: 0,
                                }
                          }
                          classNames={inputClassNames}
                        />
                      </div>
                      <div className="flex-1 w-full">
                        <NumberInput
                          label="% de Descuento"
                          value={promo.DescuentoPorcentaje}
                          onValueChange={(val) => {
                            const newPromos = [
                              ...(formData.PromocionesCantidad || []),
                            ];
                            newPromos[index].DescuentoPorcentaje = val;
                            setFormData({
                              ...formData,
                              PromocionesCantidad: newPromos,
                            });
                          }}
                          minValue={0}
                          classNames={inputClassNames}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch
                          size="sm"
                          isSelected={promo.EstaActiva}
                          onValueChange={(val) => {
                            const newPromos = [
                              ...(formData.PromocionesCantidad || []),
                            ];
                            newPromos[index].EstaActiva = val;
                            setFormData({
                              ...formData,
                              PromocionesCantidad: newPromos,
                            });
                          }}
                        />
                        <Button
                          isIconOnly
                          size="sm"
                          color="danger"
                          variant="light"
                          className="text-red-400 hover:bg-red-50"
                          onPress={() => {
                            const newPromos = [
                              ...(formData.PromocionesCantidad || []),
                            ];
                            newPromos.splice(index, 1);
                            setFormData({
                              ...formData,
                              PromocionesCantidad: newPromos,
                            });
                          }}
                        >
                          <Trash2 size={18} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        {/* Right Column (Sidebar Content) */}
        <div className="space-y-6">
          {/* ESTADO Y FOTO */}
          <Card className="shadow-sm border border-slate-200/60 bg-white">
            <CardBody className="p-6">
              <h3 className="text-base font-semibold text-slate-800 mb-5 flex items-center gap-2">
                <Settings size={18} className="text-[#67afc3]" /> Estado y Foto
              </h3>

              <div className="mb-6 p-4 rounded-xl border border-slate-100 bg-slate-50 flex justify-between items-center">
                <div>
                  <p className="font-medium text-slate-700 text-sm">
                    Visibilidad
                  </p>
                  <p className="text-xs text-slate-500">
                    ¿El producto está disponible?
                  </p>
                </div>
                <Switch
                  isSelected={!formData.EstaEliminado}
                  onValueChange={(value) =>
                    setFormData({
                      ...formData,
                      EstaEliminado: !value,
                      EsCombo: false,
                    })
                  }
                  color={formData.EstaEliminado ? "danger" : "success"}
                  isDisabled={isSaving}
                >
                  <span
                    className={`text-sm font-bold ml-1 ${
                      formData.EstaEliminado
                        ? "text-rose-600"
                        : "text-emerald-600"
                    }`}
                  >
                    {formData.EstaEliminado ? "Inactivo" : "Activo"}
                  </span>
                </Switch>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <ImageUploadField
                  existingImageUrl={formData.Foto || null}
                  previewUrl={fotoPreview}
                  onChange={(file, base64) => {
                    copia.fotoManual();
                    // Quitar: primero la recién elegida; si no hay, la que tenía guardada
                    if (!file && !fotoPreview) setFormData((prev) => ({ ...prev, Foto: "" }));
                    setFotoFile(file);
                    setFotoPreview(base64);
                  }}
                  disabled={isSaving}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="flat"
                  className="mt-3 bg-slate-100 text-slate-700 hover:bg-slate-200"
                  startContent={<Search size={16} />}
                  isDisabled={isSaving || !formData.CodigoBarra}
                  isLoading={buscarFotoMutation.isPending}
                  onPress={handleBuscarFoto}
                >
                  Buscar foto por código de barra
                </Button>
              </div>
            </CardBody>
          </Card>

          {/* INVENTARIO */}
          <Card className="shadow-sm border border-slate-200/60 bg-white">
            <CardBody className="p-6">
              <h3 className="text-base font-semibold text-slate-800 mb-5 flex items-center gap-2">
                <Package size={18} className="text-[#67afc3]" /> Inventario
              </h3>

              <div className="space-y-4 mb-6">
                <Input
                  label="Stock Actual"
                  classNames={inputClassNames}
                  placeholder="0"
                  type="number"
                  step={pasoStock}
                  value={formData.Stock?.toString() || ""}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      Stock: parseFloat(e.target.value) || 0,
                    })
                  }
                  isDisabled={isSaving || formData.EsCombo}
                  description={
                    formData.EsCombo ? "Calculado por componentes." : undefined
                  }
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Stock Mínimo"
                    classNames={inputClassNames}
                    placeholder="0"
                    type="number"
                    step={pasoStock}
                    value={formData.StockMinimo?.toString() || ""}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        StockMinimo: parseFloat(e.target.value) || 0,
                      })
                    }
                    isDisabled={isSaving || formData.EsCombo}
                  />
                  <Input
                    label="Venc. (Días)"
                    classNames={inputClassNames}
                    placeholder="0"
                    type="number"
                    value={formData.VencimientoDias?.toString() || ""}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        VencimientoDias: parseInt(e.target.value) || 0,
                      })
                    }
                    isDisabled={isSaving}
                  />
                </div>
              </div>

              <div className="pt-5 border-t border-slate-100 space-y-4">
                <Switch
                  isSelected={formData.DescuentaStock}
                  onValueChange={(value) =>
                    setFormData({ ...formData, DescuentaStock: value })
                  }
                  isDisabled={isSaving}
                  size="sm"
                  classNames={{
                    label: "text-sm text-slate-700 font-medium ml-2",
                  }}
                >
                  Descuenta Stock al vender
                </Switch>
                <Switch
                  isSelected={formData.PermiteStockNegativo}
                  onValueChange={(value) =>
                    setFormData({ ...formData, PermiteStockNegativo: value })
                  }
                  isDisabled={isSaving}
                  size="sm"
                  classNames={{
                    label: "text-sm text-slate-700 font-medium ml-2",
                  }}
                >
                  Permite Stock Negativo
                </Switch>
              </div>
            </CardBody>
          </Card>

          {/* CONFIGURACIÓN AVANZADA */}
          <Card className="shadow-sm border border-slate-200/60 bg-white">
            <CardBody className="p-6">
              <h3 className="text-base font-semibold text-slate-800 mb-5 flex items-center gap-2">
                <Settings size={18} className="text-[#67afc3]" /> Opciones
                Avanzadas
              </h3>

              <div className="space-y-5">
                <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/50 space-y-3">
                  <Switch
                    isSelected={formData.ActivarLimiteVenta}
                    onValueChange={(value) =>
                      setFormData({ ...formData, ActivarLimiteVenta: value })
                    }
                    isDisabled={isSaving}
                    size="sm"
                    classNames={{
                      label: "text-sm text-slate-700 font-medium ml-2",
                    }}
                  >
                    Límite Máximo por Venta
                  </Switch>
                  {formData.ActivarLimiteVenta && (
                    <NumberInput
                      label="Cantidad Máxima"
                      size="sm"
                      classNames={inputClassNames}
                      value={Number(formData.LimiteVenta) || 0}
                      onValueChange={(value) =>
                        setFormData({ ...formData, LimiteVenta: Number(value) })
                      }
                      isDisabled={isSaving}
                    />
                  )}
                </div>

                <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/50 space-y-3">
                  <Switch
                    isSelected={formData.ActivarHoraVenta}
                    onValueChange={(value) =>
                      setFormData({ ...formData, ActivarHoraVenta: value })
                    }
                    isDisabled={isSaving}
                    size="sm"
                    classNames={{
                      label: "text-sm text-slate-700 font-medium ml-2",
                    }}
                  >
                    Restricción Horaria
                  </Switch>
                  {formData.ActivarHoraVenta && (
                    <div className="grid grid-cols-2 gap-3 mt-2">
                      <Input
                        label="Desde"
                        size="sm"
                        classNames={inputClassNames}
                        type="time"
                        value={formData.HoraLimiteVentaDesde || ""}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            HoraLimiteVentaDesde: e.target.value,
                          })
                        }
                        isDisabled={isSaving}
                      />
                      <Input
                        label="Hasta"
                        size="sm"
                        classNames={inputClassNames}
                        type="time"
                        value={formData.HoraLimiteVentaHasta || ""}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            HoraLimiteVentaHasta: e.target.value,
                          })
                        }
                        isDisabled={isSaving}
                      />
                    </div>
                  )}
                </div>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      {/* ── Sub-modales ────────────────────────────────────────────── */}
      <Modal
        isOpen={isMarcaModalOpen}
        onClose={() => setIsMarcaModalOpen(false)}
        size="2xl"
        backdrop="opaque"
        isDismissable={!isSaving}
        scrollBehavior="inside"
        motionProps={modalMotionProps}
        classNames={{ backdrop: "bg-slate-900/50", base: "bg-white" }}
      >
        <MarcaGenericForm
          isOpen={isMarcaModalOpen}
          onClose={() => setIsMarcaModalOpen(false)}
          initialData={null}
          onSubmit={(data) => {
            createMarcaMutation.mutate(data);
          }}
          isSaving={createMarcaMutation.isPending}
        />
      </Modal>

      <Modal
        isOpen={isRubroModalOpen}
        onClose={() => setIsRubroModalOpen(false)}
        size="2xl"
        backdrop="opaque"
        isDismissable={!isSaving}
        scrollBehavior="inside"
        motionProps={modalMotionProps}
        classNames={{ backdrop: "bg-slate-900/50", base: "bg-white" }}
      >
        <RubroGenericForm
          isOpen={isRubroModalOpen}
          onClose={() => setIsRubroModalOpen(false)}
          initialData={null}
          onSubmit={(data) => {
            createRubroMutation.mutate(data);
          }}
          isSaving={createRubroMutation.isPending}
        />
      </Modal>

      <Modal
        isOpen={isUnidadModalOpen}
        onClose={() => setIsUnidadModalOpen(false)}
        size="2xl"
        backdrop="opaque"
        isDismissable={!isSaving}
        scrollBehavior="inside"
        motionProps={modalMotionProps}
        classNames={{ backdrop: "bg-slate-900/50", base: "bg-white" }}
      >
        <UnidadMedidaGenericForm
          isOpen={isUnidadModalOpen}
          onClose={() => setIsUnidadModalOpen(false)}
          initialData={null}
          onSubmit={(data) => {
            createUnidadMutation.mutate(data);
          }}
          isSaving={createUnidadMutation.isPending}
        />
      </Modal>

      <CameraScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={(code) => {
          setIsScannerOpen(false);
          leerCodigo(code);
        }}
      />

      <SeleccionarFotoModal
        isOpen={isFotoModalOpen}
        onClose={() => setIsFotoModalOpen(false)}
        isLoading={buscarFotoTextoMutation.isPending}
        candidatos={candidatosFoto}
        onSelect={(candidato: FotoCandidato) => {
          isApplicandoCandidatoRef.current = true;
          buscarFotoMutation.mutate(candidato.code);
        }}
      />
    </div>
  );
}
