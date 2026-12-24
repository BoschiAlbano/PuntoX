/**
 * CajaActual, estado fiscal (SPEC-FISC-003 T12): chip de los 8 estados, acciones por
 * estado y permiso (Autorizar, Verificar en ARCA, Recuperar), llamadas a cada ruta y
 * progreso del lote del masivo.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQueryClient } from "@/test/render";
import CajaActual from "./CajaActual";
import { cajaAbierta, capacidades, resumenLedger, sesion } from "@/test/cajaFixtures";
import { ESTADOS_VISIBLES_FISCALES } from "@/lib/facturacion/estadoVisible";

const { addToast, refrescar } = vi.hoisted(() => ({ addToast: vi.fn(), refrescar: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/hooks/useCaja", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useCaja")>("@/hooks/useCaja");
  return { ...actual, useCaja: vi.fn() };
});
const configFiscal = vi.hoisted(() => ({ afipHabilitado: true, condicionIvaId: 1 }));
vi.mock("@/hooks/useConfiguracion", () => ({
  useConfiguracion: () => ({
    configuracion: { nombreFantasia: "Kiosco" },
    fiscal: configFiscal,
  }),
}));
vi.mock("@/hooks/usePlanFeatures", () => ({
  usePlanFeatures: () => ({ tieneAFIP: true }),
}));
vi.mock("@/store/useUserStore", () => ({ useUserStore: vi.fn() }));
vi.mock("react-to-print", () => ({ useReactToPrint: () => vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import { useCaja } from "@/hooks/useCaja";
import { useUserStore } from "@/store/useUserStore";

const TIPO_FACTURA_B = 2;
const TIPO_PRESUPUESTO = 4;
const HOY = new Date().toISOString();

interface FE {
  Estado: string;
  EstadoTecnico?: string | null;
  CAE?: string | null;
  Observaciones?: string | null;
  CbteNumero?: number | null;
}

/** Un movimiento con su comprobante y su factura electrónica. */
function movimiento(
  id: number,
  fe: FE | null,
  extra: { tipo?: number; fecha?: string } = {},
) {
  return {
    Id: id,
    CajaId: 7,
    ComprobanteId: 100 + id,
    UsuarioId: 1,
    Monto: 100,
    Fecha: HOY,
    Descripcion: `Venta ${id}`,
    TipoMovimiento: 1,
    EstaEliminado: false,
    Usuario: { Id: 1, Nombre: "juan" },
    Comprobante: {
      Id: 100 + id,
      Numero: id,
      TipoComprobante: extra.tipo ?? TIPO_FACTURA_B,
      Total: 100,
      Fecha: extra.fecha ?? HOY,
      FacturaElectronica: fe,
    },
  };
}

const fe = {
  si: { Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "1234" },
  no: { Estado: "PENDIENTE", EstadoTecnico: "NO_SOLICITADA" },
  pendiente: { Estado: "PENDIENTE", EstadoTecnico: "PENDIENTE_PROCESAMIENTO" },
  procesando: { Estado: "PENDIENTE", EstadoTecnico: "SOLICITANDO" },
  rechazada: {
    Estado: "RECHAZADO",
    EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO",
    Observaciones: "10016: fecha fuera de rango",
  },
  porVerificar: { Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO", CbteNumero: 12 },
  inconsistente: { Estado: "PENDIENTE", EstadoTecnico: "INCONSISTENTE", CbteNumero: 13 },
} satisfies Record<string, FE>;

function montarCaja(movimientos: ReturnType<typeof movimiento>[]) {
  vi.mocked(useCaja).mockReturnValue({
    cajaActual: cajaAbierta({ Movimiento: movimientos }),
    sesion: sesion({ capacidades: capacidades({ operar: true }) }),
    resumenFinanciero: resumenLedger(),
    listaMovimientos: null,
    isLoading: false,
    isFetching: false,
    isOpening: false,
    isClosing: false,
    isCajaAbierta: true,
    abrirCaja: vi.fn(),
    cerrarCaja: vi.fn(),
    refetch: refrescar,
    fetchDetalleComprobante: vi.fn(),
  } as any);
}

function conPermisos(
  permissions: string[],
  roles: { isAdministrador?: boolean; isSuperAdmin?: boolean } = {},
) {
  vi.mocked(useUserStore).mockReturnValue({
    isAdministrador: false,
    isSuperAdmin: false,
    permissions,
    canAccessRoute: () => permissions.includes("comprobantes:page") || !!roles.isAdministrador,
    ...roles,
  } as any);
}

/** La fila de la tabla de movimientos (HeroUI le pone `aria-label="Fila <Id>"`). */
const fila = (id: number) => {
  const encontrada = screen
    .getAllByRole("row")
    .find((r) => r.getAttribute("aria-label") === `Fila ${id}`);
  if (!encontrada) throw new Error(`No hay fila ${id}`);
  return encontrada;
};
const chipDe = (id: number) => within(fila(id)).getByTestId("estado-fiscal-chip");
const boton = (id: number, nombre: string) => within(fila(id)).queryByRole("button", { name: nombre });

const respuesta = (body: unknown, ok = true) => ({ ok, json: async () => body });

/**
 * Instala el fetch simulado. Las condiciones de IVA (que la pantalla pide al montar)
 * devuelven una lista vacía; cualquier otra ruta va al mock dado, que queda para espiar.
 */
function stubFetch<T extends (url: string, init?: RequestInit) => unknown>(mock: T): T {
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    String(url).startsWith("/api/condiciones-iva") ? respuesta([]) : mock(url, init),
  );
  return mock;
}

describe("CajaActual: estado fiscal por comprobante", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubFetch(vi.fn().mockResolvedValue(respuesta([])));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    configFiscal.afipHabilitado = true;
  });

  it("enlaza al listado de esta caja solo si el usuario puede entrar", () => {
    montarCaja([movimiento(1, null)]);
    conPermisos(["comprobantes:get"]);
    const { unmount } = renderWithQueryClient(<CajaActual />);
    expect(screen.queryByRole("link", { name: /comprobantes de esta caja/ })).toBeNull();
    unmount();

    conPermisos(["comprobantes:page"]);
    renderWithQueryClient(<CajaActual />);
    expect(screen.getByRole("link", { name: /comprobantes de esta caja/ })).toHaveAttribute(
      "href",
      `/comprobantes?cajaId=${cajaAbierta().Id}`,
    );
  });

  it("comercio con ARCA deshabilitada: una factura sin FE es No aplica y no ofrece Autorizar", () => {
    configFiscal.afipHabilitado = false;
    conPermisos([], { isAdministrador: true });
    montarCaja([movimiento(1, null), movimiento(2, fe.si)]);
    renderWithQueryClient(<CajaActual />);

    expect(chipDe(1)).toHaveAttribute("data-estado", "No aplica");
    expect(boton(1, "Autorizar")).toBeNull();
    // Lo emitido cuando ARCA estaba activa conserva su estado
    expect(chipDe(2)).toHaveAttribute("data-estado", "Sí");
  });

  it("una Devolución no fiscal figura como 'Devolución', es una salida (-) y no ofrece acciones de ARCA (SPEC-COMP-003)", () => {
    conPermisos([], { isAdministrador: true });
    const devolucion = { ...movimiento(1, null, { tipo: 11 }), TipoMovimiento: 2 };
    montarCaja([devolucion]);
    renderWithQueryClient(<CajaActual />);

    expect(within(fila(1)).getByText("Devolución")).toBeInTheDocument();
    expect(within(fila(1)).getByText(/^-/)).toBeInTheDocument();
    expect(chipDe(1)).toHaveAttribute("data-estado", "No aplica");
    expect(boton(1, "Autorizar")).toBeNull();
  });

  it("muestra el chip de los 8 estados, uno por comprobante", () => {
    conPermisos([], { isAdministrador: true });
    montarCaja([
      movimiento(1, fe.si),
      movimiento(2, null),
      movimiento(3, fe.pendiente),
      movimiento(4, fe.procesando),
      movimiento(5, fe.rechazada),
      movimiento(6, fe.porVerificar),
      movimiento(7, fe.inconsistente),
      movimiento(8, null, { tipo: TIPO_PRESUPUESTO }),
    ]);
    renderWithQueryClient(<CajaActual />);

    const esperado = ["Sí", "No", "Pendiente", "Procesando", "Rechazada", "Por verificar", "Inconsistente", "No aplica"];
    esperado.forEach((estado, i) => {
      expect(chipDe(i + 1)).toHaveAttribute("data-estado", estado);
    });
    expect(new Set(esperado)).toEqual(new Set(ESTADOS_VISIBLES_FISCALES));
  });

  it("administrador: acciones por estado (Autorizar en No y Rechazada; Verificar y Recuperar en Por verificar; solo Verificar en Inconsistente; nada en el resto)", () => {
    conPermisos([], { isAdministrador: true });
    montarCaja([
      movimiento(1, fe.si),
      movimiento(2, null),
      movimiento(3, fe.pendiente),
      movimiento(4, fe.procesando),
      movimiento(5, fe.rechazada),
      movimiento(6, fe.porVerificar),
      movimiento(7, fe.inconsistente),
      movimiento(8, null, { tipo: TIPO_PRESUPUESTO }),
    ]);
    renderWithQueryClient(<CajaActual />);

    const acciones = (id: number) =>
      ["Autorizar", "Verificar en ARCA", "Recuperar"].filter((n) => boton(id, n));

    expect(acciones(1)).toEqual([]);
    expect(acciones(2)).toEqual(["Autorizar"]);
    expect(acciones(3)).toEqual([]);
    expect(acciones(4)).toEqual([]);
    expect(acciones(5)).toEqual(["Autorizar"]);
    expect(acciones(6)).toEqual(["Verificar en ARCA", "Recuperar"]);
    expect(acciones(7)).toEqual(["Verificar en ARCA"]);
    expect(acciones(8)).toEqual([]);
  });

  it("solo comprobantes:get: puede Verificar pero no Autorizar ni Recuperar", () => {
    conPermisos(["comprobantes:get"]);
    montarCaja([movimiento(1, null), movimiento(2, fe.rechazada), movimiento(3, fe.porVerificar)]);
    renderWithQueryClient(<CajaActual />);

    expect(boton(1, "Autorizar")).toBeNull();
    expect(boton(2, "Autorizar")).toBeNull();
    expect(boton(3, "Verificar en ARCA")).toBeInTheDocument();
    expect(boton(3, "Recuperar")).toBeNull();
  });

  it("solo comprobantes:set: puede Autorizar y Recuperar pero no Verificar", () => {
    conPermisos(["comprobantes:set"]);
    montarCaja([movimiento(1, null), movimiento(2, fe.porVerificar)]);
    renderWithQueryClient(<CajaActual />);

    expect(boton(1, "Autorizar")).toBeInTheDocument();
    expect(boton(2, "Recuperar")).toBeInTheDocument();
    expect(boton(2, "Verificar en ARCA")).toBeNull();
  });

  it("sin permisos de comprobantes no hay ninguna acción fiscal, solo el chip", () => {
    conPermisos(["ventas:set", "caja:set"]);
    montarCaja([movimiento(1, null), movimiento(2, fe.porVerificar), movimiento(3, fe.inconsistente)]);
    renderWithQueryClient(<CajaActual />);

    for (const id of [1, 2, 3]) {
      expect(boton(id, "Autorizar")).toBeNull();
      expect(boton(id, "Verificar en ARCA")).toBeNull();
      expect(boton(id, "Recuperar")).toBeNull();
    }
    expect(chipDe(2)).toHaveAttribute("data-estado", "Por verificar");
  });

  it("sin el estado técnico del servidor, una factura PENDIENTE se muestra Por verificar (no ofrece Autorizar)", () => {
    conPermisos([], { isAdministrador: true });
    montarCaja([movimiento(1, { Estado: "PENDIENTE", CAE: null })]);
    renderWithQueryClient(<CajaActual />);

    expect(chipDe(1)).toHaveAttribute("data-estado", "Por verificar");
    expect(boton(1, "Autorizar")).toBeNull();
    expect(boton(1, "Verificar en ARCA")).toBeInTheDocument();
  });

  it("Autorizar llama a POST .../[id]/reprocesar, avisa con fiscal.mensaje y refresca la caja", async () => {
    const user = userEvent.setup();
    conPermisos([], { isAdministrador: true });
    montarCaja([movimiento(1, null)]);
    const fetchMock = vi.fn().mockResolvedValue(
      respuesta({
        message: "Comprobante autorizado correctamente",
        fiscal: { estadoVisible: "Sí", mensaje: "El comprobante está autorizado por ARCA." },
      }),
    );
    stubFetch(fetchMock);
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(1, "Autorizar")!);

    await waitFor(() => expect(addToast).toHaveBeenCalled());
    const llamada = fetchMock.mock.calls.find(([url]) => String(url).includes("/reprocesar"))!;
    expect(llamada[0]).toBe("/api/facturacion/electronica/101/reprocesar");
    expect(llamada[1]).toMatchObject({ method: "POST" });
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Comprobante autorizado",
        description: "El comprobante está autorizado por ARCA.",
        color: "success",
      }),
    );
    expect(refrescar).toHaveBeenCalled();
  });

  it("Autorizar con rechazo confirmado avisa en rojo con el motivo de ARCA", async () => {
    const user = userEvent.setup();
    conPermisos([], { isAdministrador: true });
    montarCaja([movimiento(1, fe.rechazada)]);
    stubFetch(
      vi.fn().mockResolvedValue(
        respuesta(
          {
            error: "Rechazado por AFIP",
            fiscal: { estadoVisible: "Rechazada", mensaje: "ARCA rechazó el comprobante: 10016." },
          },
          false,
        ),
      ),
    );
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(1, "Autorizar")!);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "ARCA rechazó el comprobante",
          description: "ARCA rechazó el comprobante: 10016.",
          color: "danger",
        }),
      ),
    );
  });

  it("Autorizar con la serie bloqueada avisa 'Serie aguardando verificación' en amarillo", async () => {
    const user = userEvent.setup();
    conPermisos([], { isAdministrador: true });
    montarCaja([movimiento(1, null)]);
    stubFetch(
      vi.fn().mockResolvedValue(
        respuesta(
          {
            error: "Serie fiscal aguardando verificación de un intento previo. Reintentá cuando se verifique.",
            fiscal: {
              estadoVisible: "No",
              mensaje: "El comprobante no se autorizó en ARCA: Serie fiscal aguardando verificación de un intento previo.",
            },
          },
          false,
        ),
      ),
    );
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(1, "Autorizar")!);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Serie aguardando verificación", color: "warning" }),
      ),
    );
  });

  it("Autorizar con 409 por verificar avisa en amarillo (nunca como éxito)", async () => {
    const user = userEvent.setup();
    conPermisos([], { isAdministrador: true });
    montarCaja([movimiento(1, null)]);
    stubFetch(
      vi.fn().mockResolvedValue(
        respuesta(
          {
            error: "El comprobante quedó por verificar en ARCA. No lo vuelvas a emitir: verificalo en ARCA.",
            fiscal: {
              estadoVisible: "Por verificar",
              mensaje: "El comprobante quedó por verificar en ARCA. No lo vuelvas a emitir: verificalo en ARCA.",
            },
          },
          false,
        ),
      ),
    );
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(1, "Autorizar")!);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Comprobante por verificar en ARCA", color: "warning" }),
      ),
    );
  });

  it("Verificar en ARCA llama a POST .../[id]/verificar y muestra el resultado", async () => {
    const user = userEvent.setup();
    conPermisos(["comprobantes:get"]);
    montarCaja([movimiento(6, fe.porVerificar)]);
    const fetchMock = vi.fn().mockResolvedValue(
      respuesta({
        estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE",
        mensaje: "ARCA tiene autorizado el comprobante 12 con los mismos datos.",
        estadoVisible: "Por verificar",
      }),
    );
    stubFetch(fetchMock);
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(6, "Verificar en ARCA")!);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Verificación en ARCA",
          description: "ARCA tiene autorizado el comprobante 12 con los mismos datos.",
          color: "success",
        }),
      ),
    );
    const llamada = fetchMock.mock.calls.find(([url]) => String(url).includes("/verificar"))!;
    expect(llamada[0]).toBe("/api/facturacion/electronica/106/verificar");
    expect(llamada[1]).toMatchObject({ method: "POST" });
  });

  it("Verificar con ARCA sin dar una respuesta concluyente avisa en amarillo", async () => {
    const user = userEvent.setup();
    conPermisos(["comprobantes:get"]);
    montarCaja([movimiento(7, fe.inconsistente)]);
    stubFetch(
      vi.fn().mockResolvedValue(
        respuesta({ estadoObservado: "ERROR_CONSULTA", mensaje: "No se pudo consultar a ARCA." }),
      ),
    );
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(7, "Verificar en ARCA")!);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "No se pudo consultar a ARCA.", color: "warning" }),
      ),
    );
  });

  it("Recuperar llama a POST .../[id]/recuperar y avisa si quedó autorizada", async () => {
    const user = userEvent.setup();
    conPermisos(["comprobantes:set"]);
    montarCaja([movimiento(6, fe.porVerificar)]);
    const fetchMock = vi.fn().mockResolvedValue(
      respuesta({
        success: true,
        accion: "CONSOLIDADO",
        estadoVisible: "Sí",
        mensaje: "Autorización recuperada: CAE 1234.",
      }),
    );
    stubFetch(fetchMock);
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(6, "Recuperar")!);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Autorización recuperada",
          description: "Autorización recuperada: CAE 1234.",
          color: "success",
        }),
      ),
    );
    const llamada = fetchMock.mock.calls.find(([url]) => String(url).includes("/recuperar"))!;
    expect(llamada[0]).toBe("/api/facturacion/electronica/106/recuperar");
    expect(llamada[1]).toMatchObject({ method: "POST" });
  });

  it("Recuperar que deja el comprobante inconsistente avisa en amarillo", async () => {
    const user = userEvent.setup();
    conPermisos(["comprobantes:set"]);
    montarCaja([movimiento(6, fe.porVerificar)]);
    stubFetch(
      vi.fn().mockResolvedValue(
        respuesta({
          success: false,
          accion: "INCONSISTENTE",
          estadoVisible: "Inconsistente",
          mensaje: "ARCA tiene otro comprobante en ese número.",
        }),
      ),
    );
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(6, "Recuperar")!);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Recuperación en ARCA",
          description: "ARCA tiene otro comprobante en ese número.",
          color: "warning",
        }),
      ),
    );
  });

  it("Autorizar con la fecha fuera del rango de ARCA abre el modal del lote en vez de reprocesar directo", async () => {
    const user = userEvent.setup();
    conPermisos([], { isAdministrador: true });
    montarCaja([movimiento(1, null, { fecha: "2020-01-01T12:00:00.000Z" })]);
    const fetchMock = vi.fn().mockResolvedValue(respuesta([]));
    stubFetch(fetchMock);
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(1, "Autorizar")!);

    expect(await screen.findByText("Fecha de Emisión Masiva")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/reprocesar"))).toBe(false);
  });
});

describe("CajaActual: lote del masivo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const loteGet = (estadoGeneral: string, progreso: Record<string, number>, items: unknown[] = []) => ({
    lote: { id: 55, tipoAccion: "AUTORIZACION", estadoGeneral, fechaCreacion: HOY, fechaFinalizacion: null },
    progreso: {
      total: 2,
      elegibles: 2,
      excluidos: 0,
      procesados: 0,
      autorizados: 0,
      rechazados: 0,
      porVerificar: 0,
      omitidos: 0,
      cancelados: 0,
      pendientes: 2,
      porcentaje: 0,
      ...progreso,
    },
    items,
  });

  function simular(opciones: { estados: unknown[] }) {
    const get = vi.fn();
    opciones.estados.forEach((e) => get.mockResolvedValueOnce(respuesta(e)));
    get.mockResolvedValue(respuesta(opciones.estados.at(-1)));
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/bulk-reprocesar")) {
        return respuesta(
          {
            message: "Lote creado: se procesa en segundo plano",
            loteId: 55,
            estadoGeneral: "PENDIENTE",
            tipoAccion: "AUTORIZACION",
            resumen: { total: 2, elegibles: 1, excluidos: 1, noEncontrados: 0 },
            excluidos: [{ comprobanteId: 102, motivo: "Ya está autorizado en ARCA" }],
            noEncontrados: [],
          },
          true,
        );
      }
      if (String(url).startsWith("/api/facturacion/lotes/")) return get(url, init);
      return respuesta([]);
    });
    stubFetch(fetchMock);
    return fetchMock;
  }

  it("el masivo crea el lote, muestra el progreso y al cerrar refresca la caja (sin resumen.exitosos)", async () => {
    const user = userEvent.setup();
    conPermisos([], { isAdministrador: true });
    // Fecha fuera de rango: la acción individual abre el modal del lote de uno
    montarCaja([movimiento(1, null, { fecha: "2020-01-01T12:00:00.000Z" })]);
    const fetchMock = simular({
      estados: [
        loteGet("PROCESANDO", { pendientes: 1, porcentaje: 0 }),
        loteGet("FINALIZADO", {
          autorizados: 1,
          pendientes: 0,
          procesados: 1,
          porcentaje: 100,
          elegibles: 1,
          excluidos: 1,
        }, [
          { comprobanteId: 102, numero: 2, tipoComprobante: 2, orden: 1, estado: "OMITIDO", motivo: "Ya está autorizado en ARCA" },
        ]),
      ],
    });
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(1, "Autorizar")!);
    await user.click(await screen.findByRole("button", { name: /Emitir 1 comprobante/ }));

    // El alta del lote
    const alta = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/bulk-reprocesar"))!;
    expect(JSON.parse(String(alta[1]!.body))).toMatchObject({ comprobantesIds: [101] });

    // Progreso en pantalla
    const card = await screen.findByTestId("lote-fiscal-card");
    expect(within(card).getByText("Lote #55")).toBeInTheDocument();
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Lote creado", color: "warning" }),
    );

    // El sondeo llega al estado cerrado; avisa el resumen y refresca la caja
    await waitFor(
      () => expect(within(card).getByTestId("lote-estado")).toHaveTextContent("Finalizado"),
      { timeout: 6000 },
    );
    expect(within(card).getByText("Ya está autorizado en ARCA")).toBeInTheDocument();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Lote finalizado",
          description: expect.stringContaining("Autorizados: 1 de 1"),
        }),
      ),
    );
    expect(refrescar).toHaveBeenCalled();
    // Ningún toast viejo con "Se emitieron"
    expect(
      addToast.mock.calls.some(([t]) => String(t?.description).includes("Se emitieron")),
    ).toBe(false);
  });

  it("se puede cancelar el lote desde el progreso (PATCH accion cancelar)", async () => {
    const user = userEvent.setup();
    conPermisos([], { isAdministrador: true });
    montarCaja([movimiento(1, null, { fecha: "2020-01-01T12:00:00.000Z" })]);
    const fetchMock = simular({ estados: [loteGet("PROCESANDO", { pendientes: 2 })] });
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(1, "Autorizar")!);
    await user.click(await screen.findByRole("button", { name: /Emitir 1 comprobante/ }));
    const card = await screen.findByTestId("lote-fiscal-card");
    await user.click(await within(card).findByRole("button", { name: /Cancelar lote/ }));

    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
      expect(patch?.[0]).toBe("/api/facturacion/lotes/55");
      expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ accion: "cancelar" });
    });
  });

  it("el progreso del lote se puede ocultar con la cruz", async () => {
    const user = userEvent.setup();
    conPermisos([], { isAdministrador: true });
    montarCaja([movimiento(1, null, { fecha: "2020-01-01T12:00:00.000Z" })]);
    simular({ estados: [loteGet("PROCESANDO", {})] });
    renderWithQueryClient(<CajaActual />);

    await user.click(boton(1, "Autorizar")!);
    await user.click(await screen.findByRole("button", { name: /Emitir 1 comprobante/ }));
    await screen.findByTestId("lote-fiscal-card");
    await user.click(screen.getByRole("button", { name: "Ocultar progreso del lote" }));

    expect(screen.queryByTestId("lote-fiscal-card")).toBeNull();
  });
});
