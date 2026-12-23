import { useState } from "react";
import { put, remove } from "../lib/api";
import { resultMessage } from "../lib/utils";
import type { InstalledSoftware, Software } from "../types";
import { Field, Modal, Notice, useConfirmation } from "./UI";

type LicenseDetails = Pick<InstalledSoftware, "licenseQuantity" | "licenseExpiresOn">;

export function SoftwareEditor({ software, licenses, onClose, onChanged }: { software: Software; licenses?: LicenseDetails; onClose: () => void; onChanged: (deleted: boolean, name: string, licenseDetails?: LicenseDetails) => void | Promise<void> }) {
  const [name, setName] = useState(software.name);
  const [licenseQuantity, setLicenseQuantity] = useState(licenses?.licenseQuantity == null ? "" : String(licenses.licenseQuantity));
  const [licenseExpiresOn, setLicenseExpiresOn] = useState(licenses?.licenseExpiresOn ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = useConfirmation();
  async function save() {
    if (busy) return;
    if (name.trim().length < 2) { setError("Informe um nome com pelo menos 2 caracteres."); return; }
    const quantity = licenseQuantity === "" ? null : Number(licenseQuantity);
    if (licenses && quantity != null && (!Number.isInteger(quantity) || quantity < 1 || quantity > 2147483647)) {
      setError("Informe uma quantidade inteira de licenças maior que zero."); return;
    }
    setBusy(true); setError("");
    try {
      if (name.trim() !== software.name) await put(`/software/${software.id}`, { name: name.trim() });
      await onChanged(false, name.trim(), licenses ? { licenseQuantity: quantity, licenseExpiresOn: licenseExpiresOn || null } : undefined);
      onClose();
    }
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
      {licenses && <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Licenças (opcional)"><input className="field" type="number" min={1} max={2147483647} step={1} value={licenseQuantity} onChange={event => setLicenseQuantity(event.target.value)} /></Field>
        <Field label="Validade da licença (opcional)"><input className="field" type="date" value={licenseExpiresOn} onChange={event => setLicenseExpiresOn(event.target.value)} /></Field>
      </div>}
      <div className="flex flex-wrap justify-between gap-3">
        <button type="button" className="btn border border-[var(--color-remove-line)] bg-[var(--color-remove-soft)] text-[var(--color-remove-ink)]" onClick={() => void deleteSoftware()}>Excluir software</button>
        <div className="flex gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button><button type="button" className="btn-primary" onClick={() => void save()}>{busy ? "Salvando…" : "Salvar"}</button></div>
      </div>
    </fieldset>
  </Modal>;
}
