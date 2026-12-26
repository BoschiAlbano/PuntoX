import { redirect } from "next/navigation";

/** La pantalla vieja quedó dentro de la base de artículos (SPEC-ART-001). */
export default function ImagenesCachePage() {
  redirect("/admin/articulos-base");
}
