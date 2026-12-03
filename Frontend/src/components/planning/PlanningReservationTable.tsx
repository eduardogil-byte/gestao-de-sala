// Origem: features/reservations/PlanningReservationTable.tsx
import { dateLabel } from "./data";

export type ReservationRow = { key: string; date: string; teacher: string; group: string; unit: string; modality: string;
  room: string; shift: string; status: { label: string; tone: string } };

export function PlanningReservationTable({ rows, selected, onSelect }: { rows: ReservationRow[]; selected?: string; onSelect?: (key: string) => void }) {
  return <div className="planning-reference-tablewrap"><table className="planning-reference-table"><thead><tr><th>Data</th><th>Instrutor / turma</th><th>Unidade curricular</th><th>Ambiente</th><th>Turno</th><th>Situação</th>{onSelect && <th>Ações</th>}</tr></thead><tbody>{rows.length ? rows.map((row) =>
    <tr key={row.key} className={selected === row.key ? "is-selected" : ""}>
      <td>{dateLabel(row.date)}</td>
      <td><strong>{row.teacher}</strong><small>{row.group}</small></td>
      <td>{row.unit}<small>{row.modality}</small></td><td>{row.room}</td><td>{row.shift}</td>
      <td><span className={`planning-reference-status ${row.status.tone}`}>{row.status.label}</span></td>
      {onSelect && <td><button type="button" className="course-secondary min-h-11" aria-expanded={selected === row.key} aria-label={`${selected === row.key ? "Fechar" : "Ver"} detalhes da reserva de ${row.group} em ${dateLabel(row.date)}`} onClick={() => onSelect(row.key)}>{selected === row.key ? "Fechar detalhes" : "Ver detalhes"}</button></td>}
    </tr>) : <tr><td colSpan={onSelect ? 7 : 6} className="planning-reference-empty">Nenhuma reserva corresponde aos filtros.</td></tr>}</tbody></table></div>;
}
