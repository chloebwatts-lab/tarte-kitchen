/**
 * One-off: bring Georgia Rodney's functions app data into Staff tools
 * (Shawna, 2 Dec 2026). Run ON THE SERVER only, never on a laptop: the export
 * holds customer names, emails and allergies and never enters this repo.
 *
 *   docker compose run --rm -v /root/private/functions-export-20261204:/import:ro \
 *     migrate npx tsx scripts/functions-import.ts /import/supabase-export.json [--apply]
 *
 * Without --apply it only prints counts and flags. With --apply it adds every
 * row whose id is not there yet (ids unchanged) and never changes or deletes a
 * row that exists, so running it twice is harmless. The hourly scan then
 * links the inbox's invoices and raises the rest of the flags.
 */

import { readFileSync } from "node:fs"
import { Pool } from "pg"
import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "../src/generated/prisma/client"
import { planImport, type ExportFile } from "../src/lib/fn/georgia"
import { brisbaneDay, brisbaneIso, newId } from "../src/lib/fn/shared"

async function main() {
  const [path, ...rest] = process.argv.slice(2)
  const apply = rest.includes("--apply")
  if (!path) throw new Error("usage: functions-import.ts <export.json> [--apply]")
  const file = JSON.parse(readFileSync(path, "utf8")) as ExportFile
  const today = brisbaneDay()
  const plan = planImport(file, today)
  console.log(`Export from ${file.source ?? "?"} at ${file.exported_at ?? "?"}`)
  console.log("Tables:", plan.counts)
  console.log(`To import: ${plan.functions.length} functions, ${plan.invoices.length} invoices, ${plan.orderItems.length} order lines, ${plan.ratios.length} ratios, ${plan.packages.length} packages, ${plan.allergens.length} allergen rows, ${plan.dietary.length} dietaries, ${plan.guide.length} guide entries, ${plan.runItems.length} run sheet steps, ${plan.roles.length} staff roles, ${plan.enquiries.length} enquiries, ${plan.todos.length} to dos, ${plan.setups.length} setup photos`)
  console.log(`Flags: ${plan.flags.length}`)
  for (const f of plan.flags) console.log(`  - [${f.kind}] ${f.reason}`)
  console.log("Left behind:")
  for (const l of plan.leftBehind) console.log(`  - ${l}`)
  if (!apply) {
    console.log("\nDry run. Add --apply to write.")
    return
  }

  const db = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: process.env.DATABASE_URL })) })
  const at = brisbaneIso()
  const by = "Import from Georgia's app"
  const r = {
    functions: (await db.fnFunction.createMany({ data: plan.functions.map((f) => ({ ...f, updatedAt: at })), skipDuplicates: true })).count,
    invoices: (await db.fnInvoice.createMany({ data: plan.invoices.map((i) => ({ ...i, updatedAt: at })), skipDuplicates: true })).count,
    orderItems: (await db.fnOrderItem.createMany({ data: plan.orderItems, skipDuplicates: true })).count,
    ratios: (await db.fnRatio.createMany({ data: plan.ratios, skipDuplicates: true })).count,
    packages: (await db.fnPackage.createMany({ data: plan.packages, skipDuplicates: true })).count,
    allergens: (await db.fnAllergen.createMany({ data: plan.allergens, skipDuplicates: true })).count,
    dietary: (await db.fnDietary.createMany({ data: plan.dietary, skipDuplicates: true })).count,
    guide: (await db.fnGuide.createMany({ data: plan.guide, skipDuplicates: true })).count,
    runItems: (await db.fnRunItem.createMany({ data: plan.runItems, skipDuplicates: true })).count,
    roles: (await db.fnRole.createMany({ data: plan.roles, skipDuplicates: true })).count,
    enquiries: (await db.fnEnquiry.createMany({ data: plan.enquiries.map((e) => ({ ...e, updatedAt: at })), skipDuplicates: true })).count,
    todos: (await db.fnTodo.createMany({ data: plan.todos, skipDuplicates: true })).count,
    setups: (await db.fnSetup.createMany({ data: plan.setups, skipDuplicates: true })).count,
  }
  const haveKeys = new Set((await db.fnFlag.findMany({ select: { key: true } })).map((f) => f.key))
  let flags = 0
  for (const f of plan.flags) {
    if (haveKeys.has(f.key)) continue
    await db.fnFlag.create({ data: { id: newId("flag"), key: f.key, functionId: f.functionId, kind: f.kind, reason: f.reason, detail: f.detail ?? "", fixes: (f.fixes ?? []) as object[], source: "import" } })
    flags++
  }
  if (r.functions) await db.fnLog.createMany({ data: plan.functions.map((f) => ({ functionId: f.id, at, action: "Imported", detail: "Brought across from Georgia's functions app, id unchanged.", by, source: "import" })) })
  console.log("\nWritten (new rows only):", { ...r, flags })
  await db.$disconnect()
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
