import { useEffect, useId, useRef, useState } from "react";
import { post, put, read } from "../lib/api";
import { useData } from "../lib/data";
import { resultMessage } from "../lib/utils";
import { Busy, Checkbox, Field, Modal, Notice, SubmitButton, useUnsavedChanges } from "./UI";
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
      if (mounted.current) { setRegistered(true); setSaved(JSON.stringify(draft)); setSuccess("Requisitos técnicos salvos."); }
    } catch (cause) { if (mounted.current) setError(resultMessage(cause)); }
    finally { if (mounted.current) setBusy(false); }
  }
  const actions = <>
    {onClose && <button type="button" className="btn-secondary" disabled={busy} onClick={() => void requestClose()}>{admin ? "Cancelar" : "Fechar"}</button>}
    {admin && <SubmitButton form={formId} busy={busy} disabled={loading || !draft}>Salvar requisitos técnicos</SubmitButton>}
  </>;
  const content = <form id={formId} className="space-y-5" onSubmit={(e) => void save(e)}>
    {context && <p className="font-medium text-ink break-words">{context}</p>}
    <p className="muted">Critérios desta capacidade, considerados junto aos recursos da UC. Compatibilidade não garante disponibilidade do ambiente.</p>
    {loading && <Busy />}{error && <Notice message={error} />}{success && <Notice type="success" message={success} />}
    {!loading && draft && !registered && <Notice type="info" message="Requisitos ainda não cadastrados. A adequação técnica não está comprovada." />}
    {draft && !admin && registered && <div className="space-y-4">
      <section><h3 className="font-semibold text-ink mb-2">Ambiente e computadores</h3>
        <dl className="grid gap-3 sm:grid-cols-2 text-sm">
          <div><dt className="muted">Tipo de ambiente</dt><dd>{({ Comum: "Sala comum", Laboratorio: "Laboratório", Hibrida: "Híbrida", Oficina: "Oficina" } as Record<string, string>)[draft.roomKind ?? ""] ?? "Sem exigência de tipo"}</dd></div>
          <div><dt className="muted">Computadores</dt><dd>{draft.requiredComputers ?? "Sem quantidade exigida"}{draft.computersCritical && " · Crítico"}</dd></div>
          {draft.minRamGb !== null && <div><dt className="muted">RAM mínima por computador</dt><dd>{draft.minRamGb} GB</dd></div>}
          <div><dt className="muted">Projetor</dt><dd>{draft.requiresProjector ? "Obrigatório" : "Sem exigência"}</dd></div>
        </dl>
      </section>
      <section><h3 className="font-semibold text-ink mb-2">Recursos</h3>
        {draft.resources.length === 0 ? <p className="muted">Nenhum recurso específico.</p> : <ul className="space-y-2 text-sm">{draft.resources.map((row, index) => <li key={index} className="break-words">{row.name}: {row.quantity} · {row.type}{row.critical && " · Crítico"}</li>)}</ul>}
      </section>
      <section><h3 className="font-semibold text-ink mb-2">Softwares</h3>
        {draft.software.length === 0 ? <p className="muted">Nenhum software exigido.</p> : <ul className="space-y-2 text-sm">{draft.software.map((row) => <li key={row.softwareId}>{data.software.find((item) => item.id === row.softwareId)?.name ?? `Software ${row.softwareId}`}{row.requiredLicenses !== null && ` · ${row.requiredLicenses} licenças`}{row.critical && " · Crítico"}</li>)}</ul>}
      </section>
    </div>}
    {draft && admin && <>
      <fieldset disabled={busy} className="space-y-4">
        <legend className="font-semibold text-ink mb-3">Ambiente e computadores</legend>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Tipo de ambiente exigido"><select className="field" value={draft.roomKind ?? ""} onChange={(e) => setDraft({ ...draft, roomKind: e.target.value || null })}>
            <option value="">Sem exigência de tipo</option><option value="Comum">Sala comum</option><option value="Laboratorio">Laboratório</option>
            <option value="Hibrida">Híbrida</option><option value="Oficina">Oficina</option>
          </select></Field>
          <Field label="Computadores necessários (opcional)"><input className="field" type="number" min={1} max={1000} required={draft.minRamGb !== null || draft.software.length > 0} aria-describedby={`${formId}-computers-help`}
            value={draft.requiredComputers ?? ""} onChange={(e) => setDraft({ ...draft, requiredComputers: optionalNumber(e.target.value) })} /></Field>
          <Field label="RAM mínima por computador (GB, opcional)"><input className="field" type="number" min={1} max={4096}
            value={draft.minRamGb ?? ""} onChange={(e) => setDraft({ ...draft, minRamGb: optionalNumber(e.target.value) })} /></Field>
        </div>
        <p id={`${formId}-computers-help`} className="muted">RAM ou softwares exigem a quantidade de computadores. Critérios críticos podem impedir a compatibilidade quando não atendidos.</p>
        <Checkbox label="Projetor obrigatório" checked={draft.requiresProjector} onChange={(requiresProjector) => setDraft({ ...draft, requiresProjector })} />
        <Checkbox label="Computadores são requisito crítico" checked={draft.computersCritical} onChange={(computersCritical) => setDraft({ ...draft, computersCritical })} />
        <h3 className="font-semibold text-ink border-t border-line pt-4">Recursos exigidos</h3>
        {draft.resources.map((resource, index) => {
          const change = (patch: Partial<typeof resource>) => setDraft({ ...draft, resources: draft.resources.map((row, i) => i === index ? { ...row, ...patch } : row) });
          return <fieldset key={index} className="border border-line rounded-xl p-4 space-y-3">
            <legend className="px-1">Recurso {index + 1}</legend>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Recurso do catálogo"><select className="field" required={!resource.name} value={resource.resourceCatalogItemId ?? ""} onChange={(e) => {
                const item = resourceCatalog.find((candidate) => candidate.id === Number(e.target.value));
                if (item) change({ resourceCatalogItemId: item.id, name: item.name, type: item.category });
              }}><option value="">{!resource.resourceCatalogItemId && resource.name ? `${resource.name} · ${resource.type} (legado)` : "Selecione"}</option>
                {resourceCatalog.filter((item) => item.active || item.id === resource.resourceCatalogItemId).map((item) =>
                  <option key={item.id} value={item.id}>{item.name} · {item.category}{item.active ? "" : " (inativo)"}</option>)}</select></Field>
              <Field label="Quantidade exigida"><input className="field" required type="number" min={1} max={100000} value={resource.quantity} onChange={(e) => change({ quantity: Number(e.target.value) })} /></Field>
            </div>
            <Checkbox label="Recurso crítico" checked={resource.critical} onChange={(critical) => change({ critical })} />
            <button type="button" className="btn-quiet text-[var(--color-remove-ink)]" aria-label={`Remover requisito de recurso ${index + 1}`} onClick={() => setDraft((current) => current && ({ ...current, resources: current.resources.filter((_, i) => i !== index) }))}>Remover</button>
          </fieldset>;
        })}
        <Field label="Adicionar recurso do catálogo"><select className="field" value="" disabled={draft.resources.length >= 100} onChange={(event) => {
          const item = resourceCatalog.find((candidate) => candidate.id === Number(event.target.value));
          if (item) setDraft({ ...draft, resources: [...draft.resources, { resourceCatalogItemId: item.id, name: item.name, type: item.category, quantity: 1, critical: false }] });
        }}><option value="">Selecione</option>{resourceCatalog.filter((item) => item.active && !draft.resources.some((row) => row.resourceCatalogItemId === item.id)).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.category}</option>)}</select></Field>
        <h3 className="font-semibold text-ink border-t border-line pt-4">Softwares exigidos</h3>
        {admin && <Field label="Adicionar software exigido"><select className="field" value="" onChange={(e) => {
          if (e.target.value) setDraft({ ...draft, software: [...draft.software, { softwareId: Number(e.target.value), requiredLicenses: null, critical: true }] });
        }}><option value="">Selecione</option>{data.software.filter((s) => !draft.software.some((row) => row.softwareId === s.id))
          .map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
        {draft.software.map((software) => <fieldset key={software.softwareId} className="border border-line rounded-xl p-4 space-y-3">
          <legend className="px-1">{data.software.find((s) => s.id === software.softwareId)?.name ?? `Software ${software.softwareId}`}</legend>
          <Field label="Licenças necessárias (opcional)"><input className="field" type="number" min={1} max={1000} value={software.requiredLicenses ?? ""}
            onChange={(e) => setDraft({ ...draft, software: draft.software.map((row) => row.softwareId === software.softwareId ? { ...row, requiredLicenses: optionalNumber(e.target.value) } : row) })} /></Field>
          <Checkbox label="Software crítico" checked={software.critical} onChange={(critical) => setDraft({ ...draft, software: draft.software.map((row) => row.softwareId === software.softwareId ? { ...row, critical } : row) })} />
          <button type="button" className="btn-quiet text-[var(--color-remove-ink)]" aria-label={`Remover requisito de software ${data.software.find((s) => s.id === software.softwareId)?.name ?? software.softwareId}`} onClick={() => setDraft((current) => current && ({ ...current, software: current.software.filter((row) => row.softwareId !== software.softwareId) }))}>Remover</button>
        </fieldset>)}
        <p className="muted">As alterações serão aplicadas ao salvar.</p>
      </fieldset>
    </>}
    {!onClose && actions}
  </form>;
  return onClose ? <Modal title={title} onClose={() => void requestClose()} width="max-w-3xl" footer={actions}>{content}</Modal> : content;
}
