"use client";

/** Cierre de sesión en este dispositivo: lo usan el menú del usuario y `/calle`. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useSupabaseAuthContext } from "@/components/auth/sessionProvider";
import { clearAllClientState, getStoredSesionId } from "@/lib/auth/clearClientState";
import { useUserStore } from "@/store/useUserStore";

export function useCerrarSesion() {
  const { supabase } = useSupabaseAuthContext();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [cerrando, setCerrando] = useState(false);

  const cerrarSesion = async () => {
    try {
      setCerrando(true);
      queryClient.cancelQueries();
      queryClient.clear();
      useUserStore.getState().reset();

      // 1. Recuperar sesionId ANTES de limpiar el localStorage
      const sesionId = getStoredSesionId();

      // 2. Cerrar sesión en nuestra DB ANTES de revocar el token en Supabase
      //    (después del signOut el token ya no es válido)
      const url = sesionId
        ? `/api/auth/registrar-sesion?sesionId=${sesionId}`
        : "/api/auth/registrar-sesion";

      await fetch(url, {
        method: "DELETE",
        credentials: "include",
      }).catch(() => {}); // No crítico

      // 3. Limpiar TODO el estado del cliente (localStorage, sessionStorage, cookies)
      clearAllClientState();

      // 4. Cerrar sesión en Supabase SOLO en este dispositivo. Sin scope,
      // signOut() es "global" y cierra la sesión en todos los dispositivos.
      await supabase.auth.signOut({ scope: "local" });

      router.push("/signin");
    } catch (error) {
      console.error("Error during sign out:", error);
    } finally {
      setCerrando(false);
    }
  };

  return { cerrarSesion, cerrando };
}
