/**
 * Listado de promociones del proveedor: estado, resultados, acciones y permisos (SPEC-PROV-013, T10).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import { BASE, HOY, en, falla, promocion, respuesta } from "./fixtures-tests";
import { PromocionesCRUD } from "./PromocionesCRUD";
import { textoVigencia } from "./tipos";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  const Caja = ({ children }: any) => <div>{children}</div>;
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen }: any) => (isOpen ? <div role="dialog">{children}</div> : null),
    ModalContent: Caja,
    ModalHeader: Caja,
    ModalBody: Caja,
    ModalFooter: Caja,
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/portal-proveedor/promociones",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("./PromocionModal", () => ({
  PromocionModal: ({ isOpen, promocionId }: any) => (isOpen ? <div>modal-{promocionId ?? "nueva"}</div> : null),
}));

const VENTAS = { unidades: 412, pedidos: 38, importeDescontado: 280000, unidadesUsadas: 450 };
const empezada = { empezada: true, fechaDesde: en(-2), fechaHasta: en(3), resultados: VENTAS };
const FILAS = [
  promocion({ Id: 1, nombre: "Futura" }),
  promocion({ Id: 2, nombre: "Actual", ...empezada, estado: "VIGENTE", topeTotal: 500 }),
  promocion({
    Id: 3,
    nombre: "Frenada",
    ...empezada,
    estado: "PAUSADA",
    estaActiva: false,
    aviso: { comunicadoId: 5, estado: "BORRADOR", fecha: null },
  }),
  promocion({ Id: 4, nombre: "Vieja", ...empezada, fechaHasta: en(-1), estado: "TERMINADA" }),
];

const fetchMock = vi.fn();
let cambio: () => Response;
const cambios = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method)
    .map(([url, init]) => [init.method, url, init.body ? JSON.parse(init.body) : null]);

function abrir(permisos = ["comunicados:get", "comunicados:set"]) {
  useUserStore.setState({ roles: [], permissions: permisos } as any);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <PromocionesCRUD />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const fila = async (texto: string) => {
  await waitFor(() => expect(within(screen.getAllByRole("grid")[0]).getByText(texto)).toBeInTheDocument());
  return within(within(screen.getAllByRole("grid")[0]).getByText(texto).closest("tr") as HTMLElement);
};
const botones = (f: Awaited<ReturnType<typeof fila>>) => f.getAllByRole("button").map((b) => b.textContent);

describe("PromocionesCRUD", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cambio = () => respuesta({ Id: 1, estado: "VIGENTE", aviso: null });
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method
        ? cambio()
        : respuesta({ data: FILAS, pagination: { page: 1, limit: 10, total: 4, totalPages: 1 } }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("muestra estado, vigencia y resultados, y las acciones de cada estado", async () => {
    abrir();
    expect(botones(await fila("Futura"))).toEqual(["Ver", "Editar", "Pausar", "Borrar"]);
    const actual = await fila("Actual");
    expect(botones(actual)).toEqual(["Ver", "Editar", "Pausar", "Terminar hoy"]);
    expect(actual.getByText("Vigente")).toBeInTheDocument();
    expect(actual.getByText(textoVigencia(FILAS[1], HOY))).toBeInTheDocument();
    expect(actual.getByText("38 pedidos · 412 u.")).toBeInTheDocument();
    expect(actual.getByText(/280\.000,00 de descuento/)).toBeInTheDocument();
    expect(actual.getByText("Tope: 450 de 500")).toBeInTheDocument();
    expect(botones(await fila("Frenada"))).toEqual(["Ver", "Editar", "Reanudar", "Terminar hoy"]);
    expect(botones(await fila("Vieja"))).toEqual(["Ver"]);
  });

  it("sin comunicados:set es solo lectura", async () => {
    const usuario = abrir(["comunicados:get"]);
    for (const p of FILAS) expect(botones(await fila(p.nombre))).toEqual(["Ver"]);
    expect(screen.queryByText("Nueva promoción")).not.toBeInTheDocument();
    await usuario.click((await fila("Actual")).getByRole("button", { name: /Ver/ }));
    expect(within(screen.getByRole("dialog")).getByText("450 de 500")).toBeInTheDocument();
  });

  it("editar abre la promoción elegida", async () => {
    const usuario = abrir();
    await usuario.click((await fila("Actual")).getByRole("button", { name: /Editar/ }));
    expect(screen.getByText("modal-2")).toBeInTheDocument();
  });

  it("terminar hoy aclara hasta cuándo vale y recién después lo pide", async () => {
    const usuario = abrir();
    await usuario.click((await fila("Actual")).getByRole("button", { name: /Terminar hoy/ }));
    const dialogo = within(screen.getByRole("dialog"));
    expect(dialogo.getByText(/23:59/)).toHaveTextContent("Para cortarla ya, usá Pausar");
    expect(cambios()).toEqual([]);
    await usuario.click(dialogo.getByRole("button", { name: "Terminar hoy" }));
    await waitFor(() => expect(cambios()).toEqual([["PATCH", BASE, { Id: 2, accion: "TERMINAR" }]]));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("reanudar dice que el aviso no se vuelve a programar", async () => {
    const usuario = abrir();
    await usuario.click((await fila("Frenada")).getByRole("button", { name: /Reanudar/ }));
    const dialogo = within(screen.getByRole("dialog"));
    expect(dialogo.getByText(/no se vuelve a programar/)).toBeInTheDocument();
    await usuario.click(dialogo.getByRole("button", { name: "Reanudar" }));
    await waitFor(() => expect(cambios()).toEqual([["PATCH", BASE, { Id: 3, accion: "REANUDAR" }]]));
  });

  it("si tiene pedidos, el rechazo al borrar queda a la vista", async () => {
    const mensaje = "La promoción ya tiene pedidos y no se puede borrar. Podés pausarla o terminarla";
    cambio = () => falla(mensaje, 409);
    const usuario = abrir();
    await usuario.click((await fila("Futura")).getByRole("button", { name: /Borrar/ }));
    await usuario.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Borrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(mensaje);
    expect(cambios()).toEqual([["DELETE", `${BASE}?Id=1`, null]]);
  });
});
