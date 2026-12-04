export const dynamic = "force-dynamic"

import { FnPage } from "@/components/fn/ui"
import { TodoList } from "@/components/fn/TodoList"
import { db } from "@/lib/db"
import { requireMe } from "@/lib/fn/data"
import { FN_PATH } from "@/lib/fn/shared"

/** The managers' to do list for functions. */
export default async function TodosPage() {
  const me = await requireMe()
  if (!me.manager) {
    return (
      <FnPage title="To dos" back={FN_PATH} backLabel="Functions" narrow>
        <div className="fx-card">The to do list is for managers, supervisors and owners.</div>
      </FnPage>
    )
  }
  const rows = await db.fnTodo.findMany({ orderBy: { createdAt: "asc" } })
  const open = rows.filter((t) => !t.done).length
  return (
    <FnPage title="To dos" sub={`${open} open`} back={FN_PATH} backLabel="Functions" narrow>
      <TodoList todos={rows.map((t) => ({ id: t.id, text: t.text, done: t.done, doneBy: t.doneBy, doneAt: t.doneAt, createdBy: t.createdBy, createdAt: t.createdAt.toISOString() }))} />
    </FnPage>
  )
}
