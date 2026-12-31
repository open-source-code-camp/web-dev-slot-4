import { type OpResult, type World, type WorldOp, WorldError } from "../world";
import { answerOp } from "./answer";

/** Students standing in a row of seats, each with a number. Seats start at 1. */
export interface RowInput {
  values: number[];
  /** Cover the numbers until the program looks at them. */
  hidden?: boolean;
  /** The number to look for, or the sum two students should have. Used by the `target` block. */
  target?: number;
  /** Puts an empty note under each seat. */
  notes?: boolean;
  /** Parts of the row, as first and last seat. */
  ranges?: [number, number][];
}

export interface Student {
  /** Stays with the student when they move, so the scene can animate them. */
  id: number;
  value: number;
  seen: boolean;
}

export interface RowState {
  seats: readonly Student[];
  /** Seat chosen with the `pick` block. */
  picked: number | null;
  /** Second seat, chosen with the `pick_two` block. */
  partner: number | null;
  /** Number given with the `answer` block. */
  answer: number | null;
  /** Numbers written under the seats, or null in levels without notes. */
  notes: readonly (number | null)[] | null;
  ranges: readonly (readonly [number, number])[];
  /** One answer for each range. */
  replies: readonly (number | null)[];
  target: number | null;
}

export type RowGoal =
  | { type: "sorted" }
  | { type: "reversed" }
  | { type: "biggest-last" }
  | { type: "picked"; what: "biggest" | "target" | "balance" }
  | { type: "pair" }
  | { type: "answer"; what: "sum" | "best-three" }
  | { type: "notes"; what: "running-total" | "counts" | "coverage" | "ways" | "cheapest" | "no-neighbours" | "growing" | "merged" }
  | { type: "ranges" };

/** Ways to walk to each seat from seat 1, moving one or two seats at a time. */
function ways(seats: number): number[] {
  const out = [1, 1];
  while (out.length < seats) out.push(out[out.length - 1] + out[out.length - 2]);
  return out.slice(0, seats);
}

/** Smallest total cost to reach each seat from seat 1, moving one or two seats at a time. */
function cheapest(values: number[]): number[] {
  const out: number[] = [];
  for (const [i, v] of values.entries()) {
    out.push(v + (i === 0 ? 0 : i === 1 ? out[0] : Math.min(out[i - 1], out[i - 2])));
  }
  return out;
}

/** Biggest sum within the first seats, up to each seat, without two neighbours. */
function apart(values: number[]): number[] {
  // The best sum if this seat is used, and if it isn't.
  let [used, unused] = [0, 0];
  return values.map((v) => {
    [used, unused] = [unused + v, Math.max(used, unused)];
    return Math.max(used, unused);
  });
}

/** Length of the longest line of growing numbers that ends at each seat. */
function growing(values: number[]): number[] {
  const out: number[] = [];
  for (const [i, v] of values.entries()) out.push(1 + Math.max(0, ...out.filter((_, k) => k < i && values[k] < v)));
  return out;
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

function seat(state: RowState, n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > state.seats.length) {
    throw new WorldError(`There is no seat ${n}. This row has seats 1 to ${state.seats.length}.`);
  }
  return n - 1;
}

function range(state: RowState, r: number): readonly [number, number] {
  const found = state.ranges[r - 1];
  if (!found) throw new WorldError(`There is no range ${r}. This level has ${state.ranges.length}.`);
  return found;
}

function look(state: RowState, places: number[]): RowState {
  if (places.every((p) => state.seats[p].seen)) return state;
  return { ...state, seats: state.seats.map((s, i) => (places.includes(i) ? { ...s, seen: true } : s)) };
}

const ops: WorldOp<RowState>[] = [
  {
    name: "swap",
    label: "swap seat %1 and %2",
    tooltip: "The two students trade places.",
    kind: "action",
    args: [{ name: "a", default: 1 }, { name: "b", default: 2 }],
    run(state, [a, b]): OpResult<RowState> {
      const i = seat(state, a);
      const j = seat(state, b);
      const seats = [...state.seats];
      [seats[i], seats[j]] = [seats[j], seats[i]];
      return { state: { ...state, seats }, focus: [i, j] };
    },
  },
  {
    name: "pick",
    label: "pick seat %1",
    tooltip: "Choose this student as your answer.",
    kind: "action",
    args: [{ name: "seat", default: 1 }],
    run(state, [n]) {
      const i = seat(state, n);
      return { state: { ...look(state, [i]), picked: i }, focus: [i] };
    },
  },
  {
    name: "pick_two",
    label: "pick seats %1 and %2",
    tooltip: "Choose these two students as your answer.",
    kind: "action",
    args: [{ name: "a", default: 1 }, { name: "b", default: 2 }],
    run(state, [a, b]) {
      const i = seat(state, a);
      const j = seat(state, b);
      if (i === j) throw new WorldError("Pick two different students.", [i]);
      return { state: { ...look(state, [i, j]), picked: i, partner: j }, focus: [i, j] };
    },
  },
  {
    name: "merge",
    label: "merge seats %1 to %2",
    tooltip: "Both halves of these seats must be in order already. Puts them together in order.",
    kind: "action",
    args: [{ name: "first", default: 1 }, { name: "last", default: 2 }],
    run(state, [from, to]) {
      const [i, j] = [seat(state, from), seat(state, to)];
      if (i > j) throw new WorldError(`Seat ${from} comes after seat ${to}.`, [i, j]);
      // The halves are split like (first + last) ÷ 2, with the middle seat on the left.
      const middle = Math.floor((from + to) / 2);
      const [left, right] = [state.seats.slice(i, middle), state.seats.slice(middle, j + 1)];
      const merged: Student[] = [];
      while (left.length || right.length) merged.push((!right.length || (left.length && left[0].value <= right[0].value) ? left : right).shift()!);
      return { state: { ...state, seats: state.seats.toSpliced(i, merged.length, ...merged) }, focus: merged.map((_, k) => i + k) };
    },
  },
  answerOp(),
  {
    name: "note",
    label: "under seat %1 write %2",
    tooltip: "Write a number on the note under this seat.",
    kind: "action",
    args: [{ name: "seat", default: 1 }, { name: "number", default: 0 }],
    run(state, [n, value]) {
      const i = seat(state, n);
      if (!state.notes) throw new WorldError("This row has no notes.");
      return { state: { ...state, notes: state.notes.map((old, k) => (k === i ? value : old)) }, focus: [i] };
    },
  },
  {
    name: "reply",
    label: "answer range %1 with %2",
    tooltip: "Give the answer for one of the ranges.",
    kind: "action",
    args: [{ name: "range", default: 1 }, { name: "number", default: 0 }],
    run(state, [r, value]) {
      const [from, to] = range(state, r);
      return { state: { ...state, replies: state.replies.map((old, k) => (k === r - 1 ? value : old)) }, focus: [from - 1, to - 1] };
    },
  },
  {
    name: "note_at",
    label: "note under seat %1",
    tooltip: "The number on this note. An empty note is 0. Seat 0 also gives 0, because nothing comes before seat 1.",
    kind: "number",
    args: [{ name: "seat", default: 1 }],
    run(state, [n]) {
      if (!state.notes) throw new WorldError("This row has no notes.");
      if (n === 0) return { state, value: 0 };
      const i = seat(state, n);
      return { state, value: state.notes[i] ?? 0, focus: [i] };
    },
  },
  {
    name: "ranges",
    label: "ranges",
    tooltip: "How many ranges there are.",
    kind: "number",
    args: [],
    silent: true,
    run: (state) => ({ state, value: state.ranges.length }),
  },
  {
    name: "range_start",
    label: "first seat of range %1",
    tooltip: "The seat where this range begins.",
    kind: "number",
    args: [{ name: "range", default: 1 }],
    silent: true,
    run: (state, [r]) => ({ state, value: range(state, r)[0] }),
  },
  {
    name: "range_end",
    label: "last seat of range %1",
    tooltip: "The seat where this range ends. It belongs to the range.",
    kind: "number",
    args: [{ name: "range", default: 1 }],
    silent: true,
    run: (state, [r]) => ({ state, value: range(state, r)[1] }),
  },
  {
    name: "bigger",
    label: "seat %1 > seat %2",
    tooltip: "Yes if the first student has the bigger number.",
    kind: "boolean",
    args: [{ name: "a", default: 1 }, { name: "b", default: 2 }],
    run(state, [a, b]) {
      const i = seat(state, a);
      const j = seat(state, b);
      return { state: look(state, [i, j]), value: state.seats[i].value > state.seats[j].value, focus: [i, j] };
    },
  },
  {
    name: "number_at",
    label: "number at seat %1",
    tooltip: "The number this student has.",
    kind: "number",
    args: [{ name: "seat", default: 1 }],
    run(state, [n]) {
      const i = seat(state, n);
      return { state: look(state, [i]), value: state.seats[i].value, focus: [i] };
    },
  },
  {
    name: "students",
    label: "students",
    tooltip: "How many students are in this row.",
    kind: "number",
    args: [],
    silent: true,
    run: (state) => ({ state, value: state.seats.length }),
  },
  {
    name: "target",
    label: "wanted number",
    tooltip: "The number you are looking for.",
    kind: "number",
    args: [],
    silent: true,
    run(state) {
      if (state.target === null) throw new WorldError("Nobody is wanted in this level.");
      return { state, value: state.target };
    },
  },
];

export const row: World<RowInput, RowState, RowGoal> = {
  id: "row",
  ops,

  create: ({ values, hidden = false, target, notes = false, ranges = [] }) => ({
    seats: values.map((value, id) => ({ id, value, seen: !hidden })),
    picked: null,
    partner: null,
    answer: null,
    notes: notes ? values.map(() => null) : null,
    ranges,
    replies: ranges.map(() => null),
    target: target ?? null,
  }),

  check(goal, start, end) {
    const values = end.seats.map((s) => s.value);
    const last = values.length - 1;
    switch (goal.type) {
      case "sorted": {
        const i = values.findIndex((v, k) => k > 0 && values[k - 1] > v);
        if (i < 0) return { ok: true };
        return { ok: false, message: `Not in order yet: ${values[i - 1]} is before ${values[i]}.`, focus: [i - 1, i] };
      }
      case "reversed": {
        const i = end.seats.findIndex((s, k) => s.id !== start.seats[last - k].id);
        if (i < 0) return { ok: true };
        return { ok: false, message: `Seat ${i + 1} should have ${start.seats[last - i].value}, not ${values[i]}.`, focus: [i] };
      }
      case "biggest-last": {
        const max = Math.max(...values);
        if (values[last] === max) return { ok: true };
        return { ok: false, message: `${max} is the biggest, but isn't in the last seat.`, focus: [values.indexOf(max)] };
      }
      case "picked": {
        if (end.picked === null) return { ok: false, message: "You haven't picked anyone yet." };
        if (goal.what === "balance") {
          const [left, right] = [sum(values.slice(0, end.picked)), sum(values.slice(end.picked + 1))];
          if (left === right) return { ok: true };
          return { ok: false, message: `Left of seat ${end.picked + 1} is ${left}, but right of it is ${right}.`, focus: [end.picked] };
        }
        const got = values[end.picked];
        const want = goal.what === "biggest" ? Math.max(...values) : end.target;
        if (got === want) return { ok: true };
        const message = goal.what === "biggest" ? `You picked ${got}, but ${want} is bigger.` : `You picked ${got}, but ${want} was wanted.`;
        return { ok: false, message, focus: [end.picked] };
      }
      case "pair": {
        if (end.picked === null || end.partner === null) return { ok: false, message: "You haven't picked two students yet." };
        const [a, b] = [values[end.picked], values[end.partner]];
        if (a + b === end.target) return { ok: true };
        return { ok: false, message: `${a} + ${b} is ${a + b}, but ${end.target} was wanted.`, focus: [end.picked, end.partner] };
      }
      case "notes": {
        const known = { ways: () => ways(values.length), cheapest: () => cheapest(values), "no-neighbours": () => apart(values), growing: () => growing(values), merged: () => values.toSorted((a, b) => a - b) };
        const want = goal.what in known ? known[goal.what as keyof typeof known]() : values.map((_, i) => {
          if (goal.what === "running-total") return sum(values.slice(0, i + 1));
          if (goal.what === "counts") return values.filter((v) => v === i + 1).length;
          return start.ranges.filter(([from, to]) => from <= i + 1 && i + 1 <= to).length;
        });
        const i = want.findIndex((n, k) => n !== (end.notes?.[k] ?? 0));
        if (i < 0) return { ok: true };
        const got = end.notes?.[i] ?? null;
        return { ok: false, message: `The note under seat ${i + 1} should be ${want[i]}, ${got === null ? "but it is empty" : `not ${got}`}.`, focus: [i] };
      }
      case "ranges": {
        for (const [k, [from, to]] of start.ranges.entries()) {
          const want = sum(values.slice(from - 1, to));
          const got = end.replies[k];
          if (got !== want) return { ok: false, message: `Seats ${from} to ${to} add up to ${want}, ${got === null ? `but range ${k + 1} has no answer` : `not ${got}`}.`, focus: [from - 1, to - 1] };
        }
        return { ok: true };
      }
      case "answer": {
        if (end.answer === null) return { ok: false, message: "You haven't given an answer yet." };
        const want = goal.what === "sum" ? sum(values) : Math.max(...values.slice(2).map((_, i) => sum(values.slice(i, i + 3))));
        if (end.answer === want) return { ok: true };
        return { ok: false, message: `You answered ${end.answer}, but ${want} is right.` };
      }
    }
  },
};
