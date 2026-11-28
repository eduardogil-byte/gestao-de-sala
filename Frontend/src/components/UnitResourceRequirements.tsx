import { useEffect, useId, useState, type FormEvent } from "react";
import { put, read } from "../lib/api";
import { resultMessage } from "../lib/utils";
import { Busy, Field, Modal, Notice, SubmitButton, useUnsavedChanges } from "./UI";
import type { ResourceCatalogItem } from "../types";

type Requirement = { resourceCatalogItemId: number; name: string; category: string; quantity: number };

export function UnitResourceRequirements({ path, admin, title = "Recursos da UC", context, onClose }: { path: string; admin: boolean; title?: string; context?: string; onClose?: () => void }) {
  const [catalog, setCatalog] = useState<ResourceCatalogItem[]>([]);
  const [rows, setRows] = useState<Requirement[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saved, setSaved] = useState("[]");
  const [loaded, setLoaded] = useState(false);
  const formId = useId();
  const requestClose = useUnsavedChanges(admin && saved !== JSON.stringify(rows), busy, onClose);

  useEffect(() => {
    let active = true;
    Promise.all([read<ResourceCatalogItem[]>("/resource-catalog"), read<Requirement[]>(`${path}/resources`)])
      .then(([items, requirements]) => { if (active) { setCatalog(items); setRows(requirements); setSaved(JSON.stringify(requirements)); setLoaded(true); } })
      .catch((cause) => { if (active) setError(resultMessage(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!admin || busy || !loaded) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await put(`${path}/resources`, rows.map(({ resourceCatalogItemId, quantity }) => ({ resourceCatalogItemId, quantity })));
      setSaved(JSON.stringify(rows)); setSuccess("Recursos da UC salvos.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }

  const actions = <>
    {onClose && <button type="button" className="btn-secondary" disabled={busy} onClick={() => void requestClose()}>{admin ? "Cancelar" : "Fechar"}</button>}
    {admin && <SubmitButton form={formId} busy={busy} disabled={loading || !loaded}>Salvar recursos da UC</SubmitButton>}
  </>;
  const content = <form id={formId} className="space-y-4" onSubmit={(event) => void save(event)}>
    {context && <p className="font-medium text-ink break-words">{context}</p>}
    <p className="muted">Recursos necessários para a UC, considerados junto aos requisitos específicos de cada capacidade.</p>
    {loading && <Busy />}{error && <Notice message={error} />}{success && <Notice type="success" message={success} />}
    {loaded && rows.length === 0 && <Notice type="info" message="Nenhum recurso configurado para esta UC. Compatibilidade técnica não comprovada." />}
    {loaded && !admin && rows.length > 0 && <ul className="divide-y divide-line">{rows.map((row) => <li key={row.resourceCatalogItemId} className="py-3 text-sm break-words"><strong>{row.name}</strong> · {row.category}<p className="muted">Quantidade: {row.quantity}</p></li>)}</ul>}
    {loaded && admin && <fieldset disabled={busy} className="space-y-3">
      {rows.map((row) => <div key={row.resourceCatalogItemId} className="grid gap-3 rounded-panel border border-line p-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
        <p className="text-ink font-medium">{row.name} <span className="muted">· {row.category}</span></p>
        <Field label={`Quantidade necessária de ${row.name}`}><input className="field" type="number" min={1} max={100000} required value={row.quantity}
          onChange={(event) => setRows((current) => current.map((item) => item.resourceCatalogItemId === row.resourceCatalogItemId
            ? { ...item, quantity: Number(event.target.value) } : item))} /></Field>
        <button type="button" className="btn-quiet text-[var(--color-remove-ink)]" aria-label={`Remover ${row.name}`} onClick={() => setRows((current) => current.filter((item) => item.resourceCatalogItemId !== row.resourceCatalogItemId))}>Remover</button>
      </div>)}
      <p className="muted">Para recursos sem contagem, use quantidade 1 (presença).</p>
      {admin && <Field label="Adicionar recurso do catálogo"><select className="field" value="" onChange={(event) => {
        const item = catalog.find((candidate) => candidate.id === Number(event.target.value));
        if (item) setRows((current) => [...current, { resourceCatalogItemId: item.id, name: item.name, category: item.category, quantity: 1 }]);
      }}><option value="">Selecione</option>{catalog.filter((item) => item.active && !rows.some((row) => row.resourceCatalogItemId === item.id))
        .map((item) => <option key={item.id} value={item.id}>{item.name} · {item.category}</option>)}</select></Field>}
      <p className="muted">As alterações serão aplicadas ao salvar.</p>
    </fieldset>}
    {!onClose && actions}
  </form>;
  return onClose ? <Modal title={title} onClose={() => void requestClose()} width="max-w-3xl" footer={actions}>{content}</Modal> : content;
}
