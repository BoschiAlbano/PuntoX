"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useUserStore } from "@/store/useUserStore";
import { useConfiguracion } from "@/hooks/useConfiguracion";
import { getSupabaseBrowserClient } from "@/lib/supabase/browserClient";
import { modulosActivos, rutaPermitida, tipoComercioDe } from "@/lib/tenant/modulos";
import { RUTA_CALLE, soloDeCalle } from "@/lib/calle/acceso";
import { rutaSoloAdministrador } from "@/components/portal-proveedor/rutasSoloAdministrador";

export default function ProtectRoute({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const {
    canAccessRoute,
    isLoading,
    isInitialized,
    tenant,
    permissions,
    isSuperAdmin,
    isAdministrador,
  } = useUserStore();
  const tipoComercio = tipoComercioDe(tenant?.Tipo);
  const activos = useMemo(() => modulosActivos(tenant), [tenant]);
  const { seguridad, isLoadingSeguridad } = useConfiguracion({ enableSeguridad: true });
  const [authorized, setAuthorized] = useState(false);
  const [checkingMfa, setCheckingMfa] = useState(true);

  useEffect(() => {
    const verifyMfaEnforcement = async () => {
      // Esperar a que tanto el usuario como la config de seguridad estén listos.
      // isLoadingSeguridad puede volverse false antes de que seguridad tenga datos
      // (ej. si la query está en estado "idle" brevemente). Esperamos también a
      // que seguridad no sea undefined para evitar evaluar dobleFactor como false
      // cuando en realidad aún no se cargó.
      if (!isInitialized || isLoadingSeguridad || seguridad === undefined) {
        console.log("ProtectRoute: Waiting for init...", { isInitialized, isLoadingSeguridad, hasSeguridad: seguridad !== undefined });
        return;
      }

      console.log("ProtectRoute: Running verifyMfaEnforcement...");
      try {
        // Si se fuerza 2FA globalmente en el tenant
        if (seguridad?.dobleFactor) {
          const supabase = getSupabaseBrowserClient();
          const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
          if (error) throw error;
          
          // Si el usuario no tiene 2FA configurado, o no lo verificó (solo nivel 1)
          if (data?.currentLevel === "aal1") {
            const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
            if (factorsError) throw factorsError;
            
            const hasTotp = factors?.totp?.some((f) => f.status === "verified");

            // 1. Si no tiene 2FA y no está ya en la página de perfil u onboarding, lo forzamos a configurarlo
            if (!hasTotp && pathname !== "/perfil" && pathname !== "/onboarding") {
              console.warn("MFA Forzado: Redirigiendo a configurar 2FA");
              router.push("/perfil");
              return;
            }

            // 2. Si TIENE 2FA configurado, pero sigue en AAL1 (no puso el código)
            // Solo lo dejamos pasar si el dispositivo es confiable.
            if (hasTotp) {
              try {
                const trustedRes = await fetch("/api/auth/trusted-device/verify");
                if (trustedRes.ok) {
                  const trustedData = await trustedRes.json();
                  if (!trustedData?.isTrusted) {
                    console.warn("MFA Forzado: Intento de evasión detectado o sesión sin AAL2 en dispositivo no confiable. Expulsando...");
                    await supabase.auth.signOut({ scope: "local" });
                    router.push("/signin");
                    return;
                  }
                  // Si es confiable, lo dejamos continuar con su sesión AAL1
                }
              } catch (e) {
                console.error("Error validando dispositivo confiable en ProtectRoute", e);
                // Ante la duda, si falla la API, lo expulsamos por seguridad
                await supabase.auth.signOut({ scope: "local" });
                router.push("/signin");
                return;
              }
            }
          }
        }
      } catch (err) {
        console.error("Error verificando MFA enforcement:", err);
      } finally {
        // Solo seteamos checkingMfa false si NO estamos redirigiendo
        // (el return de arriba saltea el finally, pero en React 18 a veces no. 
        // Para asegurar, lo verificamos. O mejor, si hubo redirect, no importa que pase a false 
        // porque se va a desmontar. Lo dejamos en finally.)
        setCheckingMfa(false);
        console.log("ProtectRoute: MFA check completed, checkingMfa set to false");
      }
    };

    verifyMfaEnforcement();
  }, [isInitialized, isLoadingSeguridad, seguridad, pathname, router]);

  useEffect(() => {
    console.log("ProtectRoute Auth Effect: ", { isInitialized, checkingMfa, pathname });
    if (!isInitialized || checkingMfa) return;

    // Quien solo tiene calle entra directo a `/calle` (SPEC-CALLE-002 D1). Es el único lugar
    // que lo decide: el ingreso y el inicio pasan siempre por `/dashboard`.
    if (
      pathname === "/dashboard" &&
      soloDeCalle({ tenant, permissions, isAdministrador, isSuperAdmin })
    ) {
      router.replace(RUTA_CALLE);
      return;
    }

    // Public or implicitly allowed routes (basic fallback, but store handles this too)
    if (pathname === "/dashboard" || pathname === "/" || pathname?.startsWith("/perfil") || pathname === "/onboarding") {
      setAuthorized(true);
      return;
    }

    // Aceptar una invitación (SPEC-PROV-003, R4): se llega desde un link, así que
    // no se redirige en silencio; la pantalla muestra lo que responde la API
    // ("Esta función es solo para tiendas" o la falta de permiso).
    if (pathname?.startsWith("/compras/marketplace/vincular/")) {
      setAuthorized(true);
      return;
    }

    // Pantalla de otro tipo de comercio, o de administrador sin serlo (SPEC-PROV-002)
    const isAllowed =
      rutaPermitida(tipoComercio, pathname, activos) &&
      (!rutaSoloAdministrador(pathname) || isSuperAdmin || isAdministrador) &&
      canAccessRoute(pathname);

    if (!isAllowed) {
      console.warn(`Access denied to ${pathname}`);
      router.push("/dashboard");
    } else {
      setAuthorized(true);
    }
  }, [
    pathname,
    isInitialized,
    canAccessRoute,
    router,
    checkingMfa,
    tipoComercio,
    activos,
    tenant,
    permissions,
    isSuperAdmin,
    isAdministrador,
  ]);

  if (isLoading || !isInitialized || checkingMfa) {
    console.log("ProtectRoute: rendering null due to loading state", { isLoading, isInitialized, checkingMfa });
    return null;
  }

  // Prevent flash of unauthorized content
  if (!authorized) {
    console.log("ProtectRoute: rendering null because not authorized yet");
    return null;
  }

  return <>{children}</>;
}
