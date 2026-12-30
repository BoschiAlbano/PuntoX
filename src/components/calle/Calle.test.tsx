/**
 * Pantallas de la calle: marco, ruta, clientes, "Más", ficha y visita (SPEC-CALLE-002 §5.4).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { dibujar, simularApi } from "@/components/portal-proveedor/preventa/pruebas";
import { BuscadorClientes } from "./BuscadorClientes";
import { Ficha } from "./Ficha";
import { Marco } from "./Marco";
import { Mas } from "./Mas";
import { Ruta } from "./Ruta";

const { sesion, cerrarSesion, achicar } = vi.hoisted(() => ({
  sesion: { permisos: [] as string[], pathname: "/calle" },
  cerrarSesion: vi.fn(),
  achicar: vi.fn(),
}));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ tenant: { Id: 1 }, user: { Id: 7 }, roles: [{ Tipo: "EMPLEADO" }], permissions: sesion.permisos }),
}));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("next/navigation", () => ({
  usePathname: () => sesion.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/components/auth/useCerrarSesion", () => ({
  useCerrarSesion: () => ({ cerrarSesion, cerrando: false }),
}));
vi.mock("@/lib/utils/achicarImagen", () => ({ achicarImagen: achicar }));

const cliente = {
  id: 10, nombre: "Almacén Don Pepe", direccion: "Alsina 150", localidad: "Bahía Blanca",
  horarioAtencion: "8 a 13", linkMaps: null, estado: "POR_VISITAR", pedidoPrevio: false, vencido: 0,
};
const ruta = {
  fecha: "2026-12-28", preventista: "Juan", deposito: "Casa Central", clientesEnCartera: 90,
  visitados: 1, total: 2, fueraDeRuta: [],
  clientes: [
    { ...cliente, pedidoPrevio: true, vencido: 100 },
    { ...cliente, id: 11, nombre: "Kiosco Sur", estado: "CON_PEDIDO" },
  ],
};
const ficha = {
  id: 10, nombre: "Almacén Don Pepe", documento: null, direccion: "Alsina 150", localidad: "Bahía Blanca",
  telefono: "291 4555555", linkMaps: "https://maps.example/x", ubicacion: { latitud: -38.7, longitud: -62.27 },
  horarioAtencion: null, observaciones: null, vinculo: null,
  cuenta: { activa: true, saldo: 5000, vencido: 1200, diasAtraso: 12, creditoDisponible: 8000, condicionesPago: ["CTA_CTE"] },
  motivoSinPedido: null, ultimoPedido: null, pedidosPrevios: [], visitas: [], visitaDeHoy: null, promociones: [], papeles: [],
};
const errorApi = (status: number, message: string, motivo?: string) =>
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status, json: async () => ({ error: { message, details: { motivo } } }) })));

/** El GPS contesta esto; `null`: sin permiso. */
function gps(punto: { latitude: number; longitude: number; accuracy: number } | null) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (ok: (p: object) => void, mal: () => void) => (punto ? ok({ coords: punto }) : mal()),
    },
  });
}
const conexion = (hay: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: hay });
  window.dispatchEvent(new Event(hay ? "online" : "offline"));
};

beforeEach(() => {
  sesion.permisos = ["calle_preventa:page", "calle_preventa:get", "calle_preventa:set"];
  sesion.pathname = "/calle";
  cerrarSesion.mockReset();
  achicar.mockReset();
  gps(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("Marco", () => {
  it("marca la sección abierta y avisa cuando se corta la conexión", () => {
    sesion.pathname = "/calle/clientes/10";
    dibujar(<Marco>hola</Marco>);
    expect(screen.getByRole("link", { name: "Clientes" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Ruta" })).not.toHaveAttribute("aria-current");
    expect(screen.queryByText("Sin conexión")).toBeNull();
    act(() => conexion(false));
    expect(screen.getByRole("status")).toHaveTextContent("Sin conexión");
    act(() => conexion(true));
    expect(screen.queryByText("Sin conexión")).toBeNull();
  });

  it("el pedido no lleva la barra de abajo", () => {
    sesion.pathname = "/calle/clientes/10/pedido";
    dibujar(<Marco>hola</Marco>);
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});

describe("Ruta", () => {
  it("muestra el avance, los estados y las marcas", async () => {
    simularApi({ "/api/calle/ruta": ruta });
    dibujar(<Ruta />);
    expect(await screen.findByText("1 de 2")).toBeInTheDocument();
    expect(screen.getByText("lunes, 28 de diciembre")).toBeInTheDocument();
    const [primero, segundo] = screen.getAllByRole("link");
    expect(primero).toHaveAttribute("href", "/calle/clientes/10");
    expect(primero).toHaveTextContent(/Por visitar.*Pedido previo.*Deuda vencida/);
    expect(segundo).toHaveTextContent("Con pedido");
    expect(segundo).not.toHaveTextContent("Pedido previo");
  });

  it("sin clientes hoy lo explica, y busca fuera de ruta en toda la cartera", async () => {
    const { fetchMock } = simularApi({
      "/api/calle/ruta": { ...ruta, visitados: 0, total: 0, clientes: [] },
      "/api/calle/clientes?q=sur": { data: [{ ...cliente, id: 11, nombre: "Kiosco Sur" }], pagination: { total: 1, page: 1, totalPages: 1 } },
    });
    dibujar(<Ruta />);
    expect(await screen.findByText("Hoy no tenés clientes en la ruta")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await userEvent.setup().type(screen.getByRole("searchbox", { name: "Buscar otro cliente" }), "sur");
    expect(await screen.findByRole("link", { name: /Kiosco Sur/ })).toHaveAttribute("href", "/calle/clientes/11");
  });

  it("sin cartera, dice a quién pedírsela", async () => {
    simularApi({ "/api/calle/ruta": { ...ruta, clientesEnCartera: 0, total: 0, clientes: [] } });
    dibujar(<Ruta />);
    expect(await screen.findByText(/Pedíselo a la administración/)).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it.each([
    ["MODULO_APAGADO", "La preventa está apagada"],
    ["SIN_ACCESO_DEPOSITO", "Pedile al administrador que te dé acceso a Casa Central"],
  ])("con %s explica qué pasa y deja cerrar sesión", async (motivo, mensaje) => {
    errorApi(403, mensaje, motivo);
    dibujar(<Ruta />);
    expect(await screen.findByText(mensaje)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(cerrarSesion).toHaveBeenCalled();
  });

  it("sin señal lo dice y deja reintentar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    dibujar(<Ruta />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No hay conexión");
    simularApi({ "/api/calle/ruta": ruta });
    await userEvent.setup().click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("1 de 2")).toBeInTheDocument();
  });
});

describe("Clientes", () => {
  it("trae la página siguiente con Ver más", async () => {
    simularApi({
      "page=1": { data: [cliente], pagination: { total: 2, page: 1, totalPages: 2 } },
      "page=2": { data: [{ ...cliente, id: 11, nombre: "Kiosco Sur" }], pagination: { total: 2, page: 2, totalPages: 2 } },
    });
    dibujar(<BuscadorClientes etiqueta="Buscar cliente" />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Ver más" }));
    expect(await screen.findByText("Kiosco Sur")).toBeInTheDocument();
    expect(screen.getByText("Almacén Don Pepe")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ver más" })).toBeNull();
  });
});

describe("Más", () => {
  const fila = {
    id: 5, numeroTexto: "PED-000005", cliente: "Kiosco Sur", estado: "RECHAZADO", estadoTexto: "Rechazado",
    motivo: "No llegamos con el reparto", total: 9000, fecha: "2026-12-20T15:00:00.000Z",
  };
  const listado = { data: [fila], pagination: { total: 1, page: 1, totalPages: 1 } };

  it("tiene mis pedidos con su estado y motivo, mi perfil y cerrar sesión", async () => {
    simularApi({ "/api/calle/pedidos?": listado });
    dibujar(<Mas />);
    expect(await screen.findByText("Kiosco Sur")).toBeInTheDocument();
    expect(screen.getByText("Rechazado")).toBeInTheDocument();
    expect(screen.getByText("No llegamos con el reparto")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mi perfil" })).toHaveAttribute("href", "/perfil");
    await userEvent.setup().click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(cerrarSesion).toHaveBeenCalled();
  });

  it("abre un pedido y, si todavía se puede, ofrece agregarle", async () => {
    simularApi({
      "/api/calle/pedidos/5": {
        ...fila, estado: "PENDIENTE", estadoTexto: "Pendiente", motivo: null, clienteId: 11, condicionPago: "CTA_CTE",
        formaEntrega: "REPARTO", notas: null, admiteAgregar: true, entregar: null, entrega: null,
        renglones: [{ id: 1, descripcion: "Yerba 1 kg", unidad: "Unidad", cantidad: 3, precioUnitario: 3000, subtotal: 9000 }],
      },
      "/api/calle/pedidos?": listado,
    });
    dibujar(<Mas />);
    await userEvent.setup().click(await screen.findByRole("button", { name: /Kiosco Sur/ }));
    expect(await screen.findByText(/3 × Yerba 1 kg/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Agregar a este pedido" })).toHaveAttribute(
      "href",
      "/calle/clientes/11/pedido?agregar=5",
    );
  });
});

describe("Ficha", () => {
  const abrir = async (cambios: object = {}, otras: Record<string, unknown> = {}) => {
    const api = simularApi({ "/api/calle/clientes/10": { ...ficha, ...cambios }, ...otras });
    dibujar(<Ficha id={10} />);
    await screen.findByRole("heading", { name: "Almacén Don Pepe" });
    return api;
  };

  it("da Llamar, WhatsApp y Google Maps, y destaca lo vencido", async () => {
    await abrir();
    expect(screen.getByRole("link", { name: "Llamar" })).toHaveAttribute("href", "tel:2914555555");
    expect(screen.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/5492914555555");
    expect(screen.getByRole("link", { name: "Google Maps" })).toHaveAttribute("href", "https://maps.example/x");
    expect(screen.getByText(/vencidos hace 12 días/)).toHaveClass("text-rose-700");
  });

  it("sin teléfono ni dirección no muestra botones que no sirven", async () => {
    await abrir({ telefono: null, linkMaps: null, cuenta: { ...ficha.cuenta, vencido: 0 } });
    for (const nombre of ["Llamar", "WhatsApp", "Google Maps"]) {
      expect(screen.queryByRole("link", { name: nombre })).toBeNull();
    }
    expect(screen.queryByText(/vencidos/)).toBeNull();
  });

  it("Invitar a PuntoX, solo con permiso y si todavía no lo usa", async () => {
    await abrir();
    expect(screen.queryByRole("button", { name: "Invitar a PuntoX" })).toBeNull();
  });

  it("con vinculos:set se puede invitar", async () => {
    sesion.permisos.push("vinculos:set");
    await abrir();
    expect(screen.getByRole("button", { name: "Invitar a PuntoX" })).toBeInTheDocument();
  });

  it("sin permiso de escritura es solo lectura", async () => {
    sesion.permisos = ["calle_preventa:page", "calle_preventa:get"];
    await abrir({ pedidosPrevios: [{ id: 5, numeroTexto: "PED-000005", estado: "PENDIENTE", estadoTexto: "Pendiente", total: 1, fecha: "2026-12-27T15:00:00Z" }] });
    for (const nombre of [/Registrar visita/, /Guardar ubicación/]) {
      expect(screen.queryByRole("button", { name: nombre })).toBeNull();
    }
    expect(screen.queryByRole("link", { name: /Tomar pedido|Agregar a este pedido/ })).toBeNull();
  });

  it("Cobrar, solo si el comercio deja cobrar a los preventistas (SPEC-CALLE-003 D7)", async () => {
    await abrir({ puedeCobrar: true });
    expect(screen.getByRole("button", { name: "Cobrar" })).toBeInTheDocument();
  });
  it("sin eso, no aparece", async () => {
    await abrir({ puedeCobrar: false });
    expect(screen.queryByRole("button", { name: "Cobrar" })).toBeNull();
  });

  it("si no se le puede vender, dice por qué en vez de ofrecer el pedido", async () => {
    await abrir({ motivoSinPedido: "El cliente no tiene lista de precios" });
    expect(screen.getByText("El cliente no tiene lista de precios")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Tomar pedido" })).toBeNull();
  });

  it("pregunta antes de reemplazar la ubicación guardada", async () => {
    gps({ latitude: -38.71, longitude: -62.26, accuracy: 10 });
    const { enviados } = await abrir({}, { "PUT /ubicacion": { latitud: -38.71, longitud: -62.26 } });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Guardar ubicación" }));
    expect(enviados).toHaveLength(0);
    await user.click(await screen.findByRole("button", { name: "Reemplazar por donde estoy" }));
    await waitFor(() =>
      expect(enviados[0]).toMatchObject({
        url: "/api/calle/clientes/10/ubicacion",
        cuerpo: { latitud: -38.71, longitud: -62.26, precision: 10, reemplazar: true },
      }),
    );
  });

  it("si no tenía ubicación la guarda directo; sin GPS, explica qué hacer", async () => {
    const { enviados } = await abrir({ ubicacion: null });
    await userEvent.setup().click(screen.getByRole("button", { name: "Guardar ubicación" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos leer la ubicación");
    expect(enviados).toHaveLength(0);
  });
});

describe("Registrar visita", () => {
  const abrir = async (cambios: object = {}, otras: Record<string, unknown> = {}) => {
    const api = simularApi({
      "/api/calle/clientes/10": { ...ficha, ...cambios },
      "POST /api/calle/visitas": { id: 1 },
      ...otras,
    });
    dibujar(<Ficha id={10} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Registrar visita|Visita de hoy/ }));
    await screen.findByRole("dialog");
    return { ...api, user };
  };

  it("pide el motivo si no pidió, y sin permiso de ubicación se guarda igual", async () => {
    const { user, enviados } = await abrir();
    const guardar = screen.getByRole("button", { name: "Guardar visita" });
    expect(guardar).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "Sin pedido" }));
    expect(guardar).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "Tiene stock" }));
    expect(await screen.findByText(/se guarda sin ella/)).toBeInTheDocument();
    await user.click(guardar);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(enviados[0].cuerpo).toEqual({ clienteId: 10, resultado: "SIN_PEDIDO", motivo: "TIENE_STOCK", notas: "" });
  });

  it("no manda el motivo si después cambia el resultado", async () => {
    const { user, enviados } = await abrir();
    await user.click(screen.getByRole("radio", { name: "Sin pedido" }));
    await user.click(screen.getByRole("radio", { name: "Por el precio" }));
    await user.click(screen.getByRole("radio", { name: "Cerrado" }));
    await user.click(screen.getByRole("button", { name: "Guardar visita" }));
    await waitFor(() => expect(enviados[0]?.cuerpo).toEqual({ clienteId: 10, resultado: "CERRADO", notas: "" }));
  });

  it("lejos del cliente avisa, y deja guardar con la ubicación", async () => {
    gps({ latitude: -38.7108, longitude: -62.27, accuracy: 20 });
    const { user, enviados } = await abrir();
    expect(await screen.findByText(/Estás a 1,2 km de Almacén Don Pepe/)).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "No atendió" }));
    await user.click(screen.getByRole("button", { name: "Guardar visita" }));
    await waitFor(() =>
      expect(enviados[0]?.cuerpo).toMatchObject({ ubicacion: { latitud: -38.7108, longitud: -62.27, precision: 20 } }),
    );
  });

  it("con el GPS impreciso no dice que está lejos", async () => {
    gps({ latitude: -38.8, longitude: -62.27, accuracy: 2000 });
    await abrir();
    expect(screen.queryByText(/Estás a/)).toBeNull();
  });

  it("un error no borra lo escrito", async () => {
    const { user } = await abrir({}, { "POST /api/calle/visitas": new Error("No se pudo guardar") });
    await user.click(screen.getByRole("radio", { name: "Cerrado" }));
    await user.type(screen.getByRole("textbox", { name: /Notas/ }), "Vuelve el lunes");
    await user.click(screen.getByRole("button", { name: "Guardar visita" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo guardar");
    expect(screen.getByRole("textbox", { name: /Notas/ })).toHaveValue("Vuelve el lunes");
    expect(screen.getByRole("radio", { name: "Cerrado" })).toBeChecked();
  });

  it("si ya hay un pedido hoy, solo cambia notas y foto", async () => {
    const { user, enviados } = await abrir({
      visitaDeHoy: { resultado: "CON_PEDIDO", motivo: null, notas: "Pagó", tieneFoto: true },
    });
    expect(screen.queryByRole("radio")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Quitar foto" }));
    await user.click(screen.getByRole("button", { name: "Guardar visita" }));
    await waitFor(() => expect(enviados[0]?.cuerpo).toEqual({ clienteId: 10, notas: "Pagó", quitarFoto: true }));
  });

  it("achica la foto antes de mandarla; si no se puede leer, deja guardar sin ella", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    const chica = new File(["chica"], "visita.jpg", { type: "image/jpeg" });
    achicar.mockRejectedValueOnce(new Error("rota")).mockResolvedValueOnce(chica);
    const { user, fetchMock } = await abrir({}, {});
    const entrada = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const original = new File(["enorme"], "IMG.heic", { type: "image/heic" });
    fireEvent.change(entrada, { target: { files: [original] } });
    expect(await screen.findByText(/No se pudo leer la foto/)).toBeInTheDocument();
    fireEvent.change(entrada, { target: { files: [original] } });
    expect(await screen.findByAltText("Foto de la visita")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Cerrado" }));
    // `simularApi` lee JSON; acá va un formulario
    fetchMock.mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => ({ id: 1 }) }) as never);
    await user.click(screen.getByRole("button", { name: "Guardar visita" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const llamada = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    const form = llamada[1]!.body as FormData;
    expect((form.get("foto") as File).name).toBe("visita.jpg");
    expect(JSON.parse(String(form.get("datos")))).toMatchObject({ clienteId: 10, resultado: "CERRADO" });
  });
});
