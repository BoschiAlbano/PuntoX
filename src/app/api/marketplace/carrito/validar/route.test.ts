/**
 * Tests de POST /api/marketplace/carrito/validar (SPEC-PROV-005, D3, R2, R4).
 * getAuthContext, Prisma y `validarCarrito` se mockean; Zod y handleError son reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { validarCarrito } from "@/lib/pedidos/carrito";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import prisma from "@/DB/prisma";
import { POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("@/lib/pedidos/carrito", () => ({ validarCarrito: vi.fn() }));

const URL = "http://localhost/api/marketplace/carrito/validar";
const post = (body: unknown) =>
  new NextRequest(URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const RESULTADO = {
  proveedor: { id: 9, nombre: "Norte" },
  renglones: [],
  total: 0,
  percepcionEstimada: null,
  montoMinimo: 100000,
  faltante: 100000,
  puedeEnviar: false,
  motivoNoEnviar: "Agregá artículos al carrito",
};

describe("POST /api/marketplace/carrito/validar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 3 } as never);
    vi.mocked(validarCarrito).mockResolvedValue(RESULTADO as never);
  });

  it("pide marketplace:get y tipo TIENDA", async () => {
    await POST(post({ proveedorId: 9, renglones: [] }));

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
  });

  it("valida con la tienda de la sesión y devuelve lo que arma el carrito", async () => {
    const res = await POST(
      post({ proveedorId: 9, renglones: [{ articuloId: 5, cantidad: 12 }] }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(RESULTADO);
    expect(validarCarrito).toHaveBeenCalledWith(prisma, {
      tiendaTenantId: 7,
      proveedorId: 9,
      renglones: [{ articuloId: 5, cantidad: 12 }],
    });
  });

  it("acepta ids como texto y un carrito vacío", async () => {
    const res = await POST(post({ proveedorId: "9", renglones: [] }));

    expect(res.status).toBe(200);
    expect(vi.mocked(validarCarrito).mock.calls[0][1]).toMatchObject({
      proveedorId: 9,
      renglones: [],
    });
  });

  it("el comercio sale de la sesión: un tenantId en el body se rechaza y no se valida", async () => {
    const res = await POST(post({ proveedorId: 9, renglones: [], tiendaTenantId: 99 }));

    expect(res.status).toBe(400);
    expect(validarCarrito).not.toHaveBeenCalled();
  });

  it("R2: un precio o total en el body se rechaza y no se valida", async () => {
    const conPrecio = await POST(
      post({ proveedorId: 9, renglones: [{ articuloId: 5, cantidad: 1, precio: 1 }] }),
    );
    const conTotal = await POST(post({ proveedorId: 9, renglones: [], total: 1 }));

    expect(conPrecio.status).toBe(400);
    expect(conTotal.status).toBe(400);
    expect(validarCarrito).not.toHaveBeenCalled();
  });

  it.each([
    ["sin proveedor", { renglones: [] }],
    ["cantidad en cero", { proveedorId: 9, renglones: [{ articuloId: 5, cantidad: 0 }] }],
    ["cantidad decimal", { proveedorId: 9, renglones: [{ articuloId: 5, cantidad: 1.5 }] }],
    [
      "artículos repetidos",
      {
        proveedorId: 9,
        renglones: [
          { articuloId: 5, cantidad: 1 },
          { articuloId: 5, cantidad: 2 },
        ],
      },
    ],
    ["renglones que no son lista", { proveedorId: 9, renglones: "x" }],
  ])("%s responde 400 y no valida", async (_nombre, body) => {
    const res = await POST(post(body));

    expect(res.status).toBe(400);
    expect(validarCarrito).not.toHaveBeenCalled();
  });

  it("un body que no es JSON responde 400", async () => {
    const res = await POST(post("no es json"));

    expect(res.status).toBe(400);
    expect(validarCarrito).not.toHaveBeenCalled();
  });

  it("sin vínculo con el proveedor responde 404", async () => {
    vi.mocked(validarCarrito).mockRejectedValue(createError.notFound("Proveedor no encontrado"));

    const res = await POST(post({ proveedorId: 9, renglones: [] }));

    expect(res.status).toBe(404);
  });

  it("un vínculo que no deja pedir responde 409", async () => {
    vi.mocked(validarCarrito).mockRejectedValue(
      createError.conflict("El vínculo está suspendido"),
    );

    const res = await POST(post({ proveedorId: 9, renglones: [] }));

    expect(res.status).toBe(409);
  });

  it("un proveedor recibe 403 y no se valida", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para tiendas"),
    );

    const res = await POST(post({ proveedorId: 9, renglones: [] }));

    expect(res.status).toBe(403);
    expect(validarCarrito).not.toHaveBeenCalled();
  });

  describe("fecha de entrega (SPEC-PROV-007 D7, R3)", () => {
    it("pasa la sucursal y la forma de entrega que está eligiendo la tienda", async () => {
      const res = await POST(
        post({ proveedorId: 9, renglones: [], sucursalEntregaId: "5", formaEntrega: "RETIRO" }),
      );

      expect(res.status).toBe(200);
      expect(vi.mocked(validarCarrito).mock.calls[0][1]).toMatchObject({
        tiendaTenantId: 7,
        proveedorId: 9,
        sucursalEntregaId: 5,
        formaEntrega: "RETIRO",
      });
    });

    it("sin ellas, no manda nada (el carrito usa la sucursal del vínculo y el reparto)", async () => {
      await POST(post({ proveedorId: 9, renglones: [] }));

      const params = vi.mocked(validarCarrito).mock.calls[0][1];
      expect(params.sucursalEntregaId).toBeUndefined();
      expect(params.formaEntrega).toBeUndefined();
    });

    it("devuelve la entrega que arma el carrito", async () => {
      const entrega = {
        fecha: "2026-12-11",
        tipo: "ZONA",
        texto: "Si pedís antes de las 18 h, te llega el viernes 11/12",
        zonaNombre: "Centro",
      };
      vi.mocked(validarCarrito).mockResolvedValue({ ...RESULTADO, entrega } as never);

      const res = await POST(post({ proveedorId: 9, renglones: [] }));

      expect((await res.json()).entrega).toEqual(entrega);
    });

    it.each([
      ["una fecha", { fechaEntrega: "2026-12-11" }],
      ["una fecha estimada", { FechaEntregaEstimada: "2026-12-11" }],
      ["una zona", { zonaRepartoId: 7 }],
      ["una forma de entrega inválida", { formaEntrega: "ENVIO" }],
      ["una sucursal inválida", { sucursalEntregaId: -1 }],
    ])("%s en el body se rechaza (400) y no se valida", async (_nombre, extra) => {
      const res = await POST(post({ proveedorId: 9, renglones: [], ...extra }));

      expect(res.status).toBe(400);
      expect(validarCarrito).not.toHaveBeenCalled();
    });

    it("una sucursal que no es de la tienda responde 400 (lo resuelve el carrito)", async () => {
      vi.mocked(validarCarrito).mockRejectedValue(createError.validation("La sucursal de entrega no es válida"));

      const res = await POST(post({ proveedorId: 9, renglones: [], sucursalEntregaId: 99 }));

      expect(res.status).toBe(400);
    });
  });
});
