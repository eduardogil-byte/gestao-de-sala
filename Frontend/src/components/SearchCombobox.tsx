import { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";

const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

export function SearchCombobox({ options, value, onChange, label, placeholder, clearLabel, resultsLabel, emptyMessage, disabled = false, showAllOnFocus = false }: {
  options: { id: string; displayName: string }[]; value: string; onChange: (id: string) => void;
  label: string; placeholder: string; clearLabel: string; resultsLabel: string; emptyMessage: string;
  disabled?: boolean; showAllOnFocus?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const selectedName = options.find(option => option.id === value)?.displayName ?? "";
  const [query, setQuery] = useState(selectedName);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  useEffect(() => { setQuery(selectedName); setOpen(false); setActive(-1); }, [selectedName, value]);
  const matches = options.filter(option => normalize(option.displayName).includes(normalize(query.trim())));
  const expanded = open && !disabled && (showAllOnFocus || query.trim().length > 0);
  const choose = (option: typeof options[number]) => {
    setQuery(option.displayName); setOpen(false); setActive(-1); onChange(option.id);
  };
  return <div className="relative min-w-0" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); setQuery(selectedName); }
  }}>
    <label className="block min-w-0"><span className="field-label">{label}</span>
      <span className="relative block">
        <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 text-muted-ink" />
        <input ref={input} id={id} type="text" role="combobox" autoComplete="off" disabled={disabled} className="field !pl-10 !pr-11"
          placeholder={placeholder} value={query} aria-autocomplete="list" aria-expanded={expanded}
          aria-controls={`${id}-options`} aria-activedescendant={expanded && active >= 0 && active < matches.length ? `${id}-option-${active}` : undefined}
          onFocus={() => { if (showAllOnFocus) setQuery(""); setOpen(true); }} onClick={() => setOpen(true)} onChange={event => {
            setQuery(event.target.value); setOpen(true); setActive(-1);
            if (!event.target.value.trim()) onChange("");
          }} onKeyDown={event => {
            if (event.key === "Escape") { event.preventDefault(); setOpen(false); setQuery(selectedName); return; }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault(); setOpen(true);
              setActive(index => !matches.length ? -1 : event.key === "ArrowDown" ? Math.min(index + 1, matches.length - 1) : Math.max(index - 1, 0));
            }
            if (event.key === "Enter") {
              event.preventDefault();
              if (expanded && matches.length) choose(matches[active < 0 ? 0 : active]);
            }
          }} />
      </span>
    </label>
    {(query || value) && <button type="button" className="absolute right-0 top-[1.625rem] flex min-h-11 min-w-11 items-center justify-center rounded-control text-muted-ink hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500"
      aria-label={clearLabel} disabled={disabled} onClick={() => { setQuery(""); setOpen(false); setActive(-1); onChange(""); input.current?.focus(); }}><X size={17} aria-hidden="true" /></button>}
    {expanded && <div className="absolute inset-x-0 z-20 mt-1 max-h-64 overflow-y-auto rounded-control border border-line bg-surface p-1 shadow-soft">
      <ul id={`${id}-options`} role="listbox" aria-label={resultsLabel}>{matches.map((option, index) => <li key={option.id}>
        <button id={`${id}-option-${index}`} type="button" role="option" tabIndex={-1} aria-selected={option.id === value}
          className={`min-h-11 w-full rounded px-3 py-2 text-left text-sm text-ink [overflow-wrap:anywhere] hover:bg-canvas ${active === index ? "bg-canvas outline outline-2 outline-inset outline-skybrand-500" : ""}`}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}>{option.displayName}</button>
      </li>)}</ul>
      {!matches.length && <p className="p-3 text-sm text-muted-ink" role="status">{emptyMessage}</p>}
    </div>}
  </div>;
}
