import { z } from "zod";
import type { Program } from "@/engine/ast";
import { countBlocks } from "@/engine/ast";
import { type WorldId, worlds } from "@/engine/worlds";
import { needs } from "./needs";
import { judgeLevel } from "./play";
import { DIFFICULTIES, inputSchemas, type LevelFile, levelSchema, LOGIC_BLOCKS, statements } from "./schema";
import type { Difficulty, Level } from "./types";

/**
 * A level that is still being made. Its parts may not fit together yet, so
 * goal and input are looser here than in a finished file.
 */
export interface Draft {
  /** Tells drafts apart in the browser's storage. */
  id: string;
  title: string;
  concept: string;
  difficulty: Difficulty;
  story: string;
  task: string;
  hints: string[];
  lesson: LevelFile["lesson"];
  world: WorldId;
  blocks: LevelFile["blocks"];
  ops: string[];
  vars: string[];
  params?: NonNullable<LevelFile["params"]>;
  goal: Goal;
  tests: DraftTest[];
  starter: Program;
}

export type Goal = LevelFile["goal"];

export interface DraftTest {
  input: Record<string, unknown>;
  maxActions?: number;
  maxLooks?: number;
}

/** What "solved" can mean in each world, in words. */
export const GOALS: Record<WorldId, { label: string; goal: Goal }[]> = {
  row: [
    { label: "The row is in order", goal: { type: "sorted" } },
    { label: "The row is turned around", goal: { type: "reversed" } },
    { label: "The biggest is in the last seat", goal: { type: "biggest-last" } },
    { label: "Pick the biggest", goal: { type: "picked", what: "biggest" } },
    { label: "Pick the wanted number", goal: { type: "picked", what: "target" } },
    { label: "Pick the seat with equal sums on both sides", goal: { type: "picked", what: "balance" } },
    { label: "Pick two that add up to the wanted number", goal: { type: "pair" } },
    { label: "Answer: the sum", goal: { type: "answer", what: "sum" } },
    { label: "Answer: the best three neighbours", goal: { type: "answer", what: "best-three" } },
    { label: "Notes: running totals", goal: { type: "notes", what: "running-total" } },
    { label: "Notes: how often each number appears", goal: { type: "notes", what: "counts" } },
    { label: "Notes: how many ranges cover each seat", goal: { type: "notes", what: "coverage" } },
    { label: "Notes: ways to reach each seat", goal: { type: "notes", what: "ways" } },
    { label: "Notes: cheapest climb to each seat", goal: { type: "notes", what: "cheapest" } },
    { label: "Notes: best sum without neighbours", goal: { type: "notes", what: "no-neighbours" } },
    { label: "Notes: longest growing line", goal: { type: "notes", what: "growing" } },
    { label: "Notes: all numbers in order", goal: { type: "notes", what: "merged" } },
    { label: "Answer the sum of every range", goal: { type: "ranges" } },
  ],
  canteen: [
    { label: "Serve in reverse", goal: { type: "order", rule: "reversed" } },
    { label: "Serve the smallest first", goal: { type: "order", rule: "sorted" } },
    { label: "Every third is served", goal: { type: "order", rule: "every-third" } },
    { label: "Everyone takes turns", goal: { type: "order", rule: "take-turns" } },
    { label: "Say if the lids match", goal: { type: "balanced" } },
  ],
  campus: [
    { label: "Every room that can be reached is marked", goal: { type: "reached" } },
    { label: "Every room has its distance", goal: { type: "distances" } },
    { label: "Count the islands", goal: { type: "islands" } },
  ],
  city: [
    { label: "Every place has its shortest distance", goal: { type: "distances" } },
    { label: "Answer: when the last place hears it", goal: { type: "latest" } },
    { label: "Mark the shortest way to the target", goal: { type: "path" } },
  ],
};

const NO_LESSON: Draft["lesson"] = {
  idea: "", time: "O(n)", spot: "", trap: "",
  quiz: [1, 2].map(() => ({ q: "", options: ["", ""], answer: 0, why: "" })),
};

/** Keeps the scene and blocks of a level, and leaves the words to its new author. */
export function fromExample(level: Level, id: string): Draft {
  const { world, blocks, ops, vars, params, goal, tests, starter, difficulty } = level;
  return {
    id, world, blocks, ops, vars, params, goal, tests, starter, difficulty,
    title: "", concept: "", story: "", task: "", hints: [""], lesson: NO_LESSON,
  };
}

/** For running it. Only when every scene is fine: see `inputProblem`. */
export const playable = (draft: Draft) => draft as unknown as Pick<LevelFile, "world" | "goal" | "tests" | "params">;

/** Block ids belong to the editor, not to the file. */
export const plain = (program: Program): Program => JSON.parse(JSON.stringify(program, (key, value) => (key === "id" ? undefined : value)));

export const slugOf = (title: string) => title.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The finished file, with its fields in the usual order. */
export function toFile(draft: Draft, solution: Program, stars: LevelFile["stars"]): LevelFile {
  const { title, concept, difficulty, story, task, hints, lesson, world, blocks, ops, vars, params, goal, tests, starter } = draft;
  return { title, concept, difficulty, story, task, hints, lesson, world, blocks, ops, vars, ...(params && { params }), goal, tests, starter: plain(starter), solution: plain(solution), stars } as LevelFile;
}

const text = z.string();
const number = z.number();
const looseInputs: Record<WorldId, z.ZodType> = {
  row: z.object({ values: z.array(number), target: number.optional(), ranges: z.array(z.tuple([number, number])).optional() }),
  canteen: z.union([z.object({ show: z.literal("lids"), values: text }), z.object({ show: z.enum(["trays", "people"]), values: z.array(number) })]),
  campus: z.object({ map: z.array(text.min(1)).min(1) }),
  city: z.object({ places: z.array(z.tuple([number, number])), roads: z.array(z.tuple([number, number, number])), target: number.optional() }),
};

/** The right shape, but not finished: words may be missing and scenes may not work yet. */
const draftSchema = z.object({
  id: text.min(1), title: text, concept: text, difficulty: z.enum(DIFFICULTIES), story: text, task: text, hints: z.array(text).min(1),
  lesson: z.object({ idea: text, time: text, spot: text, trap: text, quiz: z.array(z.object({ q: text, options: z.array(text), answer: number, why: text })) }),
  world: z.enum(Object.keys(worlds) as [WorldId, ...WorldId[]]),
  blocks: z.array(z.enum(LOGIC_BLOCKS)), ops: z.array(text), vars: z.array(text),
  params: z.array(z.object({ name: text, start: z.unknown() })).optional(),
  goal: z.unknown(),
  tests: z.array(z.object({ input: z.unknown(), maxActions: number.optional(), maxLooks: number.optional() })).min(1),
  starter: statements,
});

const opsExist = (world: WorldId, names: Iterable<string>) => [...names].every((name) => worlds[world].ops.some((o) => o.name === name));

/** Reads a stored draft. `null` if it is damaged: that must never lock the page. */
export function parseDraft(stored: string | null): Draft | null {
  let data: unknown;
  try {
    data = JSON.parse(stored ?? "null");
  } catch {
    return null;
  }
  const parsed = draftSchema.safeParse(data);
  if (!parsed.success) return null;
  const { world, ops, goal, tests, starter } = parsed.data;
  const fine = opsExist(world, [...ops, ...needs(starter).ops])
    && GOALS[world].some((g) => JSON.stringify(g.goal) === JSON.stringify(goal))
    && tests.every((t) => looseInputs[world].safeParse(t.input).success);
  return fine ? (data as Draft) : null;
}

/** Opens a finished file again. `null` if it isn't a level. */
export function fromFile(text: string, id: string): { draft: Draft; solution: Program } | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = levelSchema.safeParse(data);
  if (!parsed.success) return null;
  const { solution, stars: _worked_out_again, ...rest } = parsed.data;
  if (!opsExist(rest.world, [...rest.ops, ...needs([...solution, ...rest.starter]).ops])) return null;
  void _worked_out_again;
  return { draft: { ...rest, id } as Draft, solution };
}

/** JSON that is easy to read: short parts stay on one line. */
export function format(value: unknown, depth = 0): string {
  const flat = (x: unknown): string => {
    if (Array.isArray(x)) return `[${x.map(flat).join(", ")}]`;
    if (typeof x === "object" && x !== null) return Object.keys(x).length ? `{ ${entries(x).map(([k, v]) => `${JSON.stringify(k)}: ${flat(v)}`).join(", ")} }` : "{}";
    return JSON.stringify(x);
  };
  const line = flat(value);
  if (typeof value !== "object" || value === null || line.length + depth * 2 <= 100) return line;
  const pad = "  ".repeat(depth + 1);
  const end = `\n${"  ".repeat(depth)}`;
  if (Array.isArray(value)) return `[\n${value.map((v) => pad + format(v, depth + 1)).join(",\n")}${end}]`;
  return `{\n${entries(value).map(([k, v]) => `${pad}${JSON.stringify(k)}: ${format(v, depth + 1)}`).join(",\n")}${end}}`;
}

const entries = (x: object) => Object.entries(x).filter(([, v]) => v !== undefined);

/** What is wrong with a scene, or `null`. A scene can only be drawn if nothing is. */
export function inputProblem(world: WorldId, input: unknown): string | null {
  const parsed = inputSchemas[world].safeParse(input);
  return parsed.success ? null : parsed.error.issues.map((i) => i.message).join(". ");
}

const LABELS: Record<string, string> = {
  title: "The title", concept: "The idea it teaches", story: "The story", task: "The task", hints: "Hint", idea: "“What to remember”", time: "The time complexity",
  spot: "“How to spot it”", trap: "“Classic mistake”", quiz: "Question", q: "its text", options: "option", why: "its explanation", answer: "its answer",
  tests: "Scene", vars: "Variable", params: "Value", ops: "World blocks", blocks: "Blocks",
};

function where(path: readonly PropertyKey[]): string {
  const parts: string[] = [];
  for (const key of path) {
    if (typeof key === "number") parts[parts.length - 1] += ` ${key + 1}`;
    else if (key !== "lesson" && key !== "input") parts.push(LABELS[String(key)] ?? String(key));
  }
  return parts.join(", ");
}

export interface Check {
  problems: string[];
  /** Set when the solution wins. */
  stars?: LevelFile["stars"];
}

/** Everything the tests check about a level file, in words for its author. */
export function check(draft: Draft, solution: Program, taken: readonly string[] = []): Check {
  const problems: string[] = [];
  const say = (text: string) => void (problems.includes(text) || problems.push(text));

  const parsed = levelSchema.safeParse(toFile(draft, solution, { blocks: 1, steps: 1 }));
  for (const issue of parsed.error?.issues ?? []) {
    if (issue.path[0] === "solution") say("Your solution is empty. Build it with blocks first.");
    else if (issue.code === "too_small" && issue.origin === "string") say(`${where(issue.path)} is too short. Write at least ${issue.minimum} characters.`);
    else if (issue.code === "too_big" && issue.origin === "string") say(`${where(issue.path)} is too long. The limit is ${issue.maximum} characters.`);
    else say(`${where(issue.path)}: ${issue.message}`);
  }
  if (taken.includes(slugOf(draft.title))) say("There is already a level with this title.");
  if (draft.blocks.includes("again") !== (draft.params !== undefined)) say("“Solve again” and the values of the program belong together. Use both or none.");
  for (const p of draft.params ?? []) if (!draft.vars.includes(p.name)) say(`Add “${p.name}” to the variables, because the program gets it.`);

  const offered = { blocks: draft.blocks as readonly string[], ops: draft.ops, vars: draft.vars };
  for (const [what, program] of [["Your solution", solution], ["The starter", draft.starter]] as const) {
    const used = needs(program);
    const missing = [...[...used.blocks].filter((b) => !offered.blocks.includes(b)), ...[...used.ops].filter((o) => !offered.ops.includes(o)), ...[...used.vars].filter((v) => !offered.vars.includes(v))];
    if (missing.length) say(`${what} uses blocks that players don’t get: ${missing.join(", ")}.`);
  }

  if (!solution.length || draft.tests.some((t) => inputProblem(draft.world, t.input))) return { problems };
  const level = playable(draft);
  const result = judgeLevel(level, solution);
  if (!result.passed) {
    say(`Your solution fails on scene ${result.firstFailure + 1}: ${result.verdicts[result.firstFailure].message}`);
    return { problems };
  }
  if (judgeLevel(level, draft.starter).passed) say("The level is already solved by its starter blocks.");
  // A little room above the solution, so that small differences don't cost a star.
  return { problems, stars: { blocks: countBlocks(solution), steps: Math.max(1, Math.ceil(result.steps * 1.1)) } };
}

/** Toolbox settings with exactly what a program needs, in the usual order. */
export function toolboxFor(draft: Draft, program: Program): Pick<Draft, "blocks" | "ops" | "vars"> {
  const used = needs([...program, ...draft.starter]);
  return {
    blocks: LOGIC_BLOCKS.filter((b) => used.blocks.has(b) || (b === "again" && draft.params)),
    ops: worlds[draft.world].ops.map((o) => o.name).filter((o) => used.ops.has(o)),
    vars: [...new Set([...(draft.params?.map((p) => p.name) ?? []), ...used.vars])],
  };
}
