/**
 * "Buscar proveedor por CUIT" y "Solicitar ser cliente" (SPEC-PROV-003, D6, D7, D13, D14).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BuscarProveedorModal } from "./BuscarProveedorModal";
import {
  llamadas,
  renderConQuery,
  respuestaError,
  respuestaJson,
  simularApi,
  type RutaSimulada,
} from "./test-utils";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});

const proveedor = {
  tenantId: 7,
  razonSocial: "Distribuidora Norte S.R.L.",
  nombreFantasia: "Norte",
  logo: null,
  localidad: "Córdoba",
  descripcion: "Mayorista de almacén y limpieza",
};

const sugerido = {
  id: 55,
  razonSocial: "Distribuidora Norte (mi proveedor)",
  cuit: "30712345678",
  mail: "norte@proveedor.test",
  proveedorTenantId: null,
};

const buscar = (cuit: string, cuerpo: unknown, status = 200): RutaSimulada => (url) =>
  url.startsWith(`/api/marketplace/proveedores/buscar?cuit=${cuit}`)
    ? respuestaJson(cuerpo, status)
    : undefined;

const postVinculo = (respuesta: () => Promise<unknown>): RutaSimulada => (url, init) =>
  url === "/api/marketplace/vinculos" && init?.method === "POST" ? respuesta() : undefined;

function abrir() {
  const onOpenChange = vi.fn();
  renderConQuery(<BuscarProveedorModal isOpen onOpenChange={onOpenChange} />);
  return onOpenChange;
}

async function escribirYBuscar(cuit = "30-71234567-8") {
  fireEvent.change(screen.getByRole("textbox", { name: /cuit del proveedor/i }), { target: { value: cuit } });
  fireEvent.click(screen.getByRole("button", { name: /^buscar$/i }));
}

/** Espera a que lleguen las sucursales (el placeholder deja de decir "Cargando"). */
async function esperarSucursales() {
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /sucursal de entrega/i })).toHaveTextContent(
      /elegí la sucursal/i,
    ),
  );
}

/** Abre un Select de HeroUI por su etiqueta y elige una opción. */
async function elegir(etiqueta: RegExp, opcion: string) {
  fireEvent.click(screen.getByRole("button", { name: etiqueta }));
  const lista = await screen.findByRole("listbox");
  fireEvent.click(await within(lista).findByText(opcion));
}

describe("BuscarProveedorModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("'Buscar' queda deshabilitado hasta tener 11 dígitos (con guiones o sin ellos)", () => {
    simularApi();
    abrir();
    const boton = screen.getByRole("button", { name: /^buscar$/i });
    expect(boton).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: /cuit del proveedor/i }), { target: { value: "30-7123" } });
    expect(boton).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: /cuit del proveedor/i }), {
      target: { value: "30-71234567-8" },
    });
    expect(boton).toBeEnabled();
  });

  it("busca con el CUIT solo con dígitos y muestra el perfil del proveedor", async () => {
    const fetchMock = simularApi(
      buscar("30712345678", { proveedor, vinculo: null, proveedoresLocalesSugeridos: [] }),
    );
    abrir();
    await escribirYBuscar("30-71234567-8");

    expect(await screen.findByText("Norte")).toBeInTheDocument();
    expect(screen.getByText("Distribuidora Norte S.R.L.")).toBeInTheDocument();
    expect(screen.getByText("Córdoba")).toBeInTheDocument();
    expect(screen.getByText("Mayorista de almacén y limpieza")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /solicitar ser cliente/i })).toBeInTheDocument();
    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls).toContain("/api/marketplace/proveedores/buscar?cuit=30712345678");
  });

  it("sin resultado muestra 'No encontramos un proveedor con ese CUIT'", async () => {
    simularApi(buscar("30712345678", { proveedor: null }));
    abrir();
    await escribirYBuscar();

    expect(
      await screen.findByText(/no encontramos un proveedor con ese cuit/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /solicitar ser cliente/i })).toBeNull();
  });

  it("si el límite de búsquedas se pasó, muestra el aviso de la API", async () => {
    simularApi(
      (url) =>
        url.startsWith("/api/marketplace/proveedores/buscar")
          ? respuestaError(429, "Demasiadas búsquedas de proveedores", { reintentarEnSeg: 30 }, "RATE_LIMIT")
          : undefined,
    );
    abrir();
    await escribirYBuscar();
    expect(await screen.findByRole("alert")).toHaveTextContent("Demasiadas búsquedas de proveedores");
  });

  it("con un vínculo aprobado muestra el estado y no ofrece solicitar", async () => {
    simularApi(
      buscar("30712345678", {
        proveedor,
        vinculo: { id: 3, estado: "APROBADO", motivoEstado: null },
        proveedoresLocalesSugeridos: [],
      }),
    );
    abrir();
    await escribirYBuscar();
    expect(await screen.findByText("Vinculado")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /solicitar ser cliente/i })).toBeNull();
  });

  it("con un vínculo suspendido muestra el motivo", async () => {
    simularApi(
      buscar("30712345678", {
        proveedor,
        vinculo: { id: 3, estado: "SUSPENDIDO", motivoEstado: "Deuda vencida" },
        proveedoresLocalesSugeridos: [],
      }),
    );
    abrir();
    await escribirYBuscar();
    expect(await screen.findByText("Suspendido: Deuda vencida")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /solicitar ser cliente/i })).toBeNull();
  });

  it("un vínculo rechazado o cancelado se puede volver a solicitar", async () => {
    simularApi(
      buscar("30712345678", {
        proveedor,
        vinculo: { id: 3, estado: "RECHAZADO", motivoEstado: null },
        proveedoresLocalesSugeridos: [],
      }),
    );
    abrir();
    await escribirYBuscar();
    expect(await screen.findByText("Rechazado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /solicitar ser cliente/i })).toBeInTheDocument();
  });

  it("solicita con la sucursal, el mensaje y el proveedor local sugerido", async () => {
    const fetchMock = simularApi(
      buscar("30712345678", {
        proveedor,
        vinculo: null,
        proveedoresLocalesSugeridos: [sugerido],
      }),
      postVinculo(() => respuestaJson({ vinculo: { id: 9, estado: "PENDIENTE" } }, 201)),
    );
    const onOpenChange = abrir();
    await escribirYBuscar();
    fireEvent.click(await screen.findByRole("button", { name: /solicitar ser cliente/i }));

    // El proveedor sugerido viene elegido de entrada
    expect(await screen.findByRole("radio", { name: /distribuidora norte \(mi proveedor\)/i })).toBeChecked();
    const enviar = screen.getByRole("button", { name: /enviar solicitud/i });
    expect(enviar).toBeDisabled();

    await esperarSucursales();
    await elegir(/sucursal de entrega/i, "Sucursal Norte");
    fireEvent.change(screen.getByLabelText(/mensaje para el proveedor/i), {
      target: { value: "Somos el almacén de la esquina" },
    });
    await waitFor(() => expect(enviar).toBeEnabled());
    fireEvent.click(enviar);

    await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(1));
    const [url, init] = llamadas(fetchMock, "POST")[0];
    expect(url).toBe("/api/marketplace/vinculos");
    expect(JSON.parse(init.body)).toEqual({
      proveedorTenantId: 7,
      sucursalEntregaId: 2,
      mensaje: "Somos el almacén de la esquina",
      proveedorLocal: { proveedorId: 55 },
    });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ color: "success" })),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("solo ofrece las sucursales activas", async () => {
    simularApi(
      buscar("30712345678", { proveedor, vinculo: null, proveedoresLocalesSugeridos: [] }),
    );
    abrir();
    await escribirYBuscar();
    fireEvent.click(await screen.findByRole("button", { name: /solicitar ser cliente/i }));
    await esperarSucursales();
    fireEvent.click(screen.getByRole("button", { name: /sucursal de entrega/i }));
    const lista = await screen.findByRole("listbox");
    expect(await within(lista).findByText("Casa Central")).toBeInTheDocument();
    expect(within(lista).getByText("Sucursal Norte")).toBeInTheDocument();
    expect(within(lista).queryByText("Sucursal Cerrada")).toBeNull();
  });

  it("si al proveedor le faltan datos, los pide y reintenta con 'crear'", async () => {
    let intentos = 0;
    const fetchMock = simularApi(
      buscar("30712345678", { proveedor, vinculo: null, proveedoresLocalesSugeridos: [] }),
      (url) =>
        url.startsWith("/api/localidades")
          ? respuestaJson([
              {
                Id: 321,
                Descripcion: "Río Cuarto",
                Departamento: { Descripcion: "Río Cuarto", Provincia: { Descripcion: "Córdoba" } },
              },
            ])
          : undefined,
      (url) =>
        url === "/api/condiciones-iva"
          ? respuestaJson([
              { id: 1, descripcion: "Responsable Inscripto" },
              { id: 2, descripcion: "Monotributista" },
            ])
          : undefined,
      postVinculo(() => {
        intentos += 1;
        return intentos === 1
          ? respuestaError(400, "Completá el mail, la localidad y la condición IVA del proveedor", {
              faltan: ["mail", "localidadId", "condicionIvaId"],
            })
          : respuestaJson({ vinculo: { id: 9, estado: "PENDIENTE" } }, 201);
      }),
    );
    abrir();
    await escribirYBuscar();
    fireEvent.click(await screen.findByRole("button", { name: /solicitar ser cliente/i }));

    // Sin sugeridos arranca en "crear proveedor nuevo"
    expect(await screen.findByRole("radio", { name: /crear proveedor nuevo/i })).toBeChecked();
    await esperarSucursales();
    await elegir(/sucursal de entrega/i, "Casa Central");
    // Todavía no se pide nada del proveedor
    expect(screen.queryByLabelText(/mail del proveedor/i)).toBeNull();

    const enviar = screen.getByRole("button", { name: /enviar solicitud/i });
    await waitFor(() => expect(enviar).toBeEnabled());
    fireEvent.click(enviar);

    // Primer intento: sin datos extra
    await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(1));
    expect(JSON.parse(llamadas(fetchMock, "POST")[0][1].body).proveedorLocal).toEqual({ crear: {} });

    // La API dijo qué falta: aparecen los tres campos y el mensaje
    const mail = await screen.findByLabelText(/mail del proveedor/i);
    expect(screen.getByRole("alert")).toHaveTextContent(/completá el mail, la localidad/i);
    expect(screen.getByRole("combobox", { name: /localidad/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /condición frente al iva/i })).toBeInTheDocument();
    // Hasta completar todo, no se puede reenviar
    expect(screen.getByRole("button", { name: /enviar solicitud/i })).toBeDisabled();

    fireEvent.change(mail, { target: { value: "ventas@norte.test" } });
    await elegir(/condición frente al iva/i, "Monotributista");
    const localidad = screen.getByRole("combobox", { name: /localidad/i });
    await userEvent.type(localidad, "Río");
    fireEvent.click(await screen.findByText("Río Cuarto", {}, { timeout: 3000 }));

    await waitFor(() => expect(screen.getByRole("button", { name: /enviar solicitud/i })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /enviar solicitud/i }));

    await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(2));
    expect(JSON.parse(llamadas(fetchMock, "POST")[1][1].body)).toEqual({
      proveedorTenantId: 7,
      sucursalEntregaId: 1,
      proveedorLocal: {
        crear: { mail: "ventas@norte.test", localidadId: 321, condicionIvaId: 2 },
      },
    });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ color: "success" })),
    );
  });

  it("muestra el aviso de D14 cuando la tienda no cargó su CUIT", async () => {
    simularApi(
      buscar("30712345678", { proveedor, vinculo: null, proveedoresLocalesSugeridos: [] }),
      postVinculo(() =>
        respuestaError(
          400,
          "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores",
        ),
      ),
    );
    abrir();
    await escribirYBuscar();
    fireEvent.click(await screen.findByRole("button", { name: /solicitar ser cliente/i }));
    await esperarSucursales();
    await elegir(/sucursal de entrega/i, "Casa Central");
    const enviar = screen.getByRole("button", { name: /enviar solicitud/i });
    await waitFor(() => expect(enviar).toBeEnabled());
    fireEvent.click(enviar);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores",
    );
    // No pide datos del proveedor: era otro tipo de error
    expect(screen.queryByLabelText(/mail del proveedor/i)).toBeNull();
    expect(addToast).not.toHaveBeenCalled();
  });
});
