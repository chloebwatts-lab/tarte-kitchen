import { getPerson, isOwnerDevice } from "@/lib/person-session"
import { headers } from "next/headers"
import { idleMinutesFor } from "@/lib/person-auth"
import { StaffShellClient } from "@/components/kitchen/StaffShellClient"

/**
 * Wraps every staff page for a signed-in person: their name watermarked
 * across the screen, a view beacon, auto sign-out and a Sign out chip.
 * Office sessions (Chloe, the meeting deck) get none of it.
 */
export async function StaffShell() {
  const person = await getPerson()
  if (!person) return null
  // The owner's own phone never times out and has no Sign out chip.
  const stay = await isOwnerDevice()
  return <StaffShellClient name={person.name} idleMinutes={stay ? Infinity : idleMinutesFor((await headers()).get("user-agent"))} stay={stay} />
}
