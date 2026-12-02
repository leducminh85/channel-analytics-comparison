import prisma from "../prisma";
import { setDisabledTopicTags, topicTagLabel } from "./taxonomy";

const REFRESH_MS = 60000;
let loadedAt = 0;

/** Loads the tags an admin deleted so the AI stops offering them (at most once a minute). */
export async function refreshTagOverrides(force = false) {
  if (!force && Date.now() - loadedAt < REFRESH_MS) return;
  const rows = await prisma.topicTagOverride.findMany({ where: { deleted: true }, select: { tag: true } });
  setDisabledTopicTags(rows.map(row => row.tag));
  loadedAt = Date.now();
}

/** Display labels with the admin's renames applied. */
export async function topicTagLabeler() {
  const renamed = await prisma.topicTagOverride.findMany({ where: { label: { not: null } }, select: { tag: true, label: true } });
  const labels = new Map(renamed.map(row => [row.tag, row.label!]));
  return (tag: string) => labels.get(tag) ?? topicTagLabel(tag);
}
