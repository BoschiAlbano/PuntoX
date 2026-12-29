"use client";

/** Marco de `/calle`: aviso sin conexión, contenido y barra de abajo (SPEC-CALLE-002 D1, PD13). */
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Route, Users, WifiOff } from "lucide-react";
import { useConexion } from "./useConexion";

const SOLAPAS = [
  { href: "/calle", texto: "Ruta", Icono: Route },
  { href: "/calle/clientes", texto: "Clientes", Icono: Users },
  { href: "/calle/mas", texto: "Más", Icono: Menu },
];

export function Marco({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const hayConexion = useConexion();
  // El pedido trae su propio pie, con el total y "Enviar"
  const enPedido = pathname.endsWith("/pedido");
  const enSolapa = (href: string) =>
    href === "/calle" ? pathname === href : pathname.startsWith(href);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!hayConexion && (
        <p
          role="status"
          className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-900"
        >
          <WifiOff size={16} aria-hidden /> Sin conexión
        </p>
      )}
      <main className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className={`mx-auto flex max-w-xl flex-col gap-4 p-4 ${enPedido ? "min-h-full pb-0" : "pb-8"}`}>
          {children}
        </div>
      </main>
      {!enPedido && (
        <nav
          aria-label="Secciones"
          className="border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]"
        >
          <ul className="mx-auto flex max-w-xl">
            {SOLAPAS.map(({ href, texto, Icono }) => {
              const activa = enSolapa(href);
              return (
                <li key={href} className="flex-1">
                  <Link
                    href={href}
                    aria-current={activa ? "page" : undefined}
                    className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${
                      activa ? "text-[#0066FF]" : "text-slate-600"
                    }`}
                  >
                    <Icono size={22} aria-hidden />
                    {texto}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}
