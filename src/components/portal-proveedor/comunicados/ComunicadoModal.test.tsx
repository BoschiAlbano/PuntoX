/**
 * Crear, editar, revisar y enviar un comunicado (SPEC-PROV-012, T11).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import { ComunicadoModal } from "./ComunicadoModal";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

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

const BASE = "/api/portal-proveedor/comunicados";
const HOY = fechaArgentina(new Date());
const MANIANA = sumarDias(HOY, 1);

const respuesta = (cuerpo: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => cuerpo }) as Response;
const falla = (message: string, status: number) => respuesta({ error: { code: "X", message } }, status);

const GUARDADO = {
  id: 7,
  tipo: "PROMOCION",
  titulo: "Oferta de yerba",
  mensaje: "Solo esta semana",
  imagenUrl: "https://img.test/a.webp",
  imagenPath: "comunicados/1/a.webp",
  articulos: [{ id: 50, descripcion: "Yerba 1 kg", foto: null }],
  audiencia: "ZONAS",
  audienciaRefs: [{ id: 3, nombre: "Centro" }],
  estado: "BORRADOR",
  fechaProgramada: null as string | null,
  fechaEnvio: null,
  automatico: false,
  dePromocion: false,
  metricas: null,
};

/** Lo que responde el servidor en cada test. */
let servidor: {
  cupo: { limite: number; usados: number; quedan: number };
  alcance: () => Response;
  detalle: typeof GUARDADO;
  accion: (cuerpo: any) => Response | Promise<Response>;
  crear: () => Response | Promise<Response>;
  imagen: () => Response;
};

const fetchMock = vi.fn();
const pedidos = (metodo: string, url = BASE) =>
  fetchMock.mock.calls
    .filter(([u, init]) => u === url && init?.method === metodo)
    .map(([, init]) => JSON.parse(init.body));

function abrir(comunicadoId: number | null = null) {
  const onClose = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ComunicadoModal isOpen comunicadoId={comunicadoId} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose, usuario: userEvent.setup() };
}

const boton = (name: string | RegExp) => screen.getByRole("button", { name });
const escribir = (titulo = "No hay reparto", mensaje = "El lunes no salimos") => {
  fireEvent.change(screen.getByLabelText("Título"), { target: { value: titulo } });
  fireEvent.change(screen.getByLabelText("Mensaje"), { target: { value: mensaje } });
};

describe("ComunicadoModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    servidor = {
      cupo: { limite: 3, usados: 1, quedan: 2 },
      alcance: () => respuesta({ tiendas: 34, clientes: 20 }),
      detalle: GUARDADO,
      accion: (c) =>
        respuesta(c.accion === "ENVIAR" ? { id: c.id, estado: "ENVIADO", alcanzados: 34, pendientes: 0 } : { id: c.id, estado: "BORRADOR" }),
      crear: () => respuesta({ id: 99, estado: "BORRADOR" }, 201),
      imagen: () => respuesta({ path: "comunicados/1/n.webp", url: "https://img.test/n.webp" }, 201),
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === `${BASE}/audiencia`) return servidor.alcance();
      if (url === `${BASE}/imagen`) return servidor.imagen();
      if (url.startsWith(`${BASE}?Id=`)) return respuesta({ ...servidor.detalle, cupo: servidor.cupo });
      if (url.startsWith(`${BASE}?limit`)) return respuesta({ data: [], cupo: servidor.cupo });
      if (url === BASE && init?.method === "POST") return servidor.crear();
      if (url === BASE && init?.method === "PATCH") return servidor.accion(JSON.parse(String(init.body)));
      if (url.startsWith("/api/portal-proveedor/reparto/zonas")) {
        return respuesta({ data: [{ id: 3, nombre: "Centro" }, { id: 4, nombre: "Norte" }] });
      }
      if (url.startsWith("/api/portal-proveedor/publicaciones")) {
        const pub = (id: number, descripcion: string, visibilidad: string) => ({
          id: id + 100,
          visibilidad,
          articulo: { id, descripcion, dadoDeBaja: false },
        });
        return respuesta({ data: [pub(60, "Café", "PUBLICA"), pub(61, "Té pausado", "PAUSADA")] });
      }
      throw new Error(`Pedido inesperado: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("se abre centrado, opaco y no se cierra tocando afuera", async () => {
    abrir();
    const modal = screen.getByTestId("modal");
    expect(modal).toHaveAttribute("data-placement", "center");
    expect(modal).toHaveAttribute("data-backdrop", "opaque");
    expect(modal).toHaveAttribute("data-dismissable", "false");
    await screen.findByText("Te quedan 2 hoy");
  });

  it("muestra a cuántas tiendas llega y el cupo, y no envía nada hasta confirmar", async () => {
    const { usuario, onClose } = abrir();
    expect(await screen.findByText("Le llega a 34 tiendas")).toBeInTheDocument();
    expect(await screen.findByText("Te quedan 2 hoy")).toBeInTheDocument();
    escribir();
    await usuario.click(boton("Continuar"));

    expect(screen.getByText("¿Enviar el comunicado?")).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Vista previa" })).toHaveTextContent("El lunes no salimos");
    expect(screen.getByText(/no se puede editar/)).toBeInTheDocument();
    expect(await screen.findByText("Le llega a 34 tiendas")).toBeInTheDocument();
    expect(screen.getByText("Te quedan 2 hoy")).toBeInTheDocument();
    expect(pedidos("POST")).toHaveLength(0);

    await usuario.click(boton("Enviar ahora"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(pedidos("POST")).toEqual([
      {
        tipo: "AVISO",
        titulo: "No hay reparto",
        mensaje: "El lunes no salimos",
        imagenPath: null,
        articuloIds: [],
        audiencia: "SEGUIDORES",
        audienciaRefIds: [],
      },
    ]);
    expect(pedidos("PATCH")).toEqual([{ id: 99, accion: "ENVIAR" }]);
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Comunicado enviado" }));
  });

  it("si falla el envío conserva lo escrito y reintentar edita el mismo borrador", async () => {
    let intentos = 0;
    servidor.accion = (c) => {
      if (c.accion === "ENVIAR" && ++intentos === 1) return falla("Se cortó el envío", 500);
      return respuesta({ id: c.id, estado: c.accion === "ENVIAR" ? "ENVIADO" : "BORRADOR", alcanzados: 34 });
    };
    const { usuario, onClose } = abrir();
    await screen.findByText("Le llega a 34 tiendas");
    escribir();
    await usuario.click(boton("Continuar"));
    await waitFor(() => expect(boton("Enviar ahora")).toBeEnabled());
    await usuario.click(boton("Enviar ahora"));

    expect(await screen.findByText(/Se cortó el envío\. Lo que escribiste quedó guardado/)).toBeInTheDocument();
    expect(screen.getByLabelText("Título")).toHaveValue("No hay reparto");
    expect(screen.getByLabelText("Mensaje")).toHaveValue("El lunes no salimos");
    expect(onClose).not.toHaveBeenCalled();

    await waitFor(() => expect(boton("Continuar")).toBeEnabled());
    await usuario.click(boton("Continuar"));
    await waitFor(() => expect(boton("Enviar ahora")).toBeEnabled());
    await usuario.click(boton("Enviar ahora"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(pedidos("POST")).toHaveLength(1);
    expect(pedidos("PATCH").map((p) => [p.id, p.accion])).toEqual([
      [99, "ENVIAR"],
      [99, "EDITAR"],
      [99, "ENVIAR"],
    ]);
  });

  it("si falla el guardado (sin conexión) conserva lo escrito y no intenta enviar", async () => {
    servidor.crear = () => Promise.reject(new TypeError("Failed to fetch"));
    const { usuario } = abrir();
    await screen.findByText("Te quedan 2 hoy");
    escribir();
    await usuario.click(boton("Guardar borrador"));

    expect(await screen.findByText(/No pudimos conectarnos/)).toBeInTheDocument();
    expect(screen.getByLabelText("Título")).toHaveValue("No hay reparto");
    expect(pedidos("PATCH")).toHaveLength(0);
  });

  it("mientras envía no se puede cerrar", async () => {
    let terminar = (_: Response) => {};
    servidor.crear = () => new Promise((ok) => (terminar = ok));
    const { usuario, onClose } = abrir();
    await screen.findByText("Te quedan 2 hoy");
    escribir();
    await usuario.click(boton("Guardar borrador"));
    await usuario.click(boton("cruz"));
    expect(onClose).not.toHaveBeenCalled();
    terminar(respuesta({ id: 99, estado: "BORRADOR" }, 201));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("sin tiendas no deja enviar y explica por qué", async () => {
    servidor.alcance = () => respuesta({ tiendas: 0, clientes: 0 });
    const { usuario } = abrir();
    expect(await screen.findByText("No le llega a ninguna tienda")).toBeInTheDocument();
    expect(screen.getByText(/Todavía no te sigue ninguna tienda/)).toBeInTheDocument();
    await screen.findByText("Te quedan 2 hoy");
    escribir();
    await usuario.click(boton("Continuar"));
    expect(screen.queryByRole("button", { name: "Enviar ahora" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("No le llega a ninguna tienda");
  });

  it("sin cupo de hoy solo deja programar", async () => {
    servidor.cupo = { limite: 3, usados: 3, quedan: 0 };
    abrir();
    expect(await screen.findByText("Ya usaste tus 3 comunicados de hoy")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Enviar ahora/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Programar para un día/ })).toBeChecked();
  });

  it("con límite 0 no ofrece enviar ni programar", async () => {
    servidor.cupo = { limite: 0, usados: 0, quedan: 0 };
    abrir();
    expect(await screen.findByText("Tu plan solo incluye avisos automáticos")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continuar" })).not.toBeInTheDocument();
    expect(screen.queryByText("¿Cuándo sale?")).not.toBeInTheDocument();
  });

  it("programa desde mañana y rechaza hoy", async () => {
    const { usuario, onClose } = abrir();
    await screen.findByText("Le llega a 34 tiendas");
    await screen.findByText("Te quedan 2 hoy");
    escribir();
    await usuario.click(screen.getByRole("radio", { name: /Programar para un día/ }));
    fireEvent.change(screen.getByLabelText("Día"), { target: { value: HOY } });
    await usuario.click(boton("Continuar"));
    expect(screen.getByText(/Elegí un día desde mañana/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Día"), { target: { value: MANIANA } });
    await usuario.click(boton("Continuar"));
    expect(screen.getByText(/a la mañana, desde las 8:00/)).toBeInTheDocument();
    await waitFor(() => expect(boton("Programar")).toBeEnabled());
    await usuario.click(boton("Programar"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(pedidos("PATCH")).toEqual([{ id: 99, accion: "PROGRAMAR", fecha: MANIANA }]);
  });

  it("al editar manda los siete campos, con la imagen, los artículos y las zonas", async () => {
    const { usuario, onClose } = abrir(7);
    expect(await screen.findByLabelText("Título")).toHaveValue("Oferta de yerba");
    expect(screen.getByAltText("Imagen elegida")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Oferta" } });
    await usuario.click(boton("Guardar borrador"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(pedidos("PATCH")).toEqual([
      {
        id: 7,
        accion: "EDITAR",
        tipo: "PROMOCION",
        titulo: "Oferta",
        mensaje: "Solo esta semana",
        imagenPath: "comunicados/1/a.webp",
        articuloIds: [50],
        audiencia: "ZONAS",
        audienciaRefIds: [3],
      },
    ]);
  });

  it("un programado para hoy con el mismo día guarda los cambios sin reprogramar", async () => {
    servidor.detalle = { ...GUARDADO, estado: "PROGRAMADO", fechaProgramada: HOY };
    servidor.cupo = { limite: 3, usados: 3, quedan: 0 };
    servidor.accion = (c) => respuesta({ id: c.id, estado: "PROGRAMADO" });
    const { usuario, onClose } = abrir(7);
    // Él mismo ocupa un lugar de hoy: todavía se puede enviar ahora
    expect(await screen.findByText("Te queda 1 hoy")).toBeInTheDocument();
    await usuario.click(boton("Continuar"));
    await waitFor(() => expect(boton("Guardar cambios")).toBeEnabled());
    await usuario.click(boton("Guardar cambios"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(pedidos("PATCH").map((p) => p.accion)).toEqual(["EDITAR"]);
  });

  it("por zona pide elegir una y recalcula el alcance", async () => {
    const { usuario } = abrir();
    await screen.findByText("Te quedan 2 hoy");
    escribir();
    await usuario.click(screen.getByRole("radio", { name: /Por zona de reparto/ }));
    await usuario.click(boton("Continuar"));
    expect(screen.getByText("Elegí al menos una opción")).toBeInTheDocument();

    await usuario.click(await screen.findByRole("checkbox", { name: "Norte" }));
    await waitFor(() =>
      expect(pedidos("POST", `${BASE}/audiencia`)).toContainEqual({ tipo: "AVISO", audiencia: "ZONAS", refIds: [4] }),
    );
  });

  it("el aviso de una promoción cuenta solo clientes; el resto, a todos", async () => {
    servidor.detalle = { ...GUARDADO, dePromocion: true };
    abrir(7);
    expect(await screen.findByText("Le llega a 20 tiendas")).toBeInTheDocument();
    expect(screen.getByText(/Es el aviso de una promoción/)).toBeInTheDocument();
  });

  it("un comunicado PROMOCION escrito a mano sigue contando a todos", async () => {
    abrir(7);
    expect(await screen.findByText("Le llega a 34 tiendas")).toBeInTheDocument();
    expect(screen.queryByText(/Es el aviso de una promoción/)).not.toBeInTheDocument();
  });

  it("si la promoción no llega a ningún cliente no deja enviar, aunque haya otros seguidores", async () => {
    servidor.detalle = { ...GUARDADO, dePromocion: true };
    servidor.alcance = () => respuesta({ tiendas: 5, clientes: 0 });
    const { usuario } = abrir(7);
    expect(await screen.findByText("No le llega a ninguna tienda")).toBeInTheDocument();
    await screen.findByText("Te quedan 2 hoy");
    await usuario.click(boton("Continuar"));
    expect(screen.queryByRole("button", { name: "Enviar ahora" })).not.toBeInTheDocument();
  });

  it("ofrece solo artículos publicados y activos", async () => {
    const { usuario } = abrir();
    await usuario.click(screen.getByLabelText("Buscar artículo publicado"));
    await usuario.click(await screen.findByRole("button", { name: /Café/ }));
    expect(screen.queryByText("Té pausado")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Artículos elegidos")).toHaveTextContent("Café");
  });

  it("sube la imagen; si no sirve o falla lo dice sin borrar lo escrito", async () => {
    abrir();
    escribir();
    const input = screen.getByLabelText("Elegir imagen");
    const elegir = (tipo: string) =>
      fireEvent.change(input, { target: { files: [new File(["x"], "foto", { type: tipo })] } });

    elegir("application/pdf");
    expect(await screen.findByText("La imagen tiene que ser PNG, JPG o WebP")).toBeInTheDocument();

    servidor.imagen = () => falla("No se pudo leer la imagen. Probá con otra", 400);
    elegir("image/png");
    expect(await screen.findByText(/No se pudo leer la imagen/)).toBeInTheDocument();
    expect(screen.getByLabelText("Título")).toHaveValue("No hay reparto");

    servidor.imagen = () => respuesta({ path: "comunicados/1/n.webp", url: "https://img.test/n.webp" }, 201);
    elegir("image/png");
    expect(await screen.findByAltText("Imagen elegida")).toHaveAttribute("src", "https://img.test/n.webp");
  });
});
