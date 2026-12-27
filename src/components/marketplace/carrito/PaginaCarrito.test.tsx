/**
 * Carrito de la tienda: renglones validados, barra hacia el mínimo, errores, lo que debe,
 * condición de pago, entrega, notas y envío (SPEC-PROV-005, §5.4, D3, D5, D13, D17, D22, D23).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";
import { DEBOUNCE_CARRITO_MS } from "@/hooks/useMarketplace";
import PaginaCarrito from "./PaginaCarrito";
import { useCarritoB2BStore } from "@/store/useCarritoB2BStore";
import { llamadas, renderConQuery, respuestaError, respuestaJson, simularApi } from "../test-utils";
import { carritoEnviable, carritoValidado, renglonValidado } from "../fixtures-pedidos";

const { addToast, push, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  push: vi.fn(),
  sesion: {
    user: { Id: 7 },
    tenant: { Id: 1 },
    roles: [] as Array<{ Tipo: string }>,
    permissions: ["marketplace:set"] as string[],
  },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const CUENTA = "1:7";

/** Carrito de Distribuidora Norte con el artículo 5 (2 cajas). */
function cargarCarrito(renglones = [{ proveedorId: 100, articuloId: 5, cantidad: 2 }]) {
  useCarritoB2BStore.setState({ porCuenta: { [CUENTA]: renglones }, avisosRepetir: null });
}

const rutaValidar = (cuerpo: unknown | ((body: any) => unknown)) => (url: string, init?: RequestInit) => {
  if (!url.startsWith("/api/marketplace/carrito/validar")) return undefined;
  const body = JSON.parse(String(init?.body));
  return respuestaJson(typeof cuerpo === "function" ? (cuerpo as (b: any) => unknown)(body) : cuerpo);
};

const rutaEnviar = (respuesta: Promise<unknown>) => (url: string, init?: RequestInit) =>
  url === "/api/marketplace/pedidos" && init?.method === "POST" ? respuesta : undefined;

const bodies = (fetchMock: ReturnType<typeof vi.fn>, url: string, metodo = "POST") =>
  fetchMock.mock.calls
    .filter(([u, init]) => String(u) === url && init?.method === metodo)
    .map(([, init]) => JSON.parse(String(init?.body)));

const botonEnviar = () => screen.getByRole("button", { name: /enviar pedido/i });

describe("PaginaCarrito", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sesion.permissions = ["marketplace:set"];
    sesion.roles = [];
    cargarCarrito();
  });

  it("con el carrito vacío explica cómo seguir", async () => {
    useCarritoB2BStore.setState({ porCuenta: {} });
    simularApi();
    renderConQuery(<PaginaCarrito />);
    expect(await screen.findByText(/tu carrito está vacío/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ir al catálogo/i })).toHaveAttribute(
      "href",
      "/compras/marketplace",
    );
  });

  it("valida en el servidor con solo artículo y cantidad, y muestra precio, subtotal y total", async () => {
    const fetchMock = simularApi(rutaValidar(carritoValidado()));
    renderConQuery(<PaginaCarrito />);

    expect(await screen.findByText("Artículo 5")).toBeInTheDocument();
    expect(await screen.findByTestId("subtotal-5")).toHaveTextContent("$28.800");
    expect(screen.getByTestId("total-carrito")).toHaveTextContent("$28.800");
    expect(screen.getByText(/\$14\.400 c\/u/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Distribuidora Norte" })).toBeInTheDocument();

    // D26 / R2: nada de precios ni totales en lo que se manda
    expect(bodies(fetchMock, "/api/marketplace/carrito/validar")[0]).toEqual({
      proveedorId: 100,
      renglones: [{ articuloId: 5, cantidad: 2 }],
    });
  });

  it("muestra la barra hacia el mínimo y deshabilita 'Enviar pedido' con el motivo", async () => {
    simularApi(rutaValidar(carritoValidado()));
    renderConQuery(<PaginaCarrito />);

    const barra = await screen.findByTestId("barra-minimo");
    expect(barra).toHaveTextContent("Te faltan $21.200 para el mínimo de $50.000");
    expect(within(barra).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "58");
    await waitFor(() => expect(screen.getByTestId("motivo-no-enviar")).toHaveTextContent(
      "Te faltan $21.200 para el mínimo de $50.000",
    ));
    expect(botonEnviar()).toBeDisabled();
  });

  it("al llegar al mínimo lo dice y deja enviar", async () => {
    simularApi(rutaValidar(carritoEnviable()));
    renderConQuery(<PaginaCarrito />);
    expect(await screen.findByText("Llegaste al mínimo de $20.000")).toBeInTheDocument();
    await waitFor(() => expect(botonEnviar()).toBeEnabled());
    expect(screen.queryByTestId("motivo-no-enviar")).toBeNull();
  });

  it("sin mínimo no hay barra", async () => {
    simularApi(rutaValidar(carritoEnviable({ montoMinimo: 0 })));
    renderConQuery(<PaginaCarrito />);
    await screen.findByTestId("total-carrito");
    expect(screen.queryByTestId("barra-minimo")).toBeNull();
  });

  it("muestra el error de cada renglón con el texto del servidor y no deja enviar", async () => {
    const texto = "Quedan 3 cajas de Coca-Cola";
    simularApi(
      rutaValidar(
        carritoEnviable({ puedeEnviar: false, motivoNoEnviar: "Hay artículos con errores" }, [
          renglonValidado(5, { descripcion: "Coca-Cola", error: { codigo: "SIN_STOCK", texto } }),
        ]),
      ),
    );
    renderConQuery(<PaginaCarrito />);

    const fila = await screen.findByTestId("fila-carrito-5");
    await waitFor(() => expect(within(fila).getByRole("alert")).toHaveTextContent(texto));
    expect(screen.getByTestId("motivo-no-enviar")).toHaveTextContent("Hay artículos con errores");
    expect(botonEnviar()).toBeDisabled();
  });

  it("avisa lo que va a quedar 'a reponer'", async () => {
    simularApi(
      rutaValidar(
        carritoEnviable({}, [renglonValidado(5, { aReponer: true, cantidadAReponer: 2 })]),
      ),
    );
    renderConQuery(<PaginaCarrito />);
    expect(await screen.findByText(/2 van a quedar sin reserva \(a reponer\)/)).toBeInTheDocument();
  });

  it("muestra lo que debe 'Según {proveedor}', con lo vencido y lo que está a cuenta", async () => {
    simularApi(rutaValidar(carritoEnviable()));
    renderConQuery(<PaginaCarrito />);

    const deuda = await screen.findByRole("region", { name: /lo que debés/i });
    expect(within(deuda).getByText("Según Distribuidora Norte")).toBeInTheDocument();
    expect(deuda).toHaveTextContent("$85.000");
    expect(deuda).toHaveTextContent("Vencido (hace 12 días)");
    expect(deuda).toHaveTextContent("$20.000");
    expect(deuda).toHaveTextContent("A cuenta de pedidos sin facturar");
    expect(deuda).toHaveTextContent("$5.000");
  });

  it("no muestra percepción: solo avisa que se calcula en la factura (D22)", async () => {
    simularApi(rutaValidar(carritoEnviable()));
    renderConQuery(<PaginaCarrito />);
    await screen.findByTestId("total-carrito");
    expect(screen.getByText(/las percepciones, si corresponden, se calculan en la factura/i)).toBeInTheDocument();
    expect(screen.queryByText(/percepción estimada/i)).toBeNull();
  });

  it("cambiar la cantidad actualiza el carrito y vuelve a validar con la nueva cantidad", async () => {
    const fetchMock = simularApi(
      rutaValidar((body) =>
        carritoEnviable({}, [
          renglonValidado(5, { cantidad: body.renglones[0].cantidad, subtotal: body.renglones[0].cantidad * 14400 }),
        ]),
      ),
    );
    renderConQuery(<PaginaCarrito />);
    await screen.findByTestId("subtotal-5");

    fireEvent.click(screen.getByRole("button", { name: "Artículo 5: una más" }));
    expect(useCarritoB2BStore.getState().porCuenta[CUENTA][0].cantidad).toBe(3);

    await waitFor(
      () => expect(bodies(fetchMock, "/api/marketplace/carrito/validar").at(-1)?.renglones[0].cantidad).toBe(3),
      { timeout: 3000 },
    );
    await waitFor(() => expect(screen.getByTestId("subtotal-5")).toHaveTextContent("$43.200"));
  });

  it("'Enviar pedido' queda deshabilitado mientras hay un cambio sin validar", async () => {
    simularApi(rutaValidar(carritoEnviable()));
    renderConQuery(<PaginaCarrito />);
    await waitFor(() => expect(botonEnviar()).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "Artículo 5: una más" }));
    expect(botonEnviar()).toBeDisabled();
    expect(screen.getByTestId("motivo-no-enviar")).toHaveTextContent("Validando el carrito");
    await waitFor(() => expect(botonEnviar()).toBeEnabled(), { timeout: 3000 });
  });

  it("quitar saca el artículo del carrito", async () => {
    cargarCarrito([
      { proveedorId: 100, articuloId: 5, cantidad: 2 },
      { proveedorId: 100, articuloId: 6, cantidad: 1 },
    ]);
    simularApi(rutaValidar(carritoEnviable({}, [renglonValidado(5), renglonValidado(6)])));
    renderConQuery(<PaginaCarrito />);
    await screen.findByTestId("fila-carrito-6");

    fireEvent.click(screen.getByRole("button", { name: "Quitar Artículo 6 del carrito" }));
    expect(useCarritoB2BStore.getState().porCuenta[CUENTA]).toEqual([
      { proveedorId: 100, articuloId: 5, cantidad: 2 },
    ]);
  });

  it("'Vaciar' deja sin carrito a ese proveedor y vuelve el aviso de vacío", async () => {
    simularApi(rutaValidar(carritoEnviable()));
    renderConQuery(<PaginaCarrito />);
    await screen.findByTestId("total-carrito");

    fireEvent.click(screen.getByRole("button", { name: /vaciar el carrito de distribuidora norte/i }));
    expect(await screen.findByText(/tu carrito está vacío/i)).toBeInTheDocument();
  });

  it("hay una sección por proveedor", async () => {
    cargarCarrito([
      { proveedorId: 100, articuloId: 5, cantidad: 2 },
      { proveedorId: 200, articuloId: 9, cantidad: 1 },
    ]);
    simularApi(
      rutaValidar((body) =>
        body.proveedorId === 100
          ? carritoEnviable()
          : carritoEnviable({ proveedor: { id: 200, nombre: "Mayorista Sur" } }, [renglonValidado(9)]),
      ),
    );
    renderConQuery(<PaginaCarrito />);
    expect(await screen.findByRole("heading", { name: "Distribuidora Norte" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Mayorista Sur" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /enviar pedido/i })).toHaveLength(2);
  });

  describe("entrega y envío", () => {
    it("envía con la condición, la sucursal del vínculo y la forma de entrega, sin precios", async () => {
      const fetchMock = simularApi(
        rutaValidar(carritoEnviable()),
        rutaEnviar(
          respuestaJson(
            { pedido: { id: 55, numeroTexto: "PED-000055", enRevision: false } },
            201,
          ),
        ),
      );
      renderConQuery(<PaginaCarrito />);
      await waitFor(() => expect(botonEnviar()).toBeEnabled());

      fireEvent.click(botonEnviar());
      await waitFor(() => expect(push).toHaveBeenCalledWith("/compras/marketplace/pedidos/55"));

      expect(bodies(fetchMock, "/api/marketplace/pedidos")).toEqual([
        {
          proveedorId: 100,
          renglones: [{ articuloId: 5, cantidad: 2 }],
          condicionPago: "CTA_CTE",
          sucursalEntregaId: 1,
          formaEntrega: "REPARTO",
          totalVisto: 28800,
        },
      ]);
      // El carrito de ese proveedor se vacía y la tienda recibe el aviso
      expect(useCarritoB2BStore.getState().porCuenta[CUENTA]).toEqual([]);
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Pedido PED-000055 enviado" }),
      );
    });

    it("un pedido que queda en revisión lo dice sin mostrar el motivo del proveedor", async () => {
      simularApi(
        rutaValidar(carritoEnviable()),
        rutaEnviar(
          respuestaJson(
            {
              pedido: {
                id: 56,
                numeroTexto: "PED-000056",
                enRevision: true,
                detalleRevision: "Debe $85.000 vencidos hace 12 días",
              },
            },
            201,
          ),
        ),
      );
      renderConQuery(<PaginaCarrito />);
      await waitFor(() => expect(botonEnviar()).toBeEnabled());
      fireEvent.click(botonEnviar());
      await waitFor(() => expect(push).toHaveBeenCalled());
      const llamada = addToast.mock.calls[0][0];
      expect(llamada.description).toContain("revisar");
      expect(JSON.stringify(llamada)).not.toContain("vencidos");
    });

    it("manda las notas", async () => {
      const fetchMock = simularApi(
        rutaValidar(carritoEnviable()),
        rutaEnviar(respuestaJson({ pedido: { id: 57, numeroTexto: "PED-000057", enRevision: false } }, 201)),
      );
      renderConQuery(<PaginaCarrito />);
      await waitFor(() => expect(botonEnviar()).toBeEnabled());
      fireEvent.change(screen.getByLabelText(/notas para el proveedor/i), {
        target: { value: "Tocar el timbre" },
      });
      fireEvent.click(botonEnviar());
      await waitFor(() => expect(push).toHaveBeenCalled());
      expect(bodies(fetchMock, "/api/marketplace/pedidos")[0].notas).toBe("Tocar el timbre");
    });

    it("la condición de pago es una de las que ofrece el servidor y se puede cambiar", async () => {
      const fetchMock = simularApi(
        rutaValidar(carritoEnviable({ condicionesPago: ["CTA_CTE", "CONTRA_ENTREGA"] })),
        rutaEnviar(respuestaJson({ pedido: { id: 58, numeroTexto: "PED-000058", enRevision: false } }, 201)),
      );
      renderConQuery(<PaginaCarrito />);
      await waitFor(() => expect(botonEnviar()).toBeEnabled());

      fireEvent.click(screen.getByRole("button", { name: /condición de pago/i }));
      expect(await screen.findByRole("option", { name: "Cuenta corriente" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("option", { name: "Contra entrega" }));
      fireEvent.click(botonEnviar());
      await waitFor(() => expect(push).toHaveBeenCalled());
      expect(bodies(fetchMock, "/api/marketplace/pedidos")[0].condicionPago).toBe("CONTRA_ENTREGA");
    });

    it("sin retiro no pregunta cómo lo recibe (D17)", async () => {
      simularApi(rutaValidar(carritoEnviable({ ofreceRetiro: false })));
      renderConQuery(<PaginaCarrito />);
      await screen.findByTestId("total-carrito");
      expect(screen.queryByText("¿Cómo lo recibís?")).toBeNull();
      expect(screen.queryByRole("radio")).toBeNull();
    });

    it("con retiro ofrece 'Que me lo traigan' y 'Lo retiro en {local}' con la dirección, y manda la elegida", async () => {
      const fetchMock = simularApi(
        rutaValidar(
          carritoEnviable({
            ofreceRetiro: true,
            deposito: { id: 3, nombre: "Casa Central", direccion: "Belgrano 450" },
          }),
        ),
        rutaEnviar(respuestaJson({ pedido: { id: 59, numeroTexto: "PED-000059", enRevision: false } }, 201)),
      );
      renderConQuery(<PaginaCarrito />);
      expect(await screen.findByText("¿Cómo lo recibís?")).toBeInTheDocument();
      expect(screen.getByRole("radio", { name: /que me lo traigan/i })).toBeChecked();
      expect(screen.getByText("Belgrano 450")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("radio", { name: /lo retiro en casa central/i }));
      await waitFor(() => expect(botonEnviar()).toBeEnabled());
      fireEvent.click(botonEnviar());
      await waitFor(() => expect(push).toHaveBeenCalled());
      expect(bodies(fetchMock, "/api/marketplace/pedidos")[0].formaEntrega).toBe("RETIRO");
    });

    it("si el servidor rechaza el envío por el monto mínimo, muestra el mensaje y vuelve a validar", async () => {
      const fetchMock = simularApi(
        rutaValidar(carritoEnviable()),
        rutaEnviar(
          respuestaError(
            400,
            "El pedido no llega al monto mínimo de $20.000",
            undefined,
            "MONTO_MINIMO_NO_ALCANZADO",
          ),
        ),
      );
      renderConQuery(<PaginaCarrito />);
      await waitFor(() => expect(botonEnviar()).toBeEnabled());
      const validaciones = () => bodies(fetchMock, "/api/marketplace/carrito/validar").length;
      const antes = validaciones();

      fireEvent.click(botonEnviar());
      expect(await screen.findByText("El pedido no llega al monto mínimo de $20.000")).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
      // El carrito sigue como estaba
      expect(useCarritoB2BStore.getState().porCuenta[CUENTA]).toHaveLength(1);
      await waitFor(() => expect(validaciones()).toBeGreaterThan(antes));
    });

    it("sin permiso para enviar, el botón explica por qué", async () => {
      sesion.permissions = [];
      simularApi(rutaValidar(carritoEnviable()));
      renderConQuery(<PaginaCarrito />);
      await screen.findByTestId("total-carrito");
      expect(botonEnviar()).toBeDisabled();
      expect(screen.getByTestId("motivo-no-enviar")).toHaveTextContent("No tenés permiso para enviar pedidos");
    });

    it("un administrador puede enviar aunque no tenga el permiso suelto", async () => {
      sesion.permissions = [];
      sesion.roles = [{ Tipo: "ADMINISTRADOR" }];
      simularApi(rutaValidar(carritoEnviable()));
      renderConQuery(<PaginaCarrito />);
      await waitFor(() => expect(botonEnviar()).toBeEnabled());
    });
  });

  describe("fecha de entrega (SPEC-PROV-007, D7, D11)", () => {
    const entrega = (extra: Partial<NonNullable<ReturnType<typeof carritoValidado>["entrega"]>> = {}) => ({
      fecha: "2026-12-11",
      tipo: "ZONA" as const,
      texto: "Si pedís antes de las 18 h, te llega el viernes 11/12",
      zonaNombre: "Centro",
      ...extra,
    });

    it("muestra el texto de entrega debajo del total", async () => {
      simularApi(rutaValidar(carritoEnviable({ entrega: entrega() })));
      renderConQuery(<PaginaCarrito />);
      const texto = await screen.findByTestId("entrega-carrito");
      expect(texto).toHaveTextContent("Si pedís antes de las 18 h, te llega el viernes 11/12");
      // Va dentro del bloque del total
      expect(texto.parentElement).toContainElement(screen.getByTestId("total-carrito"));
    });

    it("muestra el texto de fuera de zona o de retiro tal como lo manda el servidor", async () => {
      simularApi(
        rutaValidar(
          carritoEnviable({
            entrega: entrega({
              tipo: "FUERA_DE_ZONA",
              texto: "Tu localidad está fuera de sus zonas: te llega aproximadamente el martes 15/12",
              zonaNombre: null,
            }),
          }),
        ),
      );
      renderConQuery(<PaginaCarrito />);
      expect(await screen.findByTestId("entrega-carrito")).toHaveTextContent(
        "fuera de sus zonas: te llega aproximadamente el martes 15/12",
      );
    });

    it("sin zonas (texto null) no muestra nada", async () => {
      simularApi(rutaValidar(carritoEnviable()));
      renderConQuery(<PaginaCarrito />);
      await screen.findByTestId("total-carrito");
      expect(screen.queryByTestId("entrega-carrito")).toBeNull();
    });

    it("una respuesta sin el campo entrega no rompe el carrito", async () => {
      simularApi(rutaValidar({ ...carritoEnviable(), entrega: undefined }));
      renderConQuery(<PaginaCarrito />);
      await screen.findByTestId("total-carrito");
      expect(screen.queryByTestId("entrega-carrito")).toBeNull();
    });

    it("al elegir 'Lo retiro en...' vuelve a validar mandando RETIRO y muestra la fecha de retiro", async () => {
      const fetchMock = simularApi(
        rutaValidar((body) =>
          carritoEnviable({
            ofreceRetiro: true,
            deposito: { id: 3, nombre: "Casa Central", direccion: "Belgrano 450" },
            entrega:
              body.formaEntrega === "RETIRO"
                ? entrega({
                    tipo: "RETIRO",
                    texto: "Listo para retirar en Casa Central desde el martes 15/12",
                    zonaNombre: null,
                  })
                : entrega(),
          }),
        ),
      );
      renderConQuery(<PaginaCarrito />);
      expect(await screen.findByTestId("entrega-carrito")).toHaveTextContent("te llega el viernes 11/12");
      // La primera validación no manda forma ni sucursal: el servidor usa reparto y la del vínculo
      expect(bodies(fetchMock, "/api/marketplace/carrito/validar")[0]).toEqual({
        proveedorId: 100,
        renglones: [{ articuloId: 5, cantidad: 2 }],
      });

      fireEvent.click(screen.getByRole("radio", { name: /lo retiro en casa central/i }));
      await waitFor(() =>
        expect(screen.getByTestId("entrega-carrito")).toHaveTextContent(
          "Listo para retirar en Casa Central desde el martes 15/12",
        ),
      );
      expect(bodies(fetchMock, "/api/marketplace/carrito/validar").at(-1)).toEqual({
        proveedorId: 100,
        renglones: [{ articuloId: 5, cantidad: 2 }],
        formaEntrega: "RETIRO",
      });
    });

    it("al cambiar la sucursal de entrega vuelve a validar mandándola", async () => {
      const fetchMock = simularApi(
        rutaValidar((body) =>
          carritoEnviable({
            entrega:
              body.sucursalEntregaId === 2
                ? entrega({ texto: "Te llega el martes 15/12" })
                : entrega(),
          }),
        ),
      );
      renderConQuery(<PaginaCarrito />);
      await screen.findByTestId("entrega-carrito");

      fireEvent.click(screen.getByRole("button", { name: /sucursal de entrega/i }));
      fireEvent.click(await screen.findByRole("option", { name: "Sucursal Norte" }));

      await waitFor(() =>
        expect(screen.getByTestId("entrega-carrito")).toHaveTextContent("Te llega el martes 15/12"),
      );
      expect(bodies(fetchMock, "/api/marketplace/carrito/validar").at(-1)).toEqual({
        proveedorId: 100,
        renglones: [{ articuloId: 5, cantidad: 2 }],
        sucursalEntregaId: 2,
      });
    });
  });

  describe("promociones (SPEC-PROV-013, D4, D7)", () => {
    const PROMO = { nombre: "Semana de la galletita", hasta: "2026-12-13", topePorPedido: 10 };
    const tramo = (cantidad: number, precioUnitario: number, extra = {}) => ({
      cantidad,
      precioUnitario,
      subtotal: cantidad * precioUnitario,
      promocion: null,
      porcentaje: null,
      ...extra,
    });
    const conPromo = (cantidad: number) =>
      tramo(cantidad, 8000, { promocion: PROMO.nombre, porcentaje: 20 });
    /** 12 cajas con tope de 10: 10 a $8.000 y 2 a $10.000. */
    const doceConTope = (segundo = tramo(2, 10000)) =>
      renglonValidado(5, {
        cantidad: 12,
        precioLista: 10000,
        precioUnitario: 8000,
        tramos: [conPromo(10), segundo],
        promocion: PROMO,
        ahorro: 20000,
        subtotal: 80000 + segundo.subtotal,
      });

    it("con un solo precio muestra el de lista tachado, la promoción, hasta cuándo y el máximo", async () => {
      simularApi(
        rutaValidar(
          carritoEnviable({ ahorroTotal: 24000 }, [
            renglonValidado(5, {
              precioLista: 10000,
              precioUnitario: 8000,
              tramos: [conPromo(2)],
              promocion: PROMO,
              subtotal: 16000,
            }),
          ]),
        ),
      );
      renderConQuery(<PaginaCarrito />);
      const fila = await screen.findByTestId("fila-carrito-5");
      await within(fila).findByText("Promo: Semana de la galletita (-20 %)");
      expect(within(fila).getByText("$10.000").tagName).toBe("DEL");
      // El tachado también se entiende sin verlo
      expect(within(fila).getByText(/precio de lista:/i)).toBeInTheDocument();
      expect(within(fila).getByText("$8.000")).toBeInTheDocument();
      expect(fila).toHaveTextContent("Hasta el 13/12 · Máximo 10 por pedido");
      expect(within(fila).queryByRole("list")).toBeNull();
      expect(screen.getByTestId("ahorro-carrito")).toHaveTextContent("Ahorrás $24.000");
    });

    it("pasado el tope muestra los dos precios con sus cantidades en una sola fila", async () => {
      simularApi(rutaValidar(carritoEnviable({ ahorroTotal: 20000 }, [doceConTope()])));
      renderConQuery(<PaginaCarrito />);
      const precios = await screen.findByRole("list", { name: "Precios de Artículo 5" });
      const [primero, segundo] = within(precios).getAllByRole("listitem");
      expect(primero).toHaveTextContent(/^10 a .*\$10\.000.*\$8\.000 c\/u · Promo: Semana de la galletita \(-20 %\)$/);
      expect(segundo).toHaveTextContent(/^2 a \$10\.000 c\/u · Sin promoción$/);
      expect(segundo.querySelector("del")).toBeNull();
      expect(screen.getByTestId("subtotal-5")).toHaveTextContent("$100.000");
      expect(screen.getAllByTestId("fila-carrito-5")).toHaveLength(1);
    });

    it("lo que pasa el tope puede llevar la promoción por cantidad", async () => {
      simularApi(
        rutaValidar(carritoEnviable({}, [doceConTope(tramo(2, 9000, { porcentaje: 10 }))])),
      );
      renderConQuery(<PaginaCarrito />);
      const precios = await screen.findByRole("list", { name: "Precios de Artículo 5" });
      expect(within(precios).getAllByRole("listitem")[1]).toHaveTextContent("Por cantidad (-10 %)");
    });

    it("sin promoción ni ahorro no muestra nada de más", async () => {
      simularApi(
        rutaValidar(
          carritoEnviable({ ahorroTotal: 0 }, [
            renglonValidado(5, { precioLista: 14400, tramos: [tramo(2, 14400)], promocion: null }),
          ]),
        ),
      );
      renderConQuery(<PaginaCarrito />);
      const fila = await screen.findByTestId("fila-carrito-5");
      await within(fila).findByText(/\$14\.400 c\/u/);
      expect(fila.querySelector("del")).toBeNull();
      expect(fila).not.toHaveTextContent(/promo|hasta el|máximo/i);
      expect(screen.queryByTestId("ahorro-carrito")).toBeNull();
    });

    it("tras cambiar la cantidad, manda el total de la última validación y no el anterior", async () => {
      const fetchMock = simularApi(
        rutaValidar((body) => {
          const cantidad = body.renglones[0].cantidad;
          return carritoEnviable({}, [renglonValidado(5, { cantidad, subtotal: cantidad * 14400 })]);
        }),
        rutaEnviar(respuestaJson({ pedido: { id: 60, numeroTexto: "PED-000060", enRevision: false } }, 201)),
      );
      renderConQuery(<PaginaCarrito />);
      await waitFor(() => expect(botonEnviar()).toBeEnabled());

      fireEvent.click(screen.getByRole("button", { name: "Artículo 5: una más" }));
      // El total en pantalla todavía es el de 2 cajas: no se puede enviar
      expect(botonEnviar()).toBeDisabled();
      fireEvent.click(botonEnviar());
      expect(bodies(fetchMock, "/api/marketplace/pedidos")).toEqual([]);

      await waitFor(() => expect(botonEnviar()).toBeEnabled(), { timeout: 3000 });
      expect(screen.getByTestId("total-carrito")).toHaveTextContent("$43.200");
      fireEvent.click(botonEnviar());
      await waitFor(() => expect(push).toHaveBeenCalled());
      expect(bodies(fetchMock, "/api/marketplace/pedidos")).toEqual([
        expect.objectContaining({ renglones: [{ articuloId: 5, cantidad: 3 }], totalVisto: 43200 }),
      ]);
    });

    it("sin conexión no deja enviar con el total del carrito anterior", async () => {
      simularApi(rutaValidar(carritoEnviable()));
      renderConQuery(<PaginaCarrito />);
      await waitFor(() => expect(botonEnviar()).toBeEnabled());
      onlineManager.setOnline(false);
      try {
        fireEvent.click(screen.getByRole("button", { name: "Artículo 5: una más" }));
        await new Promise((r) => setTimeout(r, DEBOUNCE_CARRITO_MS + 200));
        expect(screen.getByTestId("total-carrito")).toHaveTextContent("$28.800");
        expect(botonEnviar()).toBeDisabled();
      } finally {
        onlineManager.setOnline(true);
      }
    });

    it.each([
      [
        "con details",
        "Cambiaron los precios o se agotó una promoción: el total ahora es $30.000. Revisá el carrito y volvé a enviarlo",
        { totalVisto: 28800, total: 30000 },
      ],
      [
        "sin details",
        "Se agotó la promoción «Semana de la galletita» o ya no está disponible. Revisá los precios y volvé a enviar el pedido",
        undefined,
      ],
    ])("409 PRECIOS_CAMBIARON %s: avisa, recalcula, conserva todo y no reenvía solo", async (_caso, mensaje, details) => {
      let subio = false;
      const fetchMock = simularApi(
        rutaValidar(() =>
          carritoEnviable(
            {
              ofreceRetiro: true,
              deposito: { id: 3, nombre: "Casa Central", direccion: null },
            },
            [renglonValidado(5, subio ? { precioUnitario: 15000, subtotal: 30000 } : {})],
          ),
        ),
        (url, init) => {
          if (url !== "/api/marketplace/pedidos" || init?.method !== "POST") return undefined;
          if (subio) {
            return respuestaJson({ pedido: { id: 61, numeroTexto: "PED-000061", enRevision: false } }, 201);
          }
          subio = true;
          return respuestaError(409, mensaje, details, "PRECIOS_CAMBIARON");
        },
      );
      renderConQuery(<PaginaCarrito />);
      await waitFor(() => expect(botonEnviar()).toBeEnabled());

      fireEvent.change(screen.getByLabelText(/notas para el proveedor/i), {
        target: { value: "Tocar el timbre" },
      });
      fireEvent.click(screen.getByRole("button", { name: /condición de pago/i }));
      fireEvent.click(await screen.findByRole("option", { name: "Contra entrega" }));
      fireEvent.click(screen.getByRole("radio", { name: /lo retiro en casa central/i }));
      await waitFor(() => expect(botonEnviar()).toBeEnabled());
      fireEvent.click(botonEnviar());

      expect(await screen.findByText(mensaje)).toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId("total-carrito")).toHaveTextContent("$30.000"));
      await waitFor(() => expect(botonEnviar()).toBeEnabled());
      // No se reenvió solo, y nada de lo elegido se perdió
      expect(bodies(fetchMock, "/api/marketplace/pedidos")).toHaveLength(1);
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByText(mensaje)).toBeInTheDocument();
      expect(useCarritoB2BStore.getState().porCuenta[CUENTA]).toEqual([
        { proveedorId: 100, articuloId: 5, cantidad: 2 },
      ]);

      fireEvent.click(botonEnviar());
      await waitFor(() => expect(push).toHaveBeenCalledWith("/compras/marketplace/pedidos/61"));
      const [primero, segundo] = bodies(fetchMock, "/api/marketplace/pedidos");
      expect(primero).toMatchObject({
        notas: "Tocar el timbre",
        condicionPago: "CONTRA_ENTREGA",
        formaEntrega: "RETIRO",
        totalVisto: 28800,
      });
      expect(segundo).toEqual({ ...primero, totalVisto: 30000 });
    });
  });

  it("con un vínculo que no deja pedir, muestra el mensaje del servidor y no deja enviar", async () => {
    simularApi((url) =>
      url.startsWith("/api/marketplace/carrito/validar")
        ? respuestaError(409, "Tu vínculo con Distribuidora Norte está bloqueado: no podés hacer pedidos")
        : undefined,
    );
    renderConQuery(<PaginaCarrito />);
    const alertas = await screen.findAllByRole("alert");
    expect(alertas.some((a) => a.textContent?.includes("está bloqueado"))).toBe(true);
    expect(botonEnviar()).toBeDisabled();
    // Se puede vaciar para salir
    expect(screen.getByRole("button", { name: /vaciar el carrito/i })).toBeEnabled();
  });

  it("muestra los avisos de 'Repetir pedido' una vez y se pueden cerrar (D21)", async () => {
    useCarritoB2BStore.setState({
      avisosRepetir: {
        cuenta: CUENTA,
        proveedorId: 100,
        ajustes: ["Coca-Cola: ajustado al múltiplo de 6"],
        noDisponibles: ["Sprite", "Fanta"],
      },
    });
    simularApi(rutaValidar(carritoEnviable()));
    renderConQuery(<PaginaCarrito />);

    const avisos = await screen.findByTestId("avisos-repetir");
    expect(avisos).toHaveTextContent("Coca-Cola: ajustado al múltiplo de 6");
    expect(avisos).toHaveTextContent("2 artículos ya no están disponibles: Sprite, Fanta");

    fireEvent.click(screen.getByRole("button", { name: /cerrar los avisos/i }));
    expect(screen.queryByTestId("avisos-repetir")).toBeNull();
  });

  it("el carrito de otro usuario no se ve", async () => {
    useCarritoB2BStore.setState({
      porCuenta: { "1:99": [{ proveedorId: 100, articuloId: 5, cantidad: 2 }] },
    });
    simularApi();
    renderConQuery(<PaginaCarrito />);
    expect(await screen.findByText(/tu carrito está vacío/i)).toBeInTheDocument();
    expect(llamadas(vi.mocked(fetch) as never, "POST")).toHaveLength(0);
  });
});
