// #234: independent examples. Each starts at the accepted quote A for two chairs.
const x = "review submit";
const unknown = x + " timeout lookup";
const retry = x + " X:no agree review submit";
export const cases = [
  ["change B A:ok review submit", "ready", 0],
  ["change B A:no agree review submit", "ordering", 1],
  ["change A:ok B agree review submit", "ordering", 1],
  ["change A:no B agree review submit", "ordering", 1],
  ["review back", "ready", 0],
  ["review back review submit", "ordering", 1],
  ["review back change B direct submit", "ready", 0],
  [x + " submit back reload direct submit", "checking", 1],
  [x + " reload direct submit lookup Q1:ok", "completed", 1],
  [x + " lost submit", "blocked", 1],
  [unknown + " Q1:absent lookup Q2:error wait submit", "checking", 1],
  [unknown + " Q1:pending lookup Q2:ok Q1:absent", "completed", 1],
  [unknown + " Q1:error lookup Q2:no agree review submit", "ordering", 2],
  [unknown + " X:ok Q1:ok X:ok", "completed", 1],
  [unknown + " Q1:ok X:ok Q1:ok", "completed", 1],
  [unknown + " lookup Q2:ok Q1:pending", "completed", 1],
  [unknown + " lookup Q1:pending Q2:ok", "completed", 1],
  [x + " X:no review submit", "ready", 1],
  [retry + " X:no", "ordering", 2],
  [retry + " X:ok Y:ok", "completed", 2],
  [retry + " Y:ok X:ok", "completed", 2],
  [unknown + " Q1:no agree review submit Q1:no", "ordering", 2],
  [x + " X:ok X:no", "completed", 1],
  [x + " X:no X:ok agree review submit", "blocked", 1],
].map(([steps, screen, count]) => ({ steps: steps.split(" "), screen, count }));
export const roots = {
  cancel: ["review back", "review submit"],
  price: ["change", "B agree review submit"],
  failed: [x + " X:no", "agree review submit"],
  found: [unknown, "Q1:ok"],
  declined: [unknown, "Q1:no agree review submit"],
};
