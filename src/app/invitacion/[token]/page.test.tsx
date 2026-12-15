/**
 * Página pública /invitacion/[token] (SPEC-PROV-003, D5, D15, R5, R9).
 * @vitest-environment jsdom
 * Se mockean el límite, la base y el lector del nombre público.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import PaginaInvitacion, { generateMetadata } from "./page";
import prisma from "@/DB/prisma";
import { consumirLimite, LIMITES_PUBLICO } from "@/lib/rateLimit";
import { nombrePublicoProveedor } from "@/lib/vinculos/perfiles";

const { headers } = vi.hoisted(() => ({ headers: vi.fn() }));
vi.mock("next/headers", () => ({ headers }));
vi.mock("@/DB/prisma", () => ({
  default: { invitacionVinculo: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  consumirLimite: vi.fn(),
}));
vi.mock("@/lib/vinculos/perfiles", () => ({ nombrePublicoProveedor: vi.fn() }));

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const AHORA = new Date("2026-12-15T12:00:00.000Z");

const invitacion = (extra: Record<string, unknown> = {}) => ({
  ProveedorTenantId: 7n,
  UsadaEn: null,
  Revocada: false,
  VenceEn: new Date("2027-01-14T12:00:00.000Z"),
  ...extra,
});

async function abrir(token = TOKEN) {
  const ui = await PaginaInvitacion({ params: Promise.resolve({ token }) });
  return render(ui);
}

describe("página pública /invitacion/[token]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AHORA);
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_COMERCIAL", "");
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_RENOVACION", "");
    headers.mockResolvedValue(
      new Headers({ "x-forwarded-for": "190.1.2.3", host: "app.puntox.test", "x-forwarded-proto": "https" }),
    );
    vi.mocked(consumirLimite).mockResolvedValue({ ok: true, restantes: 29 });
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion() as never);
    vi.mocked(nombrePublicoProveedor).mockResolvedValue({
      nombre: "Distribuidora Norte",
      logo: "https://cdn.test/logo.png",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("vigente: muestra logo, el título y las dos opciones", async () => {
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_COMERCIAL", "5493511112222");
    await abrir();
    expect(
      screen.getByRole("heading", { name: "Distribuidora Norte te invita a comprarle por PuntoX" }),
    ).toBeInTheDocument();
    expect(screen.getByAltText("Logo de Distribuidora Norte")).toHaveAttribute(
      "src",
      "https://cdn.test/logo.png",
    );
    expect(screen.getByRole("link", { name: "Ya uso PuntoX: entrar" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Todavía no uso PuntoX" })).toBeInTheDocument();
  });

  it("'Ya uso PuntoX: entrar' va al login y vuelve a aceptar la invitación", async () => {
    await abrir();
    const href = screen.getByRole("link", { name: "Ya uso PuntoX: entrar" }).getAttribute("href")!;
    expect(href.startsWith("/signin?")).toBe(true);
    expect(new URL(href, "http://localhost").searchParams.get("callbackUrl")).toBe(
      `/compras/marketplace/vincular/${TOKEN}`,
    );
  });

  it("D15: 'Todavía no uso PuntoX' abre WhatsApp al número comercial con el mensaje armado", async () => {
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_COMERCIAL", "+54 9 351 111-2222");
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_RENOVACION", "5493519999999");
    await abrir();
    const href = screen.getByRole("link", { name: "Todavía no uso PuntoX" }).getAttribute("href")!;
    const url = new URL(href);
    expect(url.origin + url.pathname).toBe("https://wa.me/5493511112222");
    expect(url.searchParams.get("text")).toBe(
      `Hola, Distribuidora Norte me invitó a comprarle por PuntoX y todavía no tengo cuenta. Invitación: https://app.puntox.test/invitacion/${TOKEN}`,
    );
  });

  it("D15: sin número comercial usa el de renovación", async () => {
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_RENOVACION", "5493519999999");
    await abrir();
    const href = screen.getByRole("link", { name: "Todavía no uso PuntoX" }).getAttribute("href")!;
    expect(href.startsWith("https://wa.me/5493519999999?text=")).toBe(true);
  });

  it("D15: sin ninguna variable reemplaza el botón por el texto de ayuda", async () => {
    await abrir();
    expect(screen.queryByRole("link", { name: "Todavía no uso PuntoX" })).toBeNull();
    expect(
      screen.getByText("Pedile a tu proveedor que te ayude a darte de alta en PuntoX"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ya uso PuntoX: entrar" })).toBeInTheDocument();
  });

  it("vencida: muestra el texto de siempre, sin opciones", async () => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(
      invitacion({ VenceEn: new Date("2026-12-15T11:59:59.000Z") }) as never,
    );
    await abrir();
    expect(
      screen.getByText("La invitación venció. Pedile una nueva a tu proveedor."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it.each([
    ["usada", { UsadaEn: new Date("2026-12-10T10:00:00.000Z") }],
    ["revocada", { Revocada: true }],
  ])("%s: muestra lo mismo que una vencida", async (_nombre, extra) => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion(extra) as never);
    await abrir();
    expect(
      screen.getByText("La invitación venció. Pedile una nueva a tu proveedor."),
    ).toBeInTheDocument();
  });

  it("un token que no existe muestra lo mismo y no consulta al proveedor", async () => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(null);
    await abrir("noexiste");
    expect(
      screen.getByText("La invitación venció. Pedile una nueva a tu proveedor."),
    ).toBeInTheDocument();
    expect(nombrePublicoProveedor).not.toHaveBeenCalled();
  });

  it("si el comercio ya no es un proveedor activo tampoco se distingue", async () => {
    vi.mocked(nombrePublicoProveedor).mockResolvedValue(null);
    await abrir();
    expect(
      screen.getByText("La invitación venció. Pedile una nueva a tu proveedor."),
    ).toBeInTheDocument();
  });

  it("aplica el límite de invitaciones por IP", async () => {
    await abrir();
    expect(consumirLimite).toHaveBeenCalledWith(LIMITES_PUBLICO.invitacion, "190.1.2.3");
  });

  it("pasado el límite no lee la base y avisa", async () => {
    vi.mocked(consumirLimite).mockResolvedValue({ ok: false, reintentarEnSeg: 40 } as never);
    await abrir();
    expect(screen.getByText("Demasiados pedidos")).toBeInTheDocument();
    expect(prisma.invitacionVinculo.findUnique).not.toHaveBeenCalled();
  });

  it("R9: no muestra nada del cliente invitado (solo se consulta nombre y logo del proveedor)", async () => {
    await abrir();
    const consulta = vi.mocked(prisma.invitacionVinculo.findUnique).mock.calls[0][0] as {
      select: Record<string, unknown>;
    };
    expect(Object.keys(consulta.select).sort()).toEqual(
      ["ProveedorTenantId", "Revocada", "UsadaEn", "VenceEn"].sort(),
    );
    expect(screen.queryByText(/cliente/i)).toBeNull();
  });

  it("metadata: noindex y título sin datos de más", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ token: TOKEN }) });
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(meta.title).toEqual({ absolute: "Distribuidora Norte te invita — Punto X" });

    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(null);
    const vencida = await generateMetadata({ params: Promise.resolve({ token: "otro" }) });
    expect(vencida.title).toEqual({ absolute: "Invitación — Punto X" });
    expect(vencida.robots).toEqual({ index: false, follow: false });
  });
});
