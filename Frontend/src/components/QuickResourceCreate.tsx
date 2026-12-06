import { useState } from "react";
import { Plus } from "lucide-react";
import { post } from "../lib/api";
import { resultMessage } from "../lib/utils";
import type { ResourceCatalogItem } from "../types";
import { Field, Modal, Notice } from "./UI";

export function QuickResourceCreate({ catalog, onCreated }: {
  catalog: ResourceCatalogItem[]; onCreated: (item: ResourceCatalogItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create() {
    setError("");
    if (!name.trim() || !category.trim()) { setError("Informe nome e categoria."); return; }
    const existing = catalog.find((item) => item.name.trim().toLocaleUpperCase("pt-BR") === name.trim().toLocaleUpperCase("pt-BR"));
    if (existing) { setError("Este recurso já existe no catálogo. Selecione-o na lista ou reative-o no catálogo."); return; }
    setBusy(true);
    try {
      const item = await post<ResourceCatalogItem>("/resource-catalog", { name: name.trim(), category: category.trim(), description: description.trim() || null, active: true });
      onCreated(item); setName(""); setCategory(""); setDescription(""); setOpen(false);
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  return <div>
    <button type="button" className="btn-secondary" aria-haspopup="dialog" disabled={busy} onClick={() => { setError(""); setOpen(true); }}><Plus aria-hidden="true" size={16} />Novo recurso</button>
    {open && <Modal title="Novo recurso do catálogo" width="max-w-lg" onClose={() => { if (!busy) setOpen(false); }}>
    <fieldset disabled={busy} className="space-y-4">
      {error && <Notice message={error} />}
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Nome do recurso"><input className="field" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="Categoria do recurso"><input className="field" maxLength={80} list="resource-categories" value={category} onChange={(event) => setCategory(event.target.value)} />
          <datalist id="resource-categories">{[...new Set(catalog.map((item) => item.category))].sort().map((value) => <option key={value} value={value} />)}</datalist></Field>
      </div>
      <details><summary className="cursor-pointer text-sm text-ink">Descrição opcional</summary>
        <Field label="Descrição do recurso"><input className="field mt-2" maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
      </details>
      <p className="muted text-xs">O recurso será salvo no catálogo compartilhado.</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => setOpen(false)}>Cancelar</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void create()}>{busy ? "Salvando…" : "Salvar e adicionar ao ambiente"}</button>
      </div>
    </fieldset>
    </Modal>}
  </div>;
}
