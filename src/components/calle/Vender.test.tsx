/**
 * "Vender" desde el teléfono (SPEC-CALLE-004 D4 a D7, §5.4, R7).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { dibujar, simularApi } from "@/components/portal-proveedor/preventa/pruebas";
import { useVentaCalleStore } from "@/store/useVentaCalle";
import { Marco } from "./Marco";
import { SoloPreventista } from "./SoloPreventista";
import { Vender } from "./Vender";

const { sesion, replace } = vi.hoisted(() => ({ sesion: { permisos: [] as string[] }, replace: vi.fn() }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ tenant: { Id: 1, Nombre: "Norte" }, user: { Id: 7 }, roles: [], permissions: sesion.permisos }),
}));
vi.mock("@/hooks/useMediosPago", () => ({ useMediosPago: () => ({ habilitados: [1, 3, 5] }) }));
vi.mock("next/navigation", () => {
  const router = { push: vi.fn(), replace };
  return { useRouter: () => router, usePathname: () => "/calle/vender" };
});
vi.setConfig({ testTimeout: 20_000 });

const VENDEDOR = ["calle_autoventa:get", "calle_autoventa:set"];
const libre = { contado: true, ctaCte: true, motivo: null, credito: 200000 };
const conDeuda = { contado: true, ctaCte: false, motivo: "Solo al contado: tiene $85.000 vencidos", credito: 0 };
const cliente = {
  id: 11, nombre: "Kiosco Sur", direccion: "Alsina 150", localidad: "Bahía Blanca", telefono: "291 4555555",
  sinRevisar: false, vencido: 0, condiciones: libre,
};
const pagina = (data: unknown[]) => ({ data, pagination: { total: data.length, page: 1, totalPages: 1 } });
const articulo = {
  id: 70, descripcion: "Gaseosa caja", unidad: { nombre: "Unidad", unidades: 1 }, cantidad: 1, precioLista: 12000,
  tramos: [{ cantidad: 1, precioUnitario: 12000 }], promocion: null, disponible: 0, enTuCarga: 20, problema: null, sePuedeVender: true,
};
const validado = (condiciones: object = libre, total = 12000) => ({
  puedeGuardar: true, errores: [], total, cliente: { id: 11, nombre: "Kiosco Sur" }, condiciones,
  renglones: [{ articuloId: 70, precioUnitario: 12000, precioLista: 12000, tramos: [{ cantidad: 1, precioUnitario: 12000, promocion: null }], subtotal: total, error: null }],
});
const hecha = {
  pedidoId: 5, numeroTexto: "PED-000005", cliente: "Kiosco Sur", total: 12000, remitoNumero: 52, repetida: false,
  cobro: { aplicadoId: 90, excedenteId: null, aplicado: 12000, excedente: 0 },
};
const carga = { entregaEnCalle: false, autoventa: true, carga: { id: 3, numero: 8, fechaSalida: "2026-12-30T12:00:00Z", renglones: [] } };

const respuestas = (cambios: Record<string, unknown> = {}) => ({
  "POST /autoventa?validar=true": validado(),
  "POST /enlace": { ruta: "/c/token" },
  "/autoventa/clientes": pagina([cliente]),
  "/autoventa?clienteId": { carga: { id: 3, numero: 8 }, articulos: [articulo], exactoId: null },
  "/api/calle/carga": carga,
  "/api/localidades": [{ Id: 4, Descripcion: "Bahía Blanca" }],
  "/api/condiciones-iva": [{ id: 1, descripcion: "Responsable Inscripto" }, { id: 5, descripcion: "Consumidor Final" }],
  "POST /api/calle/autoventa": hecha,
  ...cambios,
});
const abrir = (cambios: Record<string, unknown> = {}) => {
  // Lo que pisa va primero: la simulación usa la primera que coincide
  const api = simularApi({ "POST /autoventa?validar=true": validado(), ...cambios, ...respuestas(cambios) });
  dibujar(<Vender />);
  return { ...api, user: userEvent.setup() };
};
type Usuario = ReturnType<typeof userEvent.setup>;
const boton = (name: string | RegExp) => screen.getByRole("button", { name });
const elegirCliente = async (user: Usuario) => {
  await user.type(await screen.findByLabelText("Buscar cliente"), "kiosco");
  await user.click(await screen.findByRole("button", { name: /Kiosco Sur/ }));
};
const irAlCobro = async (user: Usuario) => {
  await elegirCliente(user);
  await user.click(await screen.findByRole("button", { name: "Sumar Gaseosa caja" }));
  await waitFor(() => expect(boton("Seguir al cobro")).toBeEnabled());
  await user.click(boton("Seguir al cobro"));
  await screen.findByRole("radiogroup", { name: "¿Cómo paga?" });
};
const ventas = (enviados: { url: string; cuerpo: unknown }[]) =>
  enviados.filter((e) => e.url.endsWith("/api/calle/autoventa")).map((e) => e.cuerpo as Record<string, unknown>);

beforeEach(() => {
  sesion.permisos = VENDEDOR;
  replace.mockReset();
  useVentaCalleStore.setState({ porCuenta: {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("cuándo se puede vender", () => {
  it("sin carga abierta, lo manda al depósito; apagada, lo dice", async () => {
    abrir({ "/api/calle/carga": { ...carga, carga: null } });
    expect(await screen.findByText("Pedí tu carga en el depósito para vender")).toBeInTheDocument();
    cleanup();
    abrir({ "/api/calle/carga": { ...carga, autoventa: false } });
    expect(await screen.findByText(/está apagada en este comercio/)).toBeInTheDocument();
  });

  it("la barra: quien solo vende ve Vender; un preventista, solo con la opción prendida", async () => {
    const secciones = () => within(screen.getByRole("navigation")).getAllByRole("link").map((l) => l.textContent);
    simularApi(respuestas());
    dibujar(<Marco>x</Marco>);
    expect(secciones()).toEqual(["Vender", "Rendición", "Más"]);
    cleanup();
    sesion.permisos = [...VENDEDOR, "calle_preventa:get"];
    dibujar(<Marco>x</Marco>);
    await waitFor(() => expect(secciones()).toEqual(["Ruta", "Clientes", "Vender", "Rendición", "Más"]));
    cleanup();
    simularApi({ "/api/calle/carga": { ...carga, autoventa: false } });
    dibujar(<Marco>x</Marco>);
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(secciones()).not.toContain("Vender");
  });

  it("quien solo vende va de la ruta a Vender, y ve su carga", () => {
    dibujar(<SoloPreventista>ruta</SoloPreventista>);
    expect(replace).toHaveBeenCalledWith("/calle/vender");
    dibujar(<SoloPreventista tambienVendedor>mi carga</SoloPreventista>);
    expect(screen.getByText("mi carga")).toBeInTheDocument();
  });
});

describe("la venta", () => {
  it("al contado: cobra el total, manda lo que vio y ofrece compartir los papeles", async () => {
    const { user, enviados } = abrir();
    await irAlCobro(user);
    expect(screen.getByLabelText("Efectivo")).toHaveValue("12000");
    await user.click(screen.getByRole("checkbox", { name: /papeles impresos/ }));
    await user.click(boton("Confirmar venta"));
    expect(await screen.findByText(/Venta registrada · Remito N.º 52/)).toBeInTheDocument();
    expect(ventas(enviados)).toEqual([
      {
        clave: expect.any(String), clienteId: 11, renglones: [{ articuloId: 70, cantidad: 1 }], condicion: "CONTADO",
        cobro: { monto: 12000, formasPago: [{ tipoPago: 1, monto: 12000 }] }, quierePapeles: true, totalVisto: 12000,
      },
    ]);
    expect(await screen.findByRole("link", { name: /Compartir remito/ })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Compartir recibo/ })).toBeInTheDocument();
    await user.click(boton("Hacer otra venta"));
    expect(await screen.findByLabelText("Buscar cliente")).toBeInTheDocument();
  });

  it("al contado con menos que el total, no envía", async () => {
    const { user, enviados } = abrir();
    await irAlCobro(user);
    await user.clear(screen.getByLabelText("Efectivo"));
    await user.type(screen.getByLabelText("Efectivo"), "10000");
    await user.click(boton("Confirmar venta"));
    expect(await screen.findByText(/Faltan.*2\.000.*para el total/)).toBeInTheDocument();
    expect(ventas(enviados)).toEqual([]);
  });

  it("con deuda vencida, cuenta corriente está desactivada y dice por qué", async () => {
    const { user } = abrir({
      "/autoventa/clientes": pagina([{ ...cliente, vencido: 85000, condiciones: conDeuda }]),
      "POST /autoventa?validar=true": validado(conDeuda),
    });
    await irAlCobro(user);
    expect(screen.getByRole("radio", { name: "Cuenta corriente" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Contado" })).toBeChecked();
    expect(screen.getByText("Solo al contado: tiene $85.000 vencidos")).toBeInTheDocument();
  });

  it("a cuenta corriente va sin cobro, o con la parte que pagó", async () => {
    const { user, enviados } = abrir({ "POST /api/calle/autoventa": { ...hecha, cobro: null } });
    await irAlCobro(user);
    await user.click(screen.getByRole("radio", { name: "Cuenta corriente" }));
    expect(screen.queryByLabelText("Efectivo")).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "Me paga una parte ahora" }));
    expect(screen.getByLabelText("Efectivo")).toHaveValue("");
    await user.type(screen.getByLabelText("Efectivo"), "5000");
    await user.click(boton("Confirmar venta"));
    await screen.findByText(/Venta registrada/);
    expect(ventas(enviados)[0]).toMatchObject({ condicion: "CTA_CTE", cobro: { monto: 5000 } });
    expect(screen.queryByText(/Compartir recibo/)).toBeNull();
  });

  it("no deja pasar lo que le queda en la carga", async () => {
    const { user } = abrir({ "/autoventa?clienteId": { carga: { id: 3, numero: 8 }, articulos: [{ ...articulo, enTuCarga: 1 }], exactoId: null } });
    await elegirCliente(user);
    await user.click(await screen.findByRole("button", { name: "Sumar Gaseosa caja" }));
    expect(boton("Sumar Gaseosa caja")).toBeDisabled();
  });
});

describe("sin señal (R7)", () => {
  /** El primer envío de la venta se corta; los demás contestan. */
  const cortar = (fetchMock: ReturnType<typeof abrir>["fetchMock"], error: unknown = new TypeError("sin red")) => {
    const real = fetchMock.getMockImplementation()!;
    let cortado = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const respuesta = await real(url, init);
      if (cortado || !url.endsWith("/api/calle/autoventa")) return respuesta;
      cortado = true;
      if (error instanceof Error) throw error;
      return error as typeof respuesta;
    });
  };

  it("reintenta lo mismo con la misma clave, también al volver a abrir la pantalla", async () => {
    const { user, enviados, fetchMock } = abrir();
    cortar(fetchMock);
    await irAlCobro(user);
    await user.click(boton("Confirmar venta"));
    expect(await screen.findByText("No sabemos si la venta llegó")).toBeInTheDocument();
    cleanup();
    dibujar(<Vender />);
    expect(await screen.findByText("No sabemos si la venta llegó")).toBeInTheDocument();
    expect(screen.queryByLabelText("Buscar cliente")).toBeNull();
    await user.click(boton("Reintentar"));
    expect(await screen.findByText(/Venta registrada/)).toBeInTheDocument();
    const [primera, segunda] = ventas(enviados);
    expect(segunda).toEqual(primera);
  });

  it("un reintento que choca con el envío anterior sigue sin confirmar", async () => {
    const { user, fetchMock } = abrir();
    cortar(fetchMock);
    await irAlCobro(user);
    await user.click(boton("Confirmar venta"));
    await screen.findByText("No sabemos si la venta llegó");
    cortar(fetchMock, {
      ok: false, status: 409, json: async () => ({ error: { message: "Otra operación está en curso", details: { motivo: "CONCURRENCIA" } } }),
    });
    await user.click(boton("Reintentar"));
    expect(await screen.findByText("Otra operación está en curso")).toBeInTheDocument();
    expect(screen.getByText("No sabemos si la venta llegó")).toBeInTheDocument();
  });

  it("si cambió el total no se guardó: lo dice y se puede volver a confirmar", async () => {
    const { user, fetchMock } = abrir();
    cortar(fetchMock, {
      ok: false, status: 409, json: async () => ({ error: { code: "PRECIOS_CAMBIARON", message: "El total ahora es $13.000", details: {} } }),
    });
    await irAlCobro(user);
    await user.click(boton("Confirmar venta"));
    expect(await screen.findByText("El total ahora es $13.000")).toBeInTheDocument();
    await waitFor(() => expect(boton("Confirmar venta")).toBeEnabled());
  });
});

describe("cliente nuevo", () => {
  const llenar = async (user: Usuario) => {
    await user.click(await screen.findByRole("button", { name: "Cliente nuevo" }));
    await user.type(screen.getByLabelText("Nombre del negocio o la persona"), "Kiosco Sur");
    await user.type(screen.getByLabelText("Dirección"), "Alsina 150");
    await user.type(screen.getByLabelText("Localidad"), "Bah");
    await user.click(await screen.findByRole("button", { name: /Bahía Blanca/ }));
  };
  const rechazar = (fetchMock: ReturnType<typeof abrir>["fetchMock"], motivo: string) => {
    const real = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const respuesta = await real(url, init);
      if (init?.method !== "POST" || !url.endsWith("/autoventa/clientes")) return respuesta;
      return {
        ok: false, status: 409,
        json: async () => ({ error: { message: "Ya existe Kiosco Sur", details: { motivo, cliente } } }),
      } as unknown as typeof respuesta;
    });
  };

  it("lo carga como Consumidor Final y sigue con la venta", async () => {
    const { user, enviados } = abrir({ "POST /autoventa/clientes": cliente });
    await llenar(user);
    await user.click(boton("Guardar y venderle"));
    expect(await screen.findByRole("button", { name: "Seguir al cobro" })).toBeInTheDocument();
    expect(enviados[0].cuerpo).toEqual({
      clave: expect.any(String), nombre: "Kiosco Sur", direccion: "Alsina 150", localidadId: 4, condicionIvaId: 5,
    });
  });

  it("si ya existe, ofrece venderle a ese", async () => {
    const { user, fetchMock } = abrir();
    rechazar(fetchMock, "YA_EXISTE");
    await llenar(user);
    await user.click(boton("Guardar y venderle"));
    await user.click(await screen.findByRole("button", { name: "Venderle a Kiosco Sur" }));
    expect(await screen.findByRole("button", { name: "Seguir al cobro" })).toBeInTheDocument();
  });

  it("si hay uno parecido, pregunta y se puede cargar igual", async () => {
    const { user, enviados, fetchMock } = abrir();
    rechazar(fetchMock, "PARECIDO");
    await llenar(user);
    await user.click(boton("Guardar y venderle"));
    await user.click(await screen.findByRole("button", { name: "Es otro: cargarlo igual" }));
    await waitFor(() => expect(enviados).toHaveLength(2));
    expect(enviados[1].cuerpo).toMatchObject({ confirmarParecido: true });
  });
});
