import { describe, expect, it } from "vitest";
import { row, type RowGoal, type RowInput } from "./row";

const op = (name: string) => row.ops.find((o) => o.name === name)!;
const check = (goal: RowGoal, from: RowInput, moves: [string, number[]][] = []) => {
  const start = row.create(from);
  return row.check(goal, start, moves.reduce((s, [name, args]) => op(name).run(s, args).state, start));
};

describe("row world", () => {
  it("covers numbers until they are looked at", () => {
    const start = row.create({ values: [5, 6, 7], hidden: true });
    expect(start.seats.map((s) => s.seen)).toEqual([false, false, false]);
    expect(op("bigger").run(start, [1, 3]).state.seats.map((s) => s.seen)).toEqual([true, false, true]);
    expect(op("number_at").run(start, [2])).toMatchObject({ value: 6, focus: [1] });
  });

  it("rejects seats outside the row, and a wanted number that isn't set", () => {
    const start = row.create({ values: [5, 6] });
    for (const n of [0, 3, -1, 1.5]) expect(() => op("pick").run(start, [n])).toThrow(/no seat/);
    expect(() => op("target").run(start, [])).toThrow();
  });

  it("checks sorted rows, with equal numbers allowed", () => {
    expect(check({ type: "sorted" }, { values: [1, 2, 2, 5] }).ok).toBe(true);
    expect(check({ type: "sorted" }, { values: [1, 5, 2] })).toMatchObject({ ok: false, focus: [1, 2] });
  });

  it("checks reversed rows by student, not by number", () => {
    expect(check({ type: "reversed" }, { values: [4, 4] }).ok).toBe(false);
    expect(check({ type: "reversed" }, { values: [4, 4] }, [["swap", [1, 2]]]).ok).toBe(true);
  });

  it("checks the last seat", () => {
    expect(check({ type: "biggest-last" }, { values: [1, 2, 9] }).ok).toBe(true);
    expect(check({ type: "biggest-last" }, { values: [9, 2, 1] })).toMatchObject({ ok: false, focus: [0] });
  });

  it("checks picks", () => {
    const biggest: RowGoal = { type: "picked", what: "biggest" };
    const target: RowGoal = { type: "picked", what: "target" };
    expect(check(biggest, { values: [1, 9] }).message).toMatch(/haven't picked/);
    expect(check(biggest, { values: [1, 9] }, [["pick", [1]]]).message).toBe("You picked 1, but 9 is bigger.");
    expect(check(biggest, { values: [1, 9] }, [["pick", [2]]]).ok).toBe(true);
    expect(check(target, { values: [1, 9], target: 1 }, [["pick", [1]]]).ok).toBe(true);
    expect(check(target, { values: [1, 9], target: 1 }, [["pick", [2]]]).message).toMatch(/1 was wanted/);
  });
});

describe("answers and pairs", () => {
  const start = row.create({ values: [5, 1, 9, 2], target: 14 });
  const after = (name: string, ...args: number[]) => row.ops.find((o) => o.name === name)!.run(start, args).state;

  it("checks a pair by its sum", () => {
    expect(row.check({ type: "pair" }, start, start).message).toContain("haven't picked");
    expect(row.check({ type: "pair" }, start, after("pick_two", 3, 1)).ok).toBe(true);
    expect(row.check({ type: "pair" }, start, after("pick_two", 1, 2)).message).toBe("5 + 1 is 6, but 14 was wanted.");
    expect(() => after("pick_two", 2, 2)).toThrow("two different");
  });

  it("checks sums and the best three neighbours", () => {
    expect(row.check({ type: "answer", what: "sum" }, start, after("answer", 17)).ok).toBe(true);
    expect(row.check({ type: "answer", what: "best-three" }, start, after("answer", 15)).ok).toBe(true);
    expect(row.check({ type: "answer", what: "sum" }, start, after("answer", 3)).message).toBe("You answered 3, but 17 is right.");
    expect(row.check({ type: "answer", what: "sum" }, start, start).ok).toBe(false);
  });
});

describe("merging", () => {
  const merge = (values: number[], from: number, to: number) => row.ops.find((o) => o.name === "merge")!.run(row.create({ values }), [from, to]);
  const values = (r: ReturnType<typeof merge>) => r.state.seats.map((s) => s.value);

  it.each([
    [[2, 5, 1, 9], 1, 4, [1, 2, 5, 9]],
    [[9, 2, 5, 1, 0], 2, 4, [9, 1, 2, 5, 0]],
    [[3, 1], 1, 2, [1, 3]],
    [[3, 1], 2, 2, [3, 1]],
  ])("%j from seat %i to %i", (start, from, to, want) => expect(values(merge(start, from, to))).toEqual(want));

  it("only merges: halves that aren't in order stay wrong", () => {
    expect(values(merge([4, 1, 3, 2], 1, 4))).toEqual([3, 2, 4, 1]);
  });

  it("keeps equal numbers in their order", () => {
    expect(merge([5, 5], 1, 2).state.seats.map((s) => s.id)).toEqual([0, 1]);
  });

  it("refuses seats that make no sense", () => {
    expect(() => merge([1, 2], 2, 1)).toThrow("comes after");
    expect(() => merge([1, 2], 1, 3)).toThrow("no seat 3");
  });
});

describe("notes and ranges", () => {
  const start = row.create({ values: [3, 1, 3], notes: true, ranges: [[1, 2], [2, 3]] });
  const run = (s: typeof start, name: string, ...args: number[]) => row.ops.find((o) => o.name === name)!.run(s, args);
  const noted = (...notes: number[]) => notes.reduce((s, n, i) => run(s, "note", i + 1, n).state, start);

  it.each([
    ["ways", [1, 2, 3, 4, 5, 6], [1, 1, 2, 3, 5, 8]],
    ["ways", [7, 7], [1, 1]],
    // Jump over seat 2 (10) from seat 1 (2) to seat 3 (3).
    ["cheapest", [2, 10, 3, 1, 5], [2, 12, 5, 6, 10]],
    ["cheapest", [4, 7], [4, 11]],
    ["cheapest", [10, 1, 1, 1], [10, 11, 11, 12]],
    // Every other seat gives 3 or 10. Seats 1 and 4 give 11.
    ["no-neighbours", [2, 1, 1, 9], [2, 2, 3, 11]],
    ["no-neighbours", [1, 5], [1, 5]],
    ["growing", [3, 1, 4, 1, 5], [1, 1, 2, 1, 3]],
    ["growing", [5, 5, 9, 2, 6], [1, 1, 2, 1, 2]],
    ["merged", [2, 10, 1, 9], [1, 2, 9, 10]],
  ] as const)("knows the notes for %s in %j", (what, values, want) => {
    const empty = row.create({ values: [...values], notes: true });
    const full = want.reduce((s, n, i) => run(s, "note", i + 1, n).state, empty);
    expect(row.check({ type: "notes", what }, empty, full).ok).toBe(true);
    expect(row.check({ type: "notes", what }, empty, run(full, "note", 2, 99).state).message).toBe(`The note under seat 2 should be ${want[1]}, not 99.`);
  });

  it("reads empty notes and seat 0 as 0", () => {
    expect([0, 1].map((n) => run(start, "note_at", n).value)).toEqual([0, 0]);
    expect(run(noted(8), "note_at", 1).value).toBe(8);
    expect(() => run(start, "note", 0, 1)).toThrow("no seat 0");
    expect(() => run(row.create({ values: [1, 2] }), "note", 1, 1)).toThrow("no notes");
  });

  it("checks running totals and counts", () => {
    expect(row.check({ type: "notes", what: "running-total" }, start, noted(3, 4, 7)).ok).toBe(true);
    expect(row.check({ type: "notes", what: "running-total" }, start, noted(3, 1)).message).toBe("The note under seat 2 should be 4, not 1.");
    // Nobody has number 2, so that note may stay empty.
    const counted = run(run(start, "note", 1, 1).state, "note", 3, 2).state;
    expect(row.check({ type: "notes", what: "counts" }, start, counted).ok).toBe(true);
    expect(row.check({ type: "notes", what: "counts" }, start, start).message).toBe("The note under seat 1 should be 1, but it is empty.");
  });

  it("counts how many ranges cover a seat", () => {
    expect(row.check({ type: "notes", what: "coverage" }, start, noted(1, 2, 1)).ok).toBe(true);
    expect(row.check({ type: "notes", what: "coverage" }, start, noted(1, 1, 1)).message).toBe("The note under seat 2 should be 2, not 1.");
  });

  it("answers every range", () => {
    expect([run(start, "range_start", 2).value, run(start, "range_end", 2).value, run(start, "ranges").value]).toEqual([2, 3, 2]);
    const one = run(start, "reply", 1, 4).state;
    expect(row.check({ type: "ranges" }, start, one).message).toBe("Seats 2 to 3 add up to 4, but range 2 has no answer.");
    expect(row.check({ type: "ranges" }, start, run(one, "reply", 2, 4).state).ok).toBe(true);
    expect(row.check({ type: "ranges" }, start, run(one, "reply", 2, 5).state).message).toBe("Seats 2 to 3 add up to 4, not 5.");
    expect(() => run(start, "reply", 3, 1)).toThrow("no range 3");
  });

  it("checks the seat where both sides weigh the same", () => {
    const pick = (n: number) => row.check({ type: "picked", what: "balance" }, start, run(start, "pick", n).state);
    expect(pick(2).ok).toBe(true);
    expect(pick(1).message).toBe("Left of seat 1 is 0, but right of it is 4.");
  });
});
