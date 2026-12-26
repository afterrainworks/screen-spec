import { readFileSync } from "node:fs";
import { generatePureModule, type PureTarget } from "@screen-spec/core";
import { compileSource } from "./compile.js";

export function runPure([source, ...args]: string[]): number {
  function usage() {
    console.error("Invalid pure arguments. See screen-spec --help");
    return 2;
  }
  if (!source?.endsWith(".screen") || source.startsWith("-")) return usage();
  let target: PureTarget | undefined, check: string | undefined, contracts: string | undefined;
  while (args.length) {
    const flag = args.shift();
    if (flag === "--rules" && !target) {
      target = { rules: true };
      continue;
    }
    const value = args.shift();
    if (!value || value.startsWith("-")) return usage();
    if (flag === "--array" && !target) target = { array: value };
    else if (flag === "--check" && !check) check = value;
    else if (flag === "--contracts" && !contracts) contracts = value;
    else return usage();
  }
  if (!target) return usage();
  const ir = compileSource(source, contracts ? ["--contracts", contracts] : []);
  if (typeof ir === "number") return ir;
  try {
    const ts = generatePureModule(JSON.parse(ir), target);
    if (!check) process.stdout.write(ts);
    else if (readFileSync(check, "utf8") !== ts) throw new Error("Outdated generated module: " + check);
    return 0;
  } catch (error) {
    console.error(source + ": " + String(error));
    return 1;
  }
}
