import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { read } from "./api";
import { resultMessage, sortSemestersForSelection } from "./utils";
import type {
  Room,
  Software,
  Teacher,
  Semester,
  Shift,
  ClassGroup,
  Assignment,
  Schedule,
  Booking,
  Loan,
} from "../types";

export type Catalog = {
  rooms: Room[];
  software: Software[];
  teachers: Teacher[];
  semesters: Semester[];
  shifts: Shift[];
  classes: ClassGroup[];
  assignments: Assignment[];
  schedules: Schedule[];
  bookings: Booking[];
  loans: Loan[];
};
const blank: Catalog = {
  rooms: [],
  software: [],
  teachers: [],
  semesters: [],
  shifts: [],
  classes: [],
  assignments: [],
  schedules: [],
  bookings: [],
  loans: [],
};
const Ctx = createContext<{
  data: Catalog;
  reload: () => Promise<void>;
  refresh: () => Promise<void>;
  loading: boolean;
  error: string;
  revision: number;
  refreshRevision: number;
}>({ data: blank, reload: async () => {}, refresh: async () => {}, loading: false, error: "", revision: 0, refreshRevision: 0 });
export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Catalog>(blank);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const reloadRequest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++reloadRequest.current;
    try {
      const [
        rooms,
        software,
        teachers,
        semesters,
        shifts,
        classes,
        assignments,
        schedules,
        bookings,
        loans,
      ] = await Promise.all([
        read<Room[]>("/rooms"),
        read<Software[]>("/software"),
        read<Teacher[]>("/teachers"),
        read<Semester[]>("/semesters"),
        read<Shift[]>("/shifts"),
        read<ClassGroup[]>("/classes"),
        read<Assignment[]>("/assignments"),
        read<Schedule[]>("/schedules"),
        read<Booking[]>("/bookings"),
        read<Loan[]>("/loans"),
      ]);
      if (request !== reloadRequest.current) return;
      setData({
        rooms,
        software,
        teachers,
        semesters: sortSemestersForSelection(semesters),
        shifts,
        classes,
        assignments,
        schedules,
        bookings,
        loans,
      });
      setError("");
    } catch (e) {
      if (request === reloadRequest.current) setError(resultMessage(e));
    } finally {
      if (request === reloadRequest.current) {
        setRevision((value) => value + 1);
        setLoading(false);
      }
    }
  }, []);
  const refresh = useCallback(async () => {
    await reload();
    setRefreshRevision(value => value + 1);
  }, [reload]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return (
    <Ctx.Provider value={{ data, loading, reload, refresh, error, revision, refreshRevision }}>
      {children}
    </Ctx.Provider>
  );
}
// O responsável pela UC já pode reservar antes de receber uma atribuição com dias definidos.
export function useAccessibleClasses(userId: string, admin: boolean, onError: (message: string) => void) {
  const { data } = useData();
  const [myClassIds, setMyClassIds] = useState<number[]>([]);
  useEffect(() => {
    if (admin) return;
    let active = true;
    setMyClassIds([]);
    read<{ classGroupId: number }[]>("/bookings/pedagogical-options")
      .then(rows => { if (active) setMyClassIds(rows.map(row => row.classGroupId)); })
      .catch(cause => { if (active) onError(resultMessage(cause)); });
    return () => { active = false; };
  }, [admin, userId, data.assignments, onError]);
  if (admin) return data.classes;
  const ids = new Set(myClassIds);
  for (const assignment of data.assignments) {
    if (assignment.teacherId === userId && assignment.endedAtUtc == null) ids.add(assignment.classGroupId);
  }
  return data.classes.filter(group => ids.has(group.id));
}

export function useData() {
  return useContext(Ctx);
}
