import test from "node:test";
import assert from "node:assert/strict";

const HALL = [23, 7, 41, 15, 8, 30];

function isSorted(seats) {
  for (let i = 1; i < seats.length; i++) {
    if (seats[i - 1] > seats[i]) return false;
  }
  return true;
}

function runSeatSortActions(initialSeats, actions) {
  const seats = initialSeats.slice();
  const n = seats.length;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (action.type === "peek") {
      if (!Number.isInteger(action.seat)) {
        return { passed: false, failure: { reason: "non_integer_seat" }, finalSeats: seats };
      }
      if (action.seat < 1 || action.seat > n) {
        return { passed: false, failure: { reason: "out_of_bounds" }, finalSeats: seats };
      }
    } else if (action.type === "swap") {
      for (const s of [action.a, action.b]) {
        if (!Number.isInteger(s)) {
          return { passed: false, failure: { reason: "non_integer_seat" }, finalSeats: seats };
        }
        if (s < 1 || s > n) {
          return { passed: false, failure: { reason: "out_of_bounds" }, finalSeats: seats };
        }
      }
      [seats[action.a - 1], seats[action.b - 1]] = [seats[action.b - 1], seats[action.a - 1]];
    }
  }
  if (!isSorted(seats)) {
    return { passed: false, failure: { reason: "unsorted_result" }, finalSeats: seats };
  }
  return { passed: true, finalSeats: seats };
}

test("detects out-of-bounds 1-based seat", () => {
  const res = runSeatSortActions(HALL, [{ type: "swap", a: 6, b: 7 }]);
  assert.equal(res.passed, false);
  assert.equal(res.failure?.reason, "out_of_bounds");
});

test("rejects non-integer seat indices", () => {
  const res = runSeatSortActions(HALL, [{ type: "peek", seat: 1.5 }]);
  assert.equal(res.passed, false);
  assert.equal(res.failure?.reason, "non_integer_seat");
});

test("cheat preset leaves hall unsorted", () => {
  const cheatSwaps = [
    [1, 2], [3, 4], [4, 5], [5, 6], [2, 3], [3, 4], [2, 3],
  ].map(([a, b]) => ({ type: "swap", a, b }));
  const res = runSeatSortActions(HALL, cheatSwaps);
  assert.equal(res.passed, false);
  assert.equal(res.failure?.reason, "unsorted_result");
  assert.equal(isSorted(res.finalSeats), false);
});
