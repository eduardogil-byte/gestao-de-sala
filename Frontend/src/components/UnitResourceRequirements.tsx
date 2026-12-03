import { useEffect, useId, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { put, read } from "../lib/api";
import { resultMessage } from "../lib/utils";
import { Busy, Field, Modal, Notice, SubmitButton, useUnsavedChanges } from "./UI";
import { InfoTooltip } from "./InfoTooltip";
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
    {(context || loaded && rows.length === 0) && <div className="flex items-center gap-2">
      {context && <p className="min-w-0 font-medium text-ink break-words">{context}</p>}
      {loaded && rows.length === 0 && <InfoTooltip label="Aviso sobre os recursos da UC">Nenhum recurso configurado para esta UC. Compatibilidade técnica não comprovada.</InfoTooltip>}
    </div>}
    {loading && <Busy />}{error && <Notice message={error} />}{success && <Notice type="success" message={success} />}
    {loaded && !admin && rows.length === 0 && <p className="text-sm text-muted-ink" role="status">Esta UC ainda não tem recursos cadastrados.</p>}
    {loaded && <fieldset disabled={busy} className="min-w-0 space-y-3">
      {rows.length > 0 && <div className="overflow-hidden rounded-panel border border-line">
        <table className="w-full table-fixed text-left text-sm text-ink">
          <caption className="sr-only">Recursos necessários para a UC</caption>
          <thead className="bg-canvas"><tr className="border-b border-line">
            <th scope="col" className="p-3 font-semibold">Recurso</th>
            <th scope="col" className="w-24 px-2 py-3 font-semibold sm:w-32">Quantidade</th>
            {admin && <th scope="col" className="w-14 px-1 py-3"><span className="sr-only">Ações</span></th>}
          </tr></thead>
          <tbody className="divide-y divide-line bg-surface">{rows.map((row) => <tr key={row.resourceCatalogItemId}>
            <th scope="row" className="break-words p-3 font-medium"><span>{row.name}</span><span className="mt-1 block text-xs font-normal text-muted-ink">{row.category}</span></th>
            <td className="px-2 py-3">{admin ? <input aria-label={`Quantidade necessária de ${row.name}`} className="field min-h-11 w-full" type="number" min={1} max={100000} step={1} required value={row.quantity}
          onChange={(event) => setRows((current) => current.map((item) => item.resourceCatalogItemId === row.resourceCatalogItemId
            ? { ...item, quantity: Number(event.target.value) } : item))} /> : row.quantity}</td>
            {admin && <td className="px-1 py-3"><button type="button" className="btn-quiet inline-flex min-h-11 min-w-11 items-center justify-center p-2 text-[var(--color-remove-ink)]" aria-label={`Remover ${row.name}`} onClick={() => setRows((current) => current.filter((item) => item.resourceCatalogItemId !== row.resourceCatalogItemId))}><Trash2 size={18} aria-hidden="true" /></button></td>}
          </tr>)}</tbody>
        </table>
      </div>}
      {admin && <Field label="Adicionar recurso do catálogo"><select className="field" value="" onChange={(event) => {
        const item = catalog.find((candidate) => candidate.id === Number(event.target.value));
        if (item) setRows((current) => [...current, { resourceCatalogItemId: item.id, name: item.name, category: item.category, quantity: 1 }]);
      }}><option value="">Selecione</option>{catalog.filter((item) => item.active && !rows.some((row) => row.resourceCatalogItemId === item.id))
        .map((item) => <option key={item.id} value={item.id}>{item.name} · {item.category}</option>)}</select></Field>}
    </fieldset>}
    {!onClose && actions}
  </form>;
  return onClose ? <Modal title={title} onClose={() => void requestClose()} width="max-w-3xl" footer={actions}>{content}</Modal> : content;
}
