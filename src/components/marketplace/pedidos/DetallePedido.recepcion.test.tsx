/**
 * Detalle de un pedido de la tienda: la recepción antes y después de confirmar, la diferencia,
 * "Registrar pago" y "Registrar nota de crédito" (SPEC-PROV-009, D1, D15, D16, TIENDA-6).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import DetallePedido from "./DetallePedido";
import { useCarritoB2BStore } from "@/store/useCarritoB2BStore";
import { llamadas, renderConQuery, respuestaError, respuestaJson, simularApi } from "../test-utils";
import { pedidoDetalle } from "../fixtures-pedidos";
import { pantallaRecepcion, recepcionConfirmada } from "../fixtures-recepcion";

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

const entregado = (extra = {}) =>
  pedidoDetalle(5, { estado: "ENTREGADO", estadoTexto: "Entregado", ...extra });

const rutaDetalle = (cuerpo: unknown) => (url: string, init?: RequestInit) =>
  url.startsWith("/api/marketplace/pedidos?Id=") && !init?.method ? respuestaJson(cuerpo) : undefined;

/** `GET /api/marketplace/pedidos/5/recepcion` con lo que devuelva `cuerpo()` en cada llamada. */
const rutaRecepcion = (cuerpo: () => unknown, status = 200) => (url: string, init?: RequestInit) =>
  url === "/api/marketplace/pedidos/5/recepcion" && !init?.method
    ? respuestaJson(cuerpo(), status)
    : undefined;

const PAGO = {
  monto: 100000,
  tipoPago: 1,
  medio: "Efectivo",
  cobroProveedorId: 44,
  fechaCobro: "2026-12-06T12:00:00.000Z",
};
const NC = {
  id: 77,
  origen: "PARADA" as const,
  esDevolucion: false,
  tipoTexto: "Nota de crédito A",
  numeroTexto: "0003-00000890",
  fecha: "2026-12-05T12:00:00.000Z",
  total: 24000,
};

describe("DetallePedido: recepción en la tienda (SPEC-PROV-009)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sesion.permissions = ["marketplace:set"];
    sesion.roles = [];
    useCarritoB2BStore.setState({ porCuenta: {}, avisosRepetir: null });
  });

  describe("antes de confirmar", () => {
    it("un pedido entregado sin confirmar ofrece 'Contar / Confirmar recepción' y lleva a la pantalla de recepción", async () => {
      simularApi(rutaDetalle(entregado()), rutaRecepcion(() => ({ pantalla: pantallaRecepcion(), pendientes: null })));
      renderConQuery(<DetallePedido id={5} />);

      const bloque = await screen.findByTestId("recepcion-pendiente");
      expect(within(bloque).getByText("Todavía no confirmaste la recepción")).toBeInTheDocument();
      const boton = within(bloque).getByRole("button", { name: /contar \/ confirmar recepción/i });
      expect(boton).toHaveAttribute("href", "/compras/marketplace/pedidos/5/recepcion");
      expect(screen.queryByTestId("conteo-guardado")).toBeNull();
      expect(screen.queryByTestId("recepcion-confirmada")).toBeNull();
    });

    it("en reparto también se puede contar y confirmar (D1)", async () => {
      simularApi(
        rutaDetalle(entregado({ estado: "EN_REPARTO", estadoTexto: "En reparto" })),
        rutaRecepcion(() => ({ pantalla: pantallaRecepcion({ estado: "EN_REPARTO", enReparto: true }), pendientes: null })),
      );
      renderConQuery(<DetallePedido id={5} />);

      const bloque = await screen.findByTestId("recepcion-pendiente");
      expect(within(bloque).getByText("Tu pedido está en camino")).toBeInTheDocument();
      expect(within(bloque).getByRole("button", { name: /contar \/ confirmar recepción/i })).toBeInTheDocument();
    });

    it("con el conteo guardado dice cuándo se guardó", async () => {
      simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => ({
          pantalla: pantallaRecepcion({}, { conteo: { guardado: true, fecha: "2026-12-05T15:30:00.000Z" } }),
          pendientes: null,
        })),
      );
      renderConQuery(<DetallePedido id={5} />);

      expect(await screen.findByTestId("conteo-guardado")).toHaveTextContent(
        "Conteo guardado el 05/12/2026, 12:30",
      );
    });

    it("sin permiso para escribir no ofrece contar ni confirmar", async () => {
      sesion.permissions = [];
      simularApi(rutaDetalle(entregado()), rutaRecepcion(() => ({ pantalla: pantallaRecepcion(), pendientes: null })));
      renderConQuery(<DetallePedido id={5} />);

      await screen.findByTestId("recepcion-pendiente");
      expect(screen.queryByRole("button", { name: /contar \/ confirmar recepción/i })).toBeNull();
    });

    it("un pedido que todavía no sale en reparto no pide la recepción", async () => {
      const fetchMock = simularApi(rutaDetalle(pedidoDetalle(5)), rutaRecepcion(() => ({ pantalla: pantallaRecepcion(), pendientes: null })));
      renderConQuery(<DetallePedido id={5} />);

      await screen.findByRole("heading", { name: "PED-000005" });
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/recepcion"))).toBe(false);
      expect(screen.queryByTestId("recepcion-pendiente")).toBeNull();
    });

    it("si la recepción no se puede cargar, el resto del detalle sigue igual", async () => {
      simularApi(rutaDetalle(entregado()), rutaRecepcion(() => ({ error: { message: "Error" } }), 500));
      renderConQuery(<DetallePedido id={5} />);

      expect(await screen.findByRole("heading", { name: "PED-000005" })).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByTestId("recepcion-pendiente")).toBeNull());
      expect(screen.queryByTestId("recepcion-confirmada")).toBeNull();
    });
  });

  describe("después de confirmar", () => {
    it("dice cuándo se recibió y linkea a la cuenta corriente del proveedor", async () => {
      simularApi(rutaDetalle(entregado()), rutaRecepcion(() => recepcionConfirmada()));
      renderConQuery(<DetallePedido id={5} />);

      const bloque = await screen.findByTestId("recepcion-confirmada");
      expect(within(bloque).getByTestId("recibido-el")).toHaveTextContent("Recibido el 05/12/2026");
      const link = within(bloque).getByTestId("link-cuenta-corriente");
      expect(link).toHaveTextContent("Ver la cuenta corriente de Distribuidora Norte S.R.L.");
      const url = new URL(link.getAttribute("href")!, "http://localhost");
      expect(url.pathname).toBe("/proveedores/cuentas-corrientes");
      expect(url.searchParams.get("proveedorId")).toBe("31");
      expect(url.searchParams.get("nombre")).toBe("Distribuidora Norte S.R.L.");
      // Ya no se ofrece contar
      expect(screen.queryByRole("button", { name: /contar \/ confirmar recepción/i })).toBeNull();
      expect(screen.queryByTestId("recepcion-pendiente")).toBeNull();
      expect(screen.queryByTestId("estado-diferencia")).toBeNull();
    });

    it("marcado como recibido sin cargar la compra: lo dice y no hay link a la cuenta corriente", async () => {
      simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({ comprobanteCompraId: null })),
      );
      renderConQuery(<DetallePedido id={5} />);

      expect(await screen.findByTestId("sin-compra")).toHaveTextContent(/sin cargar la compra/i);
      expect(screen.queryByTestId("link-cuenta-corriente")).toBeNull();
    });

    it("muestra el saldo según el proveedor (TIENDA-6)", async () => {
      simularApi(rutaDetalle(entregado()), rutaRecepcion(() => recepcionConfirmada()));
      renderConQuery(<DetallePedido id={5} />);

      expect(await screen.findByTestId("saldo-segun-proveedor")).toHaveTextContent(
        "Según Distribuidora Norte: $120.000",
      );
    });

    it("diferencia informada", async () => {
      simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({ estadoDiferencia: "INFORMADA" })),
      );
      renderConQuery(<DetallePedido id={5} />);

      expect(await screen.findByTestId("estado-diferencia")).toHaveTextContent("Diferencia: Informada");
    });

    it("diferencia aceptada con el número de la NC", async () => {
      simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() =>
          recepcionConfirmada(
            { estadoDiferencia: "ACEPTADA" },
            {},
            {
              notasCredito: [
                { id: 70, origen: "PARADA", numeroTexto: "0003-00000111", tipoTexto: "Nota de crédito A" },
                { id: 71, origen: "DIFERENCIA", numeroTexto: "0003-00000890", tipoTexto: "Nota de crédito A" },
              ],
            },
          ),
        ),
      );
      renderConQuery(<DetallePedido id={5} />);

      expect(await screen.findByTestId("estado-diferencia")).toHaveTextContent(
        "Diferencia: Aceptada con NC 0003-00000890",
      );
    });

    it("diferencia aceptada sin el número todavía (la NC está por emitir)", async () => {
      simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({ estadoDiferencia: "ACEPTADA" })),
      );
      renderConQuery(<DetallePedido id={5} />);

      expect((await screen.findByTestId("estado-diferencia")).textContent).toBe("Diferencia: Aceptada con NC");
    });

    it("diferencia rechazada con el comentario del proveedor", async () => {
      simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() =>
          recepcionConfirmada({
            estadoDiferencia: "RECHAZADA",
            comentarioRechazo: "La caja salió sana, consta en la hoja firmada",
          }),
        ),
      );
      renderConQuery(<DetallePedido id={5} />);

      expect(await screen.findByTestId("estado-diferencia")).toHaveTextContent(
        "Diferencia: Rechazada: La caja salió sana, consta en la hoja firmada",
      );
    });

    it("un pedido anulado después de recibir sigue mostrando la recepción", async () => {
      simularApi(
        rutaDetalle(entregado({ estado: "ANULADO", estadoTexto: "Anulado" })),
        rutaRecepcion(() => recepcionConfirmada({ estado: "ANULADO" })),
      );
      renderConQuery(<DetallePedido id={5} />);

      expect(await screen.findByTestId("recibido-el")).toBeInTheDocument();
    });
  });

  describe("Registrar pago (D16, D21)", () => {
    it("ofrece el pago con su monto y medio, y lo registra con lo sugerido", async () => {
      let pendiente = true;
      const fetchMock = simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({}, { pago: pendiente ? PAGO : null })),
        (url, init) => {
          if (url === "/api/marketplace/pedidos/5/pago" && init?.method === "POST") {
            pendiente = false;
            return respuestaJson({ ok: true }, 201);
          }
          return undefined;
        },
      );
      renderConQuery(<DetallePedido id={5} />);

      const aviso = await screen.findByTestId("pago-pendiente");
      expect(aviso).toHaveTextContent("Distribuidora Norte registró un cobro de $100.000 (Efectivo)");
      fireEvent.click(within(aviso).getByRole("button", { name: "Registrar pago" }));

      const modal = await screen.findByRole("dialog");
      expect(within(modal).getByLabelText("Monto")).toHaveValue("100000");
      expect(llamadas(fetchMock, "POST")).toHaveLength(0);
      fireEvent.click(within(modal).getByRole("button", { name: "Registrar pago" }));

      await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(1));
      expect(JSON.parse(String(llamadas(fetchMock, "POST")[0][1]?.body))).toEqual({
        monto: 100000,
        formasPago: [{ tipoPago: 1, monto: 100000 }],
      });
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pago registrado" }));
      // Se vuelve a pedir la recepción: el pago ya no aparece
      await waitFor(() => expect(screen.queryByTestId("pago-pendiente")).toBeNull());
    });

    it("el monto se puede corregir antes de registrar", async () => {
      const fetchMock = simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({}, { pago: PAGO })),
        (url, init) =>
          url === "/api/marketplace/pedidos/5/pago" && init?.method === "POST"
            ? respuestaJson({ ok: true }, 201)
            : undefined,
      );
      renderConQuery(<DetallePedido id={5} />);

      fireEvent.click(await screen.findByRole("button", { name: "Registrar pago" }));
      const modal = await screen.findByRole("dialog");
      fireEvent.change(within(modal).getByLabelText("Monto"), { target: { value: "60000,50" } });
      fireEvent.click(within(modal).getByRole("button", { name: "Registrar pago" }));

      await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(1));
      expect(JSON.parse(String(llamadas(fetchMock, "POST")[0][1]?.body))).toEqual({
        monto: 60000.5,
        formasPago: [{ tipoPago: 1, monto: 60000.5 }],
      });
    });

    it("un monto en cero no se puede registrar", async () => {
      const fetchMock = simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({}, { pago: PAGO })),
      );
      renderConQuery(<DetallePedido id={5} />);

      fireEvent.click(await screen.findByRole("button", { name: "Registrar pago" }));
      const modal = await screen.findByRole("dialog");
      fireEvent.change(within(modal).getByLabelText("Monto"), { target: { value: "0" } });
      expect(within(modal).getByRole("button", { name: "Registrar pago" })).toBeDisabled();
      expect(llamadas(fetchMock, "POST")).toHaveLength(0);
    });

    it("si el servidor responde 409 (ya registrado) muestra el error en un aviso y deja el modal abierto", async () => {
      const fetchMock = simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({}, { pago: PAGO })),
        (url, init) =>
          url === "/api/marketplace/pedidos/5/pago" && init?.method === "POST"
            ? respuestaError(409, "Ese pago ya está registrado")
            : undefined,
      );
      renderConQuery(<DetallePedido id={5} />);

      fireEvent.click(await screen.findByRole("button", { name: "Registrar pago" }));
      const modal = await screen.findByRole("dialog");
      fireEvent.click(within(modal).getByRole("button", { name: "Registrar pago" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "No se pudo registrar el pago",
            description: "Ese pago ya está registrado",
            color: "danger",
          }),
        ),
      );
      expect(llamadas(fetchMock, "POST")).toHaveLength(1);
    });

    it("sin permiso para escribir no ofrece registrar nada", async () => {
      sesion.permissions = [];
      simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({}, { pago: PAGO, notasCredito: [NC] })),
      );
      renderConQuery(<DetallePedido id={5} />);

      await screen.findByTestId("pago-pendiente");
      expect(screen.queryByRole("button", { name: "Registrar pago" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Registrar nota de crédito" })).toBeNull();
    });

    it("sin nada pendiente no hay botones de registro", async () => {
      simularApi(rutaDetalle(entregado()), rutaRecepcion(() => recepcionConfirmada()));
      renderConQuery(<DetallePedido id={5} />);

      await screen.findByTestId("recepcion-confirmada");
      expect(screen.queryByTestId("pendientes-de-registro")).toBeNull();
    });
  });

  describe("Registrar nota de crédito (D16, D24)", () => {
    it("ofrece cada NC pendiente con su número y monto, pide confirmación y la registra", async () => {
      let pendientes = [NC, { ...NC, id: 78, numeroTexto: "0003-00000891", total: 5000 }];
      const fetchMock = simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({}, { notasCredito: pendientes })),
        (url, init) => {
          if (url === "/api/marketplace/pedidos/5/nota-credito" && init?.method === "POST") {
            pendientes = pendientes.filter((n) => n.id !== 77);
            return respuestaJson({ ok: true }, 201);
          }
          return undefined;
        },
      );
      renderConQuery(<DetallePedido id={5} />);

      const primera = await screen.findByTestId("nc-pendiente-77");
      expect(primera).toHaveTextContent("0003-00000890");
      expect(primera).toHaveTextContent("$24.000");
      expect(screen.getByTestId("nc-pendiente-78")).toHaveTextContent("$5.000");
      expect(screen.getAllByRole("button", { name: "Registrar nota de crédito" })).toHaveLength(2);

      fireEvent.click(within(primera).getByRole("button", { name: "Registrar nota de crédito" }));
      const modal = await screen.findByRole("dialog");
      expect(within(modal).getByText(/0003-00000890/)).toBeInTheDocument();
      expect(within(modal).getByText(/No mueve stock ni plata/)).toBeInTheDocument();
      // Todavía no se mandó nada
      expect(llamadas(fetchMock, "POST")).toHaveLength(0);

      fireEvent.click(within(modal).getByRole("button", { name: "Registrar nota de crédito" }));
      await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(1));
      expect(JSON.parse(String(llamadas(fetchMock, "POST")[0][1]?.body))).toEqual({ ncId: 77 });
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Nota de crédito registrada" }),
      );
      await waitFor(() => expect(screen.queryByTestId("nc-pendiente-77")).toBeNull());
      expect(screen.getByTestId("nc-pendiente-78")).toBeInTheDocument();
    });

    it("'Volver' en la confirmación no registra nada", async () => {
      const fetchMock = simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({}, { notasCredito: [NC] })),
      );
      renderConQuery(<DetallePedido id={5} />);

      fireEvent.click(await screen.findByRole("button", { name: "Registrar nota de crédito" }));
      const modal = await screen.findByRole("dialog");
      fireEvent.click(within(modal).getByRole("button", { name: "Volver" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(llamadas(fetchMock, "POST")).toHaveLength(0);
    });

    it("si el servidor responde 400 muestra el mensaje en un aviso", async () => {
      simularApi(
        rutaDetalle(entregado()),
        rutaRecepcion(() => recepcionConfirmada({}, { notasCredito: [NC] })),
        (url, init) =>
          url === "/api/marketplace/pedidos/5/nota-credito" && init?.method === "POST"
            ? respuestaError(400, "Asociá los artículos de la nota de crédito antes de registrarla")
            : undefined,
      );
      renderConQuery(<DetallePedido id={5} />);

      fireEvent.click(await screen.findByRole("button", { name: "Registrar nota de crédito" }));
      const modal = await screen.findByRole("dialog");
      fireEvent.click(within(modal).getByRole("button", { name: "Registrar nota de crédito" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "No se pudo registrar la nota de crédito",
            description: "Asociá los artículos de la nota de crédito antes de registrarla",
            color: "danger",
          }),
        ),
      );
    });
  });
});
