import { useEffect, useState } from "react";
import { read } from "../lib/api";
import { useData } from "../lib/data";
import { dateBR, resultMessage } from "../lib/utils";
import type { Semester } from "../types";

type OnlineLesson = { key: string; date: string | null; hours: number; teacherId: string; classId: number;
  className: string; unit: string; start: string | null; end: string | null };

export function OnlineLessons({ semester, teacherId, classId, from, to, refreshKey }: {
  semester: Semester; teacherId?: string; classId?: string; from?: string; to?: string; refreshKey?: number;
}) {
  const { revision, data } = useData();
  const [items, setItems] = useState<OnlineLesson[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true); setItems([]); setError("");
    read<OnlineLesson[]>(`/semester-plans/online?semesterId=${semester.id}`)
      .then(rows => { if (active) setItems(rows); })
      .catch(cause => { if (active) setError(resultMessage(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [semester.id, revision, refreshKey]);
  const visible = items.filter(item => (!teacherId || item.teacherId === teacherId) &&
    (!classId || String(item.classId) === classId) && (!item.date || (!from || item.date >= from) && (!to || item.date <= to)));
  return <section className="rounded-xl border border-line bg-surface p-4 my-4" aria-label="Encontros EAD publicados">
    <h3 className="font-semibold text-ink">Encontros EAD · sem ocupação física</h3>
    {loading && <p className="text-sm text-muted-ink" role="status">Consultando EAD…</p>}
    {error && <p role="alert" className="text-sm text-ink">EAD indisponível: {error}</p>}
    {!loading && !error && visible.length > 0 && <p className="text-sm text-muted-ink">{visible.reduce((sum, item) => sum + item.hours, 0)} h pedagógicas EAD neste período. Esta carga é exibida separadamente das horas físicas de ocupação.</p>}
    {!loading && !error && !visible.length && <p className="text-sm text-muted-ink">Nenhum encontro EAD publicado neste período.</p>}
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mt-3">{visible.map(item => <li key={item.key} className="rounded-lg border border-line p-3 text-sm text-ink">
      <strong className="block">{item.unit}</strong><span className="block">{item.className} · {item.hours} h pedagógicas</span>
      <span className="block">{item.date ? `${dateBR(item.date)} · ${item.start?.slice(0, 5)}–${item.end?.slice(0, 5)}` : "Sem horário fixo"}</span>
      <span className="block text-muted-ink">{data.teachers.find(t => t.id === item.teacherId)?.displayName ?? "Instrutor responsável"} · Sem sala</span>
    </li>)}</ul>
  </section>;
}
