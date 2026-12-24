export type ExportLanguage = "cpp" | "javascript" | "python";

export interface SeatSortExportConfig {
  loopVar?: string;
  swapOnGreater?: boolean;
}

export function exportSeatSortCode(
  lang: ExportLanguage,
  config: SeatSortExportConfig = {}
): string {
  const i = config.loopVar ?? "i";
  const swapOnGreater = config.swapOnGreater ?? true;
  const cmp = swapOnGreater ? ">" : "<";

  if (lang === "cpp") {
    return [
      "#include <vector>",
      "",
      "void sort_seats(std::vector<int>& seat) {",
      "  int n = static_cast<int>(seat.size());",
      "  for (int pass = 0; pass < n; ++pass) {",
      `    for (int ${i} = 0; ${i} + 1 < n; ++${i}) {`,
      `      if (seat[${i}] ${cmp} seat[${i} + 1]) {`,
      `        std::swap(seat[${i}], seat[${i} + 1]);`,
      "      }",
      "    }",
      "  }",
      "}",
    ].join("\n");
  }

  if (lang === "python") {
    return [
      "def sort_seats(seat: list[int]) -> None:",
      "    n = len(seat)",
      "    for _ in range(n):",
      `        for ${i} in range(n - 1):`,
      `            if seat[${i}] ${cmp} seat[${i} + 1]:`,
      `                seat[${i}], seat[${i} + 1] = seat[${i} + 1], seat[${i}]`,
    ].join("\n");
  }

  return [
    "function sortSeats(seat) {",
    "  const n = seat.length;",
    "  for (let pass = 0; pass < n; pass++) {",
    `    for (let ${i} = 0; ${i} + 1 < n; ${i}++) {`,
    `      if (seat[${i}] ${cmp} seat[${i} + 1]) {`,
    `        [seat[${i}], seat[${i} + 1]] = [seat[${i} + 1], seat[${i}]];`,
    "      }",
    "    }",
    "  }",
    "}",
  ].join("\n");
}
