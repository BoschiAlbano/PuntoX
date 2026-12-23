// @vitest-environment node
/**
 * Impresión de la hoja de carga (SPEC-PROV-008, T10): permiso, tipo de comercio, multi-tenant (R8),
 * formatos y tipo de contenido. Mocks: getAuthContext (respeta `tipoComercio`) y los datos de la hoja;
 * el PDF y el HTML se generan de verdad; handleError real.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext, type TipoComercio } from "@/lib/auth/getAuthUser";
import { datosHojaDeCarga } from "@/lib/entregas/hoja";
import { hojaDePrueba } from "@/lib/entregas/pdf/hojaDePrueba";
import { textoDelPdf } from "@/test/pdfTexto";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { __cliente: true } }));
vi.mock("@/lib/entregas/hoja", () => ({ datosHojaDeCarga: vi.fn() }));

function sesion(tipo: TipoComercio = "PROVEEDOR") {
  vi.mocked(getAuthContext).mockImplementation((async (opciones?: { tipoComercio?: TipoComercio }) => {
    if (opciones?.tipoComercio && opciones.tipoComercio !== tipo) {
      throw createError.forbidden("Esta función es solo para proveedores");
    }
    return { tenantId: 7, usuarioId: 3, sucursalId: 0, tipoComercio: tipo };
  }) as never);
}

const pedir = (id = "3", query = "") =>
  GET(new NextRequest(`http://localhost/api/portal-proveedor/entregas/cargas/${id}/imprimir${query}`), {
    params: Promise.resolve({ id }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  sesion();
  vi.mocked(datosHojaDeCarga).mockResolvedValue(hojaDePrueba());
});

describe("GET /api/portal-proveedor/entregas/cargas/[id]/imprimir", () => {
  it("por defecto responde el PDF A4, inline y con el nombre de la hoja", async () => {
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe('inline; filename="hoja-de-carga-15.pdf"');
    const pdf = Buffer.from(await res.arrayBuffer());
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const texto = textoDelPdf(pdf);
    expect(texto).toContain("Hoja de carga N.º 15");
    expect(texto).toContain("Cobrar $124.630");
  });

  it("?formato=ticket responde la página HTML de 80 mm", async () => {
    const res = await pedir("3", "?formato=ticket");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("size: 80mm auto");
    expect(html).toContain("Cobrar $124.630");
  });

  it("toma el comercio de la sesión y pasa carga y orden a los datos", async () => {
    await pedir("3", "?formato=a4&orden=ubicacion");
    expect(datosHojaDeCarga).toHaveBeenCalledWith(expect.anything(), {
      tenantId: 7,
      repartoId: 3n,
      orden: "ubicacion",
    });
  });

  it("sin orden usa 'rubro' y los parámetros vacíos cuentan como no enviados", async () => {
    await pedir("3", "?formato=&orden=");
    expect(datosHojaDeCarga).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ orden: "rubro" }));
  });

  it("pide entregas:get y tipo PROVEEDOR", async () => {
    await pedir();
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.ENTREGAS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("una carga de otro comercio responde 404 y no genera nada", async () => {
    vi.mocked(datosHojaDeCarga).mockRejectedValue(createError.notFound("Carga no encontrada"));
    const res = await pedir("999");
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).not.toContain("pdf");
  });

  it("un id que no es un número responde 404 sin leer datos", async () => {
    const res = await pedir("abc");
    expect(res.status).toBe(404);
    expect(datosHojaDeCarga).not.toHaveBeenCalled();
  });

  it("formato inválido responde 400", async () => {
    const res = await pedir("3", "?formato=docx");
    expect(res.status).toBe(400);
    expect(datosHojaDeCarga).not.toHaveBeenCalled();
  });

  it("orden inválido responde 400", async () => {
    const res = await pedir("3", "?orden=precio");
    expect(res.status).toBe(400);
    expect(datosHojaDeCarga).not.toHaveBeenCalled();
  });

  it("una tienda recibe 403", async () => {
    sesion("TIENDA");
    const res = await pedir();
    expect(res.status).toBe(403);
    expect(datosHojaDeCarga).not.toHaveBeenCalled();
  });

  it("sin permiso responde 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await pedir();
    expect(res.status).toBe(403);
    expect(datosHojaDeCarga).not.toHaveBeenCalled();
  });
});
