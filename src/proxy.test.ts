/**
 * Tests del proxy (SPEC-COMP-002, tarea 8): `/c/<token>` es público y no abre
 * ninguna otra ruta que empiece con "c" (como /clientes o /caja).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { createServerClient } = vi.hoisted(() => ({
  createServerClient: vi.fn(),
}));
vi.mock("@supabase/ssr", () => ({ createServerClient }));

// El proxy arma un setInterval al cargarse: no hace falta que corra en el test
vi.useFakeTimers();
const { proxy } = await import("./proxy");

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const pedir = (ruta: string) => proxy(new NextRequest(`http://localhost:3000${ruta}`));

describe("proxy: rutas públicas", () => {
  beforeEach(() => {
    createServerClient.mockReset();
    // Sin sesión
    createServerClient.mockReturnValue({
      auth: { getSession: async () => ({ data: { session: null } }) },
    });
  });

  it("deja pasar /c/<token> sin sesión y sin consultar a Supabase", async () => {
    const res = await pedir(`/c/${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it("deja pasar /invitacion/<token> sin sesión y sin consultar a Supabase (PROV-003)", async () => {
    const res = await pedir(`/invitacion/${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it.each(["/invitacion", "/invitaciones", "/compras/marketplace/vincular/abc", "/portal-proveedor/vinculos"])(
    "no deja pública la ruta %s: sin sesión redirige al login",
    async (ruta) => {
      const res = await pedir(ruta);
      expect(res.status).toBe(307);
      expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/signin");
    },
  );

  it.each(["/clientes", "/caja", "/comprobantes", "/c", "/configuracion", "/compras"])(
    "no deja pública la ruta %s: sin sesión redirige al login",
    async (ruta) => {
      const res = await pedir(ruta);
      expect(res.status).toBe(307);
      expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/signin");
    },
  );

  it("sigue dejando pasar las rutas públicas de siempre", async () => {
    for (const ruta of ["/", "/signin", "/robots.txt"]) {
      const res = await pedir(ruta);
      expect(res.headers.get("location")).toBeNull();
    }
    expect(createServerClient).not.toHaveBeenCalled();
  });
});
