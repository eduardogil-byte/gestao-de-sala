import type { Shift } from "../types";

export type OfferedShift = { shiftId: number; weekdaysMask: number };

export function defaultOperatingShifts(shifts: Shift[]): OfferedShift[] {
  return shifts.filter(shift => ["MANHÃ", "TARDE", "NOITE"].includes(shift.name.trim().toUpperCase()))
    .map(shift => ({ shiftId: shift.id, weekdaysMask: 62 }));
}
