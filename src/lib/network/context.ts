/**
 * NEXUS NETWORK CRM · Contexto de red
 *
 * Sustituye al contexto de "espacio de trabajo" del modelo heredado.
 *
 * En el modelo de red no existe un espacio de trabajo compartido: cada login
 * tiene un NODO DE SOCIO propio, y ese nodo es su cartera. El titular de la
 * red es, ademas, el `owner_id` de todas las filas de la red, pero NO ve las
 * carteras de sus socios: eso lo resuelve la RLS del servidor, no este
 * fichero.
 *
 * Este modulo solo resuelve el ambito del usuario (que nodo es suyo, de que
 * red forma parte y que rol tiene). No decide permisos de lectura: de eso se
 * encarga `private.owned_partner_ids` en la base de datos.
 */

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_ADMIN_STATUS } from "@/lib/domain/network-admin";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

export type NetworkRole = "owner" | "partner";

export type NetworkContext = {
  /** Cliente de Supabase de esta peticion. */
  supabase: SupabaseClient<Database>;
  /** Usuario autenticado. */
  user: User;
  /** Nodo de socio propio: la cartera del usuario. */
  partnerId: string;
  /** Titular de la red a la que pertenece el nodo. */
  networkOwnerId: string;
  /** Rol en la cuenta. */
  role: NetworkRole;
  /** `true` si el usuario es el titular de la red. */
  isNetworkOwner: boolean;
  /** Nombre del nodo de socio propio. */
  partnerName: string;
  /** `true` si puede administrar socios y equipos de la red. */
  canManageNetwork: boolean;
  /**
   * `true` si el nodo propio administra su subarbol (administrador de grupo).
   * El cargo solo es efectivo si el nodo esta activo.
   */
  isGroupAdmin: boolean;
  /**
   * `true` si puede dar de alta, activar, desactivar, retirar y asignar equipo
   * a socios: el titular de la red o un administrador de grupo.
   */
  canManagePartners: boolean;
};

export type NetworkScope = {
  supabase: SupabaseClient<Database>;
  partnerId: string;
  networkOwnerId: string;
  userId: string;
};

/**
 * Resuelve el contexto de red del usuario autenticado.
 *
 * Redirige a /login si no hay sesion y a /onboarding si la cuenta existe pero
 * todavia no tiene nodo de socio asignado.
 */
export async function getNetworkContext(): Promise<NetworkContext> {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, display_name, role")
    .eq("id", user.id)
    .maybeSingle();

  const { data: partner } = await supabase
    .from("partners")
    .select("id, owner_id, display_name, status, is_group_admin")
    .eq("auth_user_id", user.id)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();

  if (!partner) redirect("/onboarding");

  const role: NetworkRole = profile?.role === "owner" ? "owner" : "partner";
  const isNetworkOwner = partner.owner_id === user.id;
  const isGroupAdmin =
    partner.is_group_admin && partner.status === ACTIVE_ADMIN_STATUS;

  return {
    supabase,
    user,
    partnerId: partner.id,
    networkOwnerId: partner.owner_id,
    role,
    isNetworkOwner,
    partnerName: partner.display_name,
    canManageNetwork: isNetworkOwner,
    isGroupAdmin,
    canManagePartners: isNetworkOwner || isGroupAdmin,
  };
}

/**
 * Igual que `getNetworkContext`, pero sin redirigir. Devuelve `null` si no
 * hay sesion o si la cuenta aun no tiene nodo de socio. Lo usan las acciones
 * que deben responder con un error en lugar de una navegacion.
 */
export async function getNetworkContextOrNull(): Promise<NetworkContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("id", user.id)
    .maybeSingle();

  const { data: partner } = await supabase
    .from("partners")
    .select("id, owner_id, display_name, status, is_group_admin")
    .eq("auth_user_id", user.id)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();

  if (!partner) return null;

  const role: NetworkRole = profile?.role === "owner" ? "owner" : "partner";
  const isNetworkOwner = partner.owner_id === user.id;
  const isGroupAdmin =
    partner.is_group_admin && partner.status === ACTIVE_ADMIN_STATUS;

  return {
    supabase,
    user,
    partnerId: partner.id,
    networkOwnerId: partner.owner_id,
    role,
    isNetworkOwner,
    partnerName: partner.display_name,
    canManageNetwork: isNetworkOwner,
    isGroupAdmin,
    canManagePartners: isNetworkOwner || isGroupAdmin,
  };
}

/** Reduce el contexto al ambito que necesita el repositorio. */
export function toScope(context: NetworkContext): NetworkScope {
  return {
    supabase: context.supabase,
    partnerId: context.partnerId,
    networkOwnerId: context.networkOwnerId,
    userId: context.user.id,
  };
}
