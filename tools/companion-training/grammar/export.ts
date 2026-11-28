// Writes command.gbnf and command.schema.json next to this file.
//   npm --prefix tools/companion-training run grammar --
import { writeFileSync } from "node:fs";
import path from "node:path";
import { commandGrammar, commandJsonSchema } from "../src/schema.ts";

const dir = import.meta.dirname;
writeFileSync(path.join(dir, "command.gbnf"), commandGrammar());
writeFileSync(path.join(dir, "command.schema.json"), JSON.stringify(commandJsonSchema(), null, 2) + "\n");
console.log("command.gbnf, command.schema.json");
