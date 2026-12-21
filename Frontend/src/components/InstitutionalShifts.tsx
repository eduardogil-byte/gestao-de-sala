import { useId, useRef, useState, type FormEvent } from "react";
import { useData } from "../lib/data";
import { put } from "../lib/api";
import { resultMessage } from "../lib/utils";
import { Field, Modal, Notice, SubmitButton } from "./UI";

type Editing = "time" | "hours";

export function InstitutionalShifts() {
  const { data, reload } = useData();
  const [open, setOpen] = useState(false);
  const [shiftId, setShiftId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [hours, setHours] = useState("");
  const formId = useId();
  const editTimeButton = useRef<HTMLButtonElement>(null);
  const editHoursButton = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const shift = data.shifts.find(item => String(item.id) === shiftId);
  function select(id: string) {
    setShiftId(id); setEditing(null); setError(""); setSuccess("");
  }
  function beginEditing(field: Editing) {
    if (!shift || busy) return;
    if (field === "time") {
      setStart(shift.startsAt.slice(0, 5)); setEnd(shift.endsAt.slice(0, 5));
    } else setHours(String(shift.pedagogicalHours ?? 4));
    setEditing(field); setError(""); setSuccess("");
  }
  function finishEditing() {
    const button = editing === "time" ? editTimeButton : editHoursButton;
    setEditing(null); setError("");
    requestAnimationFrame(() => button.current?.focus());
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !shift || editing !== "time") return;
    if (!start || !end || start >= end) { setError("O término deve ser depois do início."); return; }
    setBusy(true); setError(""); setSuccess("");
    try {
      await put(`/shifts/${shift.id}`, { name: shift.name, startsAt: `${start}:00`, endsAt: `${end}:00` });
      await reload(); setSuccess("Horário do turno atualizado."); finishEditing();
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  async function saveHours(event: FormEvent) {
    event.preventDefault();
    if (busy || !shift || editing !== "hours") return;
    const value = Number(hours);
    if (!Number.isFinite(value) || value <= 0 || value > 24 || Number(value.toFixed(2)) !== value) {
      setError("Informe um valor entre 0,01 e 24 horas, com até duas casas decimais.");
      return;
    }
    setBusy(true); setError(""); setSuccess("");
    try {
      await put(`/shifts/${shift.id}/pedagogical-hours`, { hours: value });
      await reload();
      setSuccess("Horas pedagógicas atualizadas."); finishEditing();
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="btn-secondary" disabled={!data.shifts.length} onClick={() => { select(String(data.shifts[0]?.id ?? "")); setOpen(true); }}>Turnos institucionais</button>
    {open && <Modal title="Turnos institucionais" onClose={() => { if (!busy) setOpen(false); }} width="max-w-lg">
      <div className="space-y-4">
        <Field label="Turno institucional"><select className="field" value={shiftId} disabled={busy || editing !== null} onChange={event => select(event.target.value)}>
            <option value="">Selecione</option>{data.shifts.map(shift => <option key={shift.id} value={shift.id}>{shift.name}</option>)}
        </select></Field>
        {success && <Notice type="success" message={success} />}
        {shift && <>
          <section className="space-y-3 rounded-panel border border-line bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0"><h3 className="text-sm font-semibold text-ink">Horário do turno</h3>
                <p className="mt-1 font-medium tabular-nums text-ink">{shift.startsAt.slice(0, 5)} às {shift.endsAt.slice(0, 5)}</p>
              </div>
              {!editing && <button ref={editTimeButton} type="button" className="btn-quiet" aria-label="Alterar horário do turno" onClick={() => beginEditing("time")}>Alterar</button>}
            </div>
            {editing === "time" && <form onSubmit={event => void save(event)} className="space-y-3" noValidate>
              <p className="text-sm text-muted-ink">Reservas existentes mantêm seus horários.</p>
              {error && <Notice message={error} />}
              <fieldset disabled={busy} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Início do turno"><input className="field" type="time" value={start} autoFocus onChange={event => setStart(event.target.value)} /></Field>
                  <Field label="Término do turno"><input className="field" type="time" value={end} onChange={event => setEnd(event.target.value)} /></Field>
                </div>
                <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" onClick={finishEditing}>Cancelar</button><SubmitButton busy={busy}>Salvar horário</SubmitButton></div>
              </fieldset>
            </form>}
          </section>
          <section className="space-y-3 rounded-panel border border-line bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0"><h3 className="text-sm font-semibold text-ink">Horas pedagógicas por encontro</h3>
                <p className="mt-1 font-medium tabular-nums text-ink">{(shift.pedagogicalHours ?? 4).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} h{shift.pedagogicalHours == null && <span className="text-sm font-normal text-muted-ink"> (padrão do planejamento)</span>}</p>
              </div>
              {!editing && <button ref={editHoursButton} type="button" className="btn-quiet" aria-label="Alterar horas pedagógicas" onClick={() => beginEditing("hours")}>Alterar</button>}
            </div>
            {editing === "hours" && <form onSubmit={event => void saveHours(event)} className="space-y-3" noValidate>
              <p id={`${formId}-help`} className="text-sm text-muted-ink">Calcula quantos encontros são necessários para cumprir a carga horária.</p>
              {error && <Notice message={error} />}
              <fieldset disabled={busy} className="space-y-3">
                <Field label="Horas pedagógicas"><input className="field" type="number" min="0.01" max="24" step="0.01" value={hours}
                  aria-describedby={`${formId}-help`} autoFocus onChange={event => setHours(event.target.value)} /></Field>
                <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" onClick={finishEditing}>Cancelar</button><SubmitButton busy={busy}>Salvar horas</SubmitButton></div>
              </fieldset>
            </form>}
          </section>
        </>}
      </div>
    </Modal>}
  </>;
}
