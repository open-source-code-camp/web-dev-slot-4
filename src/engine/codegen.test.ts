import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Expr, Param, Program } from "./ast";
import { generate } from "./codegen";
import { run } from "./interpreter";
import { row } from "./worlds/row";

const i: Expr = { var: "i" };
const bubble: Program = [
  { do: "repeat", times: { call: "students" }, body: [
    { do: "count", var: "i", from: 1, to: { op: "-", a: { call: "students" }, b: 1 }, body: [
      { do: "if", cond: { call: "bigger", args: [i, { op: "+", a: i, b: 1 }] },
        then: [{ do: "call", call: "swap", args: [i, { op: "+", a: i, b: 1 }] }] },
    ] },
  ] },
];

/** Runs generated JavaScript with the same operations the game has. */
function runJs(program: Program, values: number[], params?: Param[]): number[] {
  const seats = [...values];
  const api = {
    students: () => seats.length,
    bigger: (a: number, b: number) => seats[a - 1] > seats[b - 1],
    swap: (a: number, b: number) => void ([seats[a - 1], seats[b - 1]] = [seats[b - 1], seats[a - 1]]),
  };
  new Function(...Object.keys(api), generate(program, "javascript", params))(...Object.values(api));
  return seats;
}

describe("code export", () => {
  it("writes readable Python", () => {
    expect(generate(bubble, "python")).toBe(
      [
        "for _ in range(students()):",
        "    for i in range(1, students()):",
        "        if bigger(i, i + 1):",
        "            swap(i, i + 1)",
      ].join("\n"),
    );
  });

  it("writes C++ that contest players will recognize", () => {
    expect(generate(bubble, "cpp")).toBe(
      [
        "int i = 0;",
        "for (int _ = 0; _ < students(); _++) {",
        "  for (i = 1; i <= students() - 1; i++) {",
        "    if (bigger(i, i + 1)) {",
        "      swap(i, i + 1);",
        "    }",
        "  }",
        "}",
      ].join("\n"),
    );
    expect(generate([{ do: "if", cond: { op: "and", a: { op: "==", a: 7, b: 1 }, b: { not: { op: "!=", a: 1, b: { op: "/", a: 4, b: 2 } } } }, then: [] }], "cpp")).toBe(
      "if (7 == 1 && !(1 != 4 / 2)) {\n}",
    );
  });

  it("writes JavaScript that gives the same result as the game", () => {
    const values = [5, 2, 9, 1, 7];
    const game = run(bubble, row, { values }).end.seats.map((s) => s.value);
    expect(runJs(bubble, values)).toEqual(game);
  });

  it("turns recursion into a function that calls itself", () => {
    const [lo, hi]: Expr[] = [{ var: "lo" }, { var: "hi" }];
    const params: Param[] = [{ name: "lo", start: 1 }, { name: "hi", start: { call: "students" } }];
    // Quicksort: `m` must belong to each call, or the second half goes wrong.
    const quick: Program = [{ do: "if", cond: { op: "<", a: lo, b: hi }, then: [
      { do: "set", var: "m", value: lo },
      { do: "count", var: "i", from: { op: "+", a: lo, b: 1 }, to: hi, body: [
        { do: "if", cond: { call: "bigger", args: [lo, i] }, then: [{ do: "change", var: "m", by: 1 }, { do: "call", call: "swap", args: [{ var: "m" }, i] }] }] },
      { do: "call", call: "swap", args: [lo, { var: "m" }] },
      { do: "again", args: [lo, { op: "-", a: { var: "m" }, b: 1 }] },
      { do: "again", args: [{ op: "+", a: { var: "m" }, b: 1 }, hi] }] }];
    const values = [5, 2, 9, 1, 7, 3];
    expect(run(quick, row, { values }, { params }).end.seats.map((s) => s.value)).toEqual([1, 2, 3, 5, 7, 9]);
    expect(runJs(quick, values, params)).toEqual([1, 2, 3, 5, 7, 9]);

    const small: Program = [{ do: "if", cond: { op: "<", a: lo, b: hi }, then: [{ do: "change", var: "x", by: 1 }, { do: "again", args: [{ op: "+", a: lo, b: 1 }, hi] }] }];
    expect(generate(small, "python", params)).toBe(["def solve(lo, hi):", "    x = 0", "    if lo < hi:", "        x += 1", "        solve(lo + 1, hi)", "", "solve(1, students())"].join("\n"));
    expect(generate(small, "cpp", params)).toBe(["void solve(int lo, int hi) {", "  int x = 0;", "  if (lo < hi) {", "    x += 1;", "    solve(lo + 1, hi);", "  }", "}", "", "solve(1, students());"].join("\n"));
  });

  it("adds brackets only where they are needed", () => {
    const line = (value: Expr) => generate([{ do: "set", var: "x", value }], "python");
    expect(line({ op: "*", a: { op: "+", a: 1, b: 2 }, b: 3 })).toBe("x = (1 + 2) * 3");
    expect(line({ op: "+", a: { op: "*", a: 1, b: 2 }, b: 3 })).toBe("x = 1 * 2 + 3");
    expect(line({ op: "-", a: 5, b: { op: "-", a: 3, b: 1 } })).toBe("x = 5 - (3 - 1)");
    expect(line({ op: "/", a: 7, b: 2 })).toBe("x = 7 // 2");
    expect(line({ not: { op: "and", a: { op: "<", a: 1, b: 2 }, b: { op: ">", a: 1, b: 2 } } })).toBe("x = not (1 < 2 and 1 > 2)");
  });

  it("matches the game for hundreds of random programs", () => {
    let seed = 42;
    const pick = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    const name = () => ["i", "j"][pick(2)];
    const value = (d = 0): Expr => {
      const k = pick(d > 1 ? 3 : 6);
      if (k < 1) return pick(5);
      if (k < 3) return { var: name() };
      if (k === 3) return { call: "students" };
      if (k === 4) return { call: "number_at", args: [1 + pick(4)] };
      return { op: (["+", "-", "*", "/"] as const)[pick(4)], a: value(d + 1), b: value(d + 1) };
    };
    const block = (d: number): Program => Array.from({ length: 1 + pick(3) }, () => stmt(d));
    const stmt = (d: number): Program[number] => {
      const k = pick(d > 2 ? 3 : 7);
      if (k === 0) return { do: "set", var: name(), value: value() };
      if (k === 1) return { do: "change", var: name(), by: value() };
      if (k === 2) return { do: "call", call: "swap", args: [1 + pick(4), 1 + pick(4)] };
      if (k === 3) return { do: "repeat", times: value(), body: block(d + 1) };
      if (k === 4) return { do: "if", cond: { op: "<", a: value(), b: value() }, then: block(d + 1), else: block(d + 1) };
      return { do: "count", var: name(), from: value(), to: value(), body: block(d + 1) };
    };
    let compared = 0;
    for (let n = 0; n < 1500; n++) {
      const program: Program = [...block(0), { do: "set", var: "x", value: i }, { do: "set", var: "y", value: { var: "j" } }];
      const game = run(program, row, { values: [3, 1, 4, 2] });
      if (game.error) continue;
      compared += 1;
      const seats = [3, 1, 4, 2];
      const swap = (a: number, b: number) => void ([seats[a - 1], seats[b - 1]] = [seats[b - 1], seats[a - 1]]);
      const code = generate(program, "javascript");
      const [x, y] = new Function("students", "number_at", "swap", `${code}\nreturn [x, y];`)(() => 4, (k: number) => seats[k - 1], swap);
      const { vars, state } = game.frames.at(-1)!;
      expect({ code, x: x + 0, y: y + 0, seats }).toEqual({ code, x: vars.x + 0, y: vars.y + 0, seats: state.seats.map((s) => s.value) });
    }
    expect(compared).toBeGreaterThan(500);
  });

  it("handles every kind of block in both languages", () => {
    const program: Program = [
      { do: "set", var: "x", value: { op: "/", a: { op: "+", a: 1, b: 2 }, b: 2 } },
      { do: "while", cond: { op: "or", a: { not: { op: "==", a: { var: "x" }, b: 1 } }, b: { op: "!=", a: 1, b: 2 } }, body: [] },
      { do: "if", cond: { hole: true }, then: [{ do: "change", var: "x", by: 1 }], else: [{ do: "call", call: "pick", args: [i] }] },
      { do: "repeat", times: 2, body: [{ do: "repeat", times: 3, body: [] }] },
    ];
    expect(generate(program, "python")).toMatchInlineSnapshot(`
      "i = 0
      x = (1 + 2) // 2
      while not x == 1 or 1 != 2:
          pass
      if ...:
          x += 1
      else:
          pick(i)
      for _ in range(2):
          for _ in range(3):
              pass"
    `);
    expect(generate(program, "javascript")).toMatchInlineSnapshot(`
      "let x = 0, i = 0;
      x = Math.floor((1 + 2) / 2);
      while (!(x === 1) || 1 !== 2) {
      }
      if (/* empty */) {
        x += 1;
      } else {
        pick(i);
      }
      for (let _ = 0; _ < 2; _++) {
        for (let _1 = 0; _1 < 3; _1++) {
        }
      }"
    `);
  });

  it("floors negative division in C++ only when operands can be negative", () => {
    const helper = [
      "int floorDiv(int a, int b) {",
      "  int q = a / b, r = a % b;",
      "  return r != 0 && (r < 0) != (b < 0) ? q - 1 : q;",
      "}",
    ].join("\n");

    // Non-negative literals stay plain without emitting the helper.
    const plain = generate([{ do: "set", var: "x", value: { op: "/", a: { op: "+", a: 1, b: 2 }, b: 2 } }], "cpp");
    expect(plain).toBe("int x = 0;\nx = (1 + 2) / 2;");

    // Subtraction / negative operands emit the helper once at the top.
    const neg = generate([
      { do: "set", var: "x", value: { op: "/", a: { op: "-", a: 0, b: 1 }, b: 2 } },
      { do: "set", var: "y", value: { op: "/", a: { op: "-", a: 0, b: 7 }, b: 2 } },
    ], "cpp");
    expect(neg).toBe([
      helper,
      "",
      "int x = 0, y = 0;",
      "x = floorDiv(0 - 1, 2);",
      "y = floorDiv(0 - 7, 2);",
    ].join("\n"));

    // Subsequent calls do not leak helper state.
    expect(generate([{ do: "set", var: "x", value: { op: "/", a: 4, b: 2 } }], "cpp")).toBe("int x = 0;\nx = 4 / 2;");

    // Nested division checks both sides (outer negative divisor triggers helper).
    const nested = generate([{ do: "set", var: "x", value: { op: "/", a: { op: "/", a: 7, b: 2 }, b: -2 } }], "cpp");
    expect(nested).toBe([
      helper,
      "",
      "int x = 0;",
      "x = floorDiv(7 / 2, -2);",
    ].join("\n"));

    // Non-negative recursive solve() stays plain without emitting the helper.
    const params: Param[] = [{ name: "lo", start: 1 }, { name: "hi", start: { call: "students" } }];
    const rec = generate([
      { do: "set", var: "m", value: { op: "/", a: { op: "+", a: { var: "lo" }, b: { var: "hi" } }, b: 2 } },
    ], "cpp", params);
    expect(rec).not.toContain("floorDiv");
    expect(rec).toContain("m = (lo + hi) / 2;");

    // Negative-capable division only inside solve(...) start arguments still emits the helper.
    const startArg = generate([], "cpp", [{ name: "k", start: { op: "/", a: { op: "-", a: 0, b: 1 }, b: 2 } }]);
    expect(startArg.startsWith(`${helper}\n\nvoid solve(int k) {`)).toBe(true);
    expect(startArg).toContain("solve(floorDiv(0 - 1, 2));");

    // Negative-capable division inside a repeat count emits the helper.
    const inRepeat = generate([
      { do: "repeat", times: { op: "/", a: { op: "-", a: 0, b: 1 }, b: 2 }, body: [] },
    ], "cpp");
    expect(inRepeat.startsWith(`${helper}\n\n`)).toBe(true);
    expect(inRepeat).toContain("floorDiv(0 - 1, 2)");
  });

  it("keeps plain / for the four dividing level solutions", () => {
    const levels = [
      "01-rows/03-mirror-row.json",
      "02-patterns/03-halve-it.json",
      "08-recursion/03-two-lines-one.json",
      "08-recursion/04-split-and-merge.json",
    ];
    for (const rel of levels) {
      const raw = JSON.parse(readFileSync(path.join(__dirname, "../levels/packs", rel), "utf8"));
      const cpp = generate(raw.solution, "cpp", raw.params ?? []);
      expect(cpp).toContain("/");
      expect(cpp).not.toContain("floorDiv");
    }
  });

  it("tracks negative variables across set, change, count, control flow, and again", () => {
    // Direct negative assignment then divide.
    const negVar = generate([
      { do: "set", var: "x", value: { op: "-", a: 0, b: 1 } },
      { do: "set", var: "y", value: { op: "/", a: { var: "x" }, b: 2 } },
    ], "cpp");
    expect(negVar).toContain("int floorDiv(int a, int b)");
    expect(negVar).toContain("y = floorDiv(x, 2);");

    // Transitive fixed-point propagation.
    const transitive = generate([
      { do: "set", var: "a", value: { var: "b" } },
      { do: "set", var: "b", value: { op: "-", a: 0, b: 1 } },
      { do: "set", var: "y", value: { op: "/", a: { var: "a" }, b: 2 } },
    ], "cpp");
    expect(transitive).toContain("y = floorDiv(a, 2);");

    // Negative change delta.
    const byChange = generate([
      { do: "set", var: "x", value: 4 },
      { do: "change", var: "x", by: { op: "-", a: 0, b: 9 } },
      { do: "set", var: "y", value: { op: "/", a: { var: "x" }, b: 2 } },
    ], "cpp");
    expect(byChange).toContain("y = floorDiv(x, 2);");

    // Negative count start.
    const byCount = generate([
      { do: "count", var: "i", from: { op: "-", a: 0, b: 3 }, to: 3, body: [
        { do: "set", var: "y", value: { op: "/", a: { var: "i" }, b: 2 } },
      ] },
    ], "cpp");
    expect(byCount).toContain("y = floorDiv(i, 2);");

    // Negative set inside if/else and while, used outside.
    const inIf = generate([
      { do: "if", cond: { op: "==", a: 1, b: 1 }, then: [], else: [{ do: "set", var: "x", value: { op: "-", a: 0, b: 1 } }] },
      { do: "set", var: "y", value: { op: "/", a: { var: "x" }, b: 2 } },
    ], "cpp");
    expect(inIf).toContain("y = floorDiv(x, 2);");

    const inWhile = generate([
      { do: "while", cond: { op: "==", a: 1, b: 2 }, body: [{ do: "set", var: "x", value: { op: "-", a: 0, b: 1 } }] },
      { do: "set", var: "y", value: { op: "/", a: { var: "x" }, b: 2 } },
    ], "cpp");
    expect(inWhile).toContain("y = floorDiv(x, 2);");

    // Negativity flows across swapped recursive parameters: again(b, a).
    const crossParam = generate([
      { do: "again", args: [{ var: "b" }, { var: "a" }] },
      { do: "set", var: "y", value: { op: "/", a: { var: "a" }, b: 2 } },
    ], "cpp", [{ name: "a", start: 1 }, { name: "b", start: { op: "-", a: 0, b: 1 } }]);
    expect(crossParam).toContain("int floorDiv(int a, int b)");
    expect(crossParam).toContain("y = floorDiv(a, 2);");

    // Unknown calls and holes stay conservative.
    expect(generate([{ do: "set", var: "y", value: { op: "/", a: { call: "mystery" }, b: 2 } }], "cpp")).toContain("floorDiv(mystery(), 2)");
    expect(generate([{ do: "set", var: "y", value: { op: "/", a: { hole: true }, b: 2 } }], "cpp")).toContain("floorDiv(/* empty */, 2)");
  });
});
