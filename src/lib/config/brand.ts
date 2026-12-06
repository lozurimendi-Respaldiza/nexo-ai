/**
 * NEXUS NETWORK CRM · Identidad de la aplicacion
 *
 * UNICO ORIGEN de la marca visible. Antes de esta Fase 5 el nombre estaba
 * escrito a mano en 21 ficheros de `src/`: cambiarlo obligaba a editar cada
 * pantalla, y cualquier instalacion nueva con otro nombre era inviable.
 *
 * Aqui el nombre sale de variables de entorno, con un valor por defecto que
 * hace que la aplicacion funcione sin configurar nada. La puerta de la marca
 * blanca queda abierta: cada instalacion puede declarar su propia identidad
 * sin tocar codigo.
 *
 * Reglas de este modulo:
 * - Ningun valor de credencial. Solo nombres, textos y colores.
 * - Sin logica de negocio: este fichero solo describe como se llama la marca.
 * - Las variables `NEXT_PUBLIC_*` se incrustan en tiempo de compilacion, asi
 *   que un componente cliente puede leerlas sin filtrar nada sensible.
 */

function readPublic(value: string | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : "";
}

/**
 * Nombre completo de la aplicacion. Es lo que aparece en la portada, en la
 * documentacion y en los metadatos de la pagina.
 */
export const APP_NAME = readPublic(process.env.NEXT_PUBLIC_APP_NAME) || "NEXUS NETWORK CRM";

/**
 * Nombre corto o marca. Es lo que aparece en la barra de navegacion y en los
 * encabezados de las pantallas, donde el nombre completo no cabe.
 */
export const APP_SHORT_NAME =
  readPublic(process.env.NEXT_PUBLIC_APP_SHORT_NAME) || "NEXO AI";

/**
 * Lema comercial. Aparece en la portada y en los metadatos.
 */
export const APP_TAGLINE =
  readPublic(process.env.NEXT_PUBLIC_APP_TAGLINE) ||
  "Gestiona oportunidades con criterio.";

/**
 * Descripcion para metadatos y para la documentacion de la instalacion.
 */
export const APP_DESCRIPTION =
  readPublic(process.env.NEXT_PUBLIC_APP_DESCRIPTION) ||
  "CRM SaaS multvertical para redes comerciales: contactos, oportunidades, " +
    "cartera privada por socio y metricas agregadas con umbral de privacidad.";

/**
 * Correo de soporte que se muestra al usuario final. Vacio = no se muestra.
 */
export const APP_SUPPORT_EMAIL = readPublic(process.env.NEXT_PUBLIC_SUPPORT_EMAIL);

/**
 * Version del producto que se muestra en la pantalla de administracion.
 * La define la instalacion, no el codigo.
 */
export const APP_VERSION = readPublic(process.env.NEXT_PUBLIC_APP_VERSION);

/**
 * Etiqueta corta de la aplicacion, usada donde no cabe el nombre.
 * Un unico punto de verdad para no repetir la condicion por toda la interfaz.
 */
export const APP_LABEL = APP_SHORT_NAME || APP_NAME;
