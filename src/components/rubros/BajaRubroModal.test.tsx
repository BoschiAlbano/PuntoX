/**
 * Diálogo de baja de un rubro con productos activos (SPEC-PROV-011 T15B).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BajaRubroModal } from "./BajaRubroModal";
import { useUserStore } from "@/store/useUserStore";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen }: any) => (isOpen ? <div data-testid="modal">{children}</div> : null),
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

const art = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  codigo: id,
  descripcion: `Producto ${id}`,
  visibilidad: "PUBLICA",
  stock: 10,
  reservado: 0,
  integraCombo: false,
  ...extra,
});

const impacto = (articulos: unknown[]) => ({
  rubro: { id: 5, descripcion: "Bebidas", estaEliminado: false },
  articulos,
  huella: "x",
});

const CATEGORIAS = {
  rubros: [
    { rubroId: 5, nombre: "Bebidas", estado: "VALIDA" },
    { rubroId: 6, nombre: "Almacén", estado: "VALIDA" },
    { rubroId: 7, nombre: "Varios", estado: "SIN_CATEGORIA" },
  ],
};

const fetchMock = vi.fn();
const ok = (cuerpo: unknown) => ({ ok: true, status: 200, json: async () => cuerpo }) as Response;
const error409 = (details: unknown) =>
  ({ ok: false, status: 409, json: async () => ({ error: { message: "Conflicto", details } }) }) as Response;

/** GET de impacto y de categorías; el POST lo define cada test. */
function preparar(articulos: unknown[], post?: () => Response) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return post ? post() : ok({ success: true });
    if (String(url).startsWith("/api/portal-proveedor/categorias")) return ok(CATEGORIAS);
    return ok(impacto(articulos));
  });
}

const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");

async function abrir(props: Partial<React.ComponentProps<typeof BajaRubroModal>> = {}) {
  const onClose = vi.fn();
  const onSuccess = vi.fn();
  render(
    <BajaRubroModal
      isOpen
      onClose={onClose}
      onSuccess={onSuccess}
      rubro={{ Id: 5, Descripcion: "Bebidas" }}
      {...props}
    />,
  );
  await screen.findByText(/productos activos|producto activo/);
  return { onClose, onSuccess, usuario: userEvent.setup() };
}

describe("BajaRubroModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" }, permissions: ["publicaciones:set"], roles: [] });
  });

  it("lista los activos con visibilidad, reservas y combos", async () => {
    preparar([art(1), art(2, { visibilidad: "SOLO_CLIENTES", reservado: 3, integraCombo: true })]);
    await abrir();
    expect(screen.getByText("Producto 1")).toBeTruthy();
    expect(screen.getByText("Solo clientes")).toBeTruthy();
    expect(screen.getByText("Reservado: 3")).toBeTruthy();
    expect(screen.getByText("Integra un combo")).toBeTruthy();
  });

  it("mover todos: arma un grupo con idsConfirmados y muestra el resumen", async () => {
    preparar([art(1), art(2, { visibilidad: "SOLO_CLIENTES" })]);
    const { usuario, onSuccess, onClose } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /mover todos/i }));
    await usuario.selectOptions(screen.getByLabelText("Rubro de destino"), "6");
    expect(screen.getByTestId("resumen-baja").textContent).toContain('2 productos se mueven a "Almacén"');
    await usuario.click(screen.getByRole("button", { name: /confirmar baja del rubro/i }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(posts()[0][1].body)).toEqual({
      rubroId: 5,
      grupos: [{ accion: "MOVER", rubroDestinoId: 6, articuloIds: [1, 2] }],
      idsConfirmados: [1, 2],
    });
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
  });

  it("un destino sin categoría válida está deshabilitado si hay públicos que siguen públicos", async () => {
    preparar([art(1)]);
    const { usuario } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /mover todos/i }));
    const opcion = screen.getByRole("option", { name: /Varios/ }) as HTMLOptionElement;
    expect(opcion.disabled).toBe(true);
  });

  it("pasar los públicos a solo clientes habilita el destino sin categoría y envía la visibilidad", async () => {
    preparar([art(1)]);
    const { usuario } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /mover todos/i }));
    await usuario.click(screen.getByLabelText("Pasar los públicos a solo clientes"));
    expect((screen.getByRole("option", { name: "Varios" }) as HTMLOptionElement).disabled).toBe(false);
    await usuario.selectOptions(screen.getByLabelText("Rubro de destino"), "7");
    expect(screen.getByTestId("resumen-baja").textContent).toContain("1 pasa a solo clientes");
    await usuario.click(screen.getByRole("button", { name: /confirmar baja del rubro/i }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(posts()[0][1].body).grupos).toEqual([
      { accion: "MOVER", rubroDestinoId: 7, articuloIds: [1], visibilidad: "SOLO_CLIENTES" },
    ]);
  });

  it("sin publicaciones:set no se ofrece pasar a solo clientes", async () => {
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" }, permissions: [], roles: [] });
    preparar([art(1)]);
    const { usuario } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /mover todos/i }));
    expect(screen.queryByLabelText("Pasar los públicos a solo clientes")).toBeNull();
  });

  it("dar de baja todos envía un solo grupo DAR_DE_BAJA", async () => {
    preparar([art(1), art(2)]);
    const { usuario } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /dar de baja todos/i }));
    await usuario.click(screen.getByRole("button", { name: /confirmar baja del rubro/i }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(posts()[0][1].body).grupos).toEqual([{ accion: "DAR_DE_BAJA", articuloIds: [1, 2] }]);
  });

  it("con reservas, 'dar de baja todos' queda deshabilitado con el motivo", async () => {
    preparar([art(1), art(2, { reservado: 4 })]);
    await abrir();
    expect((screen.getByRole("button", { name: /dar de baja todos/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/stock reservado por pedidos sin facturar/)).toBeTruthy();
  });

  it("elegir cuáles mover: el resto debe resolverse antes de confirmar", async () => {
    preparar([art(1), art(2), art(3)]);
    const { usuario } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /elegir cuáles mover/i }));
    await usuario.click(screen.getByLabelText("Mover Producto 1"));
    await usuario.selectOptions(screen.getByLabelText("Rubro de destino"), "6");
    const confirmar = screen.getByRole("button", { name: /confirmar baja del rubro/i }) as HTMLButtonElement;
    expect(confirmar.disabled).toBe(true);
    expect(screen.getByTestId("resumen-baja").textContent).toContain("Resolvé los productos restantes");

    await usuario.click(screen.getByLabelText("Darlos de baja"));
    expect(confirmar.disabled).toBe(false);
    await usuario.click(confirmar);
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(posts()[0][1].body)).toEqual({
      rubroId: 5,
      grupos: [
        { accion: "MOVER", rubroDestinoId: 6, articuloIds: [1] },
        { accion: "DAR_DE_BAJA", articuloIds: [2, 3] },
      ],
      idsConfirmados: [1, 2, 3],
    });
  });

  it("el resto puede moverse a otro destino", async () => {
    preparar([art(1), art(2, { visibilidad: "SOLO_CLIENTES" })]);
    const { usuario } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /elegir cuáles mover/i }));
    await usuario.click(screen.getByLabelText("Mover Producto 1"));
    await usuario.selectOptions(screen.getByLabelText("Rubro de destino"), "6");
    await usuario.click(screen.getByLabelText("Moverlos a otro rubro"));
    await usuario.selectOptions(screen.getByLabelText("Rubro de destino del resto"), "7");
    await usuario.click(screen.getByRole("button", { name: /confirmar baja del rubro/i }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(posts()[0][1].body).grupos).toEqual([
      { accion: "MOVER", rubroDestinoId: 6, articuloIds: [1] },
      { accion: "MOVER", rubroDestinoId: 7, articuloIds: [2] },
    ]);
  });

  it("en 'elegir', darlos de baja se deshabilita si el resto tiene reservas", async () => {
    preparar([art(1), art(2, { reservado: 2 })]);
    const { usuario } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /elegir cuáles mover/i }));
    await usuario.click(screen.getByLabelText("Mover Producto 1"));
    expect((screen.getByLabelText("Darlos de baja") as HTMLInputElement).disabled).toBe(true);
  });

  it("cancelar no escribe nada", async () => {
    preparar([art(1)]);
    const { usuario, onClose } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /^cancelar$/i }));
    expect(onClose).toHaveBeenCalled();
    expect(posts()).toHaveLength(0);
  });

  it("CAMBIO_EL_RUBRO recarga el impacto y pide reconfirmar", async () => {
    preparar([art(1)], () => error409({ codigo: "CAMBIO_EL_RUBRO", impacto: impacto([art(1), art(9)]) }));
    const { usuario, onClose } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /dar de baja todos/i }));
    // El segundo GET ya trae el producto nuevo
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return error409({ codigo: "CAMBIO_EL_RUBRO" });
      if (String(url).startsWith("/api/portal-proveedor/categorias")) return ok(CATEGORIAS);
      return ok(impacto([art(1), art(9)]));
    });
    await usuario.click(screen.getByRole("button", { name: /confirmar baja del rubro/i }));
    expect(await screen.findByText(/cambiaron mientras decidías/)).toBeTruthy();
    expect(screen.getByText("Producto 9")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    // La decisión se reinició: hay que elegir y confirmar de nuevo
    expect((screen.getByRole("button", { name: /confirmar baja del rubro/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(posts()).toHaveLength(1);
  });

  it("modo heredados: títulos y resumen sin la línea de baja del rubro; mismas acciones y POST", async () => {
    preparar([art(1), art(2)]);
    const { usuario, onSuccess } = await abrir({ modoHeredados: true });
    expect(screen.getByText(/Resolver productos del rubro Bebidas/)).toBeTruthy();
    expect(screen.queryByText(/Dar de baja el rubro/)).toBeNull();
    await usuario.click(screen.getByRole("button", { name: /mover todos/i }));
    await usuario.selectOptions(screen.getByLabelText("Rubro de destino"), "6");
    const resumen = screen.getByTestId("resumen-baja").textContent ?? "";
    expect(resumen).toContain('2 productos se mueven a "Almacén"');
    expect(resumen).not.toContain("se da de baja");
    await usuario.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(posts()[0][1].body).grupos).toEqual([
      { accion: "MOVER", rubroDestinoId: 6, articuloIds: [1, 2] },
    ]);
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  it("modo normal: el resumen conserva la línea 'el rubro se da de baja'", async () => {
    preparar([art(1)]);
    const { usuario } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /dar de baja todos/i }));
    expect(screen.getByTestId("resumen-baja").textContent).toContain('El rubro "Bebidas" se da de baja');
  });

  it("PRODUCTOS_CON_RESERVAS muestra el aviso con los productos", async () => {
    preparar([art(1)], () =>
      error409({ codigo: "PRODUCTOS_CON_RESERVAS", productos: [{ id: 1, descripcion: "Producto 1", reservado: 2 }] }),
    );
    const { usuario } = await abrir();
    await usuario.click(screen.getByRole("button", { name: /dar de baja todos/i }));
    await usuario.click(screen.getByRole("button", { name: /confirmar baja del rubro/i }));
    expect(await screen.findByText(/Con reservas: Producto 1/)).toBeTruthy();
  });
});
