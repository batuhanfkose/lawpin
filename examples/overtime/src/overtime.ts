export interface PayrollEntry {
  regularHours: number;
  overtimeHours: number;
  hourlyRate: number;
  overtimeRate: number;
}

// @law labor-standards#Article_37
export function overtimePay(entry: PayrollEntry): number {
  return entry.overtimeHours * entry.hourlyRate * entry.overtimeRate;
}
