/**
 * Copiar un artículo de la base común en "Nuevo artículo" (SPEC-ART-001 T6).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, configure, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ProductoForm from "./ProductoForm";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  const Caja = ({ children }: any) => <div>{typeof children === "function" ? children(() => {}) : children}</div>;
  return {
    ...actual,
    addToast: vi.fn(),
    Modal: ({ children, isOpen }: any) => (isOpen ? <div data-testid="modal">{children}</div> : null),
    ModalContent: Caja, ModalHeader: Caja, ModalBody: Caja, ModalFooter: Caja,
  };
});
vi.mock("../../../prisma/generated/prisma", () => ({ TiposVenta: { UNIDAD: "UNIDAD", PESO: "PESO" } }));
vi.mock("../marcas/MarcaForm", () => ({ default: () => null }));
vi.mock("../rubros/RubroForm", () => ({ default: () => null }));
vi.mock("../unidad-medida/UnidadMedidaForm", () => ({ default: () => null }));
vi.mock("@/components/ventas/CameraScannerModal", () => ({
  default: ({ isOpen, onScanSuccess }: any) =>
    isOpen ? <button onClick={() => onScanSuccess("012345678905")}>simular lectura</button> : null,
}));

// Hay una espera de 400 ms antes de buscar y otra antes del foco
configure({ asyncUtilTimeout: 5000 });

const CODIGO = "7790040133501";
const entrada = (extra: object = {}) => ({
  CodigoBarra: CODIGO,
  Descripcion: "Oreo 118 g",
  Marca: "OREO",
  Contenido: "118 g",
  Categoria: { Id: 7, Nombre: "Golosinas" },
  IvaPorcentaje: 21,
  TipoVenta: "UNIDAD",
  UnidadMedida: "Unidad",
  ImageUrl: null,
  Revisado: true,
  ArticuloPropio: null,
  ...extra,
});

let porCodigo: any;
let porTexto: any[];
let fotos: Record<string, Promise<any>>;
let llamadas: { url: string; metodo: string }[];

const json = (cuerpo: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => cuerpo });

beforeEach(() => {
  porCodigo = { data: [entrada()], articuloPropio: null };
  porTexto = [entrada()];
  fotos = {};
  llamadas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (ruta: string, init?: RequestInit) => {
      const url = new URL(ruta, "http://x");
      llamadas.push({ url: ruta, metodo: init?.method ?? "GET" });
      switch (url.pathname) {
        case "/api/articulos-base":
          if (porCodigo === "FALLA") return json({}, false);
          return json(url.searchParams.has("codigoBarra") ? porCodigo : { data: porTexto });
        case "/api/marcas":
          return json({ data: [{ Id: 4, Descripcion: "Oreo", EstaEliminado: false }] });
        case "/api/rubros":
          return json({ data: [{ Id: 5, Descripcion: "Almacén", EstaEliminado: false, CategoriaId: 7 }] });
        case "/api/unidades-medidas":
          return json({ data: [{ Id: 6, Descripcion: "Unidad", EstaEliminado: false }] });
        case "/api/ivas":
          return json({ data: [{ Id: 2, Descripcion: "IVA 21%", Porcentaje: "21", EstaEliminado: false }] });
        case "/api/productos/ultimo-codigo":
          return json({ ultimoCodigo: 33 });
        case "/api/productos/buscar-foto":
          return json(await fotos[url.searchParams.get("codigoBarra")!]);
        default:
          return json({ data: [] });
      }
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function abrir(props: object = {}) {
  const onSubmit = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProductoForm initialData={null} onSubmit={onSubmit} onCancel={vi.fn()} isSaving={false} {...props} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getByLabelText(/^Código(?! de)/)).toHaveValue(33));
  return onSubmit;
}
const buscador = () => screen.getByLabelText("Buscar en la base común");
const campoCodigo = () => screen.getByLabelText(/Código de Barras/);
const descripcion = () => screen.getByLabelText(/^Descripción/);
const guardar = () => screen.getByRole("button", { name: "Guardar" });
const escanear = (codigo: string) => {
  fireEvent.change(campoCodigo(), { target: { value: codigo } });
  fireEvent.keyDown(campoCodigo(), { key: "Enter" });
};
const elegirPorNombre = async (texto = "oreo", nombre = /Oreo 118 g/) => {
  fireEvent.change(buscador(), { target: { value: texto } });
  fireEvent.click(await screen.findByRole("button", { name: nombre }));
};
const escrituras = () => llamadas.filter((l) => l.metodo !== "GET");

// Dibuja el formulario entero: con la computadora cargada pasa los 5 s por defecto
vi.setConfig({ testTimeout: 20_000 });

describe("copiar de la base común", () => {
  it("elegir uno completa todo menos costo, precio y stock, y lleva el foco a Costo", async () => {
    fotos[CODIGO] = Promise.resolve({ found: true, imageBase64: "Rk9UTw==" });
    porTexto = [entrada({ ImageUrl: "https://x/f.jpg" })];
    const onSubmit = await abrir();
    await elegirPorNombre();
    await waitFor(() => expect(descripcion()).toHaveValue("Oreo 118 g"));
    await waitFor(() => expect(guardar()).not.toBeDisabled());
    await waitFor(() => expect(screen.getByRole("textbox", { name: /Precio Costo/ })).toHaveFocus());
    fireEvent.click(guardar());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      CodigoBarra: CODIGO, Descripcion: "Oreo 118 g", MarcaId: 4, RubroId: 5, UnidadMedidaId: 6,
      IvaId: 2, TipoVenta: "UNIDAD", Foto: "Rk9UTw==", PrecioCosto: 0, Stock: 0, PreciosLista: [],
    });
  });

  it("al escanear se conserva el código leído, aunque la base lo guarde de otra forma", async () => {
    porCodigo = { data: [entrada({ CodigoBarra: "0012345678905" })], articuloPropio: null };
    const onSubmit = await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Escanear con la cámara" }));
    fireEvent.click(await screen.findByText("simular lectura"));
    await waitFor(() => expect(guardar()).not.toBeDisabled());
    fireEvent.click(guardar());
    expect(onSubmit.mock.calls[0][0].CodigoBarra).toBe("012345678905");
  });

  it("sin revisar, no deja guardar hasta confirmar el IVA", async () => {
    porCodigo = { data: [entrada({ Revisado: false })], articuloPropio: null };
    await abrir();
    escanear(CODIGO);
    const confirmar = await screen.findByRole("button", { name: "Confirmar IVA" });
    expect(guardar()).toBeDisabled();
    expect(screen.getByText(/confirmar el IVA/)).toBeInTheDocument();
    fireEvent.click(confirmar);
    await waitFor(() => expect(guardar()).not.toBeDisabled());
  });

  it("con datos escritos pregunta, y cancelar no cambia nada", async () => {
    await abrir();
    fireEvent.change(descripcion(), { target: { value: "Mi galletita" } });
    escanear(CODIGO);
    await screen.findByText("¿Reemplazar lo que cargaste?");
    fireEvent.click(screen.getAllByRole("button", { name: "Cancelar" }).at(-1)!);
    expect(descripcion()).toHaveValue("Mi galletita");
    expect(screen.queryByText(/Se completó/)).toBeNull();

    escanear(CODIGO);
    fireEvent.click(await screen.findByRole("button", { name: "Reemplazar" }));
    await waitFor(() => expect(descripcion()).toHaveValue("Oreo 118 g"));
  });

  it("si ya lo tiene ofrece abrirlo y no copia; un combo se abre en su pantalla", async () => {
    porCodigo = { data: [entrada()], articuloPropio: { Id: 12, Descripcion: "Mi Oreo", EsCombo: false } };
    porTexto = [entrada({ ArticuloPropio: { Id: 13, Descripcion: "Pack", EsCombo: true } })];
    await abrir();
    escanear(CODIGO);
    expect(await screen.findByText("Mi Oreo")).toBeInTheDocument();
    expect(screen.getByText("Abrirlo").closest("a")).toHaveAttribute("href", "/productos/12");
    await elegirPorNombre();
    expect(screen.getByText("Abrirlo").closest("a")).toHaveAttribute("href", "/productos/promociones-combo/13");
    expect(descripcion()).toHaveValue("");
  });

  it("lo que no existe se crea recién al guardar: viaja por nombre y sin Id", async () => {
    porCodigo = {
      data: [entrada({ Marca: "Terrabusi", Categoria: { Id: 99, Nombre: "Galletitas" }, UnidadMedida: "Paquete" })],
      articuloPropio: null,
    };
    const onSubmit = await abrir();
    escanear(CODIGO);
    expect(await screen.findByText(/Se va a crear «Terrabusi»/)).toBeInTheDocument();
    await waitFor(() => expect(guardar()).not.toBeDisabled());
    expect(escrituras()).toEqual([]);
    fireEvent.click(guardar());
    const enviado = onSubmit.mock.calls[0][0];
    expect(enviado).toMatchObject({ MarcaNueva: "Terrabusi", RubroNuevo: "Galletitas", UnidadNueva: "Paquete" });
    expect(enviado).not.toHaveProperty("MarcaId");
    expect(enviado).not.toHaveProperty("RubroId");
    expect(enviado).not.toHaveProperty("UnidadMedidaId");
  });

  it.each([["sin resultado", { data: [], articuloPropio: null }], ["con error", "FALLA"]])(
    "%s, se sigue cargando a mano",
    async (_, respuesta) => {
      porCodigo = respuesta;
      await abrir();
      escanear(CODIGO);
      await waitFor(() => expect(screen.queryByText("Buscando…")).toBeNull());
      expect(campoCodigo()).toHaveValue(CODIGO);
      fireEvent.change(descripcion(), { target: { value: "A mano" } });
      expect(descripcion()).toHaveValue("A mano");
      expect(screen.queryByTestId("modal")).toBeNull();
    },
  );

  it("si se elige otra mientras carga la foto, no queda la de la anterior", async () => {
    let soltar!: (v: unknown) => void;
    fotos[CODIGO] = new Promise((r) => (soltar = r));
    porTexto = [entrada({ ImageUrl: "https://x/f.jpg" }), entrada({ CodigoBarra: "7790040133600", Descripcion: "Pepitos" })];
    const onSubmit = await abrir();
    await elegirPorNombre();
    await screen.findByText("Trayendo la foto…");
    expect(guardar()).toBeDisabled();
    await elegirPorNombre("oreo", /Pepitos/);
    await waitFor(() => expect(descripcion()).toHaveValue("Pepitos"));
    await act(async () => soltar({ found: true, imageBase64: "VIEJA" }));
    await waitFor(() => expect(guardar()).not.toBeDisabled());
    fireEvent.click(guardar());
    expect(onSubmit.mock.calls[0][0].Foto).toBeFalsy();
  });

  it("al editar no aparece, y Enter en el código no busca", async () => {
    const producto = { Id: 9, Codigo: 33, CodigoBarra: CODIGO, Descripcion: "Yerba", PreciosLista: [] } as any;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProductoForm initialData={producto} onSubmit={vi.fn()} onCancel={vi.fn()} isSaving={false} />
      </QueryClientProvider>,
    );
    expect(screen.queryByLabelText("Buscar en la base común")).toBeNull();
    fireEvent.keyDown(campoCodigo(), { key: "Enter" });
    expect(llamadas.some((l) => l.url.startsWith("/api/articulos-base"))).toBe(false);
  });
});
