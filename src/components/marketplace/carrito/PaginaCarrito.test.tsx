/**
 * Carrito de la tienda: renglones validados, barra hacia el mínimo, errores, lo que debe,
 * condición de pago, entrega, notas y envío (SPEC-PROV-005, §5.4, D3, D5, D13, D17, D22, D23).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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
