import { useState } from "react";
import { put, remove } from "../lib/api";
import { resultMessage } from "../lib/utils";
import type { Software } from "../types";
import { Field, Modal, Notice, useConfirmation } from "./UI";

export function SoftwareEditor({ software, onClose, onChanged }: { software: Software; onClose: () => void; onChanged: (deleted: boolean, name: string) => void | Promise<void> }) {
  const [name, setName] = useState(software.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = useConfirmation();
  async function save() {
    if (busy) return;
    if (name.trim().length < 2) { setError("Informe um nome com pelo menos 2 caracteres."); return; }
    setBusy(true); setError("");
    try { await put(`/software/${software.id}`, { name: name.trim() }); await onChanged(false, name.trim()); onClose(); }
    catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  async function deleteSoftware() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      if (!await confirm({ title: "Excluir software", message: `Excluir ${software.name} do catálogo? Softwares em uso não podem ser excluídos.`, confirmLabel: "Excluir software", danger: true })) return;
      await remove(`/software/${software.id}`); await onChanged(true, software.name); onClose();
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  return <Modal title="Editar software" width="max-w-md" onClose={() => { if (!busy) onClose(); }}>
    <fieldset disabled={busy} className="space-y-4">
      {error && <Notice message={error} />}
      <Field label="Nome do software"><input className="field" required minLength={2} maxLength={100} value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void save(); } }} /></Field>
      <div className="flex flex-wrap justify-between gap-3">
        <button type="button" className="btn border border-[var(--color-remove-line)] bg-[var(--color-remove-soft)] text-[var(--color-remove-ink)]" onClick={() => void deleteSoftware()}>Excluir software</button>
        <div className="flex gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button><button type="button" className="btn-primary" onClick={() => void save()}>{busy ? "Salvando…" : "Salvar"}</button></div>
      </div>
    </fieldset>
  </Modal>;
}
