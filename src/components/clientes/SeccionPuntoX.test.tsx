/**
 * Sección "PuntoX" de la ficha del cliente (SPEC-PROV-003, D3, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SeccionPuntoX } from "./SeccionPuntoX";
import type { Cliente } from "@/lib/validations/cliente.schema";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});

// 30-71234567-8 no pasa el verificador; este sí (CUIT de prueba válido)
const CUIT_VALIDO = "20123456786";

const cliente: Cliente = {
  Id: 7,
  Nombre: "Almacén Don Pepe",
  Apellido: "-",
  Dni: CUIT_VALIDO,
  Direccion: "Calle 1",
  Telefono: "11 5555-1234",
  Mail: "pepe@ejemplo.com",
  LocalidadId: 1,
  Localidad: "Centro",
  ProvinciaId: 1,
  Provincia: "Buenos Aires",
  DepartamentoId: 1,
  Departamento: "Capital",
  CondicionIvaId: 1,
  CondicionIva: "Responsable Inscripto",
  ActivarCtaCte: false,
  TieneLimiteCompra: false,
  MontoMaximoCtaCte: 0,
};

const fetchMock = vi.fn();

function renderSeccion(c: Cliente) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SeccionPuntoX cliente={c} />
    </QueryClientProvider>,
  );
}

function respuestaOk(cuerpo: unknown, status = 201) {
  return { ok: true, status, json: async () => cuerpo } as Response;
}

function respuestaError(status: number, message: string) {
  return {
    ok: false,
    status,
    json: async () => ({ error: { code: "X", message } }),
  } as Response;
}

async function elegirCanal(nombre: RegExp, user = userEvent.setup()) {
  await user.click(screen.getByRole("button", { name: /invitar a puntox/i }));
  await user.click(await screen.findByRole("menuitem", { name: nombre }));
}

describe("SeccionPuntoX", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("con CUIT válido y sin vínculo ofrece 'Invitar a PuntoX'", () => {
    renderSeccion(cliente);
    expect(screen.getByRole("button", { name: /invitar a puntox/i })).toBeInTheDocument();
    expect(screen.queryByText(/cargá el cuit/i)).not.toBeInTheDocument();
  });

  it("sin CUIT válido pide cargarlo y no ofrece invitar", () => {
    renderSeccion({ ...cliente, Dni: "12345678" });
    expect(screen.getByText("Cargá el CUIT del cliente para invitarlo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /invitar a puntox/i })).not.toBeInTheDocument();
  });

  it("los once ceros no cuentan como CUIT", () => {
    renderSeccion({ ...cliente, Dni: "00000000000" });
    expect(screen.getByText("Cargá el CUIT del cliente para invitarlo")).toBeInTheDocument();
  });

  it.each([
    ["APROBADO", "Tienda en PuntoX · Vinculada"],
    ["SUSPENDIDO", "Tienda en PuntoX · Suspendida"],
    ["BLOQUEADO", "Tienda en PuntoX · Bloqueada"],
    ["PENDIENTE", "Tienda en PuntoX · Pendiente"],
  ])("con vínculo %s muestra el estado y no el botón", (estado, texto) => {
    renderSeccion({ ...cliente, VinculoPuntoX: { id: 1, estado } });
    expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /invitar a puntox/i })).not.toBeInTheDocument();
  });

  it("con un vínculo cancelado se puede volver a invitar", () => {
    renderSeccion({ ...cliente, VinculoPuntoX: { id: 1, estado: "CANCELADO" } });
    expect(screen.getByRole("button", { name: /invitar a puntox/i })).toBeInTheDocument();
  });

  it("WhatsApp: crea la invitación y abre wa.me con el teléfono y el texto armado", async () => {
    const ventana = { location: { href: "" }, close: vi.fn() };
    const abrir = vi.spyOn(window, "open").mockReturnValue(ventana as unknown as Window);
    fetchMock.mockResolvedValueOnce(
      respuestaOk({
        id: 1,
        token: "t",
        url: "https://puntox.test/invitacion/t",
        venceEn: "2027-01-14T00:00:00.000Z",
        canal: "WHATSAPP",
        whatsapp: { telefono: "5491155551234", texto: "Norte te invita: https://puntox.test/invitacion/t" },
      }),
    );
    renderSeccion(cliente);

    await elegirCanal(/whatsapp/i);

    await waitFor(() =>
      expect(ventana.location.href).toBe(
        `https://wa.me/5491155551234?text=${encodeURIComponent("Norte te invita: https://puntox.test/invitacion/t")}`,
      ),
    );
    const [url, opciones] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/portal-proveedor/invitaciones");
    expect(JSON.parse(opciones.body)).toEqual({ personaClienteId: 7, canal: "WHATSAPP" });
    abrir.mockRestore();
  });

  it("WhatsApp sin teléfono usa wa.me sin número", async () => {
    const ventana = { location: { href: "" }, close: vi.fn() };
    const abrir = vi.spyOn(window, "open").mockReturnValue(ventana as unknown as Window);
    fetchMock.mockResolvedValueOnce(
      respuestaOk({
        id: 1,
        token: "t",
        url: "https://puntox.test/invitacion/t",
        venceEn: "2027-01-14T00:00:00.000Z",
        canal: "WHATSAPP",
        whatsapp: { telefono: null, texto: "Hola" },
      }),
    );
    renderSeccion({ ...cliente, Telefono: null });

    await elegirCanal(/whatsapp/i);

    await waitFor(() => expect(ventana.location.href).toBe("https://wa.me/?text=Hola"));
    abrir.mockRestore();
  });

  it("Email: manda la invitación y avisa 'Invitación enviada'", async () => {
    fetchMock.mockResolvedValueOnce(
      respuestaOk({
        id: 2,
        token: "t",
        url: "https://puntox.test/invitacion/t",
        venceEn: "2027-01-14T00:00:00.000Z",
        canal: "EMAIL",
        emailEnviado: true,
      }),
    );
    renderSeccion(cliente);

    await elegirCanal(/email/i);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Invitación enviada", color: "success" }),
      ),
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      personaClienteId: 7,
      canal: "EMAIL",
    });
  });

  it("Email: si la API falla muestra el error", async () => {
    fetchMock.mockResolvedValueOnce(respuestaError(400, "El cliente no tiene mail"));
    renderSeccion(cliente);

    await elegirCanal(/email/i);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "El cliente no tiene mail", color: "danger" }),
      ),
    );
  });

  it("Copiar link: copia la url al portapapeles y avisa", async () => {
    // user-event instala su propio portapapeles: se espía después de crearlo
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    fetchMock.mockResolvedValueOnce(
      respuestaOk({
        id: 3,
        token: "t",
        url: "https://puntox.test/invitacion/t",
        venceEn: "2027-01-14T00:00:00.000Z",
        canal: "LINK",
      }),
    );
    renderSeccion(cliente);

    await elegirCanal(/copiar link/i, user);

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://puntox.test/invitacion/t"));
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Link copiado", color: "success" }),
    );
  });
});
