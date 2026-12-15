import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Cache simple para verificación de sesión en middleware (evita verificar en cada request)
const sessionCache = new Map<string, { valid: boolean; timestamp: number }>();
const SESSION_CACHE_TTL = 10 * 1000; // 10 segundos de cache

// Limpiar cache expirado periódicamente
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of sessionCache.entries()) {
    if (now - value.timestamp > SESSION_CACHE_TTL) {
      sessionCache.delete(key);
    }
  }
}, 30 * 1000); // Limpiar cada 30 segundos

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const publicPaths = [
    "/signin",
    "/signup",
    "/favicon.ico",
    "/favicon-light.ico",
    "/favicon-dark.ico",
    "/new-tenant",
    // Recuperación de contraseña: /auth/confirm valida el link del email y
    // /restablecer-contrasena maneja por sí misma el caso sin sesión.
    "/auth/confirm",
    "/recuperar-contrasena",
    "/restablecer-contrasena",
    // SEO: los buscadores y las redes los leen sin sesión (antes redirigían
    // al login y Google no podía leer robots.txt ni sitemap.xml).
    "/robots.txt",
    "/sitemap.xml",
    "/opengraph-image",
    "/twitter-image",
    // Link público de un comprobante compartido (SPEC-COMP-002). Con la barra
    // final para no abrir rutas como /clientes o /caja.
    "/c/",
    // Página pública de una invitación de un proveedor (SPEC-PROV-003). Con la
    // barra final por la misma razón; el límite por IP lo aplica la página.
    "/invitacion/",
    // /seleccionar-sucursal requiere autenticación, no está en publicPaths
  ];

  const isPublic =
    pathname === "/" ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname.match(/\.(ico|png|jpg|jpeg|svg|gif|webp|json)$/) ||
    publicPaths.some((p) => pathname.startsWith(p));

  const response = NextResponse.next({
    request: {
      headers: req.headers,
    },
  });

  if (isPublic) {
    return response;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    console.error(
      "Faltan variables de entorno de Supabase para la autenticacion.",
    );
    return response;
  }

  // Detectar cookie de sesión de Supabase dinámicamente
  const allCookies = req.cookies.getAll();
  // Supabase puede dividir las cookies en chunks si son muy grandes
  // Buscamos todas las cookies que parezcan ser de autenticación de Supabase (sb-*-auth-token)
  const supabaseCookies = allCookies.filter(
    (c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"),
  );

  // Usar el valor combinado de todas las cookies encontradas como key.
  // Si no hay cookies, usamos "no-session".
  const sessionToken =
    supabaseCookies.length > 0
      ? supabaseCookies
          .map((c) => c.value)
          .sort()
          .join("-")
      : "no-session";
  const cacheKey = sessionToken;

  // Verificar cache primero
  const cached = sessionCache.get(cacheKey);
  const now = Date.now();

  if (cached && now - cached.timestamp < SESSION_CACHE_TTL) {
    if (cached.valid) {
      return response;
    } else {
      // Sesión inválida en cache, redirigir
      const signInUrl = new URL("/signin", req.url);
      signInUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(signInUrl);
    }
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      get(name: string) {
        return req.cookies.get(name)?.value;
      },
      set(name: string, value: string, options) {
        // Actualizar cookies en la respuesta
        response.cookies.set({
          name,
          value,
          ...options,
        });

        // IMPORTANTE: Para que la session no se pierda en componentes de servidor
        // en este mismo request si hubo un refresh
        try {
          req.cookies.set({
            name,
            value,
            ...options,
          });
        } catch {
          // Ignorar error si req es inmutable en este punto
        }
      },
      remove(name: string, options) {
        response.cookies.set({
          name,
          value: "",
          ...options,
          maxAge: 0,
        });

        try {
          req.cookies.set({
            name,
            value: "",
            ...options,
          });
        } catch {
          // Ignorar
        }
      },
    },
  });

  const {
    data: { session },
  } = await supabase.auth.getSession();

  // Actualizar cache
  sessionCache.set(cacheKey, {
    valid: !!session,
    timestamp: now,
  });

  // Limitar tamaño del cache (mantener solo últimos 500)
  if (sessionCache.size > 500) {
    const entries = Array.from(sessionCache.entries());
    entries.sort((a, b) => b[1].timestamp - a[1].timestamp);
    sessionCache.clear();
    entries.slice(0, 500).forEach(([key, value]) => {
      sessionCache.set(key, value);
    });
  }

  // Si hay sesión, permitir acceso (incluye /seleccionar-sucursal)
  if (session) {
    return response;
  }

  // Si no hay sesión, redirigir a login
  // PERO si está intentando acceder a /seleccionar-sucursal, también necesita estar autenticado
  const signInUrl = new URL("/signin", req.url);
  signInUrl.searchParams.set("callbackUrl", pathname);
  return NextResponse.redirect(signInUrl);
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|.*\\.(?:ico|png|jpg|jpeg|svg|gif|webp|json)$|signin|signup|new-tenant).*)",
  ],
};
