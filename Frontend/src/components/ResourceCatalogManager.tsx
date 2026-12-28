import { useRef, useState } from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { post, put, remove } from "../lib/api";
import { resultMessage } from "../lib/utils";
import type { ResourceCatalogItem } from "../types";
import { Card, Field, Modal, Notice, SectionHeading, SubmitButton, useConfirmation } from "./UI";

type Draft = { name: string; category: string; description: string; active: boolean };
const empty: Draft = { name: "", category: "", description: "", active: true };

export function ResourceCatalogManager({ catalog, onChanged }: {
  catalog: ResourceCatalogItem[]; onChanged: () => Promise<void>;
}) {
  const confirm = useConfirmation();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const deleting = useRef(false);
  const edit = (item: ResourceCatalogItem) => {
    setEditingId(item.id);
    setDraft({ name: item.name, category: item.category, description: item.description ?? "", active: item.active });
    setError(""); setSuccess("");
    setEditorOpen(true);
  };
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setSuccess("");
    try {
      if (editingId) await put(`/resource-catalog/${editingId}`, draft);
      else await post("/resource-catalog", draft);
      await onChanged();
      setEditingId(null); setDraft(empty);
      setEditorOpen(false);
      setSuccess("Catálogo de recursos atualizado.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  async function reactivate(item: ResourceCatalogItem) {
    setBusy(true); setError(""); setSuccess("");
    try {
      await put(`/resource-catalog/${item.id}`, { name: item.name, category: item.category, description: item.description, active: true });
      await onChanged();
      setDraft(current => ({ ...current, active: true }));
      setSuccess("Recurso reativado.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  async function deleteResource() {
    if (editingId === null || busy || deleting.current) return;
    const item = catalog.find(item => item.id === editingId);
    if (!item) return;
    deleting.current = true;
    setBusy(true); setError(""); setSuccess("");
    try {
      if (!await confirm({ title: "Excluir recurso", message: `Excluir “${item.name}” do catálogo? Esta ação não pode ser desfeita. Recursos em uso não podem ser excluídos.`, confirmLabel: "Excluir recurso", danger: true })) return;
      await remove(`/resource-catalog/${item.id}`);
      setEditingId(null); setDraft(empty); setEditorOpen(false);
      await onChanged();
      setSuccess("Recurso excluído do catálogo.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { deleting.current = false; setBusy(false); }
  }
  return <Card className="p-5 mt-6 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <SectionHeading title="Catálogo de recursos" subtitle="Recursos compartilhados entre os ambientes." />
      <button type="button" className="btn-primary" disabled={busy} onClick={() => { setEditingId(null); setDraft(empty); setError(""); setSuccess(""); setEditorOpen(true); }}><Plus size={17} aria-hidden="true" />Novo tipo de recurso</button>
    </div>
    {error && !editorOpen && <Notice message={error} />}{success && <Notice type="success" message={success} />}
    {catalog.length ? <ul aria-label="Recursos do catálogo" tabIndex={0} className="grid max-h-[min(50dvh,20rem)] auto-rows-max overflow-y-auto overscroll-contain gap-2 sm:grid-cols-2 pr-2 [scrollbar-gutter:stable] focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
      {catalog.map((item) => <li key={item.id} className="min-w-0">
        <button type="button" aria-label={`Editar recurso ${item.name}`} aria-haspopup="dialog" disabled={busy} onClick={() => edit(item)}
          className="flex h-full min-h-16 w-full min-w-0 items-center rounded-panel border border-line bg-surface px-3 py-3 text-left transition-colors hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-skybrand-500">
          <span className="block min-w-0 break-words">
            <span className="block font-semibold text-ink">{item.name}</span>
            <span className="block text-sm text-muted-ink">{item.category}</span>
            {item.description && <span className="block text-sm text-muted-ink">{item.description}</span>}
          </span>
        </button>
      </li>)}
    </ul> : <p className="muted">Nenhum tipo cadastrado. Cadastre o primeiro recurso para associá-lo a um ambiente.</p>}
    {editorOpen && <Modal title={editingId ? "Editar tipo de recurso" : "Novo tipo de recurso"} width="max-w-xl" onClose={() => { if (!busy) { setEditorOpen(false); setError(""); } }}>
    {error && <div className="mb-3"><Notice message={error} /></div>}
    <form onSubmit={(event) => void save(event)}><fieldset disabled={busy} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome"><input className="field" required maxLength={120} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
        <Field label="Categoria (opcional)"><input className="field" maxLength={80} value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} /></Field>
        <Field label="Descrição (opcional)"><input className="field" maxLength={500} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></Field>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {editingId !== null && !draft.active && <button type="button" className="btn-secondary" disabled={busy} onClick={() => {
          const item = catalog.find(item => item.id === editingId);
          if (item) void reactivate(item);
        }}><RotateCcw size={16} aria-hidden="true" />Reativar</button>}
        {editingId !== null && <button type="button" disabled={busy}
          className="btn-secondary mr-auto min-h-11 border-[var(--color-remove-line)] text-[var(--color-remove-ink)] hover:bg-[var(--color-remove-soft)] hover:border-[var(--color-remove-line)] focus-visible:outline-[var(--color-remove-ink)]"
          onClick={() => void deleteResource()}><Trash2 size={18} aria-hidden="true" />Excluir recurso</button>}
        <button type="button" className="btn-secondary" onClick={() => { setEditorOpen(false); setError(""); }}>Cancelar</button>
        <SubmitButton busy={busy}>{editingId ? "Salvar alterações" : "Adicionar recurso"}</SubmitButton>
      </div>
    </fieldset></form>
    </Modal>}
  </Card>;
}
