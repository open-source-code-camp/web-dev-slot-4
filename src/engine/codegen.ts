import type { Expr, Param, Program, Stmt } from "./ast";

export type Language = "cpp" | "python" | "javascript";

/** Higher binds tighter. Used to add only the brackets that are needed. */
const RANK: Record<string, number> = {
  or: 1, and: 2, not: 3,
  "<": 4, "<=": 4, "==": 4, "!=": 4, ">=": 4, ">": 4,
  "+": 5, "-": 5, "*": 6, "/": 6,
};

const CPP_FLOOR_DIV = [
  "int floorDiv(int a, int b) {",
  "  int q = a / b, r = a % b;",
  "  return r != 0 && (r < 0) != (b < 0) ? q - 1 : q;",
  "}",
].join("\n");

function canBeNegative(e: Expr, maybeNeg: ReadonlySet<string>): boolean {
  if (typeof e === "number") return e < 0;
  if ("hole" in e) return true;
  if ("var" in e) return maybeNeg.has(e.var);
  if ("call" in e) return e.call !== "students";
  if ("not" in e) return false;
  if (e.op === "-") return true;
  return canBeNegative(e.a, maybeNeg) || canBeNegative(e.b, maybeNeg);
}

/**
 * Fixed-point analysis: start assuming no variable can be negative, mark any
 * variable that can receive a negative value (via set, change, count bounds,
 * `solve` start args, or recursive `again` args), and repeat until stable.
 * Unused variables default to 0, so they stay non-negative.
 */
function findMaybeNegativeVars(program: Program, params: readonly Param[]): Set<string> {
  const maybeNeg = new Set<string>();
  let changed = true;

  const mark = (name: string) => {
    if (!maybeNeg.has(name)) {
      maybeNeg.add(name);
      changed = true;
    }
  };

  function walk(stmts: readonly Stmt[]) {
    for (const s of stmts) {
      switch (s.do) {
        case "set":
          if (canBeNegative(s.value, maybeNeg)) mark(s.var);
          break;
        case "change":
          if (canBeNegative(s.by, maybeNeg)) mark(s.var);
          break;
        case "count":
          if (canBeNegative(s.from, maybeNeg) || canBeNegative(s.to, maybeNeg)) mark(s.var);
          walk(s.body);
          break;
        case "while":
        case "repeat":
          walk(s.body);
          break;
        case "if":
          walk(s.then);
          if (s.else) walk(s.else);
          break;
        case "again":
          s.args.forEach((arg, i) => {
            const p = params[i];
            if (p && canBeNegative(arg, maybeNeg)) mark(p.name);
          });
          break;
        case "call":
          break;
      }
    }
  }

  while (changed) {
    changed = false;
    for (const p of params) {
      if (canBeNegative(p.start, maybeNeg)) mark(p.name);
    }
    walk(program);
  }
  return maybeNeg;
}

function expression(e: Expr, lang: Language, outer: number, onFloorDiv: () => void, maybeNeg: ReadonlySet<string>): string {
  if (typeof e === "number") return String(e);
  if ("hole" in e) return lang === "python" ? "..." : "/* empty */";
  if ("var" in e) return e.var;
  if ("call" in e) return `${e.call}(${(e.args ?? []).map((a) => expression(a, lang, 0, onFloorDiv, maybeNeg)).join(", ")})`;
  const js = lang === "javascript";
  const python = lang === "python";
  if ("not" in e) {
    if (!python) return `!${expression(e.not, lang, 9, onFloorDiv, maybeNeg)}`;
    return wrap(`not ${expression(e.not, lang, RANK.not, onFloorDiv, maybeNeg)}`, RANK.not < outer);
  }
  const rank = RANK[e.op];
  if (e.op === "/" && lang === "cpp" && (canBeNegative(e.a, maybeNeg) || canBeNegative(e.b, maybeNeg))) {
    onFloorDiv();
    return `floorDiv(${expression(e.a, lang, 0, onFloorDiv, maybeNeg)}, ${expression(e.b, lang, 0, onFloorDiv, maybeNeg)})`;
  }
  // Comparisons can't be chained, so both sides need brackets if equal.
  const left = expression(e.a, lang, rank === 4 ? rank + 1 : rank, onFloorDiv, maybeNeg);
  const right = expression(e.b, lang, rank + 1, onFloorDiv, maybeNeg);
  if (e.op === "/" && js) return `Math.floor(${expression(e.a, lang, rank, onFloorDiv, maybeNeg)} / ${right})`;
  return wrap(`${left} ${symbol(e.op, lang)} ${right}`, rank < outer);
}

function symbol(op: string, lang: Language): string {
  if (lang === "python") return op === "/" ? "//" : op;
  if (op === "and") return "&&";
  if (op === "or") return "||";
  return lang === "javascript" && (op === "==" || op === "!=") ? `${op}=` : op;
}

function wrap(code: string, needed: boolean): string {
  return needed ? `(${code})` : code;
}

function plusOne(e: Expr, lang: Language, onFloorDiv: () => void, maybeNeg: ReadonlySet<string>): string {
  if (typeof e === "number") return String(e + 1);
  if (typeof e === "object" && "op" in e && e.op === "-" && e.b === 1) return expression(e.a, lang, 0, onFloorDiv, maybeNeg);
  return `${expression(e, lang, RANK["+"], onFloorDiv, maybeNeg)} + 1`;
}

/** Turns a program into readable code. JavaScript and C++ share their shape: `js` below means both. */
export function generate(program: Program, lang: Language, params: readonly Param[] = []): string {
  const js = lang !== "python";
  const declare = lang === "cpp" ? "int" : "let";
  const lines: string[] = [];
  const declared = new Set<string>();
  let repeatDepth = 0;
  let needsFloorDiv = false;
  const markFloorDiv = () => { needsFloorDiv = true; };
  const maybeNeg = lang === "cpp" ? findMaybeNegativeVars(program, params) : new Set<string>();

  const emit = (depth: number, code: string) => lines.push((js ? "  " : "    ").repeat(depth) + code);

  function body(stmts: Stmt[], depth: number) {
    if (!stmts.length && !js) emit(depth, "pass");
    for (const s of stmts) statement(s, depth);
  }

  function braces(head: string, stmts: Stmt[], depth: number) {
    emit(depth, js ? `${head} {` : `${head}:`);
    body(stmts, depth + 1);
    if (js) emit(depth, "}");
  }

  function statement(s: Stmt, depth: number) {
    const x = (e: Expr, outer = 0) => expression(e, lang, outer, markFloorDiv, maybeNeg);
    switch (s.do) {
      case "repeat": {
        const k = repeatDepth ? `_${repeatDepth}` : "_";
        const head = staysSame(s.times, s.body)
          ? `for (${declare} ${k} = 0; ${k} < ${x(s.times, 5)}; ${k}++)`
          : `for (${declare} ${k} = ${x(s.times)}; ${k} > 0; ${k}--)`;
        repeatDepth += 1;
        braces(js ? head : `for _ in range(${x(s.times)})`, s.body, depth);
        repeatDepth -= 1;
        return;
      }
      case "count":
        if (js && !(staysSame(s.to, s.body) && !assigned(s.body).has(s.var) && onlyInsideOwnLoop(program, s.var))) {
          // A plain loop would act differently here, so count separately.
          emit(depth, `for (${declare} _${s.var} = ${x(s.from)}, _end = ${x(s.to)}; _${s.var} <= _end; _${s.var}++) {`);
          emit(depth + 1, `${s.var} = _${s.var};`);
          body(s.body, depth + 1);
          emit(depth, "}");
          return;
        }
        braces(
          js
            ? `for (${s.var} = ${x(s.from)}; ${s.var} <= ${x(s.to, 5)}; ${s.var}++)`
            : `for ${s.var} in range(${x(s.from)}, ${plusOne(s.to, lang, markFloorDiv, maybeNeg)})`,
          s.body,
          depth,
        );
        return;
      case "while":
        braces(js ? `while (${x(s.cond)})` : `while ${x(s.cond)}`, s.body, depth);
        return;
      case "if":
        emit(depth, js ? `if (${x(s.cond)}) {` : `if ${x(s.cond)}:`);
        body(s.then, depth + 1);
        if (s.else?.length) {
          emit(depth, js ? "} else {" : "else:");
          body(s.else, depth + 1);
        }
        if (js) emit(depth, "}");
        return;
      case "set":
        emit(depth, `${s.var} = ${x(s.value)}${js ? ";" : ""}`);
        return;
      case "change":
        emit(depth, `${s.var} += ${x(s.by)}${js ? ";" : ""}`);
        return;
      case "call":
        emit(depth, `${s.call}(${(s.args ?? []).map((a) => x(a)).join(", ")})${js ? ";" : ""}`);
        return;
      case "again":
        emit(depth, `solve(${s.args.map((a) => x(a)).join(", ")})${js ? ";" : ""}`);
        return;
    }
  }

  // Variables start at 0 in the game and live for the whole program, so
  // declare them up front instead of inside loops.
  collectVars(program, declared);
  for (const p of params) declared.delete(p.name);
  // With parameters the program becomes a function, so that it can call itself.
  const inside = params.length ? 1 : 0;
  if (inside) {
    const names = params.map((p) => (lang === "cpp" ? `int ${p.name}` : p.name)).join(", ");
    emit(0, lang === "cpp" ? `void solve(${names}) {` : js ? `function solve(${names}) {` : `def solve(${names}):`);
  }
  if (js && declared.size) emit(inside, `${declare} ${[...declared].map((v) => `${v} = 0`).join(", ")};`);
  if (!js) for (const v of readBeforeSet(program)) if (declared.has(v)) emit(inside, `${v} = 0`);
  body(program, inside);
  if (inside) {
    if (js) emit(0, "}");
    lines.push("", `solve(${params.map((p) => expression(p.start, lang, 0, markFloorDiv, maybeNeg)).join(", ")})${js ? ";" : ""}`);
  }
  if (lang === "cpp" && needsFloorDiv) {
    return `${CPP_FLOOR_DIV}\n\n${lines.join("\n")}`;
  }
  return lines.join("\n");
}

function visitExpr(e: Expr, onVar: (name: string) => void) {
  if (typeof e === "number") return;
  if ("var" in e) onVar(e.var);
  else if ("not" in e) visitExpr(e.not, onVar);
  else if ("call" in e) e.args?.forEach((a) => visitExpr(a, onVar));
  else if ("op" in e) {
    visitExpr(e.a, onVar);
    visitExpr(e.b, onVar);
  }
}

function collectVars(stmts: Stmt[], into: Set<string>) {
  const add = (v: string) => void into.add(v);
  for (const s of stmts) {
    if ("var" in s) add(s.var);
    if ("times" in s) visitExpr(s.times, add);
    if ("from" in s) [s.from, s.to].forEach((e) => visitExpr(e, add));
    if ("cond" in s) visitExpr(s.cond, add);
    if ("value" in s) visitExpr(s.value, add);
    if ("by" in s) visitExpr(s.by, add);
    if (s.do === "call" || s.do === "again") s.args?.forEach((e) => visitExpr(e, add));
    if ("body" in s) collectVars(s.body, into);
    if (s.do === "if") {
      collectVars(s.then, into);
      collectVars(s.else ?? [], into);
    }
  }
}

/** Variables that a piece of program changes. */
function assigned(stmts: Stmt[], into = new Set<string>()): Set<string> {
  for (const s of stmts) {
    if (s.do === "count" || s.do === "set" || s.do === "change") into.add(s.var);
    if ("body" in s) assigned(s.body, into);
    if (s.do === "if") assigned([...s.then, ...(s.else ?? [])], into);
  }
  return into;
}

/**
 * The game works out a loop's limit once, but JavaScript does it on every
 * pass. That only looks the same if the loop can't change the limit.
 */
function staysSame(limit: Expr, body: Stmt[]): boolean {
  if (typeof limit === "number" || "hole" in limit) return true;
  if ("var" in limit) return !assigned(body).has(limit.var);
  // Questions about a place can change. Ones without slots, like `students`, can't.
  if ("call" in limit) return !limit.args?.length;
  if ("not" in limit) return staysSame(limit.not, body);
  return staysSame(limit.a, body) && staysSame(limit.b, body);
}

/** Python needs `x = 0` for variables that aren't clearly set first. */
function readBeforeSet(program: Program): string[] {
  const all = new Set<string>();
  collectVars(program, all);
  const seen = new Set<string>();
  for (const s of program) {
    if (s.do === "set" && !seen.has(s.var)) {
      const read = new Set<string>();
      visitExpr(s.value, (v) => read.add(v));
      if (!read.has(s.var)) all.delete(s.var);
    }
    collectVars([s], seen);
  }
  // Loop counters that are only used inside their own loop are set by it.
  for (const v of [...all]) if (onlyInsideOwnLoop(program, v)) all.delete(v);
  return [...all];
}

function onlyInsideOwnLoop(stmts: Stmt[], name: string): boolean {
  return stmts.every((s) => {
    const used = new Set<string>();
    collectVars([s], used);
    if (!used.has(name)) return true;
    if (s.do === "count" && s.var === name) {
      const range = new Set<string>();
      [s.from, s.to].forEach((e) => visitExpr(e, (v) => range.add(v)));
      return !range.has(name);
    }
    if (s.do === "if") {
      const cond = new Set<string>();
      visitExpr(s.cond, (v) => cond.add(v));
      return !cond.has(name) && onlyInsideOwnLoop(s.then, name) && onlyInsideOwnLoop(s.else ?? [], name);
    }
    if ("body" in s) {
      const head = new Set<string>();
      collectVars([{ ...s, body: [] }], head);
      return !head.has(name) && onlyInsideOwnLoop(s.body, name);
    }
    return false;
  });
}
