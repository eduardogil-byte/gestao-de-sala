import { useEffect, useId, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { post, put, read } from "../lib/api";
import { useData } from "../lib/data";
import { resultMessage } from "../lib/utils";
import { Busy, Field, Modal, Notice, SubmitButton, useUnsavedChanges } from "./UI";
import { InfoTooltip } from "./InfoTooltip";
import { SearchCombobox } from "./SearchCombobox";
import type { ResourceCatalogItem } from "../types";

type Requirements = {
  roomKind: string | null; requiresProjector: boolean; requiredComputers: number | null;
  minRamGb: number | null; computersCritical: boolean;
  resources: { resourceCatalogItemId?: number | null; name: string; type: string; quantity: number; critical: boolean }[];
  software: { softwareId: number; requiredLicenses: number | null; critical: boolean }[];
};
const empty: Requirements = { roomKind: null, requiresProjector: false, requiredComputers: null,
  minRamGb: null, computersCritical: false, resources: [], software: [] };
const optionalNumber = (value: string) => value === "" ? null : Number(value);

export function CapabilityRequirements({ path, admin, title = "Requisitos da capacidade", context, onClose }: { path: string; admin: boolean; title?: string; context?: string; onClose?: () => void }) {
  const { data } = useData();
  const [draft, setDraft] = useState<Requirements | null>(null);
  const [registered, setRegistered] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [resourceCatalog, setResourceCatalog] = useState<ResourceCatalogItem[]>([]);
  const [picker, setPicker] = useState<"resource" | "software" | null>(null);
  const mounted = useRef(false);
  const [saved, setSaved] = useState("");
  const formId = useId();
  const requestClose = useUnsavedChanges(admin && !!draft && saved !== JSON.stringify(draft), busy, onClose);
  useEffect(() => {
    let active = true;
    read<ResourceCatalogItem[]>("/resource-catalog").then((items) => { if (active) setResourceCatalog(items); })
      .catch((cause) => { if (active) setError(resultMessage(cause)); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    read<Requirements & { registered: boolean }>(`${path}/environment-requirements`).then((value) => {
      if (typeof value?.registered !== "boolean" || (value.registered && (!Array.isArray(value.resources) || !Array.isArray(value.software))))
        throw new Error("A API retornou requisitos técnicos incompletos.");
      if (active) {
        const next = value.registered ? value : { ...empty };
        setRegistered(value.registered); setDraft(next); setSaved(JSON.stringify(next));
      }
    }).catch((cause) => { if (active) setError(resultMessage(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; mounted.current = false; };
  }, [path]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!admin || !draft || busy) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      if (registered) await put(`${path}/environment-requirements`, draft);
      else await post(`${path}/environment-requirements`, draft);
      if (mounted.current) {
        if (onClose) onClose();
        else { setRegistered(true); setSaved(JSON.stringify(draft)); setSuccess("Requisitos técnicos salvos."); }
      }
    } catch (cause) { if (mounted.current) setError(resultMessage(cause)); }
    finally { if (mounted.current) setBusy(false); }
  }
  const availableResources = resourceCatalog.filter(item => item.active && !draft?.resources.some(row => row.resourceCatalogItemId === item.id));
  const availableSoftware = data.software.filter(item => !draft?.software.some(row => row.softwareId === item.id));
  const pickerOptions = picker === "resource"
    ? availableResources.map(item => ({ id: String(item.id), displayName: item.name + " — " + item.category }))
    : availableSoftware.map(item => ({ id: String(item.id), displayName: item.name }));
  const pickerName = picker === "resource" ? "recurso" : "software";
  function addRequirement(id: string) {
    if (!draft || busy) return;
    if (picker === "resource") {
      const item = availableResources.find(candidate => candidate.id === Number(id));
      if (!item) return;
      setDraft({ ...draft, resources: [...draft.resources, { resourceCatalogItemId: item.id, name: item.name, type: item.category, quantity: 1, critical: false }] });
    } else {
      if (!availableSoftware.some(item => item.id === Number(id))) return;
      setDraft({ ...draft, software: [...draft.software, { softwareId: Number(id), requiredLicenses: null, critical: true }] });
    }
    setPicker(null);
  }
  const actions = <>
    {onClose && <button type="button" className="btn-secondary" disabled={busy} onClick={() => void requestClose()}>{admin ? "Cancelar" : "Fechar"}</button>}
    {admin && <SubmitButton form={formId} busy={busy} disabled={loading || !draft}>Salvar requisitos técnicos</SubmitButton>}
  </>;
  const content = <form id={formId} className="space-y-5" onSubmit={(e) => void save(e)}>
    <div className="flex items-center gap-2">
      {context && <p className="min-w-0 font-medium text-ink break-words">{context}</p>}
      <InfoTooltip label="Sobre os requisitos da capacidade">Critérios desta capacidade, considerados junto aos recursos da UC. Compatibilidade não garante disponibilidade do ambiente.</InfoTooltip>
    </div>
    {loading && <Busy />}{error && <Notice message={error} />}{success && <Notice type="success" message={success} />}
    {draft && !admin && registered && <div className="space-y-4">
      <section><h3 className="font-semibold text-ink mb-2">Ambiente e computadores</h3>
        <dl className="grid gap-3 sm:grid-cols-2 text-sm">
          <div><dt className="muted">Tipo de ambiente</dt><dd>{({ Comum: "Sala comum", Laboratorio: "Laboratório", Hibrida: "Híbrida", Oficina: "Oficina" } as Record<string, string>)[draft.roomKind ?? ""] ?? "Sem exigência de tipo"}</dd></div>
          <div><dt className="muted">Computadores</dt><dd>{draft.requiredComputers ?? "Sem quantidade exigida"}</dd></div>
          {draft.minRamGb !== null && <div><dt className="muted">RAM mínima por computador</dt><dd>{draft.minRamGb} GB</dd></div>}
        </dl>
      </section>
      <section><h3 className="font-semibold text-ink mb-2">Recursos</h3>
        {!draft.resources.length && !draft.requiresProjector ? <p className="muted">Nenhum recurso específico.</p> : <ul className="space-y-2 text-sm">
          {draft.requiresProjector && <li>Projetor — 1</li>}
          {draft.resources.map((row, index) => <li key={index} className="break-words">{row.name} — {row.quantity}<span className="block text-xs text-muted-ink">{row.type}</span></li>)}
        </ul>}
      </section>
      <section><h3 className="font-semibold text-ink mb-2">Softwares</h3>
        {draft.software.length === 0 ? <p className="muted">Nenhum software exigido.</p> : <ul className="space-y-2 text-sm">{draft.software.map((row) => <li key={row.softwareId}>{data.software.find((item) => item.id === row.softwareId)?.name ?? `Software ${row.softwareId}`}{row.requiredLicenses !== null && ` · ${row.requiredLicenses} licenças`}</li>)}</ul>}
      </section>
    </div>}
    {draft && admin && <>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <legend className="font-semibold text-ink mb-3">Ambiente e computadores</legend>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Tipo de ambiente exigido"><select className="field" value={draft.roomKind ?? ""} onChange={(e) => setDraft({ ...draft, roomKind: e.target.value || null })}>
            <option value="">Sem exigência de tipo</option><option value="Comum">Sala comum</option><option value="Laboratorio">Laboratório</option>
            <option value="Hibrida">Híbrida</option><option value="Oficina">Oficina</option>
          </select></Field>
          <Field label="Computadores necessários (opcional)"><input className="field" type="number" min={1} max={1000} required={draft.minRamGb !== null || draft.software.length > 0}
            value={draft.requiredComputers ?? ""} onChange={(e) => setDraft({ ...draft, requiredComputers: optionalNumber(e.target.value) })} /></Field>
          <Field label="RAM mínima por computador (GB, opcional)"><input className="field" type="number" min={1} max={4096}
            value={draft.minRamGb ?? ""} onChange={(e) => setDraft({ ...draft, minRamGb: optionalNumber(e.target.value) })} /></Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <h3 className="font-semibold text-ink">Recursos exigidos</h3>
          <button type="button" className="btn-secondary" aria-haspopup="dialog" disabled={draft.resources.length >= 100} onClick={() => setPicker("resource")}><Plus size={16} aria-hidden="true" />Adicionar recurso</button>
        </div>
        {(draft.resources.length > 0 || draft.requiresProjector) && <div className="w-full overflow-hidden rounded-panel border border-line">
          <table className="w-full table-fixed text-left text-sm text-ink" aria-label="Recursos exigidos">
            <thead className="bg-canvas"><tr className="border-b border-line"><th scope="col" className="p-3 font-semibold">Recurso</th><th scope="col" className="w-24 px-2 py-3 font-semibold sm:w-32">Quantidade</th><th scope="col" className="w-12 px-0 py-3"><span className="sr-only">Ações</span></th></tr></thead>
            <tbody className="divide-y divide-line bg-surface">
          {draft.requiresProjector && <tr><th scope="row" className="p-3 font-medium">Projetor</th><td className="px-2 py-3">1</td>
            <td className="py-3"><button type="button" className="btn-quiet min-h-11 min-w-11 text-[var(--color-remove-ink)]" aria-label="Remover requisito de projetor" onClick={() => setDraft({ ...draft, requiresProjector: false })}><Trash2 size={18} aria-hidden="true" /></button></td></tr>}
          {draft.resources.map((resource, index) => {
          const catalogItem = resourceCatalog.find(item => item.id === resource.resourceCatalogItemId);
          return <tr key={index}>
            <th scope="row" className="break-words p-3 font-medium">{catalogItem?.name ?? resource.name}
              <span className="block text-xs font-normal text-muted-ink">{catalogItem?.category ?? resource.type}</span></th>
            <td className="px-2 py-3"><input aria-label={`Quantidade exigida de ${catalogItem?.name ?? resource.name}`} className="field min-h-11 w-full" required type="number" min={1} max={100000} step={1} value={resource.quantity || ""}
              onChange={event => setDraft({ ...draft, resources: draft.resources.map((row, i) => i === index ? { ...row, quantity: Number(event.target.value) } : row) })} /></td>
            <td className="py-3"><button type="button" className="btn-quiet inline-flex min-h-11 min-w-11 items-center justify-center p-2 text-[var(--color-remove-ink)]" aria-label={`Remover requisito de recurso ${index + 1}`} onClick={() => setDraft((current) => current && ({ ...current, resources: current.resources.filter((_, i) => i !== index) }))}><Trash2 size={18} aria-hidden="true" /></button></td>
          </tr>;
        })}</tbody></table></div>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <h3 className="font-semibold text-ink">Softwares exigidos</h3>
          <button type="button" className="btn-secondary" aria-haspopup="dialog" onClick={() => setPicker("software")}><Plus size={16} aria-hidden="true" />Adicionar software</button>
        </div>
        {draft.software.length > 0 && <div className="w-full overflow-hidden rounded-panel border border-line">
          <table className="w-full table-fixed text-left text-sm text-ink" aria-label="Softwares exigidos">
            <thead className="bg-canvas"><tr className="border-b border-line"><th scope="col" className="p-3 font-semibold">Software</th><th scope="col" className="w-24 px-2 py-3 font-semibold sm:w-32">Licenças <span className="block text-xs font-normal text-muted-ink">Opcional</span></th><th scope="col" className="w-12 py-3"><span className="sr-only">Ações</span></th></tr></thead>
            <tbody className="divide-y divide-line bg-surface">{draft.software.map((software) => <tr key={software.softwareId}>
              <th scope="row" className="break-words p-3 font-medium">{data.software.find((s) => s.id === software.softwareId)?.name ?? `Software ${software.softwareId}`}</th>
              <td className="px-2 py-3"><label className="block"><span className="sr-only">Licenças necessárias (opcional)</span><input aria-label={`Licenças necessárias de ${data.software.find((s) => s.id === software.softwareId)?.name ?? software.softwareId} (opcional)`} className="field min-h-11 w-full" type="number" min={1} max={1000} step={1} value={software.requiredLicenses ?? ""}
                onChange={(e) => setDraft({ ...draft, software: draft.software.map((row) => row.softwareId === software.softwareId ? { ...row, requiredLicenses: optionalNumber(e.target.value) } : row) })} /></label></td>
              <td className="py-3"><button type="button" className="btn-quiet inline-flex min-h-11 min-w-11 items-center justify-center p-2 text-[var(--color-remove-ink)]" aria-label={`Remover requisito de software ${data.software.find((s) => s.id === software.softwareId)?.name ?? software.softwareId}`} onClick={() => setDraft((current) => current && ({ ...current, software: current.software.filter((row) => row.softwareId !== software.softwareId) }))}><Trash2 size={18} aria-hidden="true" /></button></td>
            </tr>)}</tbody>
          </table>
        </div>}
      </fieldset>
    </>}
    {!onClose && actions}
  </form>;
  return <>
    {onClose ? <Modal title={title} onClose={() => void requestClose()} width="max-w-3xl" footer={actions}>{content}</Modal> : content}
    {picker && <Modal title={"Adicionar " + pickerName} width="max-w-lg" onClose={() => setPicker(null)}
      footer={<button type="button" className="btn-secondary" onClick={() => setPicker(null)}>Cancelar</button>}>
      {pickerOptions.length ? <div className="min-h-[18rem]">
        <SearchCombobox label={"Buscar " + pickerName} placeholder={"Nome do " + pickerName} showAllOnFocus inlineResults
          options={pickerOptions} value="" onChange={addRequirement} clearLabel="Limpar busca" resultsLabel="Itens do catálogo" emptyMessage="Nenhum item encontrado." />
      </div> : <p className="muted">Nenhum outro item disponível no catálogo.</p>}
    </Modal>}
  </>;
}
