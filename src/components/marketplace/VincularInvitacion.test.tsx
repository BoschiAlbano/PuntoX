/**
 * Aceptar la invitación de un proveedor (SPEC-PROV-003, D4, D7, D13, D14, D16, R4, R5).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import VincularInvitacion from "./VincularInvitacion";
import {
  llamadas,
  renderConQuery,
  respuestaError,
  respuestaJson,
  simularApi,
  type RutaSimulada,
} from "./test-utils";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const URL_INVITACION = `/api/marketplace/invitaciones/${TOKEN}`;

const proveedor = {
  tenantId: 7,
  razonSocial: "Distribuidora Norte S.R.L.",
  nombreFantasia: "Norte",
  logo: null,
  localidad: "Córdoba",
  descripcion: "Mayorista de almacén",
};

const sugerido = {
  id: 55,
  razonSocial: "Distribuidora Norte (mi proveedor)",
  cuit: "30712345678",
  mail: "norte@proveedor.test",
  proveedorTenantId: null,
};

const vigente = (extra: Record<string, unknown> = {}) => ({
  valida: true,
  proveedor,
  venceEn: "2027-01-14T12:00:00.000Z",
  vinculo: null,
  proveedoresLocalesSugeridos: [sugerido],
  ...extra,
});

const verInvitacion = (cuerpo: unknown, status = 200): RutaSimulada => (url, init) =>
  url === URL_INVITACION && !init?.method ? respuestaJson(cuerpo, status) : undefined;

const aceptarInvitacion = (respuesta: () => Promise<unknown>): RutaSimulada => (url, init) =>
  url === URL_INVITACION && init?.method === "POST" ? respuesta() : undefined;

async function esperarSucursales() {
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /sucursal de entrega/i })).toHaveTextContent(
      /elegí la sucursal/i,
    ),
  );
}

async function elegirSucursal(nombre: string) {
  await esperarSucursales();
  fireEvent.click(screen.getByRole("button", { name: /sucursal de entrega/i }));
  const lista = await screen.findByRole("listbox");
  fireEvent.click(await within(lista).findByText(nombre));
}

describe("VincularInvitacion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("invitación inválida: muestra el texto de R5 y no deja aceptar", async () => {
    simularApi(
      verInvitacion({
        valida: false,
        mensaje: "La invitación venció o ya se usó. Pedile una nueva a tu proveedor",
      }),
    );
    renderConQuery(<VincularInvitacion token={TOKEN} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La invitación venció o ya se usó. Pedile una nueva a tu proveedor",
    );
    expect(screen.queryByRole("button", { name: /^aceptar$/i })).toBeNull();
  });

  it("un comercio proveedor ve 'Esta función es solo para tiendas' (R4)", async () => {
    simularApi(verInvitacion({ error: { code: "FORBIDDEN", message: "Esta función es solo para tiendas" } }, 403));
    renderConQuery(<VincularInvitacion token={TOKEN} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Esta función es solo para tiendas");
    expect(screen.queryByRole("button", { name: /^aceptar$/i })).toBeNull();
  });

  it("vigente: muestra al proveedor que invita y pide sucursal y proveedor local", async () => {
    simularApi(verInvitacion(vigente()));
    renderConQuery(<VincularInvitacion token={TOKEN} />);

    expect(
      await screen.findByRole("heading", { name: /norte te invita a comprarle por puntox/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("Distribuidora Norte S.R.L.")).toBeInTheDocument();
    expect(screen.getByText("Mayorista de almacén")).toBeInTheDocument();
    // La fecha de vencimiento va en hora argentina
    expect(screen.getByText(/vence el 14\/01\/2027/i)).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: /distribuidora norte \(mi proveedor\)/i }),
    ).toBeChecked();
    expect(screen.getByRole("button", { name: /^aceptar$/i })).toBeDisabled();
  });

  it("acepta con el proveedor local sugerido y queda APROBADO", async () => {
    const fetchMock = simularApi(
      verInvitacion(vigente()),
      aceptarInvitacion(() => respuestaJson({ vinculo: { id: 9, estado: "APROBADO" } })),
    );
    renderConQuery(<VincularInvitacion token={TOKEN} />);
    await screen.findByRole("heading", { name: /te invita/i });
    await elegirSucursal("Casa Central");
    const aceptar = screen.getByRole("button", { name: /^aceptar$/i });
    await waitFor(() => expect(aceptar).toBeEnabled());
    fireEvent.click(aceptar);

    await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(1));
    expect(JSON.parse(llamadas(fetchMock, "POST")[0][1].body)).toEqual({
      sucursalEntregaId: 1,
      proveedorLocal: { proveedorId: 55 },
    });
    expect(await screen.findByText(/¡listo! ya estás vinculado con norte/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /ir a mis proveedores/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores",
    );
    expect(screen.queryByRole("button", { name: /^aceptar$/i })).toBeNull();
  });

  it("con otro CUIT queda PENDIENTE: el proveedor tiene que confirmar", async () => {
    simularApi(
      verInvitacion(vigente()),
      aceptarInvitacion(() => respuestaJson({ vinculo: { id: 9, estado: "PENDIENTE" } })),
    );
    renderConQuery(<VincularInvitacion token={TOKEN} />);
    await screen.findByRole("heading", { name: /te invita/i });
    await elegirSucursal("Sucursal Norte");
    const aceptar = screen.getByRole("button", { name: /^aceptar$/i });
    await waitFor(() => expect(aceptar).toBeEnabled());
    fireEvent.click(aceptar);

    expect(
      await screen.findByText(/tu proveedor tiene que confirmar la vinculación/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/¡listo!/i)).toBeNull();
  });

  it.each(["APROBADO", "SUSPENDIDO", "BLOQUEADO"])(
    "con el vínculo %s dice 'Ya estás vinculado con este proveedor' y no hay botón",
    async (estado) => {
      simularApi(verInvitacion(vigente({ vinculo: { estado } })));
      renderConQuery(<VincularInvitacion token={TOKEN} />);
      expect(await screen.findByText("Ya estás vinculado con este proveedor.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^aceptar$/i })).toBeNull();
      expect(screen.getByRole("link", { name: /ir a mis proveedores/i })).toBeInTheDocument();
    },
  );

  it("con una solicitud pendiente igual deja aceptar y lo avisa", async () => {
    simularApi(verInvitacion(vigente({ vinculo: { estado: "PENDIENTE" } })));
    renderConQuery(<VincularInvitacion token={TOKEN} />);
    expect(await screen.findByText(/ya le enviaste una solicitud/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^aceptar$/i })).toBeInTheDocument();
  });

  it("si la API dice 'Ya estás vinculado' (D16), lo muestra y sigue en el formulario", async () => {
    simularApi(
      verInvitacion(vigente()),
      aceptarInvitacion(() =>
        respuestaError(409, "Ya estás vinculado con este proveedor", undefined, "CONFLICT"),
      ),
    );
    renderConQuery(<VincularInvitacion token={TOKEN} />);
    await screen.findByRole("heading", { name: /te invita/i });
    await elegirSucursal("Casa Central");
    const aceptar = screen.getByRole("button", { name: /^aceptar$/i });
    await waitFor(() => expect(aceptar).toBeEnabled());
    fireEvent.click(aceptar);
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya estás vinculado con este proveedor");
  });

  it("si faltan datos del proveedor los pide y reintenta con 'crear'", async () => {
    let intentos = 0;
    const fetchMock = simularApi(
      verInvitacion(vigente({ proveedoresLocalesSugeridos: [] })),
      (url) =>
        url === "/api/condiciones-iva"
          ? respuestaJson([{ id: 1, descripcion: "Responsable Inscripto" }])
          : undefined,
      aceptarInvitacion(() => {
        intentos += 1;
        return intentos === 1
          ? respuestaError(400, "Completá el mail y la condición IVA del proveedor", {
              faltan: ["mail", "condicionIvaId"],
            })
          : respuestaJson({ vinculo: { id: 9, estado: "APROBADO" } });
      }),
    );
    renderConQuery(<VincularInvitacion token={TOKEN} />);
    await screen.findByRole("heading", { name: /te invita/i });
    expect(screen.getByRole("radio", { name: /crear proveedor nuevo/i })).toBeChecked();
    await elegirSucursal("Casa Central");
    const aceptar = screen.getByRole("button", { name: /^aceptar$/i });
    await waitFor(() => expect(aceptar).toBeEnabled());
    fireEvent.click(aceptar);

    const mail = await screen.findByLabelText(/mail del proveedor/i);
    expect(screen.getByRole("button", { name: /condición frente al iva/i })).toBeInTheDocument();
    // No pide la localidad: esa sí la tiene el proveedor
    expect(screen.queryByRole("combobox", { name: /localidad/i })).toBeNull();
    expect(screen.getByRole("button", { name: /^aceptar$/i })).toBeDisabled();

    fireEvent.change(mail, { target: { value: "ventas@norte.test" } });
    fireEvent.click(screen.getByRole("button", { name: /condición frente al iva/i }));
    fireEvent.click(await within(await screen.findByRole("listbox")).findByText("Responsable Inscripto"));
    await waitFor(() => expect(screen.getByRole("button", { name: /^aceptar$/i })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /^aceptar$/i }));

    await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(2));
    expect(JSON.parse(llamadas(fetchMock, "POST")[1][1].body)).toEqual({
      sucursalEntregaId: 1,
      proveedorLocal: { crear: { mail: "ventas@norte.test", condicionIvaId: 1 } },
    });
    expect(await screen.findByText(/¡listo! ya estás vinculado con norte/i)).toBeInTheDocument();
  });

  it("muestra el aviso de D14 si la tienda no cargó su CUIT", async () => {
    simularApi(
      verInvitacion(vigente()),
      aceptarInvitacion(() =>
        respuestaError(
          400,
          "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores",
        ),
      ),
    );
    renderConQuery(<VincularInvitacion token={TOKEN} />);
    await screen.findByRole("heading", { name: /te invita/i });
    await elegirSucursal("Casa Central");
    const aceptar = screen.getByRole("button", { name: /^aceptar$/i });
    await waitFor(() => expect(aceptar).toBeEnabled());
    fireEvent.click(aceptar);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores",
    );
  });
});
