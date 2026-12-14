import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { Badge, Card, Field, MetricCard, Modal, Notice } from "../../src/components/UI";
import { WeeklyCalendar } from "../../src/components/BookingCalendars";
import { Calendar } from "lucide-react";
import "../../src/index.css";

function ThemeControls() {
  const [open, setOpen] = useState(false);
  return <main className="app-workspace p-4 max-w-4xl mx-auto space-y-4">
    <h1 className="section-title">Controles compartilhados</h1>
    <MetricCard label="Reservas" value={4} icon={Calendar} />
    <Card className="p-4 space-y-3">
      <Field label="Ambiente"><input className="field" placeholder="Buscar ambiente" /></Field>
      <Field label="Indisponível"><input className="field" disabled value="Não editável" readOnly /></Field>
      <button className="btn-primary" onClick={() => setOpen(true)}>Abrir formulário</button>
      <button className="btn-secondary">Ação secundária</button>
      <button className="btn-primary" disabled>Salvando</button>
    </Card>
    <Notice type="info" message="Revise os dados." />
    <Notice type="error" message="Campo obrigatório." />
    <Notice type="success" message="Reserva confirmada." />
    <div className="flex gap-2"><Badge status="Aprovada" /><Badge status="Rejeitada" /><Badge status="Pendente" /></div>
    <table className="w-full"><thead className="table-head"><tr><th className="p-3">Ambiente</th></tr></thead><tbody><tr><td className="table-cell">Sala 1</td></tr></tbody></table>
    <WeeklyCalendar date="2027-03-01" weekdays={[]} recurring={false} onSelect={() => {}} today="2027-03-01" />
    {open && <Modal title="Formulário" onClose={() => setOpen(false)}><Field label="Nome"><input className="field" /></Field></Modal>}
  </main>;
}
createRoot(document.getElementById("root")!).render(<ThemeControls />);
(window as unknown as { adminTest: object }).adminTest = {};
