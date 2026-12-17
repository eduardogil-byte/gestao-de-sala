import { useEffect, useId, useRef, useState } from "react";
import { Card, Checkbox, Field, Notice, SectionHeading, Title } from "../components/UI";
import { ApiError, downloadFile, upload } from "../lib/api";
import { useData } from "../lib/data";
import { resultMessage } from "../lib/utils";

type Kind = "Docentes" | "Ambientes" | "Recursos" | "Capacidades";
type Status = "Novo" | "Atualizacao" | "SemAlteracao" | "Invalido" | "Duplicado";
type Row = {
  line: number;
  identifier: string;
  status: Status;
  changes: string[];
  errors: string[];
};
type Preview = {
  kind: Kind;
  fileName: string;
  total: number;
  newCount: number;
  updateCount: number;
  unchangedCount: number;
  invalidCount: number;
  duplicateCount: number;
  token: string;
  rows: Row[];
};
type Report = {
  kind: Kind;
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  errors: Row[];
};

const labels: Record<Status, string> = {
  Novo: "Novo",
  Atualizacao: "Atualização",
  SemAlteracao: "Sem alterações",
  Invalido: "Inválido",
  Duplicado: "Duplicado",
};

const instructions: Record<Kind, string> = {
  Ambientes: "Para atribuir um código a um ambiente existente, informe IdAmbiente. Preencha os dados de capacidade e infraestrutura ao cadastrar um novo ambiente.",
  Recursos: "Informe em CodigoAmbiente o código de um ambiente já cadastrado.",
  Capacidades: "Informe o curso, o módulo e a unidade curricular já cadastrados. Ao atualizar, deixar Conteudos vazio apaga o conteúdo existente.",
  Docentes: "Use uma conta docente já cadastrada. Para vincular o CPF pela primeira vez, informe IdDocente e formate o CPF como texto no Excel.",
};

function ImportCounts({ counts }: { counts: [string, number][] }) {
  return <dl className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
    {counts.map(([label, count]) => <div key={label} className="min-w-0 rounded-control border border-line bg-navy-800 px-3 py-2 sm:flex-1">
      <dt className="muted">{label}</dt>
      <dd className="font-bold tabular-nums text-ink">{count}</dd>
    </div>)}
  </dl>;
}

function formData(kind: Kind, file: File) {
  const data = new FormData();
  data.set("kind", kind);
  data.set("file", file);
  return data;
}

function errorsCsv(rows: Row[]) {
  const safe = (value: string) => {
    const protectedValue = /^[=+@\-\t\r]/.test(value) ? `'${value}` : value;
    return `"${protectedValue.replace(/"/g, '""')}"`;
  };
  return ["Linha;Registro;Erros", ...rows.map((row) =>
    [row.line.toString(), row.identifier, row.errors.join(" | ")].map(safe).join(";"),
  )].join("\r\n");
}

export function InstitutionalImport({ initialKind = "Ambientes" }: { initialKind?: Kind } = {}) {
  const { reload } = useData();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [allowInvalid, setAllowInvalid] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [operation, setOperation] = useState<"preview" | "confirm" | null>(null);
  const [error, setError] = useState("");
  const [confirmError, setConfirmError] = useState<{ message: string; needsNewPreview: boolean } | null>(null);
  const requestId = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const previewHeading = useRef<HTMLDivElement>(null);
  const reportHeading = useRef<HTMLDivElement>(null);
  const fileHelpId = useId();
  const busy = operation !== null;
  const problems = preview?.rows.filter((row) => row.status === "Invalido" || row.status === "Duplicado") ?? [];
  const visibleRows = onlyProblems ? problems : preview?.rows;
  const changedCount = preview ? preview.newCount + preview.updateCount : 0;

  useEffect(() => {
    if (preview) previewHeading.current?.focus();
  }, [preview]);
  useEffect(() => {
    if (report) reportHeading.current?.focus();
  }, [report]);

  const reset = () => {
    requestId.current++;
    setPreview(null);
    setReport(null);
    setAllowInvalid(false);
    setOnlyProblems(false);
    setError("");
    setConfirmError(null);
  };
  const analyze = async () => {
    if (!file) { setError("Selecione um arquivo CSV ou Excel."); return; }
    reset();
    const id = requestId.current;
    setOperation("preview");
    try {
      const result = await upload<Preview>("/imports/preview", formData(kind, file));
      if (id === requestId.current) setPreview(result);
    } catch (cause) {
      if (id === requestId.current) setError(resultMessage(cause));
    } finally {
      if (id === requestId.current) setOperation(null);
    }
  };
  const confirm = async () => {
    if (!file || !preview || busy || confirmError?.needsNewPreview) return;
    const id = ++requestId.current;
    const data = formData(kind, file);
    data.set("token", preview.token);
    data.set("allowInvalid", String(allowInvalid));
    setOperation("confirm");
    setError("");
    setConfirmError(null);
    try {
      const result = await upload<Report>("/imports/confirm", data);
      if (id !== requestId.current) return;
      setReport(result);
      setPreview(null);
      void reload();
    } catch (cause) {
      if (id === requestId.current) {
        const needsNewPreview = cause instanceof ApiError && cause.status === 409;
        if (needsNewPreview) setAllowInvalid(false);
        setConfirmError({ message: resultMessage(cause), needsNewPreview });
      }
    } finally {
      if (id === requestId.current) setOperation(null);
    }
  };
  const downloadErrors = (rows: Row[]) => {
    const blob = new Blob(["\uFEFF", errorsCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "erros-importacao.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <Title title="Importar Dados" subtitle="Analise o arquivo antes de confirmar. A prévia não altera os cadastros." />
      <Card className="p-4 sm:p-5 space-y-4">
        <SectionHeading title="Arquivo e tipo de cadastro" />
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Tipo de cadastro">
            <select className="field" value={kind} disabled={busy} onChange={(event) => {
              setKind(event.target.value as Kind); setFile(null);
              if (fileInput.current) fileInput.current.value = "";
              reset();
            }}>
              {(["Ambientes", "Recursos", "Capacidades", "Docentes"] as Kind[]).map((value) =>
                <option key={value}>{value}</option>)}
            </select>
          </Field>
          <div className="min-w-0">
            <Field label="Arquivo">
              <input ref={fileInput} className="field" type="file" accept=".csv,.xlsx" disabled={busy}
                aria-describedby={fileHelpId}
                onChange={(event) => { setFile(event.target.files?.[0] ?? null); reset(); }} />
            </Field>
            <p id={fileHelpId} className="muted mt-1.5">CSV ou Excel (.xlsx). Limites padrão de 2 MB e 1.000 registros.</p>
          </div>
        </div>
        <div className="space-y-2">
          <p className="muted">{instructions[kind]}</p>
          {kind === "Docentes" && <details className="muted">
            <summary className="min-h-11 cursor-pointer py-3 font-semibold text-ink">Como preencher cursos, UCs e capacidades</summary>
            <p className="[overflow-wrap:anywhere]">Use o código do curso, o ID da capacidade e CodigoCurso:OrdemModulo:CodigoUC para unidades curriculares. Separe múltiplos valores com |.</p>
          </details>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" type="button" disabled={busy} onClick={() => {
            void downloadFile(`/imports/template/${kind}`, `modelo-${kind.toLowerCase()}.csv`)
              .catch((cause) => setError(resultMessage(cause)));
          }}>Baixar modelo CSV</button>
          <button className="btn-primary" type="button" disabled={busy || !file} onClick={() => void analyze()}>
            {operation === "preview" ? "Analisando arquivo..." : "Analisar arquivo"}
          </button>
          {(preview || report) && <button className="btn-secondary" type="button" disabled={busy} onClick={() => {
            reset(); setFile(null);
            if (fileInput.current) fileInput.current.value = "";
          }}>Cancelar</button>}
        </div>
        {error && <Notice type="error" message={error} />}
      </Card>

      {preview && <Card className="p-4 sm:p-5 space-y-4">
        <div ref={previewHeading} tabIndex={-1} className="rounded-control [overflow-wrap:anywhere]">
          <SectionHeading title="Prévia da importação" subtitle={`${preview.fileName} · ${preview.total} linhas analisadas`} />
        </div>
        <ImportCounts counts={[
          ["Novos", preview.newCount], ["Atualizações", preview.updateCount], ["Sem alterações", preview.unchangedCount],
          ["Inválidos", preview.invalidCount], ["Duplicados", preview.duplicateCount],
        ]} />
        {problems.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2">
          <button className="btn-secondary aria-pressed:border-skybrand-500 aria-pressed:bg-navy-800" type="button" aria-pressed={onlyProblems} disabled={busy}
            onClick={() => setOnlyProblems(!onlyProblems)}>Só com problemas</button>
          <button className="btn-secondary" type="button" onClick={() => downloadErrors(problems)}>Baixar erros CSV</button>
        </div>}
        {visibleRows && visibleRows.length > 0 && <>
          <p className="muted" role="status">Exibindo {visibleRows.length} de {preview.total} linhas.</p>
          <div role="region" aria-label="Linhas da prévia" tabIndex={0} className="data-table-wrap max-h-[min(28rem,55dvh)] !overflow-auto">
            <table role="table" className="block w-full text-left text-sm md:table">
              <thead role="rowgroup" className="table-head sr-only md:not-sr-only md:sticky md:top-0">
                <tr role="row">
                  <th role="columnheader" scope="col" className="px-4 py-3">Linha</th>
                  <th role="columnheader" scope="col" className="px-4 py-3">Registro</th>
                  <th role="columnheader" scope="col" className="px-4 py-3">Situação</th>
                  <th role="columnheader" scope="col" className="px-4 py-3">Alterações ou problemas</th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="block divide-y divide-line md:table-row-group">
                {visibleRows.map((row) => <tr key={row.line} role="row" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 px-3 py-3 align-top md:table-row md:p-0">
                  <td role="cell" className="tabular-nums md:px-4 md:py-3"><span className="md:hidden">Linha </span>{row.line}</td>
                  <td role="cell" className="font-semibold [overflow-wrap:anywhere] md:px-4 md:py-3">{row.identifier || "—"}</td>
                  <td role="cell" className="col-span-2 md:px-4 md:py-3"><span className="pill bg-navy-800 text-ink">{labels[row.status]}</span></td>
                  <td role="cell" className="col-span-2 [overflow-wrap:anywhere] md:px-4 md:py-3">
                    {[...row.changes, ...row.errors].join("; ") || "Nenhuma alteração"}
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </>}
        {confirmError && <Notice type="error" message={confirmError.message} />}
        {confirmError?.needsNewPreview ? (
          <button className="btn-primary" type="button" disabled={busy} onClick={() => void analyze()}>Analisar novamente</button>
        ) : <>
          {changedCount === 0 ? (
            <p className="muted">{preview.total === 0 ? "O arquivo não possui registros para analisar." : "Nenhuma linha válida tem alterações para importar."}</p>
          ) : problems.length > 0 && <div className="[&>label]:min-h-11 [&_input]:shrink-0">
            <Checkbox label={`Ignorar ${problems.length} ${problems.length === 1 ? "linha com problema" : "linhas com problemas"} e importar as demais`}
              checked={allowInvalid} onChange={setAllowInvalid} disabled={busy} />
          </div>}
          <button className="btn-primary" type="button" disabled={busy || changedCount === 0 || (problems.length > 0 && !allowInvalid)}
            onClick={() => void confirm()}>{operation === "confirm" ? "Importando..." : "Confirmar importação"}</button>
        </>}
      </Card>}

      {report && <Card className="p-4 sm:p-5 space-y-3">
        <div ref={reportHeading} tabIndex={-1} className="rounded-control">
          <SectionHeading title="Importação concluída" subtitle={`${report.kind} · ${report.total} registros analisados`} />
        </div>
        <ImportCounts counts={[
          ["Criados", report.created], ["Atualizados", report.updated], ["Sem alterações", report.unchanged], ["Ignorados", report.skipped],
        ]} />
        {report.skipped > 0 && <>
          <Notice type="error" message="A importação foi parcial. Consulte as linhas ignoradas no relatório de erros." />
          {report.errors.length > 0 && <ul className="max-h-44 overflow-y-auto space-y-1 rounded-control border border-line bg-navy-800 p-3 text-sm text-ink [overflow-wrap:anywhere]"
            aria-label="Erros de validação" tabIndex={0}>
            {report.errors.map((row) => <li key={row.line}>Linha {row.line}: {row.errors.join("; ")}</li>)}
          </ul>}
          <button className="btn-secondary" type="button" onClick={() => downloadErrors(report.errors)}>Baixar erros CSV</button>
        </>}
      </Card>}
    </div>
  );
}
