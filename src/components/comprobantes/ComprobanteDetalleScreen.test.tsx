/**
 * Tests de ComprobanteDetalleScreen con la foto de datos de impresión
 * (SPEC-COMP-001, §5.5): el cliente en pantalla sale de `datosImpresion.receptor`
 * y el ticket recibe `datosImpresion`; sin foto, el pie es el configurado (P4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DatosImpresionRespuesta } from "@/lib/comprobantes/datosImpresion";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/hooks/useConfiguracion", () => ({
  useConfiguracion: vi.fn(),
}));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: vi.fn(),
}));
vi.mock("react-to-print", () => ({
  useReactToPrint: () => vi.fn(),
}));
// Los modales de notas no son parte de lo que se prueba
vi.mock("@/components/comprobantes/NotaDebitoModal", () => ({
  default: () => null,
}));
vi.mock("@/components/comprobantes/NotaCreditoModal", () => ({
  default: () => null,
}));

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useUserStore } from "@/store/useUserStore";
import ComprobanteDetalleScreen from "./ComprobanteDetalleScreen";

const TIPO_PRESUPUESTO = 4;
const TIPO_FACTURA_B = 2;

function foto(
  cambios: Partial<DatosImpresionRespuesta> = {},
): DatosImpresionRespuesta {
  return {
    version: 1,
    tomadaEn: "2026-12-01T12:00:00.000Z",
    origen: "EMISION",
    emisor: {
      razonSocial: "Almacén Don Pepe SA",
      nombreFantasia: null,
      cuit: "30-11111111-1",
      condicionIva: null,
      ingresosBrutos: null,
      inicioActividades: null,
      domicilio: "Calle 1",
      telefono: null,
    },
    sucursal: null,
    receptor: null,
    leyendaFiscal: null,
    pie: null,
    ...cambios,
  };
}

/** Detalle tal como lo devuelve GET /api/comprobantes?id=&detalle=true. */
function detalle(cambios: Record<string, unknown> = {}) {
  return {
    Id: 10,
    Numero: 25,
    TipoComprobante: TIPO_PRESUPUESTO,
    Fecha: "2026-12-01T12:00:00.000Z",
    SubTotal: "100",
    Descuento: "0",
    Total: "100",
    DetalleComprobante: [
      {
        Cantidad: 1,
        Descripcion: "Coca Cola",
        Precio: "100",
        SubTotal: "100",
        Costo: "50",
        Iva: 21,
      },
    ],
    FormaPago: [{ TipoPago: 1, Monto: "100" }],
    cliente: null,
    FacturaElectronica: null,
    ...cambios,
  };
}

function renderPantalla(respuesta: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => respuesta }),
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ComprobanteDetalleScreen id={10} />
    </QueryClientProvider>,
  );
}

/** Texto del ticket (el <pre> que arma TicketImpresion). */
const textoTicket = (container: HTMLElement) =>
  container.querySelector("pre")?.textContent ?? "";

describe("ComprobanteDetalleScreen y datosImpresion", () => {
  beforeEach(() => {
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: {
        nombreFantasia: "Comercio Actual",
        razonSocial: "Comercio Actual SA",
        direccion: "Calle Actual 1",
        cuit: "30-99999999-9",
        telefono: null,
        observacionPieFactura: "¡Gracias por elegirnos!",
        ShowFoto: false,
      },
    } as any);
    vi.mocked(useUserStore).mockReturnValue({
      isAdministrador: false,
      isSuperAdmin: false,
      hasPermission: () => false,
    } as any);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("cliente en pantalla", () => {
    it("presupuesto con cliente (P5): muestra el receptor de la foto con su documento y domicilio, y el ticket coincide", async () => {
      const { container } = renderPantalla(
        detalle({
          TipoComprobante: TIPO_PRESUPUESTO,
          // El detalle no resuelve el cliente, pero la foto sí
          cliente: null,
          datosImpresion: foto({
            origen: "ACTUAL",
            receptor: {
              nombre: "Juan",
              apellido: "Pérez",
              documento: "30123456",
              tipoDocumento: "DNI",
              condicionIva: null,
              domicilio: "Av. Siempreviva 742",
            },
          }),
        }),
      );

      expect(await screen.findByText("Juan Pérez")).toBeInTheDocument();
      expect(screen.getByText("30123456")).toBeInTheDocument();
      expect(screen.getByText("Av. Siempreviva 742")).toBeInTheDocument();
      expect(screen.queryByText("Consumidor Final")).not.toBeInTheDocument();
      expect(textoTicket(container)).toContain("Cliente: Juan Pérez");
    });

    it("la foto manda sobre el cliente actual del detalle", async () => {
      const { container } = renderPantalla(
        detalle({
          TipoComprobante: TIPO_FACTURA_B,
          cliente: {
            Nombre: "Kiosco",
            Apellido: "Nuevo",
            Dni: "30711111110",
            Direccion: "Calle Nueva 5",
          },
          datosImpresion: foto({
            receptor: {
              nombre: "Kiosco",
              apellido: "Monotributista",
              documento: "20123456786",
              tipoDocumento: "CUIT",
              condicionIva: null,
              domicilio: null,
            },
          }),
        }),
      );

      expect(await screen.findByText("Kiosco Monotributista")).toBeInTheDocument();
      expect(screen.getByText("20123456786")).toBeInTheDocument();
      expect(screen.queryByText("Kiosco Nuevo")).not.toBeInTheDocument();
      expect(screen.queryByText("30711111110")).not.toBeInTheDocument();
      // El domicilio actual no se cuela: la foto no tiene domicilio
      expect(screen.queryByText("Calle Nueva 5")).not.toBeInTheDocument();
      expect(textoTicket(container)).toContain("Cliente: Kiosco Monotributista");
    });

    it("receptor null: 'Consumidor Final' sin documento, aunque el detalle traiga un cliente", async () => {
      renderPantalla(
        detalle({
          TipoComprobante: TIPO_FACTURA_B,
          cliente: {
            Nombre: "Otro",
            Apellido: "Cliente",
            Dni: "20123456786",
            Direccion: "Calle X",
          },
          datosImpresion: foto({ receptor: null }),
        }),
      );

      expect(await screen.findByText("Consumidor Final")).toBeInTheDocument();
      expect(screen.queryByText("Otro Cliente")).not.toBeInTheDocument();
      expect(screen.queryByText("20123456786")).not.toBeInTheDocument();
      expect(screen.queryByText("Calle X")).not.toBeInTheDocument();
    });

    it("sin datosImpresion: muestra el cliente del detalle, como antes", async () => {
      renderPantalla(
        detalle({
          TipoComprobante: TIPO_FACTURA_B,
          cliente: {
            Nombre: "María",
            Apellido: "López",
            Dni: "20123456786",
            Direccion: "Calle 3",
          },
        }),
      );

      expect(await screen.findByText("María López")).toBeInTheDocument();
      expect(screen.getByText("20123456786")).toBeInTheDocument();
      expect(screen.getByText("Calle 3")).toBeInTheDocument();
    });

    it("sin datosImpresion y sin cliente: 'Consumidor Final'", async () => {
      renderPantalla(detalle({ cliente: null }));

      expect(await screen.findByText("Consumidor Final")).toBeInTheDocument();
    });

    it("con datosImpresion null (falló al armarlo): usa el cliente del detalle", async () => {
      renderPantalla(
        detalle({
          cliente: { Nombre: "María", Apellido: "López", Dni: null },
          datosImpresion: null,
        }),
      );

      expect(await screen.findByText("María López")).toBeInTheDocument();
    });
  });

  describe("ticket de la reimpresión", () => {
    it("con datosImpresion: el ticket sale con el comercio y el pie de la foto, no con la configuración actual", async () => {
      const { container } = renderPantalla(
        detalle({
          TipoComprobante: TIPO_FACTURA_B,
          datosImpresion: foto({ pie: "Pie de la emisión" }),
        }),
      );

      await screen.findByText("Total Facturado");
      const ticket = textoTicket(container);
      expect(ticket).toContain("ALMACÉN DON PEPE SA");
      expect(ticket).toContain("Pie de la emisión");
      expect(ticket).not.toContain("COMERCIO ACTUAL");
      expect(ticket).not.toContain("Gracias por elegirnos");
    });

    it("sin datosImpresion: el pie del fallback es el configurado (P4), no el fijo", async () => {
      const { container } = renderPantalla(
        detalle({ TipoComprobante: TIPO_FACTURA_B }),
      );

      await screen.findByText("Total Facturado");
      const ticket = textoTicket(container).replace(/\s+/g, " ");
      expect(ticket).toContain("¡Gracias por elegirnos!");
      expect(ticket).not.toContain("Gracias por su compra!");
      // Y el comercio sale de la configuración actual
      expect(ticket).toContain("COMERCIO ACTUAL");
    });

    it("sin datosImpresion y sin pie configurado: el ticket no imprime ningún pie", async () => {
      vi.mocked(useConfiguracion).mockReturnValue({
        configuracion: {
          nombreFantasia: "Comercio Actual",
          direccion: "Calle Actual 1",
          cuit: "30-99999999-9",
          observacionPieFactura: null,
        },
      } as any);
      const { container } = renderPantalla(
        detalle({ TipoComprobante: TIPO_FACTURA_B }),
      );

      await screen.findByText("Total Facturado");
      const ticket = textoTicket(container);
      expect(ticket).not.toContain("Gracias");
      expect(ticket).toContain("PuntoX Software");
    });
  });
});

describe("ComprobanteDetalleScreen: botón Compartir (SPEC-COMP-002, R4, R9, D10)", () => {
  /** Respuesta de /api/comprobantes con detalle, y de /api/comprobantes/enlace. */
  function simularApi(respuestaDetalle: Record<string, unknown>) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).startsWith("/api/comprobantes/enlace")) {
        if (init?.method === "POST") {
          return {
            ok: true,
            json: async () => ({ token: "TokenDe22Caracteres___", ruta: "/c/TokenDe22Caracteres___" }),
          };
        }
        return { ok: true, json: async () => ({ enlace: null }) };
      }
      return { ok: true, json: async () => respuestaDetalle };
    });
    vi.stubGlobal("fetch", fetchMock);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <ComprobanteDetalleScreen id={10} />
      </QueryClientProvider>,
    );
  }

  const facturaConCae = (cambios: Record<string, unknown> = {}) =>
    detalle({
      TipoComprobante: TIPO_FACTURA_B,
      cliente: { Nombre: "María", Apellido: "López", Dni: "20123456786", Telefono: "11 5555-1234" },
      FacturaElectronica: {
        Estado: "AUTORIZADO",
        CAE: "12345678901234",
        PuntoVenta: 3,
        CbteNumero: 456,
      },
      ...cambios,
    });

  beforeEach(() => {
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { nombreFantasia: "Comercio Actual", razonSocial: "Comercio Actual SA", ShowFoto: false },
    } as any);
    vi.mocked(useUserStore).mockReturnValue({
      isAdministrador: false,
      isSuperAdmin: false,
      permissions: ["ventas:set"],
      hasPermission: () => false,
    } as any);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("factura con CAE: aparece 'Compartir' junto a 'Reimprimir'", async () => {
    simularApi(facturaConCae());

    expect(await screen.findByRole("button", { name: "Compartir" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reimprimir/ })).toBeInTheDocument();
  });

  it("factura con la FE rechazada: no aparece 'Compartir'", async () => {
    simularApi(
      facturaConCae({
        FacturaElectronica: { Estado: "RECHAZADO", CAE: null, PuntoVenta: 3, CbteNumero: null },
      }),
    );

    await screen.findByText("Total Facturado");
    expect(screen.queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
  });

  it("factura con la FE pendiente: no aparece 'Compartir'", async () => {
    simularApi(
      facturaConCae({
        FacturaElectronica: { Estado: "PENDIENTE", CAE: null, PuntoVenta: 3, CbteNumero: null },
      }),
    );

    await screen.findByText("Total Facturado");
    expect(screen.queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
  });

  it("presupuesto sin ARCA: aparece 'Compartir'", async () => {
    simularApi(detalle({ TipoComprobante: TIPO_PRESUPUESTO, FacturaElectronica: null }));

    expect(await screen.findByRole("button", { name: "Compartir" })).toBeInTheDocument();
  });

  it("sin 'ventas:set' no aparece 'Compartir'", async () => {
    vi.mocked(useUserStore).mockReturnValue({
      isAdministrador: false,
      isSuperAdmin: false,
      permissions: ["ventas:get"],
      hasPermission: () => false,
    } as any);
    simularApi(facturaConCae());

    await screen.findByText("Total Facturado");
    expect(screen.queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
  });

  it("el mensaje de WhatsApp usa el número de ARCA (punto de venta y número), el teléfono y el nombre del cliente", async () => {
    simularApi(
      facturaConCae({
        // El cliente en pantalla sale del receptor de la foto
        datosImpresion: foto({
          receptor: {
            nombre: "María",
            apellido: "López",
            documento: "20123456786",
            tipoDocumento: "CUIT",
            condicionIva: null,
            domicilio: null,
          },
        }),
      }),
    );
    const ventana = { location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(ventana as any);

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Compartir" }));
    await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

    await waitFor(() => expect(ventana.location.href).not.toBe(""));
    const url = ventana.location.href;
    expect(url.startsWith("https://wa.me/5491155551234?text=")).toBe(true);
    const mensaje = decodeURIComponent(url.split("?text=")[1]);
    // El Numero interno es 25: el de ARCA (3-456) es el que va en la etiqueta
    expect(mensaje).toContain("Factura B 0003-00000456");
    expect(mensaje).not.toContain("00000025");
    expect(mensaje).toContain("Hola María López");
    expect(mensaje).toContain("de Almacén Don Pepe SA");
    expect(mensaje).toContain(`${window.location.origin}/c/TokenDe22Caracteres___`);
  });

  it("presupuesto: la etiqueta usa el número interno, sin punto de venta", async () => {
    simularApi(detalle({ TipoComprobante: TIPO_PRESUPUESTO, FacturaElectronica: null }));
    const ventana = { location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(ventana as any);

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Compartir" }));
    await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

    await waitFor(() => expect(ventana.location.href).not.toBe(""));
    const mensaje = decodeURIComponent(ventana.location.href.split("?text=")[1]);
    expect(mensaje).toContain("Presupuesto 00000025");
    // Sin teléfono del cliente: el comercio elige el contacto
    expect(ventana.location.href.startsWith("https://wa.me/?text=")).toBe(true);
  });
});


describe("ComprobanteDetalleScreen: Enviar a entregas (SPEC-PROV-008, D13)", () => {
  let respuestaPost: () => Promise<unknown>;

  function simularApi(respuestaDetalle: Record<string, unknown>) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).startsWith("/api/portal-proveedor/pedidos/desde-factura")) return respuestaPost();
      if (String(url).startsWith("/api/comprobantes/enlace")) return { ok: true, json: async () => ({ enlace: null }) };
      return { ok: true, json: async () => respuestaDetalle };
    });
    vi.stubGlobal("fetch", fetchMock);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <ComprobanteDetalleScreen id={10} />
      </QueryClientProvider>,
    );
    return fetchMock;
  }

  const factura = (cambios: Record<string, unknown> = {}) =>
    detalle({
      TipoComprobante: TIPO_FACTURA_B,
      cliente: { Nombre: "María", Apellido: "López", Dni: "20123456786", Telefono: null },
      Comprobante_Factura: { Estado: 2 },
      ...cambios,
    });

  const sesion = (extra: Record<string, unknown> = {}) =>
    vi.mocked(useUserStore).mockReturnValue({
      isAdministrador: false,
      isSuperAdmin: false,
      permissions: ["ventas:set", "entregas:set"],
      tenant: { Tipo: "PROVEEDOR" },
      hasPermission: () => false,
      ...extra,
    } as any);

  beforeEach(() => {
    vi.clearAllMocks();
    respuestaPost = async () => ({
      ok: true,
      status: 201,
      json: async () => ({ pedido: { id: 55, numero: 123, numeroTexto: "PED-000123" } }),
    });
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { nombreFantasia: "Comercio Actual", razonSocial: "Comercio Actual SA", ShowFoto: false },
    } as any);
    sesion();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ["factura", () => factura()],
    ["presupuesto", () => detalle({ TipoComprobante: TIPO_PRESUPUESTO, cliente: { Nombre: "María", Apellido: "López", Dni: "20123456786" } })],
    ["remito", () => detalle({ TipoComprobante: 5, cliente: { Nombre: "María", Apellido: "López", Dni: "20123456786" } })],
  ])("un proveedor con entregas:set ve el botón en un %s", async (_nombre, armar) => {
    simularApi(armar());
    expect(await screen.findByTestId("enviar-a-entregas")).toHaveTextContent("Enviar a entregas");
  });

  it("una tienda no lo ve", async () => {
    sesion({ tenant: { Tipo: "TIENDA" } });
    simularApi(factura());
    await screen.findByText("Total Facturado");
    expect(screen.queryByTestId("enviar-a-entregas")).not.toBeInTheDocument();
  });

  it("sin entregas:set no lo ve", async () => {
    sesion({ permissions: ["ventas:set"] });
    simularApi(factura());
    await screen.findByText("Total Facturado");
    expect(screen.queryByTestId("enviar-a-entregas")).not.toBeInTheDocument();
  });

  it("el administrador lo ve sin tener el permiso listado", async () => {
    sesion({ isAdministrador: true, permissions: [] });
    simularApi(factura());
    expect(await screen.findByTestId("enviar-a-entregas")).toBeInTheDocument();
  });

  it("no lo ofrece al Consumidor Final, a una factura sin cobrar ni a una anulada", async () => {
    simularApi(factura({ cliente: null }));
    await screen.findByText("Total Facturado");
    expect(screen.queryByTestId("enviar-a-entregas")).not.toBeInTheDocument();
  });

  it("no lo ofrece en una factura pendiente de cobro", async () => {
    simularApi(factura({ Comprobante_Factura: { Estado: 1 } }));
    await screen.findByText("Total Facturado");
    expect(screen.queryByTestId("enviar-a-entregas")).not.toBeInTheDocument();
  });

  it("no lo ofrece en una factura anulada", async () => {
    simularApi(factura({ Comprobante_Factura: { Estado: 3 } }));
    await screen.findByText("Total Facturado");
    expect(screen.queryByTestId("enviar-a-entregas")).not.toBeInTheDocument();
  });

  it("no lo ofrece en una nota de crédito", async () => {
    simularApi(detalle({ TipoComprobante: 6, cliente: { Nombre: "María", Apellido: "López", Dni: "20123456786" } }));
    await screen.findByRole("button", { name: /Reimprimir/ });
    expect(screen.queryByTestId("enviar-a-entregas")).not.toBeInTheDocument();
  });

  it("manda el comprobante, avisa y deja un link al pedido creado", async () => {
    const user = userEvent.setup();
    const fetchMock = simularApi(factura());

    await user.click(await screen.findByTestId("enviar-a-entregas"));

    const post = await waitFor(() => {
      const llamada = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
      expect(llamada).toBeDefined();
      return llamada!;
    });
    expect(post[0]).toBe("/api/portal-proveedor/pedidos/desde-factura");
    expect(JSON.parse(post[1]!.body as string)).toEqual({ comprobanteId: 10 });

    const link = await screen.findByTestId("ver-pedido-entregas");
    expect(link).toHaveTextContent("Ver PED-000123");
    expect(link).toHaveAttribute("href", "/portal-proveedor/pedidos/55");
    expect(screen.queryByTestId("enviar-a-entregas")).not.toBeInTheDocument();
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Enviado a entregas", color: "success" }),
    );
  });

  it("si ya tiene un pedido (409) avisa con el número y deja el botón", async () => {
    respuestaPost = async () => ({
      ok: false,
      status: 409,
      json: async () => ({
        error: { code: "CONFLICT", message: "Este comprobante ya tiene el pedido PED-000099", details: { numeroPedido: 99 } },
      }),
    });
    const user = userEvent.setup();
    simularApi(factura());

    await user.click(await screen.findByTestId("enviar-a-entregas"));

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Ya está en entregas",
          description: "Este comprobante ya tiene el pedido PED-000099",
          color: "warning",
        }),
      ),
    );
    expect(screen.getByTestId("enviar-a-entregas")).toBeInTheDocument();
  });

  it("cualquier otro error se muestra tal cual", async () => {
    respuestaPost = async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { code: "VALIDATION_ERROR", message: "El comprobante no es de venta" } }),
    });
    const user = userEvent.setup();
    simularApi(factura());

    await user.click(await screen.findByTestId("enviar-a-entregas"));

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "No se pudo enviar a entregas", description: "El comprobante no es de venta", color: "danger" }),
      ),
    );
  });
});

describe("detalle del pago (SPEC-PAGO-001, T9)", () => {
  it("muestra la plataforma con el nombre guardado, y los anteriores sin especificar", async () => {
    vi.mocked(useConfiguracion).mockReturnValue({ configuracion: {} } as any);
    vi.mocked(useUserStore).mockReturnValue({
      isAdministrador: false,
      isSuperAdmin: false,
      hasPermission: () => false,
    } as any);
    renderPantalla(
      detalle({
        FormaPago: [
          {
            Id: 1,
            TipoPago: 2,
            Monto: "60",
            TipoTarjeta: "CREDITO",
            PlataformaPagoId: 4,
            PlataformaNombre: "Nombre original",
            FormaPago_Tarjeta: { TarjetaId: null, CuponPago: null, CantidadCuotas: 3, Tarjeta: null },
          },
          { Id: 2, TipoPago: 2, Monto: "40" },
        ],
      }),
    );
    expect(await screen.findByText("Tarjeta de crédito · 3 cuotas · Nombre original")).toBeInTheDocument();
    expect(screen.getByText("Tarjeta (sin especificar)")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
