/**
 * "Repetir pedido": arma el carrito con lo pedido, validado con las reglas de hoy; sumar o
 * reemplazar; ajustes y artículos que ya no están (SPEC-PROV-005, D21, Q10, Q11).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { BotonRepetirPedido } from "./BotonRepetirPedido";
import { useCarritoB2BStore } from "@/store/useCarritoB2BStore";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "../test-utils";
import { carritoValidado, pedidoDetalle, renglonValidado } from "../fixtures-pedidos";

const { addToast, push, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  push: vi.fn(),
  sesion: { user: { Id: 7 }, tenant: { Id: 1 }, roles: [], permissions: ["marketplace:set"] },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const CUENTA = "1:7";
const estado = () => useCarritoB2BStore.getState();

const rutaDetalle = (cuerpo: unknown = pedidoDetalle(5)) => (url: string, init?: RequestInit) =>
  url.startsWith("/api/marketplace/pedidos?Id=5") && !init?.method ? respuestaJson(cuerpo) : undefined;

/** Valida con lo que llegó: devuelve cada renglón como vino, salvo lo que se cambie. */
const rutaValidar =
  (cambiar: (renglon: ReturnType<typeof renglonValidado>) => ReturnType<typeof renglonValidado> = (r) => r) =>
  (url: string, init?: RequestInit) => {
    if (!url.startsWith("/api/marketplace/carrito/validar")) return undefined;
    const { renglones } = JSON.parse(String(init?.body));
    return respuestaJson(
      carritoValidado(
        {},
        renglones.map((r: { articuloId: number; cantidad: number }) =>
          cambiar(
            renglonValidado(r.articuloId, {
              cantidad: r.cantidad,
              descripcion: r.articuloId === 5 ? "Coca-Cola 500 ml" : "Sprite 500 ml",
            }),
          ),
        ),
      ),
    );
  };

const validaciones = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .filter(([u, init]) => String(u).startsWith("/api/marketplace/carrito/validar") && init?.method === "POST")
    .map(([, init]) => JSON.parse(String(init?.body)));

const dibujar = () =>
  renderConQuery(
    <BotonRepetirPedido
      pedidoId={5}
      numeroTexto="PED-000005"
      proveedorId={100}
      proveedorNombre="Distribuidora Norte"
    />,
  );

const boton = () => screen.getByRole("button", { name: "Repetir el pedido PED-000005" });

describe("BotonRepetirPedido", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useCarritoB2BStore.setState({ porCuenta: {}, avisosRepetir: null });
  });

  it("con el carrito de ese proveedor vacío arma el carrito con lo pedido y va al carrito", async () => {
    const fetchMock = simularApi(rutaDetalle(), rutaValidar());
    dibujar();
    fireEvent.click(boton());

    await waitFor(() => expect(push).toHaveBeenCalledWith("/compras/marketplace/carrito"));
    // D21: no copia precios; valida solo con artículo y cantidad
    expect(validaciones(fetchMock)).toEqual([
      {
        proveedorId: 100,
        renglones: [
          { articuloId: 5, cantidad: 6 },
          { articuloId: 6, cantidad: 2 },
        ],
      },
    ]);
    expect(estado().porCuenta[CUENTA]).toEqual([
      { proveedorId: 100, articuloId: 5, cantidad: 6 },
      { proveedorId: 100, articuloId: 6, cantidad: 2 },
    ]);
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Pedido repetido en el carrito", color: "success" }),
    );
  });

  it("un artículo en dos renglones (tope de la promoción) vuelve como uno, sumado (SPEC-PROV-013)", async () => {
    const [coca] = pedidoDetalle(5).renglones;
    const pedido = pedidoDetalle(5, {
      renglones: [
        { ...coca, cantidad: 10 },
        { ...coca, id: 3, cantidad: 2 },
      ],
    });
    const fetchMock = simularApi(rutaDetalle(pedido), rutaValidar());
    dibujar();
    fireEvent.click(boton());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/compras/marketplace/carrito"));

    expect(validaciones(fetchMock)[0].renglones).toEqual([{ articuloId: 5, cantidad: 12 }]);
    expect(estado().porCuenta[CUENTA]).toEqual([{ proveedorId: 100, articuloId: 5, cantidad: 12 }]);
    expect(addToast.mock.calls[0][0].description).toContain("1 artículo de");
  });

  it("con un pedido facturado repite lo pedido y no lleva los artículos que agregó el proveedor", async () => {
    const base = pedidoDetalle(5);
    const facturado = pedidoDetalle(5, {
      estado: "FACTURADO",
      estadoTexto: "Facturado",
      renglones: [
        { ...base.renglones[0], cantidadFacturada: 4 }, // se facturó menos de lo pedido (6)
        { ...base.renglones[1], cantidadFacturada: 2 },
        {
          ...base.renglones[1],
          id: 3,
          articuloId: 7,
          cantidad: 0,
          cantidadFacturada: 3,
          agregadoAlFacturar: true,
        },
      ],
    });
    const fetchMock = simularApi(rutaDetalle(facturado), rutaValidar());
    dibujar();
    fireEvent.click(boton());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/compras/marketplace/carrito"));

    expect(validaciones(fetchMock)[0].renglones).toEqual([
      { articuloId: 5, cantidad: 6 },
      { articuloId: 6, cantidad: 2 },
    ]);
    expect(estado().porCuenta[CUENTA].map((r) => r.articuloId)).toEqual([5, 6]);
  });

  it("no envía ningún pedido", async () => {
    const fetchMock = simularApi(rutaDetalle(), rutaValidar());
    dibujar();
    fireEvent.click(boton());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(
      fetchMock.mock.calls.filter(([u, init]) => String(u) === "/api/marketplace/pedidos" && init?.method),
    ).toHaveLength(0);
  });

  it("sube a la siguiente cantidad válida lo que ya no cumple el múltiplo y lo avisa", async () => {
    simularApi(
      rutaDetalle(),
      rutaValidar((r) =>
        r.articuloId === 5
          ? { ...r, multiploVenta: 4, error: { codigo: "MULTIPLO", texto: "Tiene que ser de a 4" } }
          : r,
      ),
    );
    dibujar();
    fireEvent.click(boton());
    await waitFor(() => expect(push).toHaveBeenCalled());

    expect(estado().porCuenta[CUENTA].find((r) => r.articuloId === 5)?.cantidad).toBe(8);
    expect(estado().avisosRepetir).toEqual({
      cuenta: CUENTA,
      proveedorId: 100,
      ajustes: ["Coca-Cola 500 ml: ajustado al múltiplo de 4"],
      noDisponibles: [],
    });
  });

  it("no suma lo que ya no está disponible y lo nombra", async () => {
    simularApi(
      rutaDetalle(),
      rutaValidar((r) =>
        r.articuloId === 6
          ? { ...r, error: { codigo: "NO_DISPONIBLE", texto: "Ya no está disponible" } }
          : r,
      ),
    );
    dibujar();
    fireEvent.click(boton());
    await waitFor(() => expect(push).toHaveBeenCalled());

    expect(estado().porCuenta[CUENTA]).toEqual([{ proveedorId: 100, articuloId: 5, cantidad: 6 }]);
    expect(estado().avisosRepetir?.noDisponibles).toEqual(["Sprite 500 ml"]);
  });

  it("deja en el carrito lo que no tiene stock, con su error, para que la tienda lo resuelva", async () => {
    simularApi(
      rutaDetalle(),
      rutaValidar((r) =>
        r.articuloId === 5 ? { ...r, error: { codigo: "SIN_STOCK", texto: "Quedan 3 cajas de Coca-Cola" } } : r,
      ),
    );
    dibujar();
    fireEvent.click(boton());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(estado().porCuenta[CUENTA]).toHaveLength(2);
  });

  describe("con artículos ya en el carrito de ese proveedor (Q10)", () => {
    beforeEach(() => {
      useCarritoB2BStore.setState({
        porCuenta: {
          [CUENTA]: [
            { proveedorId: 100, articuloId: 5, cantidad: 2 },
            { proveedorId: 100, articuloId: 9, cantidad: 1 },
            { proveedorId: 200, articuloId: 5, cantidad: 7 },
          ],
        },
      });
    });

    it("pregunta si se suma o se reemplaza y no hace nada hasta que se elige", async () => {
      const fetchMock = simularApi(rutaDetalle(), rutaValidar());
      dibujar();
      fireEvent.click(boton());

      const modal = await screen.findByRole("dialog");
      expect(within(modal).getByText(/ya tenés 2 artículos de/i)).toBeInTheDocument();
      expect(within(modal).getByRole("button", { name: "Sumar al carrito" })).toBeInTheDocument();
      expect(within(modal).getByRole("button", { name: "Reemplazar el carrito" })).toBeInTheDocument();
      expect(validaciones(fetchMock)).toHaveLength(0);
    });

    it("'Sumar al carrito' junta lo que había con lo del pedido", async () => {
      const fetchMock = simularApi(rutaDetalle(), rutaValidar());
      dibujar();
      fireEvent.click(boton());
      fireEvent.click(await screen.findByRole("button", { name: "Sumar al carrito" }));
      await waitFor(() => expect(push).toHaveBeenCalled());

      expect(validaciones(fetchMock)[0].renglones).toEqual([
        { articuloId: 5, cantidad: 8 },
        { articuloId: 9, cantidad: 1 },
        { articuloId: 6, cantidad: 2 },
      ]);
      const delProveedor = estado().porCuenta[CUENTA].filter((r) => r.proveedorId === 100);
      expect(delProveedor).toHaveLength(3);
      expect(delProveedor.find((r) => r.articuloId === 5)?.cantidad).toBe(8);
      // El carrito de otro proveedor no se toca
      expect(estado().porCuenta[CUENTA].find((r) => r.proveedorId === 200)?.cantidad).toBe(7);
    });

    it("'Reemplazar el carrito' deja solo lo del pedido", async () => {
      simularApi(rutaDetalle(), rutaValidar());
      dibujar();
      fireEvent.click(boton());
      fireEvent.click(await screen.findByRole("button", { name: "Reemplazar el carrito" }));
      await waitFor(() => expect(push).toHaveBeenCalled());

      expect(estado().porCuenta[CUENTA].filter((r) => r.proveedorId === 100)).toEqual([
        { proveedorId: 100, articuloId: 5, cantidad: 6 },
        { proveedorId: 100, articuloId: 6, cantidad: 2 },
      ]);
      expect(estado().porCuenta[CUENTA].find((r) => r.proveedorId === 200)?.cantidad).toBe(7);
    });

    it("'Cancelar' cierra la pregunta sin tocar el carrito", async () => {
      const fetchMock = simularApi(rutaDetalle(), rutaValidar());
      dibujar();
      fireEvent.click(boton());
      const modal = await screen.findByRole("dialog");
      fireEvent.click(within(modal).getByRole("button", { name: "Cancelar" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(validaciones(fetchMock)).toHaveLength(0);
      expect(estado().porCuenta[CUENTA]).toHaveLength(3);
    });

    it("si el vínculo ya no deja pedir (409) avisa y no toca el carrito", async () => {
      simularApi(
        rutaDetalle(),
        (url) =>
          url.startsWith("/api/marketplace/carrito/validar")
            ? respuestaError(409, "Tu vínculo con Distribuidora Norte está bloqueado")
            : undefined,
      );
      dibujar();
      fireEvent.click(boton());
      fireEvent.click(await screen.findByRole("button", { name: "Reemplazar el carrito" }));
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "No se pudo repetir el pedido",
            description: "Tu vínculo con Distribuidora Norte está bloqueado",
            color: "danger",
          }),
        ),
      );
      expect(push).not.toHaveBeenCalled();
      expect(estado().porCuenta[CUENTA]).toHaveLength(3);
    });
  });

  it("si nada del pedido se puede volver a pedir, avisa y no pisa el carrito", async () => {
    useCarritoB2BStore.setState({
      porCuenta: { [CUENTA]: [{ proveedorId: 100, articuloId: 9, cantidad: 1 }] },
    });
    simularApi(
      rutaDetalle(),
      rutaValidar((r) => ({ ...r, error: { codigo: "NO_DISPONIBLE", texto: "Ya no está disponible" } })),
    );
    dibujar();
    fireEvent.click(boton());
    fireEvent.click(await screen.findByRole("button", { name: "Reemplazar el carrito" }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ color: "danger" })),
    );
    expect(addToast.mock.calls[0][0].description).toContain("Coca-Cola 500 ml");
    expect(estado().porCuenta[CUENTA]).toEqual([{ proveedorId: 100, articuloId: 9, cantidad: 1 }]);
    expect(push).not.toHaveBeenCalled();
  });
});
