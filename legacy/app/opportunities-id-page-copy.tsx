import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { deleteOpportunityAction, updateOpportunityAction } from "../actions";
import { ConfirmDeleteButton } from "../confirm-delete-button";

export const dynamic = "force-dynamic";

export default async function OpportunityDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");
  const db = supabase as any;
  const { data: membership } = await db.from("workspace_members").select("workspace_id").eq("user_id", auth.user.id).limit(1).maybeSingle();
  if (!membership?.workspace_id) redirect("/onboarding");

  const { data: opportunity, error } = await db.from("opportunities").select("*").eq("id", id).eq("workspace_id", membership.workspace_id).maybeSingle();
  if (error || !opportunity) notFound();
  const { data: contacts } = await db.from("contacts").select("id,first_name,last_name,company").eq("workspace_id", membership.workspace_id).order("first_name").limit(500);

  return <main className="mx-auto max-w-3xl space-y-6 p-6 md:p-8">
    <Link href="/opportunities" className="text-sm text-slate-500 hover:text-slate-900">← Volver al pipeline</Link>
    <header><p className="text-sm text-slate-500">OPORTUNIDAD</p><h1 className="mt-1 text-3xl font-semibold text-slate-950">{opportunity.title}</h1><p className="mt-2 text-sm text-slate-600">Edita el estado comercial y las previsiones.</p></header>
    {query.saved && <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Cambios guardados.</p>}
    {query.error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">No se pudo completar la operación. Comprueba los datos.</p>}
    <form action={updateOpportunityAction} className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
      <input type="hidden" name="id" value={opportunity.id} />
      <Field label="Nombre"><input name="title" required minLength={2} maxLength={160} defaultValue={opportunity.title} className={input} /></Field>
      <Field label="Contacto"><select name="contact_id" defaultValue={opportunity.contact_id ?? ""} className={input}><option value="">Sin contacto vinculado</option>{(contacts ?? []).map((c: any) => <option key={c.id} value={c.id}>{[c.first_name,c.last_name].filter(Boolean).join(" ")}{c.company ? ` · ${c.company}` : ""}</option>)}</select></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Valor (€)"><input name="value" type="number" min="0" step="0.01" defaultValue={opportunity.value} className={input} /></Field>
        <Field label="Probabilidad (%)"><input name="probability" type="number" min="0" max="100" step="1" defaultValue={opportunity.probability} className={input} /></Field>
        <Field label="Etapa"><select name="stage" defaultValue={opportunity.stage} className={input}>{stages.map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Cierre previsto"><input name="expected_close_date" type="date" defaultValue={opportunity.expected_close_date ?? ""} className={input} /></Field>
        <Field label="Próxima acción"><input name="next_action_at" type="datetime-local" defaultValue={opportunity.next_action_at ? new Date(opportunity.next_action_at).toISOString().slice(0,16) : ""} className={input} /></Field>
      </div>
      <div className="flex flex-wrap justify-end gap-3"><button className="rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-medium text-white">Guardar cambios</button></div>
    </form>
    <form action={deleteOpportunityAction} className="flex items-center justify-between rounded-xl border border-red-200 p-5">
      <div><p className="font-medium text-slate-900">Eliminar oportunidad</p><p className="mt-1 text-xs text-slate-500">La acción no se puede deshacer.</p></div>
      <input type="hidden" name="id" value={opportunity.id} />
      <ConfirmDeleteButton />
    </form>
  </main>;
}

const stages = [["new","Nuevo"],["contacted","Contactado"],["qualified","Cualificado"],["proposal","Propuesta"],["negotiation","Negociación"],["won","Ganado"],["lost","Perdido"]];
const input = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200";
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-sm font-medium text-slate-700">{label}{children}</label>; }
