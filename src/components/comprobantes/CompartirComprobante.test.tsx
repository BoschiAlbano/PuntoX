/**
 * Tests del botón "Compartir" (SPEC-COMP-002: R4, R9, D4, D10 y §5.5).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/store/useUserStore", () => ({ useUserStore: vi.fn() }));

import { useUserStore } from "@/store/useUserStore";
import CompartirComprobante, {
  type CompartirComprobanteProps,
} from "./CompartirComprobante";

const TIPO_FACTURA_B = 2;
const TIPO_PRESUPUESTO = 4;
const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const RUTA = `/c/${TOKEN}`;

function usuario(cambios: Record<string, unknown> = {}) {
  vi.mocked(useUserStore).mockReturnValue({
    isAdministrador: false,
    isSuperAdmin: false,
    permissions: ["ventas:set"],
    ...cambios,
  } as any);
}

type Respuesta = { ok: boolean; json: () => Promise<unknown> };
const ok = (body: unknown): Respuesta => ({ ok: true, json: async () => body });
const falla = (body: unknown): Respuesta => ({ ok: false, json: async () => body });

/**
 * fetch simulado: GET devuelve `enlace` (o null), POST devuelve el mismo token
 * siempre (D5) y DELETE responde bien. Cada método se puede pisar.
 */
function simularApi({
  enlace = null as { token: string; ruta: string } | null,
  post = ok({ token: TOKEN, ruta: RUTA, creado: false }) as Respuesta,
  del = ok({ ok: true }) as Respuesta,
} = {}) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const metodo = init?.method ?? "GET";
    if (metodo === "POST") return post;
    if (metodo === "DELETE") return del;
    return ok({ enlace });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const llamadas = (fetchMock: ReturnType<typeof simularApi>, metodo: string) =>
  fetchMock.mock.calls.filter(([, init]) => (init?.method ?? "GET") === metodo);

const propsBase: CompartirComprobanteProps = {
  comprobanteId: 10,
  tipoComprobante: TIPO_FACTURA_B,
  facturaElectronica: { Estado: "AUTORIZADO", CAE: "12345678901234" },
  nombreCliente: "María López",
  telefonoCliente: "11 5555-1234",
  etiqueta: "Factura B 0001-00000123",
  comercio: "Almacén Don Pepe",
};

function renderBoton(props: Partial<CompartirComprobanteProps> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <CompartirComprobante {...propsBase} {...props} />
    </QueryClientProvider>,
  );
}

async function abrirMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Compartir" }));
  return user;
}

/** Ventana que devuelve `window.open("about:blank")`. */
function simularVentana() {
  const ventana = { location: { href: "" }, close: vi.fn() };
  const abrir = vi.spyOn(window, "open").mockReturnValue(ventana as any);
  return { ventana, abrir };
}

describe("CompartirComprobante", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("visibilidad (R4 y D10)", () => {
    it("factura con CAE: aparece", () => {
      simularApi();
      renderBoton();
      expect(screen.getByRole("button", { name: "Compartir" })).toBeInTheDocument();
    });

    it.each([
      ["pendiente", { Estado: "PENDIENTE", CAE: null }],
      ["rechazada", { Estado: "RECHAZADO", CAE: null }],
    ])("factura con registro de ARCA %s: no aparece", (_n, fe) => {
      simularApi();
      renderBoton({ facturaElectronica: fe });
      expect(screen.queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
    });

    it("presupuesto: aparece", () => {
      simularApi();
      renderBoton({ tipoComprobante: TIPO_PRESUPUESTO, facturaElectronica: null });
      expect(screen.getByRole("button", { name: "Compartir" })).toBeInTheDocument();
    });

    it("factura en No sin link: no aparece", async () => {
      const api = simularApi();
      renderBoton({ facturaElectronica: null, estadoVisible: "No" });
      await waitFor(() => expect(llamadas(api, "GET")).toHaveLength(1));
      expect(screen.queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
    });

    it("factura en No con un link anterior: aparece, para poder anularlo", async () => {
      simularApi({ enlace: { token: TOKEN, ruta: RUTA } });
      renderBoton({ facturaElectronica: null, estadoVisible: "No" });
      expect(await screen.findByRole("button", { name: "Compartir" })).toBeInTheDocument();
    });

    it("factura en No aplica: aparece", () => {
      simularApi();
      renderBoton({ facturaElectronica: null, estadoVisible: "No aplica" });
      expect(screen.getByRole("button", { name: "Compartir" })).toBeInTheDocument();
    });

    it("factura sin registro de ARCA (comercio sin ARCA): aparece", () => {
      simularApi();
      renderBoton({ facturaElectronica: null });
      expect(screen.getByRole("button", { name: "Compartir" })).toBeInTheDocument();
    });

    it("sin 'ventas:set' no aparece y ni siquiera consulta el link", () => {
      const fetchMock = simularApi();
      usuario({ permissions: ["ventas:get", "ventas:page"] });
      renderBoton();
      expect(screen.queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("sin permisos cargados no aparece", () => {
      simularApi();
      usuario({ permissions: undefined });
      renderBoton();
      expect(screen.queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
    });

    it("con 'ventas:set' aparece", () => {
      simularApi();
      usuario({ permissions: ["ventas:set"] });
      renderBoton();
      expect(screen.getByRole("button", { name: "Compartir" })).toBeInTheDocument();
    });

    it("el administrador lo ve sin tener 'ventas:set' en la lista", () => {
      simularApi();
      usuario({ isAdministrador: true, permissions: [] });
      renderBoton();
      expect(screen.getByRole("button", { name: "Compartir" })).toBeInTheDocument();
    });

    it("el superadmin lo ve sin tener 'ventas:set' en la lista", () => {
      simularApi();
      usuario({ isSuperAdmin: true, permissions: [] });
      renderBoton();
      expect(screen.getByRole("button", { name: "Compartir" })).toBeInTheDocument();
    });
  });

  describe("menú", () => {
    it("sin link vigente: ofrece WhatsApp y Copiar link, no Anular link", async () => {
      const fetchMock = simularApi({ enlace: null });
      renderBoton();
      await waitFor(() => expect(llamadas(fetchMock, "GET")).toHaveLength(1));

      await abrirMenu();

      expect(await screen.findByRole("menuitem", { name: "WhatsApp" })).toBeInTheDocument();
      expect(screen.getByRole("menuitem", { name: "Copiar link" })).toBeInTheDocument();
      expect(screen.queryByRole("menuitem", { name: "Anular link" })).not.toBeInTheDocument();
    });

    it("consulta el link vigente con ?comprobanteId=", async () => {
      const fetchMock = simularApi();
      renderBoton({ comprobanteId: 77 });
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(fetchMock.mock.calls[0][0]).toBe("/api/comprobantes/enlace?comprobanteId=77");
    });

    it("con link vigente: aparece Anular link", async () => {
      const fetchMock = simularApi({ enlace: { token: TOKEN, ruta: RUTA } });
      renderBoton();
      await waitFor(() => expect(llamadas(fetchMock, "GET")).toHaveLength(1));
      // Espera a que la consulta termine antes de abrir el menú
      await new Promise((r) => setTimeout(r, 0));

      await abrirMenu();

      expect(await screen.findByRole("menuitem", { name: "Anular link" })).toBeInTheDocument();
    });

    it("si el GET del link falla, no aparece Anular link", async () => {
      const fetchMock = vi.fn(async () => falla({ error: "x" }));
      vi.stubGlobal("fetch", fetchMock);
      renderBoton();
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());

      await abrirMenu();

      expect(await screen.findByRole("menuitem", { name: "WhatsApp" })).toBeInTheDocument();
      expect(screen.queryByRole("menuitem", { name: "Anular link" })).not.toBeInTheDocument();
    });
  });

  describe("WhatsApp (R9)", () => {
    it("con teléfono: la ventana termina en wa.me/549... con el link y el mensaje", async () => {
      const fetchMock = simularApi();
      const { ventana, abrir } = simularVentana();
      renderBoton();

      const user = await abrirMenu();
      await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

      await waitFor(() => expect(ventana.location.href).not.toBe(""));
      // La pestaña se abre primero en blanco (antes del await, por los bloqueadores)
      expect(abrir).toHaveBeenCalledWith("about:blank", "_blank");
      expect(abrir).toHaveBeenCalledTimes(1);

      const url = ventana.location.href;
      expect(url.startsWith("https://wa.me/5491155551234?text=")).toBe(true);
      const link = `${window.location.origin}${RUTA}`;
      expect(decodeURIComponent(url.split("?text=")[1])).toBe(
        `Hola María López, te compartimos tu Factura B 0001-00000123 de Almacén Don Pepe: ${link}`,
      );
      expect(ventana.close).not.toHaveBeenCalled();

      // POST con el id del comprobante (el comercio sale de la sesión, no del body)
      const [post] = llamadas(fetchMock, "POST");
      expect(post[0]).toBe("/api/comprobantes/enlace");
      expect(JSON.parse(post[1]!.body as string)).toEqual({ comprobanteId: 10 });
    });

    it("sin teléfono: wa.me/?text= (el comercio elige el contacto)", async () => {
      simularApi();
      const { ventana } = simularVentana();
      renderBoton({ telefonoCliente: null });

      const user = await abrirMenu();
      await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

      await waitFor(() => expect(ventana.location.href).not.toBe(""));
      expect(ventana.location.href.startsWith("https://wa.me/?text=")).toBe(true);
      expect(decodeURIComponent(ventana.location.href)).toContain(
        `${window.location.origin}${RUTA}`,
      );
    });

    it("Consumidor Final: el mensaje saluda sin nombre", async () => {
      simularApi();
      const { ventana } = simularVentana();
      renderBoton({ nombreCliente: "Consumidor Final" });

      const user = await abrirMenu();
      await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

      await waitFor(() => expect(ventana.location.href).not.toBe(""));
      expect(decodeURIComponent(ventana.location.href.split("?text=")[1])).toMatch(
        /^Hola, te compartimos tu/,
      );
    });

    it("si el POST falla: cierra la ventana en blanco y muestra el error", async () => {
      simularApi({
        post: falla({ error: { message: "No tenés permiso para compartir" } }),
      });
      const { ventana } = simularVentana();
      renderBoton();

      const user = await abrirMenu();
      await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

      await waitFor(() => expect(ventana.close).toHaveBeenCalledTimes(1));
      expect(ventana.location.href).toBe("");
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          color: "danger",
          description: "No tenés permiso para compartir",
        }),
      );
    });

    it("si el POST falla sin mensaje: usa uno por defecto", async () => {
      simularApi({ post: { ok: false, json: async () => { throw new Error("no json"); } } });
      const { ventana } = simularVentana();
      renderBoton();

      const user = await abrirMenu();
      await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

      await waitFor(() => expect(ventana.close).toHaveBeenCalled());
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          color: "danger",
          description: "No se pudo crear el link",
        }),
      );
    });

    it("si el navegador bloquea la ventana: abre la URL al volver y, si tampoco, avisa", async () => {
      simularApi();
      const abrir = vi.spyOn(window, "open").mockReturnValue(null);
      renderBoton();

      const user = await abrirMenu();
      await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

      await waitFor(() => expect(abrir).toHaveBeenCalledTimes(2));
      expect(abrir.mock.calls[1][0]).toMatch(/^https:\/\/wa\.me\/5491155551234\?text=/);
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Ventana bloqueada", color: "warning" }),
      );
    });
  });

  describe("Copiar link (D4, D5)", () => {
    /** userEvent.setup() instala su propio portapapeles: se espía después de crearlo. */
    function simularPortapapeles() {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });
      return writeText;
    }

    it("copia el link completo y avisa 'Link copiado'", async () => {
      simularApi();
      renderBoton();

      const user = await abrirMenu();
      const writeText = simularPortapapeles();
      await user.click(await screen.findByRole("menuitem", { name: "Copiar link" }));

      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${RUTA}`),
      );
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Link copiado", color: "success" }),
        ),
      );
    });

    it("copiar dos veces copia el mismo link (el POST devuelve el mismo token)", async () => {
      const fetchMock = simularApi();
      renderBoton();

      const user = await abrirMenu();
      const writeText = simularPortapapeles();
      await user.click(await screen.findByRole("menuitem", { name: "Copiar link" }));
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Compartir" })).not.toHaveAttribute("data-loading"),
      );

      await user.click(screen.getByRole("button", { name: "Compartir" }));
      await user.click(await screen.findByRole("menuitem", { name: "Copiar link" }));
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));

      expect(writeText.mock.calls[1][0]).toBe(writeText.mock.calls[0][0]);
      expect(writeText.mock.calls[0][0]).toBe(`${window.location.origin}${RUTA}`);
      expect(llamadas(fetchMock, "POST")).toHaveLength(2);
    });

    it("si el POST falla: no copia nada y muestra el error", async () => {
      simularApi({ post: falla({ error: "Comprobante no compartible" }) });
      renderBoton();

      const user = await abrirMenu();
      const writeText = simularPortapapeles();
      await user.click(await screen.findByRole("menuitem", { name: "Copiar link" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            color: "danger",
            description: "Comprobante no compartible",
          }),
        ),
      );
      expect(writeText).not.toHaveBeenCalled();
      expect(addToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ title: "Link copiado" }),
      );
    });
  });

  describe("Anular link (D10)", () => {
    async function abrirConfirmacion() {
      const fetchMock = simularApi({ enlace: { token: TOKEN, ruta: RUTA } });
      renderBoton({ comprobanteId: 10 });
      await waitFor(() => expect(llamadas(fetchMock, "GET")).toHaveLength(1));
      await new Promise((r) => setTimeout(r, 0));
      const user = await abrirMenu();
      await user.click(await screen.findByRole("menuitem", { name: "Anular link" }));
      return { fetchMock, user };
    }

    it("pide confirmación y no borra nada hasta confirmar", async () => {
      const { fetchMock } = await abrirConfirmacion();

      const dialogo = await screen.findByRole("dialog");
      expect(within(dialogo).getByText("Anular el link")).toBeInTheDocument();
      expect(llamadas(fetchMock, "DELETE")).toHaveLength(0);
    });

    it("al confirmar hace DELETE con ?comprobanteId= y avisa", async () => {
      const { fetchMock, user } = await abrirConfirmacion();

      const dialogo = await screen.findByRole("dialog");
      await user.click(within(dialogo).getByRole("button", { name: "Anular link" }));

      await waitFor(() => expect(llamadas(fetchMock, "DELETE")).toHaveLength(1));
      expect(llamadas(fetchMock, "DELETE")[0][0]).toBe(
        "/api/comprobantes/enlace?comprobanteId=10",
      );
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Link anulado", color: "success" }),
        ),
      );
    });

    it("'Volver' cierra el modal sin hacer DELETE", async () => {
      const { fetchMock, user } = await abrirConfirmacion();

      const dialogo = await screen.findByRole("dialog");
      await user.click(within(dialogo).getByRole("button", { name: "Volver" }));

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(llamadas(fetchMock, "DELETE")).toHaveLength(0);
    });

    it("si el DELETE falla: avisa el error y deja el modal abierto", async () => {
      const fetchMock = simularApi({
        enlace: { token: TOKEN, ruta: RUTA },
        del: falla({ error: { message: "No se pudo anular" } }),
      });
      renderBoton();
      await waitFor(() => expect(llamadas(fetchMock, "GET")).toHaveLength(1));
      await new Promise((r) => setTimeout(r, 0));
      const user = await abrirMenu();
      await user.click(await screen.findByRole("menuitem", { name: "Anular link" }));

      const dialogo = await screen.findByRole("dialog");
      await user.click(within(dialogo).getByRole("button", { name: "Anular link" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ color: "danger", description: "No se pudo anular" }),
        ),
      );
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
  });
});
