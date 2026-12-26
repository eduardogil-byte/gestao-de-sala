import { SearchCombobox } from "./SearchCombobox";

export function InstructorSearch({ teachers, value, onChange, label = "Buscar instrutor", disabled = false, showAllOnFocus = false, inlineResults = false }: {
  teachers: { id: string; displayName: string }[]; value: string; onChange: (id: string) => void;
  label?: string; disabled?: boolean; showAllOnFocus?: boolean; inlineResults?: boolean;
}) {
  return <SearchCombobox options={teachers} value={value} onChange={onChange} label={label}
    disabled={disabled} showAllOnFocus={showAllOnFocus} inlineResults={inlineResults} placeholder="Nome do instrutor"
    clearLabel="Limpar instrutor" resultsLabel="Instrutores encontrados" emptyMessage="Nenhum instrutor encontrado." />;
}
