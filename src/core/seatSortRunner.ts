import type { SortGoal } from "./seatSortSchema.js";

export type SeatAction =
  | { type: "peek"; seat: number }
  | { type: "swap"; a: number; b: number };

export type FailureReason =
  | "out_of_bounds"
  | "non_integer_seat"
  | "step_limit_exceeded"
  | "unsorted_result";

export interface RunResult {
  passed: boolean;
  stepsUsed: number;
  swaps: number;
  peeks: number;
  finalSeats: number[];
  failure?: {
    reason: FailureReason;
    stepIndex: number;
    seat?: number;
    message: string;
  };
}

export function isSorted(seats: readonly number[], goal: SortGoal = "ascending"): boolean {
  for (let i = 1; i < seats.length; i++) {
    if (goal === "ascending" && seats[i - 1] > seats[i]) return false;
    if (goal === "descending" && seats[i - 1] < seats[i]) return false;
  }
  return true;
}

export function runSeatSortActions(
  initialSeats: readonly number[],
  actions: readonly SeatAction[],
  options: { maxSteps?: number; goal?: SortGoal } = {}
): RunResult {
  const maxSteps = options.maxSteps ?? 1000;
  const goal = options.goal ?? "ascending";
  const seats = initialSeats.slice();
  const n = seats.length;

  let swaps = 0;
  let peeks = 0;

  const checkSeat = (seat: number, stepIndex: number): RunResult | null => {
    if (!Number.isInteger(seat)) {
      return {
        passed: false,
        stepsUsed: stepIndex + 1,
        swaps,
        peeks,
        finalSeats: seats,
        failure: {
          reason: "non_integer_seat",
          stepIndex,
          seat,
          message: `Seat index ${seat} is not an integer.`,
        },
      };
    }
    if (seat < 1 || seat > n) {
      return {
        passed: false,
        stepsUsed: stepIndex + 1,
        swaps,
        peeks,
        finalSeats: seats,
        failure: {
          reason: "out_of_bounds",
          stepIndex,
          seat,
          message: `Seat ${seat} is out of bounds for ${n} seats (1-based).`,
        },
      };
    }
    return null;
  };

  for (let i = 0; i < actions.length; i++) {
    if (i >= maxSteps) {
      return {
        passed: false,
        stepsUsed: i,
        swaps,
        peeks,
        finalSeats: seats,
        failure: {
          reason: "step_limit_exceeded",
          stepIndex: i,
          message: `Exceeded step budget of ${maxSteps}.`,
        },
      };
    }

    const action = actions[i];
    if (action.type === "peek") {
      const err = checkSeat(action.seat, i);
      if (err) return err;
      peeks++;
    } else if (action.type === "swap") {
      const errA = checkSeat(action.a, i);
      if (errA) return errA;
      const errB = checkSeat(action.b, i);
      if (errB) return errB;

      const idxA = action.a - 1;
      const idxB = action.b - 1;
      const tmp = seats[idxA];
      seats[idxA] = seats[idxB];
      seats[idxB] = tmp;
      swaps++;
    }
  }

  if (!isSorted(seats, goal)) {
    return {
      passed: false,
      stepsUsed: actions.length,
      swaps,
      peeks,
      finalSeats: seats,
      failure: {
        reason: "unsorted_result",
        stepIndex: actions.length,
        message: `Row is not sorted in ${goal} order.`,
      },
    };
  }

  return {
    passed: true,
    stepsUsed: actions.length,
    swaps,
    peeks,
    finalSeats: seats,
  };
}
