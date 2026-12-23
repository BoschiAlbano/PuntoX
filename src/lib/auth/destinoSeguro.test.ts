import { describe, expect, it } from "vitest";
import { destinoSeguro } from "./destinoSeguro";

describe("destinoSeguro (D17)", () => {
  it.each([
    "/compras/marketplace/vincular/abc",
    "/dashboard",
    "/ventas?x=1&y=2#h",
    "/portal-proveedor/vinculos",
    "/a%20b",
    "/",
  ])("deja pasar la ruta interna %s", (ruta) => {
    expect(destinoSeguro(ruta)).toBe(ruta);
  });

  it.each([
    ["//evil.com"],
    ["/\\evil.com"],
    ["\\evil.com"],
    ["https://evil.com"],
    ["http://evil.com/x"],
    ["javascript:alert(1)"],
    ["evil.com"],
    ["/%0a"],
    ["/%0D%0Aset-cookie:x"],
    ["/%00"],
    ["/%1f"],
    ["/%5c/evil.com"],
    ["/%5C/evil.com"],
    ["/a\nb"],
    ["/a\tb"],
    ["/a\u0000b"],
    ["/a\u007fb"],
    [""],
  ])("rechaza %j y vuelve a /dashboard", (ruta) => {
    expect(destinoSeguro(ruta)).toBe("/dashboard");
  });

  it("null y undefined dan /dashboard", () => {
    expect(destinoSeguro(null)).toBe("/dashboard");
    expect(destinoSeguro(undefined)).toBe("/dashboard");
  });
});
