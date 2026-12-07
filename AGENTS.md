<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# A requested change goes live, without asking
When Chloe asks for a fix or a change, the job is finished only when it is live on `main`. Do not ask whether to deploy, whether to merge, or whether to open a pull request, and do not stop on a feature branch and report "ready to merge". Make the change, run the gate below, merge to `main`, push, and then report what shipped. Only stop to ask when the change itself is ambiguous or destructive (a migration that drops data, a change to money or wages logic you could not test), never for permission to ship.

# Before pushing to main
Pushing to `main` deploys to production. Before any push, run the `test-guard` subagent (`.claude/agents/test-guard.md`) and only push on a GO verdict. The git pre-push hook and the GitHub Actions `test` job both run `npm run check` (typecheck + all `src/**/*.test.ts` + `scripts/test-units.ts`) and block the push/deploy if it fails.

# Facts every session must hold (check before you write to Chloe)
Read this before quoting a source of truth, a person or a report. Add a line here, in the same commit, whenever Chloe corrects something a later session would get wrong.

- Louise no longer does payroll or weekly reports (left payroll 10 Nov 2026; Chloe confirmed 15 Nov 2026). Never tell Chloe to check a number against "Louise's report". Actual weekly wages are the Xero pay runs: the Thursday venue cards and the Friday digest (`src/lib/labour/payweek-figures.ts`). Older code and comments that name Louise describe history, not who to ask.
- "Left to spend" on Live spend and Wages + COGS is what is spare AFTER the usual orders for today to Tuesday (`usualStillToCome`), not the total room to order. Never tell Chloe or a chef "$X left to order" from it: the total room is `leftBeforeStillToCome` (Chloe, 15 Nov 2026).
- Live wages and COGS (`/kitchen/managers/numbers`, in the Managers area) are for Chloe, Shawna and Oliver Warren only (15 Nov 2026; Oliver added 23 Nov 2026, "really only Shawna, Oliver and I"; `src/lib/numbers-access.ts`). Do not surface those figures on any other staff page. One exception, Chloe 18 Nov 2026: Oliver's GM desk (`/kitchen/gm/live`, behind the GM gate) shows the live wage % and COGS % for Burleigh and Currumbin, percent only, read from the same engines via `src/lib/gm/live-simple.ts`. Keep it simple and percent only; no dollars there.
- Department ordering (`/kitchen/order/*`, 4 Dec 2026, built so the Currumbin head chef sees his costs before an order goes): managers on the order pages see "Left this week" for their venue, from Live spend's `leftToSpend` minus whatever an order comes to over the usual delivery it stands in for; ordering under the usual never adds room (`src/lib/ordering/budget.ts`). Supplier dollars and percentages only, never sales dollars, wages or staff names. That is the one other place a live COGS figure shows outside the Managers area. The order sheet emails a supplier only when its channel is EMAIL with `Supplier.orderEmail` set, never `Supplier.email` (that is where invoices come from). From 4 Dec 2026 approving a section emails each email supplier its own order automatically (Bidfood once at 3:30pm for its 4pm cut-off), `src/lib/ordering/dispatch.ts`, but only while the owner switch in admin Ordering Departments is ON (AppSetting `supplierOrderSending`); it ships OFF and only Chloe says when it goes on. Only lines a person approved after it went on are ever sent. Everyone else the chef places himself and taps Placed. Claude never places or sends a supplier order. Test on prod with `/kitchen/order/sheet?dry=1` and `/api/cron/supplier-orders?preview=1` (write and send nothing).
- Ask Claude + changes (`/kitchen/managers/improve`, 3 Dec 2026) is for Chloe and Shawna only, on their own sign in (`src/lib/kitchen-requests.ts` mayUseImprove). The question box is read only and never shows profit, the P&L, margins or anything personal to Chloe. Change requests are built by the scheduled task `tarte-kitchen-improve-requests` on Chloe's Mac; only Chloe says yes or no to a held one, and Claude can never approve or decline.
- Summer plan (7 Dec 2026, Jose and Vini's Christmas to mid January numbers): one page and one Staff tools tile per venue, `/kitchen/summer/burleigh` and `/kitchen/summer/currumbin` (`/kitchen/summer` only forwards). The figures live only in AppSetting `summerPlan` (JSON, `src/lib/summer/plan.ts`), never in this repo, which is public. Burleigh's page opens for whoever may open Burleigh sales; Currumbin's for Jose; owners see both. Chloe: keep these pages big and simple, no explanations (no award rates, no part-day holiday detail). Staff numbers on them must sit inside the department wage band, built from the roster in Shifts, never from last year's headcount alone. Currumbin's section is quantities only, never sales dollars. It is a one-off planning sheet, not a forecast engine: the roster in Shifts stays the forecast for wages.
- The sales forecast on Wages + COGS for the days still to come is the roster's own, day by day, from the Tarte Shifts labour feed (`dayForecasts`, 6 Dec 2026; `src/lib/labour/live.ts`, `forecastFrom`). The roster in Shifts is where a forecast is typed; Kitchen's own four-week weekday median is only the fallback when the feed sends none. Do not build a second forecast in Kitchen.

# How Chloe wants replies (Chloe, 19 Oct 2026)
Chloe runs Tarte and reads replies on her phone between other things.

- Lead with the answer in one or two lines. Then at most three short bullets. Stop.
- Insight over detail: say what it means and what she should do, not how you found it.
- Do not list what you checked, the files you read, or options you rejected.
- No em dashes, no AI tells. Plain Australian English.
- If she wants more she will ask. Offer depth in one line at most, never pre-emptively write it.
- She gives permission readily: when something needs her to connect, approve or re-authorise, say exactly what to click in one line and move on with everything else.
