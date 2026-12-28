/** Ubicación propuesta (SPEC-CALLE-001 D9, C1, PD12, R1). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET, POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: { configuracion: { findFirst: vi.fn() }, perfilProveedor: { findUnique: vi.fn() }, localidad: { findUnique: vi.fn() } },
}));
const fetchMock = vi.fn();
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({ ModuloPreventaActivo: true } as never);
  vi.mocked(prisma.localidad.findUnique).mockResolvedValue({
    Descripcion: "Bahía Blanca", Departamento: { Provincia: { Descripcion: "Buenos Aires" } },
  } as never);
});
afterEach(() => vi.unstubAllGlobals());

describe("GET centro del mapa", () => {
  const get = () => GET(new NextRequest("http://localhost/api"));
  const en = (Descripcion: string) => ({
    Descripcion, Departamento: { Descripcion: "Capital", Provincia: { Descripcion: "Tucumán" } },
  });
  const datos = (configuracion: unknown, deposito: unknown) => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ Localidad: configuracion } as never);
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      ModuloPreventaActivo: true, DepositoPedidos: { Localidad: deposito },
    } as never);
  };
  beforeEach(() => {
    fetchMock.mockResolvedValue({
      ok: true, json: async () => ({ localidades: [{ nombre: "x", centroide: { lat: -26.83, lon: -65.2 } }] }),
    });
  });

  it("usa la localidad de Configuración de su comercio", async () => {
    datos(en("Yerba Buena"), en("Tafí Viejo"));
    expect(await (await get()).json()).toEqual({ centro: { latitud: -26.83, longitud: -65.2 } });
    expect(fetchMock.mock.calls[0][0]).toContain("Yerba+Buena");
    expect(vi.mocked(prisma.configuracion.findFirst).mock.calls[0][0]?.where).toEqual({ TenantId: BigInt(7) });
  });

  it("si no la cargó, la del depósito; sin ninguna, null y sin salir a la red", async () => {
    datos(null, en("Tafí Viejo"));
    await get();
    expect(fetchMock.mock.calls[0][0]).toContain("Taf%C3%AD+Viejo");
    fetchMock.mockClear();
    datos(null, null);
    expect(await (await get()).json()).toEqual({ centro: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("si Georef no responde, null y no un error; con el módulo apagado, 403", async () => {
    datos(en("Yerba Buena"), null);
    fetchMock.mockRejectedValue(new Error("red"));
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ centro: null });
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    expect((await get()).status).toBe(403);
  });
});

describe("POST ubicación", () => {
  it("lee un link de Google Maps sin salir a la red", async () => {
    const res = await post({ link: "https://www.google.com/maps?q=-38.7183,-62.2663" });
    expect(await res.json()).toEqual({ opciones: [{ etiqueta: "Google Maps", latitud: -38.7183, longitud: -62.2663 }] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("400 con otro sitio, y no lo abre", async () => {
    expect((await post({ link: "http://169.254.169.254/latest" })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("busca la dirección con la localidad del catálogo", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ direcciones: [{ nomenclatura: "ALSINA 150", ubicacion: { lat: -38.7, lon: -62.2 } }] }) });
    const res = await post({ direccion: "Alsina 150", localidadId: 4 });
    expect((await res.json()).opciones).toEqual([{ etiqueta: "ALSINA 150", latitud: -38.7, longitud: -62.2 }]);
    expect(fetchMock.mock.calls[0][0]).toContain("Bah%C3%ADa+Blanca");
  });

  it("si el servicio no responde, lo dice y propone otra forma", async () => {
    fetchMock.mockRejectedValue(new Error("red"));
    const res = await post({ direccion: "Alsina 150", localidadId: 4 });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/pegá un link/);
  });

  it.each([{}, { link: "" }, { direccion: "x" }, { direccion: "Alsina 150", localidadId: 4, cliente: "Pepe" }])(
    "400 con %o", async (body) => expect((await post(body)).status).toBe(400),
  );

  it("403 con el módulo apagado", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    expect((await post({ link: "https://maps.app.goo.gl/x" })).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
