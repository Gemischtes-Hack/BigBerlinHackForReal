import { FIELDS, serializeCommand, type Command } from "../src/schema.ts";
import type { Example } from "../src/data.ts";

export type Prediction = { example: Example; pred: Command | null; ms: number };

const field = (c: Command, f: string) => (c as Record<string, unknown>)[f];

/**
 * exact: whole command equal. command: right command name. fields: every field of the
 * gold command counts, a wrong command loses all of them. Emergencies missed and false
 * alarms are kept apart because they weigh differently.
 */
export function score(rows: Prediction[]) {
  const n = rows.length;
  const exact = rows.filter((r) => r.pred && serializeCommand(r.pred) === serializeCommand(r.example.gold)).length;
  const command = rows.filter((r) => r.pred?.befehl === r.example.gold.befehl).length;
  let fields = 0;
  let fieldsRight = 0;
  for (const { example, pred } of rows)
    for (const f of FIELDS[example.gold.befehl]) {
      fields++;
      if (pred?.befehl === example.gold.befehl && field(pred, f) === field(example.gold, f)) fieldsRight++;
    }
  const real = rows.filter((r) => r.example.gold.befehl === "notfall");
  const other = rows.filter((r) => r.example.gold.befehl !== "notfall");
  const ms = rows.map((r) => r.ms).sort((x, y) => x - y);
  const byTag: Record<string, string> = {};
  for (const t of [...new Set(rows.flatMap((r) => r.example.tags))].sort()) {
    const sub = rows.filter((r) => r.example.tags.includes(t));
    byTag[t] = `${sub.filter((r) => r.pred && serializeCommand(r.pred) === serializeCommand(r.example.gold)).length}/${sub.length}`;
  }
  return {
    n,
    exact: exact / n,
    command: command / n,
    fields: fields ? fieldsRight / fields : 1,
    invalid: rows.filter((r) => !r.pred).length,
    emergencyMissed: real.filter((r) => r.pred?.befehl !== "notfall").length,
    emergencies: real.length,
    emergencyFalse: other.filter((r) => r.pred?.befehl === "notfall").length,
    nonEmergencies: other.length,
    medianMs: n ? Math.round(n % 2 ? ms[(n - 1) / 2] : (ms[n / 2 - 1] + ms[n / 2]) / 2) : 0,
    byTag,
  };
}

export type Summary = ReturnType<typeof score> & { name: string; set: string; grammar: string; date: string };
