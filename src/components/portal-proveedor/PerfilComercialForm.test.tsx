/**
 * Formulario del perfil comercial del proveedor (SPEC-PROV-002, D9 y D10).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import { PerfilComercialForm } from "./PerfilComercialForm";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});

const comercio = {
  razonSocial: "Distribuidora Norte S.R.L.",
  nombreFantasia: "Norte",
  cuit: "30-12345678-9",
  logo: null,
  direccion: "Av. Siempre Viva 742",
  telefono: "011 4444-5555",
  celular: null,
  email: "ventas@norte.test",
};

const respuestaBase = {
  perfil: {
    descripcion: "Mayorista de almacén",
    depositoPedidosId: 1,
    depositoPedidosNombre: "Casa Central",
    fechaActualizacion: "2026-12-14T10:00:00.000Z",
    // Pedidos (SPEC-PROV-005)
    montoMinimoPedido: 100000,
    aceptaContraEntrega: true,
    aceptaAnticipado: false,
    diasToleranciaDeudaVencida: 0,
    revisarTodosLosPedidos: false,
    permiteRetiro: false,
    diasVigenciaReserva: 3,
  },
  comercio,
  sucursales: [
    { id: 1, nombre: "Casa Central" },
    { id: 2, nombre: "Depósito Sur" },
  ],
};

function respuestaJson(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

/** Simula la API: GET con `datos` y PATCH con `patch` (por defecto 200 con el perfil actualizado). */
function montar(
  datos: unknown = respuestaBase,
  patch?: (init: RequestInit) => Promise<unknown>,
) {
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      return (
        patch?.(init) ??
        respuestaJson({
          perfil: { ...(datos as typeof respuestaBase).perfil, ...JSON.parse(String(init.body)) },
        })
      );
    }
    return respuestaJson(datos);
  });
  vi.stubGlobal("fetch", fetchMock);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <PerfilComercialForm />
    </QueryClientProvider>,
  );
  return fetchMock;
}

const patchs = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");

const botonGuardar = () => screen.getByRole("button", { name: /^guardar$/i });

describe("PerfilComercialForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("muestra de solo lectura los datos de Configuración con el enlace para editarlos", async () => {
    montar();
    expect(await screen.findByText("Distribuidora Norte S.R.L.")).toBeInTheDocument();
    expect(screen.getByText("30-12345678-9")).toBeInTheDocument();
    expect(screen.getByText("Av. Siempre Viva 742")).toBeInTheDocument();
    expect(screen.getByText("ventas@norte.test")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /editar en configuración/i }),
    ).toHaveAttribute("href", "/configuracion");
    // No hay campos para editar la razón social ni el CUIT
    expect(screen.queryByRole("textbox", { name: /razón social|cuit/i })).toBeNull();
  });

  it("carga la descripción con su contador y el depósito guardado", async () => {
    montar();
    expect(await screen.findByDisplayValue("Mayorista de almacén")).toBeInTheDocument();
    expect(screen.getByText("20/1000")).toBeInTheDocument();
    expect(screen.getAllByText("Casa Central").length).toBeGreaterThan(0);
  });

  it("el contador sigue lo que se escribe", async () => {
    montar();
    const campo = await screen.findByLabelText(/descripción/i);
    fireEvent.change(campo, { target: { value: "Hola" } });
    expect(screen.getByText("4/1000")).toBeInTheDocument();
  });

  it("limita la descripción a 1000 caracteres", async () => {
    montar();
    const campo = await screen.findByLabelText(/descripción/i);
    expect(campo).toHaveAttribute("maxlength", "1000");
  });

  it("'Guardar' queda deshabilitado mientras no hay cambios", async () => {
    montar();
    await screen.findByDisplayValue("Mayorista de almacén");
    expect(botonGuardar()).toBeDisabled();
  });

  it("guarda solo la descripción cuando solo cambió la descripción", async () => {
    const fetchMock = montar();
    const campo = await screen.findByLabelText(/descripción/i);
    fireEvent.change(campo, { target: { value: "Nueva descripción" } });
    fireEvent.click(botonGuardar());

    await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
    const [url, init] = patchs(fetchMock)[0];
    expect(url).toBe("/api/portal-proveedor/perfil");
    expect(JSON.parse(init.body)).toEqual({ descripcion: "Nueva descripción" });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ color: "success" }),
      ),
    );
    // Guardado: ya no hay cambios pendientes
    await waitFor(() => expect(botonGuardar()).toBeDisabled());
  });

  it("una descripción vacía se manda como null", async () => {
    const fetchMock = montar();
    const campo = await screen.findByLabelText(/descripción/i);
    fireEvent.change(campo, { target: { value: "   " } });
    fireEvent.click(botonGuardar());
    await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
    expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({ descripcion: null });
  });

  it("lista las sucursales activas y manda el depósito elegido", async () => {
    const fetchMock = montar();
    await screen.findByDisplayValue("Mayorista de almacén");
    fireEvent.click(screen.getByRole("button", { name: /depósito de pedidos/i }));
    const lista = screen.getByRole("listbox");
    expect(within(lista).getByText("Casa Central")).toBeInTheDocument();
    fireEvent.click(within(lista).getByText("Depósito Sur"));

    fireEvent.click(botonGuardar());
    await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
    expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({ depositoPedidosId: 2 });
  });

  it("si el depósito guardado ya no está activo, igual muestra su nombre", async () => {
    montar({
      ...respuestaBase,
      perfil: {
        ...respuestaBase.perfil,
        depositoPedidosId: 9,
        depositoPedidosNombre: "Galpón Viejo",
      },
    });
    await screen.findByDisplayValue("Mayorista de almacén");
    expect(screen.getAllByText(/Galpón Viejo/).length).toBeGreaterThan(0);
  });

  it("muestra el mensaje de error de la API en un toast y deja los cambios", async () => {
    const fetchMock = montar(respuestaBase, () =>
      respuestaJson(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "La sucursal elegida no existe o no está activa en este comercio",
          },
        },
        400,
      ),
    );
    const campo = await screen.findByLabelText(/descripción/i);
    fireEvent.change(campo, { target: { value: "Otra" } });
    fireEvent.click(botonGuardar());

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          color: "danger",
          description: "La sucursal elegida no existe o no está activa en este comercio",
        }),
      ),
    );
    expect(patchs(fetchMock)).toHaveLength(1);
    // Los cambios siguen ahí para reintentar
    expect(screen.getByLabelText(/descripción/i)).toHaveValue("Otra");
    expect(botonGuardar()).not.toBeDisabled();
  });

  it("si todavía no cargó la configuración del comercio lo avisa", async () => {
    montar({ ...respuestaBase, comercio: null });
    expect(
      await screen.findByText(/todavía no cargaste los datos de tu comercio/i),
    ).toBeInTheDocument();
  });

  it("si no puede cargar muestra el error de la API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        respuestaJson(
          { error: { code: "FORBIDDEN", message: "Esta función es solo para proveedores" } },
          403,
        ),
      ),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <PerfilComercialForm />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText("Esta función es solo para proveedores"),
    ).toBeInTheDocument();
  });

  it("el aviso de la víspera se ofrece con la preventa prendida y se guarda solo (SPEC-CALLE-002 D11)", async () => {
    const fetchMock = montar();
    const preventa = await screen.findByRole("switch", { name: "Usar el módulo de preventa" });
    const nombre = "Avisar a los clientes la víspera de la visita";
    expect(screen.queryByRole("switch", { name: nombre })).toBeNull();
    fireEvent.click(preventa);
    fireEvent.click(screen.getByRole("switch", { name: nombre }));
    fireEvent.click(botonGuardar());
    await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
    expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({ moduloPreventaActivo: true, avisarVisita: true });
    expect(screen.queryByText(/llega más/)).toBeNull();
  });

  it("con la preventa prendida se elige si los preventistas cobran y si se pide foto al entregar (SPEC-CALLE-003 D6, D7)", async () => {
    const fetchMock = montar();
    fireEvent.click(await screen.findByRole("switch", { name: "Usar el módulo de preventa" }));
    const cobran = screen.getByRole("switch", { name: "Los preventistas pueden cobrar" });
    expect(cobran).toBeChecked();
    fireEvent.click(cobran);
    fireEvent.click(screen.getByRole("switch", { name: "Pedir foto o firma al entregar" }));
    fireEvent.click(botonGuardar());
    await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
    expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({
      moduloPreventaActivo: true, preventistaCobra: false, pedirComprobanteEntrega: true,
    });
  });

  it("la entrega en el momento viene apagada y se prende con la preventa (SPEC-CALLE-002 D9)", async () => {
    const fetchMock = montar();
    fireEvent.click(await screen.findByRole("switch", { name: "Usar el módulo de preventa" }));
    const entregan = screen.getByRole("switch", { name: "Los preventistas pueden entregar en el momento" });
    expect(entregan).not.toBeChecked();
    fireEvent.click(entregan);
    fireEvent.click(botonGuardar());
    await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
    expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({ moduloPreventaActivo: true, entregaEnCalle: true });
  });

  it("la autoventa viene apagada y se prende con la preventa (SPEC-CALLE-004 D1)", async () => {
    const fetchMock = montar();
    fireEvent.click(await screen.findByRole("switch", { name: "Usar el módulo de preventa" }));
    const autoventa = screen.getByRole("switch", { name: "Se puede vender desde el vehículo (autoventa)" });
    expect(autoventa).not.toBeChecked();
    fireEvent.click(autoventa);
    fireEvent.click(botonGuardar());
    await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
    expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({ moduloPreventaActivo: true, autoventa: true });
  });

  it("prender la preventa se guarda y el menú lo sabe sin reiniciar la sesión (SPEC-CALLE-001 D1)", async () => {
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" } as never });
    const fetchMock = montar();
    const interruptor = await screen.findByRole("switch", { name: "Usar el módulo de preventa" });
    expect(interruptor).not.toBeChecked();
    fireEvent.click(interruptor);
    fireEvent.click(botonGuardar());
    await waitFor(() =>
      expect(useUserStore.getState().tenant?.PerfilProveedor?.ModuloPreventaActivo).toBe(true),
    );
    expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({ moduloPreventaActivo: true });
    // Apagarlo avisa que se oculta y que no se borra nada
    fireEvent.click(interruptor);
    expect(screen.getByText(/se conservan/)).toBeInTheDocument();
  });

  describe("sección Pedidos (SPEC-PROV-005)", () => {
    const campoMonto = () => screen.getByLabelText(/monto mínimo del pedido/i);
    const campoDias = () => screen.getByLabelText(/días de tolerancia/i);
    const interruptor = (nombre: RegExp) => screen.getByRole("switch", { name: nombre });

    it("muestra lo guardado: mínimo, tolerancia, condiciones, revisión y retiro", async () => {
      montar({
        ...respuestaBase,
        perfil: {
          ...respuestaBase.perfil,
          montoMinimoPedido: 85000.5,
          diasToleranciaDeudaVencida: 7,
          aceptaContraEntrega: false,
          aceptaAnticipado: true,
          revisarTodosLosPedidos: true,
          permiteRetiro: true,
        },
      });
      await screen.findByDisplayValue("Mayorista de almacén");

      expect(campoMonto()).toHaveValue(85000.5);
      expect(campoDias()).toHaveValue(7);
      expect(interruptor(/contra entrega/i)).not.toBeChecked();
      expect(interruptor(/pago anticipado/i)).toBeChecked();
      expect(interruptor(/revisar todos los pedidos/i)).toBeChecked();
      expect(interruptor(/pueden retirar en el local/i)).toBeChecked();
      expect(screen.getByText(/la cuenta corriente depende de cada cliente/i)).toBeInTheDocument();
    });

    it("manda los días de vigencia de la reserva (0 = no vence)", async () => {
      const fetchMock = montar();
      await screen.findByDisplayValue("Mayorista de almacén");
      expect(screen.getByLabelText(/días de vigencia de la reserva/i)).toHaveValue(3);

      fireEvent.change(screen.getByLabelText(/días de vigencia de la reserva/i), { target: { value: "0" } });
      fireEvent.click(botonGuardar());

      await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
      expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({ diasVigenciaReserva: 0 });
    });

    it("unos días de vigencia por encima de 30 bloquean el guardado", async () => {
      montar();
      await screen.findByDisplayValue("Mayorista de almacén");

      fireEvent.change(screen.getByLabelText(/días de vigencia de la reserva/i), { target: { value: "31" } });

      expect(await screen.findByText("Los días no pueden superar 30")).toBeInTheDocument();
      expect(botonGuardar()).toBeDisabled();
    });

    it("sin tocar nada no manda nada de pedidos y 'Guardar' sigue deshabilitado", async () => {
      montar();
      await screen.findByDisplayValue("Mayorista de almacén");
      expect(botonGuardar()).toBeDisabled();
    });

    it("manda solo lo que cambió: el monto mínimo", async () => {
      const fetchMock = montar();
      await screen.findByDisplayValue("Mayorista de almacén");

      fireEvent.change(campoMonto(), { target: { value: "150000" } });
      fireEvent.click(botonGuardar());

      await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
      expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({ montoMinimoPedido: 150000 });
    });

    it("manda solo lo que cambió: los interruptores y la tolerancia, junto con la descripción", async () => {
      const fetchMock = montar();
      const descripcion = await screen.findByLabelText(/descripción/i);

      fireEvent.change(descripcion, { target: { value: "Nueva" } });
      fireEvent.change(campoDias(), { target: { value: "5" } });
      fireEvent.click(interruptor(/pago anticipado/i));
      fireEvent.click(interruptor(/revisar todos los pedidos/i));
      fireEvent.click(interruptor(/pueden retirar en el local/i));
      fireEvent.click(botonGuardar());

      await waitFor(() => expect(patchs(fetchMock)).toHaveLength(1));
      expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({
        descripcion: "Nueva",
        diasToleranciaDeudaVencida: 5,
        aceptaAnticipado: true,
        revisarTodosLosPedidos: true,
        permiteRetiro: true,
      });
    });

    it("volver a lo guardado deja sin cambios el formulario", async () => {
      montar();
      await screen.findByDisplayValue("Mayorista de almacén");

      fireEvent.click(interruptor(/revisar todos los pedidos/i));
      expect(botonGuardar()).toBeEnabled();
      fireEvent.click(interruptor(/revisar todos los pedidos/i));
      await waitFor(() => expect(botonGuardar()).toBeDisabled());
    });

    it("un monto negativo se marca y bloquea el guardado", async () => {
      const fetchMock = montar();
      await screen.findByDisplayValue("Mayorista de almacén");

      fireEvent.change(campoMonto(), { target: { value: "-5" } });

      expect(await screen.findByText("El monto mínimo no puede ser negativo")).toBeInTheDocument();
      expect(botonGuardar()).toBeDisabled();
      expect(patchs(fetchMock)).toHaveLength(0);
    });

    it("unos días con decimales se marcan y bloquean el guardado", async () => {
      montar();
      await screen.findByDisplayValue("Mayorista de almacén");

      fireEvent.change(campoDias(), { target: { value: "2.5" } });

      expect(await screen.findByText("Ingresá un número entero de días")).toBeInTheDocument();
      expect(botonGuardar()).toBeDisabled();
    });

    it("si la API rechaza el cambio de depósito con pedidos abiertos (D16) muestra su mensaje", async () => {
      const mensaje =
        "Hay 3 pedidos sin entregar en Casa Central: terminalos antes de cambiar el depósito";
      const fetchMock = montar(respuestaBase, () =>
        respuestaJson({ error: { code: "VALIDATION_ERROR", message: mensaje } }, 400),
      );
      await screen.findByDisplayValue("Mayorista de almacén");
      fireEvent.click(screen.getByRole("button", { name: /depósito de pedidos/i }));
      fireEvent.click(within(screen.getByRole("listbox")).getByText("Depósito Sur"));
      fireEvent.click(botonGuardar());

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ color: "danger", description: mensaje }),
        ),
      );
      expect(JSON.parse(patchs(fetchMock)[0][1].body)).toEqual({ depositoPedidosId: 2 });
      // El cambio queda para corregirlo y reintentar
      expect(botonGuardar()).not.toBeDisabled();
    });

    it("después de guardar los campos de pedidos quedan sin cambios pendientes", async () => {
      montar();
      await screen.findByDisplayValue("Mayorista de almacén");
      fireEvent.change(campoMonto(), { target: { value: "90000" } });
      fireEvent.click(botonGuardar());

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ color: "success" })),
      );
      await waitFor(() => expect(botonGuardar()).toBeDisabled());
    });
  });
});
