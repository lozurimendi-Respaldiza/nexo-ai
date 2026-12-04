"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getNetworkContext, toScope, type NetworkContext } from "@/lib/network/context";
import {
  canManagePartner,
  resolveAdminScope,
  type AdminScope,
} from "@/lib/domain/network-admin";
import {
  invitePartner,
  listPartners,
  removePartner,
  setPartnerAdminStatus,
  setPartnerStatus,
} from "@/lib/network/repository";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export type InviteActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  inviteUrl?: string;
};

function go(params: { success?: string; error?: string }): never {
  const query = new URLSearchParams();
  if (params.success) query.set("success", params.success);
  if (params.error) query.set("error", params.error);
  redirect(`/settings/members?${query.toString()}`);
}

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

function getConfiguredAppOrigin(): string | null {
  const configuredUrl = process.env.APP_URL?.trim();
  if (!configuredUrl) return null;

  try {
    const url = new URL(configuredUrl);
    const isLocalhost =
      url.hostname === "localhost" || url.hostname === "127.0.0.1";

    if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalhost)) {
      return null;
    }
    if (url.username || url.password) return null;

    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Alcance de administracion de quien esta actuando.
 *
 * Es la misma regla que aplica el servidor, calculada aqui para dar un
 * mensaje claro en vez de un error generico de la base de datos.
 */
async function resolveAdminScopeFor(
  context: NetworkContext,
): Promise<{ scope: ReturnType<typeof toScope>; adminScope: AdminScope }> {
  const scope = toScope(context);
  const partners = await listPartners(scope);

  const adminScope = resolveAdminScope(
    partners.map((partner) => ({
      id: partner.id,
      sponsorId: partner.sponsorId,
      isGroupAdmin: partner.isGroupAdmin,
      status: partner.status,
    })),
    context.partnerId,
    context.isNetworkOwner,
  );

  return { scope, adminScope };
}

/**
 * Alta de un socio en la red.
 *
 * El alta se hace en dos pasos:
 *   1. La RPC `invite_partner` autoriza el correo y crea el nodo de socio
 *      pendiente de registro. Es la base de datos la que decide, y comprueba
 *      que el patrocinio cuelgue del alcance de quien llama.
 *   2. Si hay clave de servidor, se genera un enlace privado de registro para
 *      enviárselo a la persona. Si no la hay, el socio puede registrarse por
 *      su cuenta con el correo autorizado.
 */
export async function invitePartnerAction(
  _previousState: InviteActionState,
  formData: FormData,
): Promise<InviteActionState> {
  const context = await getNetworkContext();

  if (!context.canManagePartners) {
    return {
      status: "error",
      message: "Solo el titular de la red o un administrador de grupo puede dar de alta socios.",
    };
  }

  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const displayName = String(formData.get("display_name") ?? "").trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { status: "error", message: "Introduce una dirección de correo válida." };
  }
  if (displayName.length < 2 || displayName.length > 160) {
    return {
      status: "error",
      message: "El nombre del socio debe tener entre 2 y 160 caracteres.",
    };
  }

  const scope = toScope(context);
  const result = await invitePartner(scope, { email, displayName });

  if (result === "already_registered") {
    return {
      status: "error",
      message: "Ese correo ya tiene un nodo de socio en esta red.",
    };
  }
  if (result === "not_authorized") {
    return {
      status: "error",
      message: "No puedes dar de alta socios fuera de tu grupo.",
    };
  }
  if (result !== "created") {
    return {
      status: "error",
      message: "No se pudo dar de alta el socio. Inténtalo de nuevo.",
    };
  }

  revalidatePath("/settings/members");

  // Enlace de registro: sin clave de servidor se omite y el socio se
  // registra por su cuenta con el correo ya autorizado.
  let admin: Awaited<ReturnType<typeof getSupabaseAdminClient>>;
  try {
    admin = await getSupabaseAdminClient();
  } catch {
    return {
      status: "success",
      message:
        "Socio dado de alta. Puede registrarse con ese correo: la cuenta ya está autorizada en la red.",
    };
  }

  const appOrigin = getConfiguredAppOrigin();
  if (!appOrigin) {
    return {
      status: "success",
      message:
        "Socio dado de alta. Puede registrarse con ese correo: la cuenta ya está autorizada en la red.",
    };
  }

  const { data: generatedLink, error: generateError } =
    await admin.auth.admin.generateLink({
      type: "invite",
      email,
      options: { redirectTo: `${appOrigin}/auth/confirm` },
    });

  if (generateError || !generatedLink?.properties?.hashed_token) {
    return {
      status: "success",
      message:
        "Socio dado de alta. No se pudo generar el enlace, pero puede registrarse con ese correo.",
    };
  }

  const inviteUrl = new URL("/auth/confirm", appOrigin);
  inviteUrl.searchParams.set("token_hash", generatedLink.properties.hashed_token);
  inviteUrl.searchParams.set("type", "invite");

  return {
    status: "success",
    message:
      "Socio dado de alta. Envíale el enlace para que establezca su contraseña: la cuenta ya está autorizada.",
    inviteUrl: inviteUrl.toString(),
  };
}

/** Baja de un socio de la red. */
export async function removePartnerAction(formData: FormData) {
  const context = await getNetworkContext();

  if (!context.canManagePartners) {
    go({ error: "Solo el titular de la red o un administrador de grupo puede retirar socios." });
  }

  const partnerId = String(formData.get("partner_id") ?? "");
  if (!partnerId) go({ error: "No se ha indicado el socio." });
  if (partnerId === context.partnerId) {
    go({ error: "No puedes darte de baja a ti mismo desde esta pantalla." });
  }

  const { scope, adminScope } = await resolveAdminScopeFor(context);
  if (!canManagePartner(adminScope, partnerId)) {
    go({ error: "Ese socio no está en tu alcance: lo lleva otro administrador." });
  }

  const removed = await removePartner(scope, partnerId);
  if (!removed) go({ error: "No se pudo dar de baja el socio." });

  revalidatePath("/settings/members");
  go({ success: "Socio dado de baja. Su cartera deja de ser accesible." });
}

/** Cambia el estado de un socio (activo, inactivo, retirado). */
export async function changePartnerStatusAction(formData: FormData) {
  const context = await getNetworkContext();

  if (!context.canManagePartners) {
    go({ error: "Solo el titular de la red o un administrador de grupo puede cambiar el estado de un socio." });
  }

  const partnerId = String(formData.get("partner_id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!partnerId) go({ error: "No se ha indicado el socio." });
  if (!["active", "inactive", "withdrawn", "pending"].includes(status)) {
    go({ error: "El estado seleccionado no es válido." });
  }

  const { scope, adminScope } = await resolveAdminScopeFor(context);
  if (!canManagePartner(adminScope, partnerId)) {
    go({ error: "Ese socio no está en tu alcance: lo lleva otro administrador." });
  }

  const updated = await setPartnerStatus(scope, partnerId, status);
  if (!updated) go({ error: "No se pudo cambiar el estado del socio." });

  revalidatePath("/settings/members");
  go({ success: "Estado del socio actualizado." });
}

/**
 * Concede o retira el cargo de administrador de grupo.
 *
 * Solo el titular de la red puede hacerlo: es el unico punto de confianza
 * para delegar. La base de datos lo comprueba tambien.
 */
export async function changePartnerAdminRoleAction(formData: FormData) {
  const context = await getNetworkContext();

  if (!context.isNetworkOwner) {
    go({ error: "Solo el titular de la red puede nombrar administradores de grupo." });
  }

  const partnerId = String(formData.get("partner_id") ?? "");
  const isGroupAdmin = String(formData.get("is_group_admin") ?? "1") === "1";
  if (!partnerId) go({ error: "No se ha indicado el socio." });
  if (partnerId === context.partnerId) {
    go({ error: "El titular de la red ya administra toda la red." });
  }

  const scope = toScope(context);
  const updated = await setPartnerAdminStatus(scope, partnerId, isGroupAdmin);
  if (!updated) go({ error: "No se pudo cambiar el cargo del socio." });

  revalidatePath("/settings/members");
  go({
    success: isGroupAdmin
      ? "El socio ya administra su grupo: da de alta, activa, desactiva y retira a los socios de su subárbol."
      : "El socio ya no administra su grupo.",
  });
}
