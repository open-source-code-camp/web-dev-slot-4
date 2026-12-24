export type IndexingMode = "1-based" | "0-based";
export type SortGoal = "ascending" | "descending";

export interface SeatRow {
  id: string;
  label: string;
  seats: number[];
  isSecret?: boolean;
}

export interface SeatSortLevel {
  id: string;
  title: string;
  level: number;
  indexing: IndexingMode;
  goal: SortGoal;
  maxSteps: number;
  visibleRow: SeatRow;
  secretRows: SeatRow[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateSeatSortLevel(level: SeatSortLevel): ValidationResult {
  const errors: string[] = [];

  if (!level.id.trim()) errors.push("Level id must be non-empty.");
  if (!level.title.trim()) errors.push("Level title must be non-empty.");
  if (!Number.isInteger(level.level) || level.level < 1) {
    errors.push("Level number must be a positive integer.");
  }
  if (!Number.isInteger(level.maxSteps) || level.maxSteps < 1) {
    errors.push("maxSteps must be a positive integer.");
  }

  const rows = [level.visibleRow, ...level.secretRows];
  const seenIds = new Set<string>();

  for (const row of rows) {
    if (!row.id.trim()) errors.push("Row id must be non-empty.");
    if (seenIds.has(row.id)) errors.push(`Duplicate row id: ${row.id}`);
    seenIds.add(row.id);

    if (!Array.isArray(row.seats) || row.seats.length < 2) {
      errors.push(`Row "${row.id}" must have at least 2 seats.`);
    }
    if (row.seats.some((v) => !Number.isFinite(v))) {
      errors.push(`Row "${row.id}" contains non-finite values.`);
    }
  }

  return { valid: errors.length === 0, errors };
}
