/**
 * Pantalla de pedido de la calle y su borrador (SPEC-CALLE-002 D7, D8, D12, R8, PD9).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { dibujar } from "@/components/portal-proveedor/preventa/pruebas";
import { useBorradorCalleStore } from "@/store/useBorradorCalle";
import { Pedido } from "./Pedido";

const { sesion, replace } = vi.hoisted(() => ({ sesion: { usuario: 7 }, replace: vi.fn() }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ tenant: { Id: 1 }, user: { Id: sesion.usuario }, roles: [], permissions: ["calle_preventa:set"] }),
}));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }), usePathname: () => "/calle" }));
vi.mock("@/components/auth/useCerrarSesion", () => ({ useCerrarSesion: () => ({ cerrarSesion: vi.fn(), cerrando: false }) }));
// La cámara "lee" el código al tocar el botón
vi.mock("@/components/ventas/CameraScannerModal", () => ({
  default: ({ onScanSuccess }: { onScanSuccess: (c: string) => void }) => (
    <button onClick={() => onScanSuccess("7790001")}>leer código</button>
  ),
}));

// Escribe, espera las demoras de la búsqueda y del cálculo: con la PC cargada pasa los 5 s
vi.setConfig({ testTimeout: 20_000 });

const ficha = {
  id: 10, nombre: "Almacén Don Pepe", ubicacion: null, motivoSinPedido: null,
  cuenta: { condicionesPago: ["CTA_CTE", "CONTRA_ENTREGA"] },
};
const articulo = (id: number, descripcion: string, cambios: object = {}) => ({
  id, descripcion, codigo: id, foto: null, unidad: { nombre: "Unidad", unidades: 1 }, cantidad: 6, cantidadMinima: 6,
  multiploVenta: 6, precioLista: 1000, tramos: [{ cantidad: 6, precioUnitario: 1000, subtotal: 6000, promocion: null, porcentaje: null }],
  promocion: null, disponible: 40, permitePedirSinStock: false, problema: null, sePuedeVender: true, ...cambios,
});
const yerba = articulo(1, "Yerba 1 kg");
const enviado = { id: 50, numeroTexto: "PED-000050", estado: "PENDIENTE", enRevision: false, detalleRevision: null, total: 6000, hayAReponer: false, repetida: false };

type Cuerpo = { clave: string; renglones: { articuloId: number; cantidad: number }[]; condicionPago?: string; totalVisto?: number; notas?: string };
type Respuesta = object | (() => object);
class Falla {
  constructor(readonly status: number, readonly error: object) {}
}

/** Servidor de prueba: $1.000 cada uno, con lo que cambie cada test. */
function servidor(r: { validar?: object; enviar?: Respuesta; ficha?: object; articulos?: object; repetir?: object } = {}) {
  const envios: Cuerpo[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const cuerpo = init?.body ? (JSON.parse(String(init.body)) as Cuerpo) : null;
    let res: object = {};
    if (url.includes("repetir=true")) res = r.repetir ?? { pedido: null, articulos: [] };
    else if (url.includes("/articulos")) res = r.articulos ?? { articulos: [yerba], exactoId: null };
    else if (url.includes("validar=true")) {
      const total = cuerpo!.renglones.reduce((t, x) => t + x.cantidad * 1000, 0);
      res = {
        puedeGuardar: true, errores: [], total, montoMinimo: 5000, faltante: Math.max(5000 - total, 0), detalleRevision: null,
        renglones: cuerpo!.renglones.map((x) => ({
          articuloId: x.articuloId, precioUnitario: 1000, precioLista: 1000, tramos: [], ahorro: 0,
          subtotal: x.cantidad * 1000, disponible: 40, aReponer: 0, error: null,
        })),
        ...r.validar,
      };
    } else if (cuerpo) {
      envios.push(cuerpo);
      res = typeof r.enviar === "function" ? (r.enviar as () => object)() : (r.enviar ?? enviado);
    } else if (url.includes("/clientes/")) res = { ...ficha, ...r.ficha };
    else if (url.includes("/pedidos/")) res = { id: 5, numeroTexto: "PED-000005", clienteId: 10 };
    if (res instanceof Falla) return { ok: false, status: res.status, json: async () => ({ error: (res as Falla).error }) };
    return { ok: true, status: 200, json: async () => res };
  });
  vi.stubGlobal("fetch", fetchMock);
  return { envios, fetchMock };
}

const abrir = (agregarA: number | null = null) => dibujar(<Pedido clienteId={10} agregarA={agregarA} />);
const cortado = () => {
  throw new TypeError("Failed to fetch");
};
const botonEnviar = () => screen.getByRole("button", { name: /Enviar pedido|Calculando|Agregar al pedido/ });

async function agregarYerba() {
  const user = userEvent.setup();
  await user.type(await screen.findByRole("searchbox", { name: "Buscar artículo" }), "yerba");
  await user.click(await screen.findByRole("button", { name: "Agregar Yerba 1 kg" }));
  await screen.findByRole("textbox", { name: "Cantidad de Yerba 1 kg" });
  return user;
}

beforeEach(() => {
  sesion.usuario = 7;
  replace.mockReset();
  localStorage.clear();
  useBorradorCalleStore.setState({ porCuenta: {} });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("Tomar pedido", () => {
  it("busca, agrega con el mínimo y envía artículos y cantidades, sin precios", async () => {
    const { envios } = servidor();
    abrir();
    const user = await agregarYerba();
    await user.click(screen.getByRole("button", { name: "Sumar Yerba 1 kg" }));
    await waitFor(() => expect(botonEnviar()).toBeEnabled());
    expect(screen.getByText(/Disponible: 40/, { selector: "p" })).toBeInTheDocument();
    await user.click(botonEnviar());
    expect(await screen.findByText("Pedido PED-000050 enviado")).toBeInTheDocument();
    expect(envios).toEqual([
      { clave: expect.stringMatching(/^[\w-]{8,40}$/), clienteId: 10, renglones: [{ articuloId: 1, cantidad: 12 }], condicionPago: "CTA_CTE", totalVisto: 12000 },
    ]);
    expect(useBorradorCalleStore.getState().porCuenta["1:7"]).toEqual({});
  });

  it("muestra el precio con promoción y el de lista tachado", async () => {
    servidor({
      validar: {
        renglones: [{
          articuloId: 1, precioUnitario: 800, precioLista: 1000, ahorro: 800, subtotal: 5200, disponible: 40, aReponer: 0, error: null,
          tramos: [{ cantidad: 4, precioUnitario: 800, promocion: "Verano" }, { cantidad: 2, precioUnitario: 1000, promocion: null }],
        }],
      },
    });
    abrir();
    await agregarYerba();
    expect(await screen.findByText("Verano en 4")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Antes/)).toBeInTheDocument();
  });

  it("dice cuánto falta para el mínimo y no deja enviar", async () => {
    servidor({ validar: { puedeGuardar: false, montoMinimo: 10000, faltante: 4000, errores: [{ codigo: "MONTO_MINIMO_NO_ALCANZADO", texto: "Falta" }] } });
    abrir();
    await agregarYerba();
    expect(await screen.findByText(/Pedido mínimo .*10\.000.* · faltan .*4\.000/)).toBeInTheDocument();
    expect(botonEnviar()).toBeDisabled();
  });

  it("avisa antes de enviar que queda en revisión, y por qué", async () => {
    servidor({ validar: { detalleRevision: "Supera el crédito disponible de $0" }, enviar: { ...enviado, enRevision: true, detalleRevision: "Supera el crédito" } });
    abrir();
    const user = await agregarYerba();
    expect(await screen.findByText("Queda en revisión: Supera el crédito disponible de $0")).toBeInTheDocument();
    await user.click(botonEnviar());
    expect(await screen.findByText(/Quedó en revisión: lo decide la administración/)).toBeInTheDocument();
  });

  it("la cámara agrega el artículo si el código es exacto", async () => {
    servidor({ articulos: { articulos: [yerba], exactoId: 1 } });
    abrir();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Leer código con la cámara" }));
    await user.click(await screen.findByRole("button", { name: "leer código" }));
    expect(await screen.findByRole("textbox", { name: "Cantidad de Yerba 1 kg" })).toHaveValue("6");
  });

  it("repite el último pedido y avisa lo que no se agregó", async () => {
    servidor({
      repetir: {
        pedido: { numeroTexto: "PED-000001", fecha: "2026-12-01T12:00:00Z" },
        articulos: [
          yerba,
          articulo(2, "Azúcar", { disponible: 0, problema: "Sin stock" }),
          articulo(3, "Fideos", { sePuedeVender: false, problema: "Fideos ya no se vende" }),
        ],
      },
    });
    abrir();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Repetir último pedido" }));
    expect(await screen.findByRole("textbox", { name: "Cantidad de Yerba 1 kg" })).toBeInTheDocument();
    expect(screen.getByText("Azúcar: sin stock")).toBeInTheDocument();
    expect(screen.getByText("Fideos ya no se vende")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Cantidad de Azúcar" })).toBeNull();
    await waitFor(() => expect(botonEnviar()).toBeEnabled());
  });

  it("si cambió un precio, avisa, no envía y vuelve a calcular", async () => {
    const { fetchMock } = servidor({ enviar: new Falla(409, { code: "PRECIOS_CAMBIARON", message: "Los precios del carrito cambiaron" }) });
    abrir();
    const user = await agregarYerba();
    await waitFor(() => expect(botonEnviar()).toBeEnabled());
    const antes = fetchMock.mock.calls.filter(([u]) => u.includes("validar=true")).length;
    await user.click(botonEnviar());
    expect(await screen.findByRole("alert")).toHaveTextContent("Cambió un precio mientras armabas el pedido");
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([u]) => u.includes("validar=true")).length).toBeGreaterThan(antes),
    );
  });
});

describe("Mala señal", () => {
  it("sin conexión no se puede enviar y el borrador sigue al recargar", async () => {
    servidor();
    abrir();
    await agregarYerba();
    act(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByText(/Sin conexión: no se puede enviar/)).toBeInTheDocument();
    expect(botonEnviar()).toBeDisabled();

    // Recargar: la memoria se pierde y queda lo guardado en el teléfono
    cleanup();
    const guardado = localStorage.getItem("puntox-borrador-calle")!;
    useBorradorCalleStore.setState({ porCuenta: {} });
    localStorage.setItem("puntox-borrador-calle", guardado);
    await useBorradorCalleStore.persist.rehydrate();
    abrir();
    expect(await screen.findByRole("textbox", { name: "Cantidad de Yerba 1 kg" })).toHaveValue("6");
  });

  it("reintentar después de un corte manda la misma clave, también al volver a abrir", async () => {
    let intento = 0;
    const { envios } = servidor({ enviar: () => (++intento < 3 ? cortado() : { ...enviado, repetida: true }) });
    const { unmount } = abrir();
    let user = await agregarYerba();
    await waitFor(() => expect(botonEnviar()).toBeEnabled());
    await user.click(botonEnviar());
    expect(await screen.findByText(/No sabemos si el pedido llegó/)).toBeInTheDocument();
    await user.click(botonEnviar());
    await waitFor(() => expect(envios).toHaveLength(2));

    unmount();
    abrir();
    user = userEvent.setup();
    expect(await screen.findByText(/No sabemos si el pedido llegó/)).toBeInTheDocument();
    await user.click(botonEnviar());
    expect(await screen.findByText("Pedido PED-000050 enviado")).toBeInTheDocument();
    expect(new Set(envios.map((e) => e.clave)).size).toBe(1);
  });

  it("después de un corte se puede reintentar aunque el control ya no dé (la primera se llevó el stock)", async () => {
    const api = servidor({ enviar: cortado });
    const { unmount } = abrir();
    const user = await agregarYerba();
    await waitFor(() => expect(botonEnviar()).toBeEnabled());
    await user.click(botonEnviar());
    await screen.findByText(/No sabemos si el pedido llegó/);
    unmount();
    const segunda = servidor({ validar: { puedeGuardar: false, errores: [{ codigo: "SIN_STOCK", texto: "Quedan 0", articuloId: 1 }] } });
    abrir();
    await waitFor(() => expect(botonEnviar()).toBeEnabled());
    await userEvent.setup().click(botonEnviar());
    expect(await screen.findByText("Pedido PED-000050 enviado")).toBeInTheDocument();
    expect(segunda.envios[0].clave).toBe(api.envios[0].clave);
  });

  it("si el envío anterior había llegado y cambió algo, lo explica y no lo manda solo", async () => {
    const { envios } = servidor({ enviar: new Falla(409, { code: "CONFLICT", message: "x", details: { motivo: "CLAVE_USADA" } }) });
    abrir();
    const user = await agregarYerba();
    await waitFor(() => expect(botonEnviar()).toBeEnabled());
    await user.click(botonEnviar());
    expect(await screen.findByText(/El envío anterior sí había llegado/)).toBeInTheDocument();
    expect(envios).toHaveLength(1);
    await waitFor(() => expect(botonEnviar()).toBeEnabled());
    await user.click(botonEnviar());
    await waitFor(() => expect(envios).toHaveLength(2));
    expect(envios[1].clave).not.toBe(envios[0].clave);
  });

  it("el borrador de un usuario no lo ve otro en el mismo teléfono", async () => {
    servidor();
    const { unmount } = abrir();
    await agregarYerba();
    unmount();
    sesion.usuario = 8;
    abrir();
    expect(await screen.findByText("Buscá un artículo para empezar")).toBeInTheDocument();
    expect(screen.queryByText("Yerba 1 kg")).toBeNull();
  });
});

describe("Agregar a un pedido", () => {
  it("manda la acción al pedido previo y muestra cómo queda", async () => {
    const { envios, fetchMock } = servidor({ validar: { totalPedido: 30000 } });
    abrir(5);
    const user = await agregarYerba();
    expect(await screen.findByText(/30\.000/)).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Condición de pago" })).toBeNull();
    await user.click(botonEnviar());
    expect(await screen.findByText("Agregado al pedido PED-000050")).toBeInTheDocument();
    expect(envios[0]).toMatchObject({ accion: "AGREGAR", renglones: [{ articuloId: 1, cantidad: 6 }], totalVisto: 6000 });
    expect(envios[0]).not.toHaveProperty("condicionPago");
    expect(fetchMock.mock.calls.some(([u, i]) => u === "/api/calle/pedidos/5" && i?.method === "PATCH")).toBe(true);
  });

  it("si supera el crédito ofrece un pedido aparte, con lo mismo", async () => {
    servidor({ validar: { puedeGuardar: false, errores: [{ codigo: "PEDIDO_APARTE", texto: "Con esto supera el crédito" }] } });
    abrir(5);
    const user = await agregarYerba();
    await user.click(await screen.findByRole("button", { name: "Cargarlo como un pedido aparte" }));
    expect(replace).toHaveBeenCalledWith("/calle/clientes/10/pedido");
    const borradores = useBorradorCalleStore.getState().porCuenta["1:7"];
    expect(Object.keys(borradores)).toEqual(["10"]);
    expect(borradores["10"].renglones).toMatchObject([{ articuloId: 1, cantidad: 6 }]);
  });
});
