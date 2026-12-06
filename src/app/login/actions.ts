"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getPublicOriginWithFallback } from "@/lib/config/env";

function fail(message: string): never {
  redirect(`/login?error=${encodeURIComponent(message)}`);
}

/** Inicio de sesion. */
export async function signInAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    fail("Introduce tu correo y tu contraseña.");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    fail(
      "No se pudo iniciar sesión. Revisa el correo y la contraseña e inténtalo de nuevo.",
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) fail("No se pudo iniciar sesión.");

  // Una cuenta sin nodo de socio necesita configurar su red antes de entrar.
  const { data: partner } = await supabase
    .from("partners")
    .select("id")
    .eq("auth_user_id", user.id)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();

  redirect(partner ? "/dashboard" : "/onboarding");
}

/** Cierre de sesion. */
export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/**
 * Alta de cuenta.
 *
 * La autorizacion vive en la base de datos: solo se admiten los correos que el
 * titular de la red ha dado de alta. Aqui solo se traducen los errores.
 */
export async function signUpAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const fullName = String(formData.get("full_name") ?? "").trim();

  if (!email || !password || !fullName) {
    fail("Completa nombre, correo y contraseña.");
  }

  if (password.length < 8) {
    fail("La contraseña debe tener al menos 8 caracteres.");
  }

  // La URL de retorno del correo de confirmacion. Sin ella, Supabase no
  // sabe a donde volver y el alta se queda a medias.
  const origin = getPublicOriginWithFallback();

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
      ...(origin ? { emailRedirectTo: `${origin}/auth/callback` } : {}),
    },
  });

  if (error) {
    const notAllowed =
      error.message.toLowerCase().includes("not allowed") ||
      error.message.toLowerCase().includes("autoriz") ||
      error.message.toLowerCase().includes("permit");

    fail(
      notAllowed
        ? "Esta dirección todavía no está autorizada en la red. Pide al titular que te dé de alta."
        : "No se pudo crear la cuenta. Inténtalo de nuevo.",
    );
  }

  redirect(
    "/login?message=" +
      encodeURIComponent(
        "Cuenta creada. Revisa tu correo para confirmar la dirección y entrar en tu red.",
      ),
  );
}
