/**
 * Where the owner's Item names merges live: AppSetting `pastryItemNames`
 * (JSON { merges: [...] }), never this repo. Rules: ./item-names.ts.
 */

import { db } from "@/lib/db"
import { ITEM_NAMES_SETTING, parseMerges, type ItemMerge } from "./item-names"

/** The merges, or none when the setting is missing or cannot be read. Totals never fail on it. */
export async function loadItemMerges(): Promise<ItemMerge[]> {
  try {
    const row = await db.appSetting.findUnique({ where: { key: ITEM_NAMES_SETTING } })
    return parseMerges(row?.value)
  } catch {
    return []
  }
}

export async function saveItemMerges(merges: ItemMerge[]): Promise<void> {
  const value = JSON.stringify({ merges })
  await db.appSetting.upsert({ where: { key: ITEM_NAMES_SETTING }, create: { key: ITEM_NAMES_SETTING, value }, update: { value } })
}
