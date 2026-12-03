"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Confirmacion del enlace de alta de un socio.
 *
 * El enlace de invitacion verifica el acceso de la persona a la red. El vinculo
 * entre su cuenta y su nodo de socio lo hace la base de datos en el momento de
 * crearse la cuenta, de modo que aqui solo hay que verificar el token.
 */
export async function confirmInvitationAction(formData: FormData) {
  const tokenHash = String(formData.get("token_hash") ?? "").trim();
  const type = String(formData.get("type") ?? "");

  if (!tokenHash || type !== "invite") {
    redirect("/login?error=El%20enlace%20de%20invitaci%C3%B3n%20no%20es%20v%C3%A1lido");
  }

  const supabase = await createClient();

  const { error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: "invite",
  });

  if (verifyError) {
    redirect(
      `/login?error=${encodeURIComponent(
        "El enlace ha caducado o ya se ha utilizado. Solicita un nuevo enlace de alta.",
      )}`,
    );
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    await supabase.auth.signOut();
    redirect("/login?error=No%20se%20pudo%20verificar%20la%20cuenta");
  }

  // Si la cuenta venia de un alta propia y no tiene nodo de socio, se prepara
  // su red; si venia de una invitacion, el nodo ya esta enlazado.
  const { data: partner } = await supabase
    .from("partners")
    .select("id")
    .eq("auth_user_id", user.id)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();

  if (!partner) {
    await supabase.rpc("ensure_network_bootstrap", {
      p_display_name:
        user.user_metadata?.full_name ?? user.email?.split("@")[0] ?? "Mi red",
    });
  }

  redirect("/auth/set-password");
}
