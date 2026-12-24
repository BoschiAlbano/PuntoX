/**
 * Pantallas de transferencias de stock (SPEC-STOCK-001, T09 y T10).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useUserStore } from "@/store/useUserStore";
import { TransferenciaDetalle } from "./TransferenciaDetalle";
import { TransferenciaForm } from "./TransferenciaForm";
import { TransferenciasLista } from "./TransferenciasLista";
import { errorRecibida, leerCantidad, type FilaTransferencia, type Transferencia } from "./tipos";

const { push, replace, useGenericApi } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), useGenericApi: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/sucursales/transferencias",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/hooks/useGenericApi", () => ({ useGenericApi }));

const BASE = "/api/sucursales/transferencias";
type Resp = { status?: number; body: unknown };
/** Respuestas por "MÉTODO camino" (sin la query). */
let respuestas: Record<string, Resp | (() => Resp)>;
const llamadas: { clave: string; url: string; body: unknown }[] = [];
const cuerpos = (clave: string) => llamadas.filter((l) => l.clave === clave).map((l) => l.body);

const yerba = {
  articuloId: 11, codigo: 101, codigoBarra: "7790001", descripcion: "Yerba", tipoVenta: "UNIDAD" as const,
  disponibleOrigen: 40, stockDestino: 2,
};
const queso = {
  articuloId: 12, codigo: 102, codigoBarra: "", descripcion: "Queso", tipoVenta: "PESO" as const,
  disponibleOrigen: 10.5, stockDestino: 0,
};
const transferencia = (extra: Partial<Transferencia> = {}): Transferencia => ({
  id: 50, numero: 12, estado: "ENVIADA", conDiferencias: false, diasPendiente: null,
  observacion: null, observacionRecepcion: null,
  origen: { id: 1, nombre: "Depósito" }, destino: { id: 2, nombre: "Local Centro" },
  creacion: { usuario: "Marta Ruiz", fecha: "2026-12-22T15:00:00Z" },
  envio: { usuario: "Marta Ruiz", fecha: "2026-12-23T01:00:00Z" },
  recepcion: null, anulacion: null,
  renglones: [
    { ...yerba, enviada: 12, recibida: null, diferencia: null },
    { ...queso, enviada: 4.355, recibida: null, diferencia: null },
  ],
  ...extra,
});

const sesion = (extra: { sucursal?: string; permisos?: string[]; admin?: boolean } = {}) =>
  useUserStore.setState({
    currentBranch: { Id: extra.sucursal ?? "1", Nombre: extra.sucursal === "2" ? "Local Centro" : "Depósito" },
    permissions: extra.permisos ?? ["transferencias:page", "transferencias:get", "transferencias:set"],
    roles: extra.admin ? [{ Tipo: "ADMINISTRADOR" }] : [{ Tipo: "EMPLEADO" }],
  } as never);

const montar = (ui: ReactNode) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
  return userEvent.setup();
};
const boton = (name: string | RegExp) => screen.getByRole("button", { name });
const sinBoton = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

beforeEach(() => {
  vi.clearAllMocks();
  llamadas.length = 0;
  sesion();
  respuestas = {
    [`GET ${BASE}/destinos`]: { body: { data: [{ id: 2, nombre: "Local Centro" }] } },
    [`GET ${BASE}`]: { body: { data: transferencia() } },
    [`GET ${BASE}/articulos`]: { body: { data: [yerba] } },
    [`POST ${BASE}`]: { status: 201, body: { data: { id: 50, numero: 12 } } },
    [`PATCH ${BASE}/50`]: { body: { data: { id: 50, numero: 12 } } },
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const clave = `${init?.method ?? "GET"} ${url.split("?")[0]}`;
    llamadas.push({ clave, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const r = respuestas[clave];
    if (!r) throw new Error(`Sin respuesta para ${clave}`);
    const { status = 200, body } = typeof r === "function" ? r() : r;
    return { ok: status < 400, status, json: async () => body };
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("cantidades escritas a mano", () => {
  it.each([["4,355", 4.355], ["4.355", 4.355], [" 12 ", 12], ["0", 0], ["", null], ["doce", null], ["-1", null], ["1e3", null], [",", null]])(
    "%s se lee como %s",
    (texto, esperado) => expect(leerCantidad(texto)).toBe(esperado),
  );
  it("lo recibido va de 0 a lo enviado", () => {
    expect(errorRecibida("0", 12)).toBeNull();
    expect(errorRecibida("12", 12)).toBeNull();
    expect(errorRecibida("13", 12)).toBe("No podés recibir más de lo enviado");
    expect(errorRecibida("", 12)).toMatch("Poné cuánto llegó");
  });
});

describe("listado", () => {
  const fila = (id: number, extra: Partial<FilaTransferencia> = {}): FilaTransferencia => ({
    id, numero: id, estado: "ENVIADA", conDiferencias: false, diasPendiente: null,
    fechaCreacion: "2026-12-20T15:00:00Z", fechaEnvio: "2026-12-20T15:00:00Z", fechaRecepcion: null,
    origen: { id: 1, nombre: "Depósito" }, destino: { id: 2, nombre: "Local Centro" }, articulos: 6, ...extra,
  });
  beforeEach(() => {
    const datos = [fila(9, { diasPendiente: 3 }), fila(8, { estado: "RECIBIDA", conDiferencias: true })];
    useGenericApi.mockImplementation((o: { transformer?: (d: unknown) => unknown }) => ({
      data: o.transformer ? o.transformer(datos) : datos,
      paginationMeta: { page: 1, limit: 10, total: 2, totalPages: 1 },
      isLoading: false, isFetching: false, isError: false,
      saveMutation: { mutateAsync: vi.fn(), isPending: false },
      deleteMutation: { mutateAsync: vi.fn(), isPending: false },
      hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
      refetch: vi.fn(), prefetchWithParams: vi.fn(),
    }));
  });
  const nueva = () => screen.getAllByRole("button", { name: "Nueva transferencia" })[0];
  const parametros = () => useGenericApi.mock.lastCall![0].extraParams;

  it("muestra las marcas y filtra por dirección y diferencias", async () => {
    const user = montar(<TransferenciasLista />);
    expect(screen.getAllByText("Pendiente hace 3 días").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Con diferencias").length).toBeGreaterThan(1);
    sinBoton("Todas las sucursales");
    await user.click(screen.getAllByRole("button", { name: "Enviadas" })[0]);
    await user.click(screen.getAllByRole("button", { name: "Con diferencias" })[0]);
    expect(parametros()).toEqual({ sucursal: 1, direccion: "ENVIADAS", conDiferencias: true });
  });

  it("el administrador puede ver las de todas las sucursales", async () => {
    sesion({ admin: true, permisos: [] });
    const user = montar(<TransferenciasLista />);
    await user.click(screen.getAllByRole("button", { name: "Todas las sucursales" })[0]);
    expect(parametros()).toEqual({ sucursal: 1, todas: true });
  });

  it("con otra sucursal activa se puede armar una nueva", async () => {
    const user = montar(<TransferenciasLista />);
    await waitFor(() => expect(nueva()).toBeEnabled());
    await user.click(nueva());
    expect(push).toHaveBeenCalledWith("/sucursales/transferencias/nueva");
  });

  it("D15: con una sola sucursal avisa y 'Nueva' queda desactivado", async () => {
    respuestas[`GET ${BASE}/destinos`] = { body: { data: [] } };
    montar(<TransferenciasLista />);
    expect(await screen.findByText("Necesitás al menos dos sucursales para transferir stock")).toBeInTheDocument();
    expect(nueva()).toBeDisabled();
  });

  it("sin transferencias:set no hay botón para armar", () => {
    sesion({ permisos: ["transferencias:get"] });
    montar(<TransferenciasLista />);
    sinBoton("Nueva transferencia");
  });
});

describe("armado y envío", () => {
  const cantidad = (nombre: string) => screen.getByLabelText<HTMLInputElement>(`Cantidad de ${nombre}`);
  const buscador = () => screen.getByLabelText("Buscar artículo");
  const abrir = async () => {
    const user = montar(<TransferenciaForm />);
    await waitFor(() => expect(buscador()).toBeEnabled());
    return user;
  };
  const confirmarEnvio = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(boton("Enviar"));
    const modal = await screen.findByRole("dialog");
    await user.click(within(modal).getByRole("button", { name: "Enviar" }));
  };

  it("busca, agrega y envía después de confirmar", async () => {
    const user = await abrir();
    await user.type(buscador(), "yer");
    await user.click(await screen.findByRole("button", { name: /Yerba.*Disponible 40.*Destino 2/ }));
    await user.clear(cantidad("Yerba"));
    await user.type(cantidad("Yerba"), "12");
    await user.click(boton("Enviar"));
    expect(await screen.findByText(/Se van a descontar 1 artículo de Depósito/)).toBeInTheDocument();
    expect(cuerpos(`POST ${BASE}`)).toEqual([]);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sucursales/transferencias/50"));
    expect(cuerpos(`POST ${BASE}`)).toEqual([
      { sucursalDestinoId: 2, observacion: null, renglones: [{ articuloId: 11, cantidad: 12 }] },
    ]);
    expect(cuerpos(`PATCH ${BASE}/50`)).toEqual([{ accion: "ENVIAR" }]);
  });

  it("el lector agrega con Enter y leer dos veces suma, sin duplicar el renglón", async () => {
    const user = await abrir();
    await user.type(buscador(), "7790001{Enter}");
    await waitFor(() => expect(cantidad("Yerba").value).toBe("1"));
    await user.type(buscador(), "7790001{Enter}");
    await waitFor(() => expect(cantidad("Yerba").value).toBe("2"));
    expect(screen.getAllByTestId("renglon-11")).toHaveLength(1);
  });

  it("'Completar…' no duplica renglones ni pisa cantidades editadas", async () => {
    respuestas[`GET ${BASE}/sugerencia`] = {
      body: {
        data: {
          articulos: [{ ...yerba, cantidad: 8 }, { ...queso, cantidad: 2.5 }],
          sinStock: [{ articuloId: 13, descripcion: "Azúcar" }],
        },
      },
    };
    const user = await abrir();
    await user.type(buscador(), "7790001{Enter}");
    await waitFor(() => expect(cantidad("Yerba").value).toBe("1"));
    await user.type(cantidad("Yerba"), "5");
    await user.click(boton(/Completar con lo que le falta/));
    await waitFor(() => expect(cantidad("Queso").value).toBe("2,5"));
    expect(cantidad("Yerba").value).toBe("15");
    expect(screen.getAllByTestId("renglon-11")).toHaveLength(1);
    expect(screen.getByText(/Depósito no tiene: Azúcar/)).toBeInTheDocument();
  });

  it("si no alcanza marca el renglón con lo disponible y no crea otro borrador al reintentar", async () => {
    let intento = 0;
    respuestas[`PATCH ${BASE}/50`] = () =>
      ++intento === 1
        ? {
            status: 400,
            body: { error: { message: "Yerba: hay 5 disponibles", details: { faltantes: [{ articuloId: 11, pedido: 12, disponible: 5 }] } } },
          }
        : { body: { data: { id: 50, numero: 12 } } };
    const user = await abrir();
    await user.type(buscador(), "7790001{Enter}");
    await waitFor(() => expect(cantidad("Yerba").value).toBe("1"));
    await user.type(cantidad("Yerba"), "2");
    await confirmarEnvio(user);
    expect(await within(screen.getByTestId("renglon-11")).findByText("Hay 5 disponibles")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.clear(cantidad("Yerba"));
    await user.type(cantidad("Yerba"), "5");
    await confirmarEnvio(user);
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(cuerpos(`POST ${BASE}`)).toHaveLength(1);
    expect(cuerpos(`PATCH ${BASE}/50`)[1]).toMatchObject({ accion: "EDITAR", renglones: [{ articuloId: 11, cantidad: 5 }] });
  });

  it("una cantidad vacía no se guarda", async () => {
    respuestas[`GET ${BASE}/articulos`] = { body: { data: [queso] } };
    const user = await abrir();
    await user.type(buscador(), "102{Enter}");
    await waitFor(() => expect(cantidad("Queso").value).toBe(""));
    await user.click(boton("Guardar borrador"));
    expect(await screen.findByText("Poné una cantidad mayor a 0")).toBeInTheDocument();
    await user.type(cantidad("Queso"), "1,255");
    await user.click(boton("Guardar borrador"));
    await waitFor(() => expect(cuerpos(`POST ${BASE}`)).toHaveLength(1));
    expect(cuerpos(`POST ${BASE}`)[0]).toMatchObject({ renglones: [{ articuloId: 12, cantidad: 1.255 }] });
  });
});

describe("detalle, recepción y anulación", () => {
  const recibida = (nombre: string) => screen.getByLabelText<HTMLInputElement>(`Recibida de ${nombre}`);
  const titulo = () => screen.findByRole("heading", { name: "Transferencia N.º 12" });

  it("en el origen se anula, no se recibe; muestra quién hizo cada paso y cuándo", async () => {
    const user = montar(<TransferenciaDetalle id={50} />);
    await titulo();
    sinBoton("Recibir");
    expect(screen.getByText("Enviada", { selector: "dt" }).nextElementSibling).toHaveTextContent(/Marta Ruiz.*22\/12\/2026.*22:00/);
    expect(screen.getByRole("link", { name: "Imprimir" })).toHaveAttribute("href", `${BASE}/50/imprimir`);
    await user.click(boton("Anular"));
    const modal = await screen.findByRole("dialog");
    expect(modal).toHaveTextContent("vuelven al stock de Depósito");
    await user.click(within(modal).getByRole("button", { name: "Anular" }));
    await waitFor(() => expect(cuerpos(`PATCH ${BASE}/50`)).toEqual([{ accion: "ANULAR" }]));
  });

  it("en el destino se recibe: precargado, con coma, y resalta la diferencia antes de confirmar", async () => {
    sesion({ sucursal: "2" });
    const user = montar(<TransferenciaDetalle id={50} />);
    await titulo();
    sinBoton("Anular");
    await user.click(boton("Recibir"));
    expect(recibida("Yerba").value).toBe("12");
    expect(recibida("Queso").value).toBe("4,355");
    expect(screen.getByTestId("recibir-11")).not.toHaveAttribute("data-diferencia");

    await user.clear(recibida("Yerba"));
    await user.type(recibida("Yerba"), "13");
    expect(screen.getByText("No podés recibir más de lo enviado")).toBeInTheDocument();
    expect(boton("Confirmar recepción")).toBeDisabled();

    await user.clear(recibida("Yerba"));
    await user.type(recibida("Yerba"), "11");
    expect(screen.getByTestId("recibir-11")).toHaveAttribute("data-diferencia");
    expect(screen.getByTestId("recibir-11")).toHaveTextContent("Falta 1");
    expect(cuerpos(`PATCH ${BASE}/50`)).toEqual([]);

    await user.click(boton("Confirmar recepción"));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Recibir" }));
    await waitFor(() =>
      expect(cuerpos(`PATCH ${BASE}/50`)).toEqual([
        {
          accion: "RECIBIR",
          observacion: null,
          renglones: [{ articuloId: 11, cantidadRecibida: 11 }, { articuloId: 12, cantidadRecibida: 4.355 }],
        },
      ]),
    );
  });

  it("desde una tercera sucursal, o sin permiso, no hay botones para operar", async () => {
    sesion({ sucursal: "3", admin: true });
    montar(<TransferenciaDetalle id={50} />);
    await titulo();
    expect(llamadas.some((l) => l.url.endsWith("Id=50&todas=true"))).toBe(true);
    for (const b of ["Recibir", "Anular"]) sinBoton(b);
    expect(screen.getByText(/tener activa la sucursal Local Centro/)).toBeInTheDocument();
    cleanup();
    sesion({ sucursal: "2", permisos: ["transferencias:get"] });
    montar(<TransferenciaDetalle id={50} />);
    await titulo();
    for (const b of ["Recibir", "Anular"]) sinBoton(b);
  });

  it("recibida con diferencias: enviada, recibida y lo que falta", async () => {
    respuestas[`GET ${BASE}`] = {
      body: {
        data: transferencia({
          estado: "RECIBIDA", conDiferencias: true, observacionRecepcion: "Una rota",
          recepcion: { usuario: "Diego", fecha: "2026-12-23T15:00:00Z" },
          renglones: [{ ...yerba, enviada: 12, recibida: 11, diferencia: 1 }],
        }),
      },
    };
    montar(<TransferenciaDetalle id={50} />);
    await titulo();
    expect(screen.getByTestId("renglon-11")).toHaveTextContent(/12.*11.*Falta 1/);
    expect(screen.getByText("Con diferencias")).toBeInTheDocument();
    expect(screen.getByText("Una rota", { exact: false })).toBeInTheDocument();
    sinBoton("Anular");
  });

  it("el borrador se edita en el origen; sin permiso solo se ve", async () => {
    respuestas[`GET ${BASE}`] = { body: { data: transferencia({ estado: "BORRADOR", envio: null }) } };
    const user = montar(<TransferenciaDetalle id={50} />);
    expect((await screen.findByLabelText<HTMLInputElement>("Cantidad de Queso")).value).toBe("4,355");
    await waitFor(() => expect(screen.getByLabelText("Buscar artículo")).toBeEnabled());
    await user.click(boton("Guardar borrador"));
    await waitFor(() => expect(cuerpos(`PATCH ${BASE}/50`)[0]).toMatchObject({ accion: "EDITAR", sucursalDestinoId: 2 }));
    expect(cuerpos(`POST ${BASE}`)).toEqual([]);
    cleanup();
    sesion({ permisos: ["transferencias:get"] });
    montar(<TransferenciaDetalle id={50} />);
    await titulo();
    for (const b of ["Enviar", "Guardar borrador", "Anular"]) sinBoton(b);
  });
});
