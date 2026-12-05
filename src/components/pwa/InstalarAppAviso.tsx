"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { MotionConfig, motion } from "framer-motion";
import { Share, X } from "lucide-react";
import { useInstalacionPwa } from "@/hooks/useInstalacionPwa";

interface InstalarAppAvisoProps {
  /** Milisegundos a esperar desde el montaje antes de mostrar el cartel (R5). */
  demoraMs?: number;
  /**
   * `true` en el dashboard: la tarjeta queda debajo del encabezado del panel
   * (`--shell-header-height`) para no tapar el menú ni el usuario (R6).
   */
  bajoEncabezado?: boolean;
}

const BOTON_BASE =
  "inline-flex min-h-8 cursor-pointer items-center justify-center rounded-lg px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066FF] focus-visible:ring-offset-2";

/**
 * Cartel para instalar PuntoX como app (SPEC-PWA-001, §5.5).
 * No es un modal: tarjeta compacta fija arriba (esquina superior derecha desde
 * `md`), sin backdrop ni focus trap, y no toma el foco al aparecer (D6, R7).
 * Se muestra tras `demoraMs` (R5) y entra deslizándose de arriba hacia abajo.
 * Devuelve `null` si no corresponde mostrarlo.
 */
export function InstalarAppAviso({
  demoraMs = 0,
  bajoEncabezado = false,
}: InstalarAppAvisoProps) {
  const ruta = usePathname();
  const { variante, instalar, rechazar } = useInstalacionPwa(ruta ?? "");
  // Con demora 0 arranca listo; si no, un timer lo habilita (se limpia al desmontar).
  const [pasoDemora, setPasoDemora] = useState(demoraMs <= 0);

  useEffect(() => {
    if (demoraMs <= 0) return;
    const timer = setTimeout(() => setPasoDemora(true), demoraMs);
    return () => clearTimeout(timer);
  }, [demoraMs]);

  if (!variante || !pasoDemora) return null;

  const esIos = variante === "ios";
  // Arriba siempre; en el dashboard, debajo del encabezado del panel.
  const posicion = bajoEncabezado
    ? "top-[calc(var(--shell-header-height)+0.75rem)]"
    : "top-[max(0.75rem,env(safe-area-inset-top))]";

  return (
    <>
      <MotionConfig reducedMotion="user">
        <motion.div
          role="region"
          aria-label="Instalar PuntoX"
          initial={{ opacity: 0, y: -24 }}
          animate={{ opacity: 1, y: 0 }}
          // Misma curva que `puntox-page-enter` de globals.css
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          className={`fixed inset-x-3 ${posicion} z-[9000] rounded-2xl border border-slate-200 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.12)] md:inset-x-auto md:right-6 md:w-[340px]`}
        >
          <div className="flex items-center gap-2.5">
            <Image
              src="/brand/puntox-isotipo.png"
              alt=""
              aria-hidden="true"
              width={28}
              height={28}
              loading="eager"
              className="h-7 w-7 shrink-0 object-contain"
            />
            <p className="min-w-0 flex-1 text-sm font-bold leading-5 text-[#181c1f]">
              {esIos
                ? "Agregá PuntoX a tu pantalla de inicio"
                : "Instalá PuntoX en este dispositivo"}
            </p>
            <button
              type="button"
              aria-label="Cerrar"
              onClick={rechazar}
              className="-mr-1 inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#727687] transition-colors hover:bg-slate-100 hover:text-[#181c1f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066FF]"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          {/* Texto a ancho completo para que en celular no pase de 2 líneas */}
          <p className="mt-1 text-xs leading-4 text-[#424656] md:text-[13px]">
            {esIos ? (
              <>
                Tocá el botón Compartir{" "}
                <Share
                  aria-hidden="true"
                  className="inline-block h-3.5 w-3.5 align-[-2px] text-[#0066FF]"
                />{" "}
                y después «Agregar a inicio».
              </>
            ) : (
              "Abrilo como una app, desde el escritorio o la pantalla de inicio, sin la barra del navegador."
            )}
          </p>

          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={esIos ? rechazar : () => void instalar()}
              className={`${BOTON_BASE} bg-[#0066FF] text-white hover:bg-[#0050cb]`}
            >
              {esIos ? "Entendido" : "Instalar"}
            </button>
            <button
              type="button"
              onClick={rechazar}
              className={`${BOTON_BASE} text-[#424656] hover:bg-slate-100`}
            >
              No, gracias
            </button>
          </div>
        </motion.div>
      </MotionConfig>
    </>
  );
}

export default InstalarAppAviso;
