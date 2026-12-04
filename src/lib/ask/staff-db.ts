import { db } from "@/lib/db"
import type { AskKbData } from "@/lib/ask/kb"
import { loadStaffKb } from "@/lib/ask/staff"

/**
 * The staff page's loader, wired to the database. Only for the /kitchen/ask
 * page (a server component); never import this into a "use server" file.
 */
export function getStaffAskKb(): Promise<AskKbData | null> {
  return loadStaffKb({
    rows: () =>
      db.askAnswer.findMany({
        where: { staff: true, st: { not: "Needs owner check" }, open: "" },
        orderBy: [{ sort: "asc" }, { id: "asc" }],
      }),
    people: async () => {
      const cur = await db.askKb.findFirst({ orderBy: { createdAt: "desc" }, select: { data: true } })
      const people = (cur?.data as unknown as AskKbData | null)?.people
      return people && typeof people === "object" && !Array.isArray(people) ? people : {}
    },
  })
}
