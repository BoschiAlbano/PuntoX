/**
 * Pantalla de vínculos del proveedor: las tres pestañas (SPEC-PROV-003, §5.4, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VinculosTabs } from "./VinculosTabs";

const { addToast, push, useGenericApi, datos } = vi.hoisted(() => ({
  addToast: vi.fn(),
  push: vi.fn(),
  useGenericApi: vi.fn(),
  datos: { porEndpoint: {} as Record<string, unknown[]> },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    // Modales con contenido simple: ConfirmModal y compañía no necesitan portal
    Modal: ({ children, isOpen }: any) => (isOpen ? <div>{children}</div> : null),
    ModalContent: ({ children }: any) => (
      <div>{typeof children === "function" ? children(() => {}) : children}</div>
    ),
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/portal-proveedor/vinculos",
  useSearchParams: () => new URLSearchParams(),
}));

// Los modales se prueban aparte: acá solo se verifica qué se les pide
vi.mock("./AprobarSolicitudModal", () => ({
  AprobarSolicitudModal: ({ vinculoId }: { vinculoId: number | null }) =>
    vinculoId !== null ? <div>modal-aprobar-{vinculoId}</div> : null,
}));
vi.mock("./MotivoVinculoModal", () => ({
  MotivoVinculoModal: ({ destino }: { destino: { accion: string; vinculoId: number } | null }) =>
    destino ? (
      <div>
        modal-motivo-{destino.accion}-{destino.vinculoId}
      </div>
    ) : null,
}));

vi.mock("@/hooks/useGenericApi", () => ({ useGenericApi }));

const tienda = (nombre: string, extra = {}) => ({
  nombre,
  razonSocial: `${nombre} S.R.L.`,
  cuit: "20123456786",
  localidad: "Rosario",
  sucursalEntrega: { id: 1, nombre: "Casa Central", direccion: "Belgrano 100" },
  ...extra,
});

const solicitud = {
  id: 1,
  estado: "PENDIENTE",
  origen: "SOLICITUD",
  mensajeSolicitud: "Quiero comprarles",
  motivoEstado: null,
  fechaSolicitud: "2026-12-15T15:00:00.000Z",
  fechaEstado: "2026-12-15T15:00:00.000Z",
  tienda: tienda("Almacén Don Pepe"),
  cliente: null,
};

const solicitudConOtroCuit = {
  ...solicitud,
  id: 2,
  origen: "INVITACION",
  mensajeSolicitud: null,
  tienda: tienda("Kiosco Sur"),
};

const vinculada = (id: number, estado: string, extra = {}) => ({
  ...solicitud,
  id,
  estado,
  mensajeSolicitud: null,
  motivoEstado: null,
  fechaEstado: "2026-12-10T15:00:00.000Z",
  tienda: tienda(`Tienda ${id}`),
  cliente: { id: 40 + id, nombre: `Cliente ${id}` },
  ...extra,
});

const invitacion = (id: number, estado: string, extra = {}) => ({
  id,
  cliente: { id: 60 + id, nombre: `Cliente inv ${id}` },
  canal: "EMAIL",
  estado,
  venceEn: "2027-01-14T15:00:00.000Z",
  fechaCreacion: "2026-12-15T15:00:00.000Z",
  usadaEn: null,
  url: estado === "VIGENTE" ? `https://puntox.test/invitacion/tok${id}` : null,
  ...extra,
});

const fetchMock = vi.fn();

function renderPantalla() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <VinculosTabs />
    </QueryClientProvider>,
  );
}

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const tabla = () => within(screen.getAllByRole("grid")[0]);

function respuestaOk(cuerpo: unknown = {}) {
  return { ok: true, status: 200, json: async () => cuerpo } as Response;
}

describe("VinculosTabs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    datos.porEndpoint = {
      "/api/portal-proveedor/vinculos|PENDIENTE": [solicitud, solicitudConOtroCuit],
      "/api/portal-proveedor/vinculos|APROBADO,SUSPENDIDO,BLOQUEADO": [
        vinculada(3, "APROBADO"),
        vinculada(4, "SUSPENDIDO", { motivoEstado: "Deuda vencida" }),
        vinculada(5, "BLOQUEADO", { motivoEstado: "Fraude" }),
      ],
      "/api/portal-proveedor/invitaciones|": [
        invitacion(10, "VIGENTE"),
        invitacion(11, "VENCIDA", { canal: "WHATSAPP" }),
        invitacion(12, "USADA", { usadaEn: "2026-12-16T10:00:00.000Z" }),
      ],
    };
    // Como la real: la API devuelve filas y el transformer del CRUD las adapta
    useGenericApi.mockImplementation(
      (opts: {
        endpoint: string;
        extraParams?: { estado?: string };
        transformer?: (d: unknown) => unknown;
      }) => {
        const filas = datos.porEndpoint[`${opts.endpoint}|${opts.extraParams?.estado ?? ""}`] ?? [];
        return {
          data: opts.transformer ? opts.transformer(filas) : filas,
          paginationMeta: { page: 1, limit: 10, total: filas.length, totalPages: 1 },
          isLoading: false,
          isFetching: false,
          isError: false,
          saveMutation: { mutateAsync: vi.fn(), isPending: false },
          deleteMutation: { mutateAsync: vi.fn(), isPending: false },
          hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
          refetch: vi.fn(),
          prefetchWithParams: vi.fn(),
        };
      },
    );
    fetchMock.mockResolvedValue(respuestaOk());
    vi.stubGlobal("fetch", fetchMock);
    // HeroUI Tabs mide el cursor con ResizeObserver, que jsdom no trae
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("Solicitudes", () => {
    it("pide solo las pendientes y muestra tienda, CUIT, localidad, mensaje, origen y fecha", () => {
      renderPantalla();

      expect(useGenericApi).toHaveBeenCalledWith(
        expect.objectContaining({
          endpoint: "/api/portal-proveedor/vinculos",
          extraParams: expect.objectContaining({ estado: "PENDIENTE" }),
        }),
      );
      const t = tabla();
      expect(t.getByText("Almacén Don Pepe")).toBeInTheDocument();
      expect(t.getAllByText("20-12345678-6")).toHaveLength(2);
      expect(t.getAllByText("Rosario")).toHaveLength(2);
      expect(t.getByText("Quiero comprarles")).toBeInTheDocument();
      expect(t.getByText("Solicitud")).toBeInTheDocument();
      expect(t.getByText("Invitación con otro CUIT")).toBeInTheDocument();
      expect(t.getAllByText("15/12/2026")).toHaveLength(2);
    });

    it("'Aprobar' abre el modal de aprobación de esa solicitud", async () => {
      renderPantalla();
      const fila = tabla().getByText("Kiosco Sur").closest("tr") as HTMLElement;

      await userEvent.setup().click(within(fila).getByRole("button", { name: "Aprobar" }));

      expect(screen.getByText("modal-aprobar-2")).toBeInTheDocument();
    });

    it("'Rechazar' abre el modal de motivo para rechazar", async () => {
      renderPantalla();
      const fila = tabla().getByText("Almacén Don Pepe").closest("tr") as HTMLElement;

      await userEvent.setup().click(within(fila).getByRole("button", { name: "Rechazar" }));

      expect(screen.getByText("modal-motivo-RECHAZAR-1")).toBeInTheDocument();
    });
  });

  describe("Tiendas vinculadas", () => {
    async function irAVinculadas() {
      const user = userEvent.setup();
      renderPantalla();
      await user.click(screen.getByRole("tab", { name: /tiendas vinculadas/i }));
      return user;
    }

    it("pide aprobadas, suspendidas y bloqueadas y muestra cliente, sucursal, estado y desde", async () => {
      await irAVinculadas();

      expect(useGenericApi).toHaveBeenCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({ estado: "APROBADO,SUSPENDIDO,BLOQUEADO" }),
        }),
      );
      const t = tabla();
      expect(await t.findByText("Cliente 3")).toBeInTheDocument();
      expect(t.getAllByText("Casa Central")).toHaveLength(3);
      expect(t.getByText("Vinculada")).toBeInTheDocument();
      expect(t.getByText("Suspendida")).toBeInTheDocument();
      expect(t.getByText("Bloqueada")).toBeInTheDocument();
      expect(t.getByText("Deuda vencida")).toBeInTheDocument();
      expect(t.getByText("Fraude")).toBeInTheDocument();
      expect(t.getAllByText("10/12/2026")).toHaveLength(3);
    });

    it("una aprobada se puede suspender o bloquear (con motivo); no reactivar", async () => {
      const user = await irAVinculadas();
      const fila = (await tabla().findByText("Tienda 3")).closest("tr") as HTMLElement;

      expect(within(fila).queryByRole("button", { name: "Reactivar" })).not.toBeInTheDocument();
      await user.click(within(fila).getByRole("button", { name: "Suspender" }));
      expect(screen.getByText("modal-motivo-SUSPENDER-3")).toBeInTheDocument();
    });

    it("bloquear abre el modal de motivo de bloqueo", async () => {
      const user = await irAVinculadas();
      const fila = (await tabla().findByText("Tienda 3")).closest("tr") as HTMLElement;

      await user.click(within(fila).getByRole("button", { name: "Bloquear" }));

      expect(screen.getByText("modal-motivo-BLOQUEAR-3")).toBeInTheDocument();
    });

    it("una suspendida solo se reactiva: manda REACTIVAR sin motivo", async () => {
      const user = await irAVinculadas();
      const fila = (await tabla().findByText("Tienda 4")).closest("tr") as HTMLElement;

      expect(within(fila).queryByRole("button", { name: "Suspender" })).not.toBeInTheDocument();
      expect(within(fila).queryByRole("button", { name: "Bloquear" })).not.toBeInTheDocument();
      await user.click(within(fila).getByRole("button", { name: "Reactivar" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Vínculo reactivado", color: "success" }),
        ),
      );
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("/api/portal-proveedor/vinculos");
      expect(init.method).toBe("PATCH");
      expect(JSON.parse(init.body)).toEqual({ id: 4, accion: "REACTIVAR" });
    });

    it("una bloqueada también se reactiva", async () => {
      const user = await irAVinculadas();
      const fila = (await tabla().findByText("Tienda 5")).closest("tr") as HTMLElement;

      await user.click(within(fila).getByRole("button", { name: "Reactivar" }));

      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ id: 5, accion: "REACTIVAR" });
    });

    it("'Ver cliente' va a la ficha del cliente asociado", async () => {
      const user = await irAVinculadas();
      const fila = (await tabla().findByText("Tienda 3")).closest("tr") as HTMLElement;

      await user.click(within(fila).getByRole("button", { name: "Ver cliente" }));

      expect(push).toHaveBeenCalledWith("/clientes/43");
    });

    it("si reactivar falla avisa con el mensaje de la API", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({ error: { code: "CONFLICT", message: "El vínculo cambió" } }),
      });
      const user = await irAVinculadas();
      const fila = (await tabla().findByText("Tienda 4")).closest("tr") as HTMLElement;

      await user.click(within(fila).getByRole("button", { name: "Reactivar" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ description: "El vínculo cambió", color: "danger" }),
        ),
      );
    });
  });

  describe("Invitaciones", () => {
    async function irAInvitaciones() {
      const user = userEvent.setup();
      renderPantalla();
      await user.click(screen.getByRole("tab", { name: /invitaciones/i }));
      return user;
    }

    it("muestra cliente, canal, estado y vencimiento", async () => {
      await irAInvitaciones();
      const t = tabla();

      expect(await t.findByText("Cliente inv 10")).toBeInTheDocument();
      expect(t.getAllByText("Email")).toHaveLength(2);
      expect(t.getByText("WhatsApp")).toBeInTheDocument();
      expect(t.getByText("Vigente")).toBeInTheDocument();
      expect(t.getByText("Vencida")).toBeInTheDocument();
      expect(t.getByText("Usada")).toBeInTheDocument();
      expect(t.getAllByText("14/01/2027")).toHaveLength(3);
    });

    it("solo la vigente se puede copiar y revocar; la usada no tiene acciones", async () => {
      await irAInvitaciones();
      const t = tabla();
      const vigente = (await t.findByText("Cliente inv 10")).closest("tr") as HTMLElement;
      const vencida = t.getByText("Cliente inv 11").closest("tr") as HTMLElement;
      const usada = t.getByText("Cliente inv 12").closest("tr") as HTMLElement;

      expect(within(vigente).getByRole("button", { name: "Copiar link" })).toBeInTheDocument();
      expect(within(vigente).getByRole("button", { name: "Revocar" })).toBeInTheDocument();
      expect(within(vencida).queryByRole("button", { name: "Copiar link" })).not.toBeInTheDocument();
      expect(within(vencida).queryByRole("button", { name: "Revocar" })).not.toBeInTheDocument();
      expect(within(vencida).getByRole("button", { name: "Reenviar" })).toBeInTheDocument();
      expect(within(usada).queryByRole("button")).not.toBeInTheDocument();
    });

    it("copiar link copia la url de la invitación vigente", async () => {
      const user = await irAInvitaciones();
      const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
      const fila = (await tabla().findByText("Cliente inv 10")).closest("tr") as HTMLElement;

      await user.click(within(fila).getByRole("button", { name: "Copiar link" }));

      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith("https://puntox.test/invitacion/tok10"),
      );
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Link copiado", color: "success" }),
      );
    });

    it("reenviar genera una nueva con el mismo cliente y canal", async () => {
      fetchMock.mockResolvedValue(
        respuestaOk({
          id: 99,
          token: "t",
          url: "https://puntox.test/invitacion/t",
          venceEn: "2027-01-14T15:00:00.000Z",
          canal: "EMAIL",
          emailEnviado: true,
        }),
      );
      const user = await irAInvitaciones();
      const fila = (await tabla().findByText("Cliente inv 10")).closest("tr") as HTMLElement;

      await user.click(within(fila).getByRole("button", { name: "Reenviar" }));

      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("/api/portal-proveedor/invitaciones");
      expect(init.method).toBe("POST");
      expect(JSON.parse(init.body)).toEqual({ personaClienteId: 70, canal: "EMAIL" });
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Invitación enviada" }),
        ),
      );
    });

    it("revocar pide confirmación y manda el DELETE", async () => {
      const user = await irAInvitaciones();
      const fila = (await tabla().findByText("Cliente inv 10")).closest("tr") as HTMLElement;

      await user.click(within(fila).getByRole("button", { name: "Revocar" }));
      expect(fetchMock).not.toHaveBeenCalled();
      expect(screen.getByText("Revocar invitación")).toBeInTheDocument();

      // El botón de confirmar es el segundo "Revocar" (el primero es el de la fila)
      const confirmar = screen.getAllByRole("button", { name: "Revocar" }).at(-1)!;
      await user.click(confirmar);

      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("/api/portal-proveedor/invitaciones?Id=10");
      expect(init.method).toBe("DELETE");
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Invitación revocada" }),
        ),
      );
    });
  });
});
