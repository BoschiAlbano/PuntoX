/**
 * Crear y editar una promoción (SPEC-PROV-013, T10).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BASE, HOY, detalle, en, falla, respuesta } from "./fixtures-tests";
import { PromocionModal } from "./PromocionModal";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  const Caja = ({ children }: any) => <div>{children}</div>;
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen, placement, backdrop, isDismissable, onClose }: any) =>
      isOpen ? (
        <div
          data-testid="modal"
          data-placement={placement}
          data-backdrop={backdrop}
          data-dismissable={String(isDismissable)}
        >
          <button onClick={onClose}>cruz</button>
          {children}
        </div>
      ) : null,
    ModalContent: Caja,
    ModalHeader: Caja,
    ModalBody: Caja,
    ModalFooter: Caja,
  };
});

const COMUNICADOS = "/api/portal-proveedor/comunicados";

let servidor: {
  cupo: { limite: number; usados: number; quedan: number };
  alcance: () => Response;
  detalle: ReturnType<typeof detalle>;
  guardar: () => Response | Promise<Response>;
  superposiciones: () => Response;
};

const fetchMock = vi.fn();
const enviados = (metodo: string, url = BASE) =>
  fetchMock.mock.calls
    .filter(([u, init]) => u === url && init?.method === metodo)
    .map(([, init]) => JSON.parse(init.body));

function abrir(promocionId: number | null = null) {
  const onClose = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <PromocionModal isOpen promocionId={promocionId} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose, usuario: userEvent.setup() };
}

const boton = (name: string | RegExp) => screen.getByRole("button", { name });
const campo = (etiqueta: string) => screen.getByLabelText(etiqueta);
const poner = (etiqueta: string, value: string) => fireEvent.change(campo(etiqueta), { target: { value } });
type Usuario = ReturnType<typeof abrir>["usuario"];

async function agregarYerba(usuario: Usuario) {
  await usuario.click(campo("Buscar artículo publicado"));
  await usuario.click(await screen.findByRole("button", { name: /Yerba 1 kg/ }));
}

/** 20 % en yerba, de acá a 5 días y hasta dentro de 10. */
async function completar(usuario: Usuario) {
  poner("Nombre", "Semana de la yerba");
  poner("Porcentaje de descuento", "20");
  await agregarYerba(usuario);
  poner("Primer día", en(5));
  poner("Último día", en(10));
}

const COMPLETA = {
  nombre: "Semana de la yerba",
  tipo: "PORCENTAJE",
  porcentaje: 20,
  articulos: [{ articuloId: 60, precioEspecial: null }],
  fechaDesde: en(5),
  fechaHasta: en(10),
  audiencia: "CLIENTES",
  audienciaRefIds: [],
  topePorPedido: null,
  topeTotal: null,
};

describe("PromocionModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    servidor = {
      cupo: { limite: 3, usados: 1, quedan: 2 },
      alcance: () => respuesta({ tiendas: 40, clientes: 34 }),
      detalle: detalle(),
      guardar: () => respuesta({ Id: 7, estado: "PROGRAMADA", aviso: null }),
      superposiciones: () => respuesta({ superposiciones: [] }),
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === `${COMUNICADOS}/audiencia`) return servidor.alcance();
      if (url.startsWith(`${COMUNICADOS}?`)) return respuesta({ data: [], cupo: servidor.cupo });
      if (url === `${BASE}/superposiciones`) return servidor.superposiciones();
      if (url.startsWith(`${BASE}?Id=`)) return respuesta(servidor.detalle);
      if (url === BASE && init?.method) return servidor.guardar();
      if (url.startsWith("/api/portal-proveedor/reparto/zonas")) {
        return respuesta({ data: [{ id: 3, nombre: "Centro" }] });
      }
      if (url.startsWith("/api/portal-proveedor/publicaciones")) {
        const pub = (id: number, descripcion: string, visibilidad: string) => ({
          id: id + 100,
          visibilidad,
          nombreUnidadVenta: "Caja",
          precio: 10000,
          lista: { id: 1, nombre: "Mayorista" },
          articulo: { id, descripcion, dadoDeBaja: false },
        });
        return respuesta({ data: [pub(60, "Yerba 1 kg", "PUBLICA"), pub(61, "Té pausado", "PAUSADA")] });
      }
      throw new Error(`Pedido inesperado: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("se abre centrado, opaco y no se cierra tocando afuera", () => {
    abrir();
    const modal = screen.getByTestId("modal");
    expect(modal).toHaveAttribute("data-placement", "center");
    expect(modal).toHaveAttribute("data-backdrop", "opaque");
    expect(modal).toHaveAttribute("data-dismissable", "false");
  });

  it("crea una con porcentaje, sin aviso", async () => {
    const { usuario, onClose } = abrir();
    await completar(usuario);
    expect(screen.queryByText("Té pausado")).not.toBeInTheDocument();
    await usuario.click(boton("Crear promoción"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(enviados("POST")).toEqual([{ ...COMPLETA, avisarEl: null }]);
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Promoción creada" }));
  });

  it("solo ofrece audiencias de clientes", () => {
    abrir();
    const grupo = within(screen.getByRole("radiogroup", { name: "¿Para quién es?" }));
    expect(grupo.getAllByRole("radio")).toHaveLength(4);
    expect(screen.queryByRole("radio", { name: /seguidores/i })).not.toBeInTheDocument();
  });

  it("con precio especial muestra el de lista al lado y avisa si no lo baja", async () => {
    const { usuario, onClose } = abrir();
    await completar(usuario);
    await usuario.click(screen.getByRole("radio", { name: /Precio especial/ }));
    const fila = within(screen.getByRole("list", { name: "Artículos elegidos" }));
    expect(fila.getByText(/Lista Mayorista: \$\s?10\.000,00 por Caja/)).toBeInTheDocument();

    await usuario.click(boton("Crear promoción"));
    expect(screen.getByText("Indicá el precio especial")).toBeInTheDocument();
    expect(enviados("POST")).toHaveLength(0);

    poner("Precio especial de Yerba 1 kg", "10500");
    expect(fila.getByText(/No baja el precio de lista/)).toBeInTheDocument();
    poner("Precio especial de Yerba 1 kg", "8000.5");
    expect(fila.queryByText(/No baja el precio de lista/)).not.toBeInTheDocument();
    await usuario.click(boton("Crear promoción"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(enviados("POST")[0]).toMatchObject({
      tipo: "PRECIO_ESPECIAL",
      porcentaje: null,
      articulos: [{ articuloId: 60, precioEspecial: 8000.5 }],
    });
  });

  it("el aviso sale por defecto el día que empieza y dice a cuántas tiendas llega", async () => {
    servidor.guardar = () =>
      respuesta({ Id: 7, estado: "PROGRAMADA", aviso: { comunicadoId: 1, estado: "PROGRAMADO", fecha: en(5), problema: null } });
    const { usuario, onClose } = abrir();
    await completar(usuario);
    await usuario.click(screen.getByRole("checkbox", { name: "Avisar a mis seguidores" }));
    expect(campo("Día del aviso")).toHaveValue(en(5));
    expect(await screen.findByText("Le llega a 34 tiendas")).toBeInTheDocument();
    expect(enviados("POST", `${COMUNICADOS}/audiencia`)).toEqual([
      { tipo: "PROMOCION", audiencia: "CLIENTES", refIds: [] },
    ]);
    await usuario.click(boton("Crear promoción"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(enviados("POST")).toEqual([{ ...COMPLETA, avisarEl: en(5) }]);
    expect(addToast.mock.calls[0][0].description).toMatch(/sale el/);
  });

  it("si el aviso no salió, dice que se guardó y muestra el problema", async () => {
    servidor.guardar = () =>
      respuesta({
        Id: 7,
        estado: "VIGENTE",
        aviso: { comunicadoId: 1, estado: "BORRADOR", fecha: null, problema: "El aviso no le llega a ningún cliente que te siga. Quedó en borrador" },
      });
    const { usuario, onClose } = abrir();
    await completar(usuario);
    await usuario.click(screen.getByRole("checkbox", { name: "Avisar a mis seguidores" }));
    await usuario.click(boton("Crear promoción"));
    expect(await screen.findByText("La promoción se guardó")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Quedó en borrador");
    expect(addToast).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await usuario.click(boton("Entendido"));
    expect(onClose).toHaveBeenCalled();
    expect(enviados("POST")).toHaveLength(1);
  });

  it.each([
    [400, "Alguno de los artículos elegidos no está publicado"],
    [409, "La promoción ya terminó y no se puede modificar"],
    [429, "Ya usaste tus 3 comunicados de ese día"],
  ])("un %i no borra lo escrito", async (status, mensaje) => {
    servidor.guardar = () => falla(mensaje, status);
    const { usuario, onClose } = abrir();
    await completar(usuario);
    await usuario.click(boton("Crear promoción"));
    expect(await screen.findByText(mensaje)).toBeInTheDocument();
    expect(campo("Nombre")).toHaveValue("Semana de la yerba");
    expect(campo("Porcentaje de descuento")).toHaveValue(20);
    expect(campo("Primer día")).toHaveValue(en(5));
    expect(screen.getByRole("list", { name: "Artículos elegidos" })).toHaveTextContent("Yerba 1 kg");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("avisa la superposición y deja guardar igual", async () => {
    servidor.superposiciones = () =>
      respuesta({
        superposiciones: [
          { articuloId: 60, articulo: "Yerba 1 kg", promocionId: 9, nombre: "Semana del mate", fechaDesde: en(4), fechaHasta: en(6) },
        ],
      });
    const { usuario, onClose } = abrir();
    await completar(usuario);
    expect(await screen.findByText(/Yerba 1 kg ya está en "Semana del mate"/)).toBeInTheDocument();
    expect(enviados("POST", `${BASE}/superposiciones`).at(-1)).toEqual({
      articuloIds: [60],
      fechaDesde: en(5),
      fechaHasta: en(10),
      audiencia: "CLIENTES",
      audienciaRefIds: [],
      excluirId: null,
    });
    await usuario.click(boton("Crear promoción"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("si falla la superposición, sigue sin aviso", async () => {
    servidor.superposiciones = () => falla("Se rompió", 500);
    const { usuario, onClose } = abrir();
    await completar(usuario);
    await waitFor(() => expect(enviados("POST", `${BASE}/superposiciones`)).not.toHaveLength(0));
    expect(screen.queryByText("Se rompió")).not.toBeInTheDocument();
    await usuario.click(boton("Crear promoción"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("mientras guarda no se puede cerrar", async () => {
    let terminar = (_: Response) => {};
    servidor.guardar = () => new Promise((ok) => (terminar = ok));
    const { usuario, onClose } = abrir();
    await completar(usuario);
    await usuario.click(boton("Crear promoción"));
    await usuario.click(boton("cruz"));
    expect(onClose).not.toHaveBeenCalled();
    terminar(respuesta({ Id: 7, estado: "PROGRAMADA", aviso: null }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("ya empezada solo deja cambiar el último día, los topes y el aviso, y manda el resto igual", async () => {
    servidor.detalle = detalle({ estado: "VIGENTE", empezada: true, fechaDesde: en(-2) });
    const { usuario, onClose } = abrir(7);
    expect(await screen.findByText(/ya empezó/)).toBeInTheDocument();
    expect(await screen.findByText(/Lista Mayorista/)).toBeInTheDocument();
    expect(campo("Nombre")).toBeDisabled();
    expect(campo("Primer día")).toBeDisabled();
    expect(campo("Precio especial de Yerba 1 kg")).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Porcentaje/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Todos mis clientes/ })).toBeDisabled();
    expect(screen.queryByLabelText("Buscar artículo publicado")).not.toBeInTheDocument();
    for (const e of ["Último día", "Por pedido", "Total"]) expect(campo(e)).toBeEnabled();

    poner("Último día", en(12));
    poner("Total", "500");
    await usuario.click(screen.getByRole("checkbox", { name: "Avisar a mis seguidores" }));
    expect(campo("Día del aviso")).toHaveValue(HOY);
    await usuario.click(boton("Guardar cambios"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(enviados("PATCH")).toEqual([
      {
        Id: 7,
        accion: "EDITAR",
        nombre: "Semana de la yerba",
        tipo: "PRECIO_ESPECIAL",
        porcentaje: null,
        articulos: [{ articuloId: 60, precioEspecial: 3800 }],
        fechaDesde: en(-2),
        fechaHasta: en(12),
        audiencia: "ZONAS",
        audienciaRefIds: [3],
        topePorPedido: 10,
        topeTotal: 500,
        avisarEl: HOY,
      },
    ]);
  });

  it("al editar toma el precio de lista de la promoción, sin pedir las publicaciones", async () => {
    abrir(7);
    expect(await screen.findByText(/Lista Mayorista: \$\s?10\.000,00 por Caja/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/publicaciones"))).toBe(false);
  });

  it("marca el artículo que ya no está publicado", async () => {
    servidor.detalle = detalle({}, false);
    abrir(7);
    expect(await screen.findByText("Ya no está publicado")).toBeInTheDocument();
  });

  it("sin clientes en la audiencia lo dice, aunque haya otros seguidores", async () => {
    servidor.alcance = () => respuesta({ tiendas: 6, clientes: 0 });
    const { usuario } = abrir();
    await usuario.click(screen.getByRole("checkbox", { name: "Avisar a mis seguidores" }));
    expect(await screen.findByText("El aviso no le llega a ninguna tienda")).toBeInTheDocument();
  });

  describe("aviso ya guardado", () => {
    const programado = { comunicadoId: 1, estado: "PROGRAMADO" as const, fecha: en(6) };

    it("sin tocarlo no lo manda; si cambia el inicio, muestra que se mueve", async () => {
      servidor.detalle = detalle({ aviso: programado });
      const { usuario, onClose } = abrir(7);
      expect(await screen.findByLabelText("Día del aviso")).toHaveValue(en(6));
      poner("Primer día", en(8));
      expect(campo("Día del aviso")).toHaveValue(en(8));
      await usuario.click(boton("Guardar cambios"));
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(enviados("PATCH")[0]).not.toHaveProperty("avisarEl");
    });

    it("desmarcarlo lo cancela", async () => {
      servidor.detalle = detalle({ aviso: programado });
      const { usuario, onClose } = abrir(7);
      await usuario.click(await screen.findByRole("checkbox", { name: "Avisar a mis seguidores" }));
      expect(screen.getByText(/queda como borrador/)).toBeInTheDocument();
      await usuario.click(boton("Guardar cambios"));
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(enviados("PATCH")[0].avisarEl).toBeNull();
    });

    it("si ya salió no se puede repetir", async () => {
      servidor.detalle = detalle({ aviso: { comunicadoId: 1, estado: "ENVIADO", fecha: en(-1) } });
      abrir(7);
      expect(await screen.findByText(/El aviso ya salió el/)).toBeInTheDocument();
      expect(screen.queryByRole("checkbox", { name: "Avisar a mis seguidores" })).not.toBeInTheDocument();
    });

    it("de una pausada no se puede avisar", async () => {
      servidor.detalle = detalle({ estado: "PAUSADA", estaActiva: false });
      abrir(7);
      expect(await screen.findByRole("checkbox", { name: "Avisar a mis seguidores" })).toBeDisabled();
      expect(screen.getByText(/Solo se puede avisar/)).toBeInTheDocument();
    });
  });
});
