"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getNetworkContext, toScope } from "@/lib/network/context";
import { resetOwnPortfolio } from "@/lib/network/repository";

export async function resetPortfolioAction(formData: FormData) {
  const confirmation = String(formData.get("confirmation") ?? "");
  const acknowledged = String(formData.get("acknowledged") ?? "");

  if (confirmation !== "RESTABLECER" || acknowledged !== "yes") {
    redirect("/settings/reset?error=confirmation");
  }

  const context = await getNetworkContext();

  if (!context.isNetworkOwner) {
    redirect("/dashboard?error=forbidden");
  }

  try {
    await resetOwnPortfolio(toScope(context));
  } catch (error) {
    console.error(
      "Error al restablecer la cartera:",
      error instanceof Error ? error.message : error,
    );
    redirect("/settings/reset?error=operation");
  }

  revalidatePath("/dashboard");
  revalidatePath("/contacts");
  revalidatePath("/opportunities");
  revalidatePath("/activity");
  revalidatePath("/calendar");
  revalidatePath("/next-best-action");
  revalidatePath("/nba-analytics");
  revalidatePath("/settings/members");

  redirect("/settings/reset?success=1");
}
