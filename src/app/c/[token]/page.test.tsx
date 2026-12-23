/**
 * Tests de la página pública /c/[token] (SPEC-COMP-002, D6, R1, R3, R5, R6).
 * @vitest-environment jsdom
 * Se mockean el límite, el link, la representación y el conteo de accesos.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import PaginaComprobante, { generateMetadata } from "./page";
import { consumirLimite } from "@/lib/rateLimit";
import { buscarEnlacePorToken, registrarAcceso } from "@/lib/comprobantes/enlaces";
import { armarRepresentacion } from "@/lib/comprobantes/representacion";
import { createError } from "@/lib/errors/types";
import { representacionDePrueba } from "@/lib/comprobantes/pdf/representacionDePrueba";

const { notFound, headers } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  headers: vi.fn(),
}));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("next/headers", () => ({ headers }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  consumirLimite: vi.fn(),
}));
vi.mock("@/lib/comprobantes/enlaces", () => ({
  buscarEnlacePorToken: vi.fn(),
  registrarAcceso: vi.fn(),
}));
vi.mock("@/lib/comprobantes/representacion", () => ({ armarRepresentacion: vi.fn() }));

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";

const FACTURA = representacionDePrueba({
  tipo: "FACTURA",
  letra: "B",
  puntoVenta: 1,
  numero: 123,
  numeroCompleto: "0001-00000123",
  fecha: "2026-12-03",
  totales: { subtotal: 1234.56, descuento: 0, total: 1234.56, netoGravado: null, iva: null },
  arca: { cae: "74123456789012", vencimientoCae: "2026-12-13", urlQr: "https://www.arca.gob.ar/fe/qr/?p=x" },
});

async function abrir(token = TOKEN) {
  const ui = await PaginaComprobante({ params: Promise.resolve({ token }) });
  return render(ui);
}

describe("página pública /c/[token]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    headers.mockResolvedValue(new Headers({ "x-forwarded-for": "190.1.2.3" }));
    vi.mocked(consumirLimite).mockResolvedValue({ ok: true, restantes: 29 });
    vi.mocked(buscarEnlacePorToken).mockResolvedValue({
      enlaceId: 5n,
      tenantId: 2n,
      comprobanteId: 99n,
    });
    vi.mocked(armarRepresentacion).mockResolvedValue(FACTURA);
    vi.mocked(registrarAcceso).mockResolvedValue(undefined);
  });

  it("muestra comercio, tipo, número, fecha, cliente, total y estado de ARCA", async () => {
    await abrir();
    expect(screen.getByRole("heading", { name: "Almacén Don Ñandú" })).toBeInTheDocument();
    expect(screen.getByText("Factura B")).toBeInTheDocument();
    expect(screen.getByText("0001-00000123")).toBeInTheDocument();
    expect(screen.getByText("03/12/2026")).toBeInTheDocument();
    expect(screen.getByText("Consumidor Final")).toBeInTheDocument();
    expect(screen.getByText("$ 1.234,56")).toBeInTheDocument();
    expect(screen.getByText("Autorizada por ARCA · CAE 74123456789012")).toBeInTheDocument();
    expect(screen.getByText("Hecho con PuntoX")).toBeInTheDocument();
  });

  it("el botón Descargar PDF apunta a la ruta pública del PDF", async () => {
    await abrir();
    const boton = screen.getByRole("link", { name: "Descargar PDF" });
    expect(boton).toHaveAttribute("href", `/api/publico/comprobantes/${TOKEN}/pdf`);
  });

  it("arma la representación con el comercio del link (R1)", async () => {
    await abrir();
    expect(armarRepresentacion).toHaveBeenCalledWith(99n, 2n);
  });

  it("usa la razón social si el comercio no tiene nombre de fantasía", async () => {
    const base = representacionDePrueba();
    vi.mocked(armarRepresentacion).mockResolvedValue({
      ...base,
      datos: { ...base.datos, emisor: { ...base.datos.emisor, nombreFantasia: null } },
    });
    await abrir();
    expect(screen.getByRole("heading", { name: "Pérez Muñoz S.R.L." })).toBeInTheDocument();
  });

  it("muestra el nombre del cliente cuando hay receptor", async () => {
    const base = representacionDePrueba();
    vi.mocked(armarRepresentacion).mockResolvedValue({
      ...base,
      datos: {
        ...base.datos,
        receptor: {
          nombre: "Ana",
          apellido: "Gómez",
          documento: "20123456",
          tipoDocumento: "DNI",
          condicionIva: null,
          domicilio: null,
        },
      },
    });
    await abrir();
    expect(screen.getByText("Ana Gómez")).toBeInTheDocument();
    expect(screen.queryByText("Consumidor Final")).not.toBeInTheDocument();
  });

  it("devolución: muestra la referencia al comprobante que corrige", async () => {
    vi.mocked(armarRepresentacion).mockResolvedValue(
      representacionDePrueba({
        tipo: "DEVOLUCIÓN",
        letra: "",
        leyendaNoValida: "Documento no válido como factura",
        referencia: "Devolución del Presupuesto N.º 00000120",
      }),
    );
    await abrir();
    expect(screen.getByText("Devolución")).toBeInTheDocument();
    expect(screen.getByText("Devolución del Presupuesto N.º 00000120")).toBeInTheDocument();
    expect(screen.getByText("Documento no válido como factura")).toBeInTheDocument();
  });

  it("sin referencia (no es una devolución) no muestra la línea", async () => {
    await abrir();
    expect(screen.queryByText(/Devolución del/)).not.toBeInTheDocument();
  });

  it("muestra el logo con un img común cuando el comercio lo tiene", async () => {
    vi.mocked(armarRepresentacion).mockResolvedValue({
      ...FACTURA,
      logo: "https://x.supabase.co/storage/logo.png",
    });
    await abrir();
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://x.supabase.co/storage/logo.png");
  });

  it("sin logo no muestra ninguna imagen", async () => {
    await abrir();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("muestra la leyenda de no válido cuando no hay CAE", async () => {
    vi.mocked(armarRepresentacion).mockResolvedValue(
      representacionDePrueba({
        arca: null,
        leyendaNoValida: "Comprobante no válido como factura",
      }),
    );
    await abrir();
    expect(screen.getByText("Comprobante no válido como factura")).toBeInTheDocument();
    expect(screen.queryByText(/Autorizada por ARCA/)).not.toBeInTheDocument();
  });

  it("no muestra los renglones del comprobante", async () => {
    await abrir();
    expect(screen.queryByText(/Artículo de prueba/)).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("cuenta el acceso al abrir la página", async () => {
    await abrir();
    expect(registrarAcceso).toHaveBeenCalledTimes(1);
    expect(registrarAcceso).toHaveBeenCalledWith(5n);
  });

  it("no cuenta el acceso si es un prefetch", async () => {
    headers.mockResolvedValue(new Headers({ "next-router-prefetch": "1" }));
    await abrir();
    expect(registrarAcceso).not.toHaveBeenCalled();
  });

  it("muestra la página aunque falle el conteo de accesos (R6)", async () => {
    vi.mocked(registrarAcceso).mockRejectedValue(new Error("base caída"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await abrir();
    expect(screen.getByRole("link", { name: "Descargar PDF" })).toBeInTheDocument();
  });

  it("link inválido, anulado o inexistente: notFound y no cuenta (R3)", async () => {
    vi.mocked(buscarEnlacePorToken).mockResolvedValue(null);
    await expect(abrir("cualquiera")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
    expect(armarRepresentacion).not.toHaveBeenCalled();
    expect(registrarAcceso).not.toHaveBeenCalled();
  });

  it("comprobante que ya no se puede representar: notFound (R3)", async () => {
    vi.mocked(armarRepresentacion).mockRejectedValue(createError.notFound("Comprobante no encontrado"));
    await expect(abrir()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(registrarAcceso).not.toHaveBeenCalled();
  });

  it("un error inesperado no se disfraza de 404", async () => {
    vi.mocked(armarRepresentacion).mockRejectedValue(new Error("falla"));
    await expect(abrir()).rejects.toThrow("falla");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("pasado el límite por IP: pantalla simple, sin leer el link ni contar (R5)", async () => {
    vi.mocked(consumirLimite).mockResolvedValue({ ok: false, reintentarEnSeg: 40 });
    await abrir();
    expect(screen.getByText("Demasiados pedidos")).toBeInTheDocument();
    expect(screen.getByText("Probá en un minuto.")).toBeInTheDocument();
    expect(buscarEnlacePorToken).not.toHaveBeenCalled();
    expect(registrarAcceso).not.toHaveBeenCalled();
  });

  it("el límite es la regla de comprobante, por la IP de los headers", async () => {
    await abrir();
    expect(consumirLimite).toHaveBeenCalledWith(
      expect.objectContaining({ nombre: "publico:comprobante:ip" }),
      "190.1.2.3",
    );
  });
});

describe("generateMetadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    headers.mockResolvedValue(new Headers());
    vi.mocked(consumirLimite).mockResolvedValue({ ok: true, restantes: 29 });
    vi.mocked(buscarEnlacePorToken).mockResolvedValue({
      enlaceId: 5n,
      tenantId: 2n,
      comprobanteId: 99n,
    });
    vi.mocked(armarRepresentacion).mockResolvedValue(FACTURA);
  });

  it("título con tipo, número y comercio, y noindex", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ token: TOKEN }) });
    expect(meta.title).toEqual({
      absolute: "Factura B 0001-00000123 — Almacén Don Ñandú",
    });
    expect(meta.robots).toEqual({ index: false, follow: false });
  });

  it("también es noindex y no revela nada si el link no está disponible", async () => {
    vi.mocked(buscarEnlacePorToken).mockResolvedValue(null);
    const meta = await generateMetadata({ params: Promise.resolve({ token: "x" }) });
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(meta.title).toEqual({ absolute: "Comprobante — Punto X" });
  });

  it("no cuenta accesos", async () => {
    await generateMetadata({ params: Promise.resolve({ token: TOKEN }) });
    expect(registrarAcceso).not.toHaveBeenCalled();
  });
});
