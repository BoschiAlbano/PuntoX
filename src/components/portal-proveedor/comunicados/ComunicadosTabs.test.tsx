/**
 * Pantalla de comunicados del proveedor: listado, acciones por estado y seguidores (SPEC-PROV-012, T11).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import { ComunicadosTabs } from "./ComunicadosTabs";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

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
  usePathname: () => "/portal-proveedor/comunicados",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("./ComunicadoModal", () => ({
  ComunicadoModal: ({ isOpen, comunicadoId }: any) => (isOpen ? <div>modal-{comunicadoId ?? "nuevo"}</div> : null),
}));

const BASE = "/api/portal-proveedor/comunicados";

const comunicado = (id: number, estado: string, extra = {}) => ({
  id,
  tipo: "AVISO",
  titulo: `Aviso ${id}`,
  mensaje: "Texto",
  imagenUrl: null,
  imagenPath: null,
  articulos: [],
  audiencia: "SEGUIDORES",
  audienciaRefs: [],
  estado,
  fechaProgramada: null,
  fechaEnvio: null,
  automatico: false,
  dePromocion: false,
  metricas: null,
  ...extra,
});

const METRICAS = { alcanzados: 210, leidos: 96, clics: 41, pedidos: 7 };
const ENVIO = "2026-12-20T15:00:00.000Z";

const FILAS = [
  comunicado(1, "BORRADOR"),
  comunicado(2, "PROGRAMADO", { fechaProgramada: "2026-12-28" }),
  comunicado(3, "ENVIADO", { fechaEnvio: ENVIO, metricas: METRICAS }),
  comunicado(4, "ENVIADO", { fechaEnvio: ENVIO, metricas: METRICAS, automatico: true }),
  comunicado(5, "RETIRADO", { fechaEnvio: ENVIO, metricas: METRICAS }),
];

const seguidor = (id: number, nombre: string, extra = {}) => ({
  id,
  nombre,
  localidad: "Rosario",
  esCliente: false,
  fechaSeguimiento: ENVIO,
  invitadoEl: null,
  puedeInvitar: false,
  ...extra,
});

const respuesta = (cuerpo: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => cuerpo }) as Response;

const fetchMock = vi.fn();
let cupo = { limite: 3, usados: 1, quedan: 2 };
let cambio: () => Response;

const cambios = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method)
    .map(([url, init]) => [init.method, url, init.body ? JSON.parse(init.body) : null]);

function abrir(permisos: string[] = ["comunicados:get", "comunicados:set"]) {
  useUserStore.setState({ roles: [], permissions: permisos } as any);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ComunicadosTabs />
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

describe("ComunicadosTabs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cupo = { limite: 3, usados: 1, quedan: 2 };
    cambio = () => respuesta({ id: 1 });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method) return cambio();
      if (url.startsWith("/api/portal-proveedor/seguidores")) {
        return respuesta({
          data: [
            seguidor(11, "Kiosco Sur", { puedeInvitar: true }),
            seguidor(12, "Almacén Norte", { invitadoEl: "2026-12-05T15:00:00.000Z" }),
            seguidor(13, "Súper Oeste", { esCliente: true, invitadoEl: "2026-11-05T15:00:00.000Z" }),
          ],
          pagination: { page: 1, limit: 10, total: 3, totalPages: 1 },
          resumen: { total: 210, clientes: 34 },
        });
      }
      return respuesta({ data: FILAS, pagination: { page: 1, limit: 10, total: 5, totalPages: 1 }, cupo });
    });
    vi.stubGlobal("fetch", fetchMock);
    // HeroUI Tabs mide el cursor con ResizeObserver, que jsdom no trae
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("muestra el cupo, las métricas y las acciones que corresponden a cada estado", async () => {
    abrir();
    expect(await screen.findByText("Te quedan 2 hoy")).toBeInTheDocument();
    expect(botones(await fila("Aviso 1"))).toEqual(["Ver", "Editar", "Borrar"]);
    expect(botones(await fila("Aviso 2"))).toEqual(["Ver", "Editar o cambiar día", "Cancelar envío"]);
    expect((await fila("Aviso 2")).getByText("Sale el lunes 28/12")).toBeInTheDocument();
    const enviado = await fila("Aviso 3");
    expect(botones(enviado)).toEqual(["Ver", "Retirar"]);
    for (const n of ["210", "96", "41", "7"]) expect(enviado.getByText(n)).toBeInTheDocument();
    expect(botones(await fila("Aviso 4"))).toEqual(["Ver", "Retirar"]);
    expect(botones(await fila("Aviso 5"))).toEqual(["Ver"]);
  });

  it("sin comunicados:set solo se puede mirar", async () => {
    abrir(["comunicados:get"]);
    for (const n of [1, 2, 3, 4]) expect(botones(await fila(`Aviso ${n}`))).toEqual(["Ver"]);
    expect(screen.queryByText("Nuevo comunicado")).not.toBeInTheDocument();
  });

  it("con límite 0 avisa que el plan solo incluye automáticos", async () => {
    cupo = { limite: 0, usados: 0, quedan: 0 };
    abrir();
    expect(await screen.findByText("Tu plan solo incluye avisos automáticos")).toBeInTheDocument();
  });

  it("editar abre el comunicado elegido", async () => {
    const usuario = abrir();
    await usuario.click((await fila("Aviso 2")).getByRole("button", { name: /Editar/ }));
    expect(screen.getByText("modal-2")).toBeInTheDocument();
  });

  it("retirar avisa que sale de la campanita y sigue contando, y recién después lo pide", async () => {
    const usuario = abrir();
    await usuario.click((await fila("Aviso 3")).getByRole("button", { name: /Retirar/ }));
    const dialogo = within(screen.getByRole("dialog"));
    expect(dialogo.getByText(/desaparece de la campanita/)).toHaveTextContent("Sigue contando para el cupo");
    expect(cambios()).toEqual([]);
    await usuario.click(dialogo.getByRole("button", { name: "Retirar" }));
    await waitFor(() => expect(cambios()).toEqual([["PATCH", BASE, { id: 3, accion: "RETIRAR" }]]));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("cancelar y borrar piden confirmación; un error queda a la vista", async () => {
    cambio = () => respuesta({ error: { message: "El comunicado cambió de estado" } }, 409);
    const usuario = abrir();
    await usuario.click((await fila("Aviso 2")).getByRole("button", { name: /Cancelar envío/ }));
    await usuario.click(screen.getByRole("button", { name: "Volver a borrador" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("El comunicado cambió de estado");
    await usuario.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));

    cambio = () => respuesta({ ok: true });
    await usuario.click((await fila("Aviso 1")).getByRole("button", { name: /Borrar/ }));
    await usuario.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Borrar" }));
    await waitFor(() =>
      expect(cambios()).toEqual([
        ["PATCH", BASE, { id: 2, accion: "CANCELAR" }],
        ["DELETE", `${BASE}?Id=1`, null],
      ]),
    );
  });

  describe("Seguidores", () => {
    it("muestra cuántos son y deja invitar solo a quien se puede", async () => {
      const usuario = abrir();
      await usuario.click(screen.getByRole("tab", { name: "Seguidores" }));

      expect(await screen.findByText("210 tiendas te siguen")).toBeInTheDocument();
      expect(screen.getByText(/34 ya son clientes/)).toBeInTheDocument();
      expect((await fila("Almacén Norte")).getByText("Invitado el 05/12/2026")).toBeInTheDocument();
      const cliente = await fila("Súper Oeste");
      expect(cliente.getByText("Ya es cliente")).toBeInTheDocument();
      expect(cliente.queryByText(/Invitado/)).not.toBeInTheDocument();

      await usuario.click((await fila("Kiosco Sur")).getByRole("button", { name: /Invitar/ }));
      await waitFor(() =>
        expect(cambios()).toEqual([["POST", "/api/portal-proveedor/seguidores", { seguimientoId: 11 }]]),
      );
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Invitación enviada" })),
      );
    });

    it("sin permiso de escritura no ofrece invitar", async () => {
      const usuario = abrir(["comunicados:get"]);
      await usuario.click(screen.getByRole("tab", { name: "Seguidores" }));
      expect((await fila("Kiosco Sur")).queryByRole("button")).not.toBeInTheDocument();
    });
  });
});
