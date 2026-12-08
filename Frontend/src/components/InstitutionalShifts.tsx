import { useState, type FormEvent } from "react";
import { useData } from "../lib/data";
import { put } from "../lib/api";
import { resultMessage } from "../lib/utils";
import { Field, Modal, Notice, SubmitButton } from "./UI";

export function InstitutionalShifts() {
  const { data, reload } = useData();
  const [open, setOpen] = useState(false);
  const [shiftId, setShiftId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  function select(id: string) {
    const shift = data.shifts.find(item => String(item.id) === id);
    setShiftId(id); setStart(shift?.startsAt.slice(0, 5) ?? ""); setEnd(shift?.endsAt.slice(0, 5) ?? "");
    setError(""); setSuccess("");
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    const shift = data.shifts.find(item => String(item.id) === shiftId);
    if (busy || !shift) return;
    if (!start || !end || start >= end) { setError("O término deve ser depois do início."); return; }
    setBusy(true); setError(""); setSuccess("");
    try {
      await put(`/shifts/${shift.id}`, { name: shift.name, startsAt: `${start}:00`, endsAt: `${end}:00` });
      await reload(); setSuccess("Horário do turno atualizado.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="btn-secondary" disabled={!data.shifts.length} onClick={() => { select(String(data.shifts[0]?.id ?? "")); setOpen(true); }}>Horários dos turnos</button>
    {open && <Modal title="Turnos institucionais" onClose={() => { if (!busy) setOpen(false); }} width="max-w-lg">
      <form onSubmit={event => void save(event)} className="space-y-4">
        <p className="text-sm text-muted-ink">Altere os horários dos turnos existentes. As reservas já feitas mantêm seus horários. Turnos usados em grades publicadas têm alteração bloqueada.</p>
        {error && <Notice message={error} />}{success && <Notice type="success" message={success} />}
        <fieldset disabled={busy} className="space-y-4">
          <Field label="Turno institucional"><select required className="field" value={shiftId} onChange={event => select(event.target.value)}>
            <option value="">Selecione</option>{data.shifts.map(shift => <option key={shift.id} value={shift.id}>{shift.name}</option>)}
          </select></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Início do turno"><input className="field" type="time" required value={start} onChange={event => setStart(event.target.value)} /></Field>
            <Field label="Término do turno"><input className="field" type="time" required value={end} onChange={event => setEnd(event.target.value)} /></Field>
          </div>
          <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Fechar</button><SubmitButton busy={busy} disabled={!shiftId}>Salvar horário</SubmitButton></div>
        </fieldset>
      </form>
    </Modal>}
  </>;
}
