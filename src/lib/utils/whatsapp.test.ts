import { describe, it, expect } from "vitest";
import {
  armarMensajeComprobante,
  etiquetaComprobante,
  normalizarTelefonoWhatsapp,
  urlWhatsappComprobante,
} from "./whatsapp";

describe("normalizarTelefonoWhatsapp", () => {
  it("deja solo dígitos y antepone 549", () => {
    expect(normalizarTelefonoWhatsapp("11 5555-1234")).toBe("5491155551234");
    // El 0 inicial no se corrige (limitación documentada)
    expect(normalizarTelefonoWhatsapp("(011) 5555-1234")).toBe(
      "54901155551234",
    );
  });

  it("no toca un teléfono que ya empieza con 54", () => {
    expect(normalizarTelefonoWhatsapp("+54 9 11 5555-1234")).toBe(
      "5491155551234",
    );
  });

  it("devuelve null sin teléfono o sin dígitos", () => {
    expect(normalizarTelefonoWhatsapp(null)).toBeNull();
    expect(normalizarTelefonoWhatsapp(undefined)).toBeNull();
    expect(normalizarTelefonoWhatsapp("")).toBeNull();
    expect(normalizarTelefonoWhatsapp(" - () ")).toBeNull();
  });
});

describe("etiquetaComprobante", () => {
  it("con punto de venta: 0001-00000123", () => {
    expect(
      etiquetaComprobante({ tipo: "Factura B", puntoVenta: 1, numero: 123 }),
    ).toBe("Factura B 0001-00000123");
  });

  it("sin punto de venta: solo el número", () => {
    expect(etiquetaComprobante({ tipo: "Presupuesto", numero: 25 })).toBe(
      "Presupuesto 00000025",
    );
  });

  it("acepta el punto de venta y el número como texto y con puntoVenta null no lo muestra", () => {
    expect(
      etiquetaComprobante({ tipo: "Factura A", puntoVenta: "12", numero: "7" }),
    ).toBe("Factura A 0012-00000007");
    expect(
      etiquetaComprobante({ tipo: "Remito", puntoVenta: null, numero: 3 }),
    ).toBe("Remito 00000003");
  });

  it("un número de más de 8 dígitos no se recorta", () => {
    expect(
      etiquetaComprobante({ tipo: "Factura B", puntoVenta: 1, numero: 123456789 }),
    ).toBe("Factura B 0001-123456789");
  });
});

describe("armarMensajeComprobante", () => {
  const base = {
    etiqueta: "Factura B 0001-00000123",
    comercio: "Almacén Don Pepe",
    link: "https://app.puntox.com/c/abc",
  };

  it("saluda por el nombre del cliente", () => {
    expect(armarMensajeComprobante({ ...base, nombreCliente: "María" })).toBe(
      "Hola María, te compartimos tu Factura B 0001-00000123 de Almacén Don Pepe: https://app.puntox.com/c/abc",
    );
  });

  it("con Consumidor Final o sin nombre saluda sin nombre", () => {
    const esperado =
      "Hola, te compartimos tu Factura B 0001-00000123 de Almacén Don Pepe: https://app.puntox.com/c/abc";
    expect(
      armarMensajeComprobante({ ...base, nombreCliente: "Consumidor Final" }),
    ).toBe(esperado);
    expect(armarMensajeComprobante({ ...base, nombreCliente: "  " })).toBe(
      esperado,
    );
    expect(armarMensajeComprobante(base)).toBe(esperado);
  });

  it("omite el comercio si no hay nombre", () => {
    expect(armarMensajeComprobante({ ...base, comercio: "" })).toBe(
      "Hola, te compartimos tu Factura B 0001-00000123: https://app.puntox.com/c/abc",
    );
  });
});

describe("urlWhatsappComprobante", () => {
  const base = {
    etiqueta: "Factura B 0001-00000123",
    comercio: "Don Pepe",
    link: "https://app.puntox.com/c/abc",
    nombreCliente: "María",
  };

  it("con teléfono: wa.me/<teléfono>?text=<mensaje codificado>", () => {
    const url = urlWhatsappComprobante({ ...base, telefono: "11 5555-1234" });
    expect(url.startsWith("https://wa.me/5491155551234?text=")).toBe(true);
    const texto = decodeURIComponent(url.split("?text=")[1]);
    expect(texto).toBe(armarMensajeComprobante(base));
  });

  it("sin teléfono o con teléfono vacío: wa.me/?text=", () => {
    expect(
      urlWhatsappComprobante({ ...base, telefono: null }).startsWith(
        "https://wa.me/?text=",
      ),
    ).toBe(true);
    expect(
      urlWhatsappComprobante({ ...base, telefono: "---" }).startsWith(
        "https://wa.me/?text=",
      ),
    ).toBe(true);
  });

  it("codifica los caracteres especiales del mensaje", () => {
    const url = urlWhatsappComprobante({ ...base, comercio: "A&B" });
    expect(url).toContain(encodeURIComponent("A&B"));
    expect(url.split("?text=")[1]).not.toContain(" ");
  });
});
