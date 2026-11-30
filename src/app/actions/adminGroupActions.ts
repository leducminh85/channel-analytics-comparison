"use server";

import type { Prisma } from "@prisma/client";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { isAdminSession } from "@/lib/groupAccess";

const GROUPS_PAGE_SIZE = 30;
const OWNERS_PAGE_SIZE = 40;

export type AdminGroupSort = "newest" | "oldest" | "channels" | "name";
const SORTS: Record<AdminGroupSort, Prisma.CompareGroupOrderByWithRelationInput[]> = {
  newest: [{ createdAt: "desc" }, { id: "asc" }],
  oldest: [{ createdAt: "asc" }, { id: "asc" }],
  channels: [{ channels: { _count: "desc" } }, { createdAt: "desc" }, { id: "asc" }],
  name: [{ name: "asc" }, { id: "asc" }],
};

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!isAdminSession(session)) throw new Error("Không có quyền");
}

const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });

/** People who own at least one group, most groups first, with optional name/email search. */
export async function getAdminGroupOwners(input: { search?: string; offset?: number } = {}) {
  await requireAdmin();
  const search = input.search?.trim() ?? "";
  const offset = Math.max(0, Math.floor(input.offset ?? 0));
  const where: Prisma.UserWhereInput = {
    compareGroups: { some: {} },
    ...(search ? { OR: [{ name: contains(search) }, { email: contains(search) }] } : {}),
  };
  const [owners, totalOwners, totalGroups] = await Promise.all([
    prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true, role: true, _count: { select: { compareGroups: true } } },
      orderBy: [{ compareGroups: { _count: "desc" } }, { name: "asc" }, { id: "asc" }],
      skip: offset,
      take: OWNERS_PAGE_SIZE + 1,
    }),
    prisma.user.count({ where }),
    prisma.compareGroup.count(),
  ]);
  return {
    owners: owners.slice(0, OWNERS_PAGE_SIZE).map(owner => ({
      id: owner.id,
      name: owner.name,
      email: owner.email,
      isAdmin: owner.role === "ADMIN",
      groupCount: owner._count.compareGroups,
    })),
    hasMore: owners.length > OWNERS_PAGE_SIZE,
    totalOwners,
    totalGroups,
  };
}

/** One page of every user's groups, filterable by owner and by group or owner name. */
export async function getAdminGroups(input: { search?: string; ownerId?: string; sort?: AdminGroupSort; offset?: number } = {}) {
  await requireAdmin();
  const search = input.search?.trim() ?? "";
  const offset = Math.max(0, Math.floor(input.offset ?? 0));
  const sort: AdminGroupSort = input.sort && input.sort in SORTS ? input.sort : "newest";
  const where: Prisma.CompareGroupWhereInput = {
    ...(input.ownerId ? { userId: input.ownerId } : {}),
    ...(search ? {
      OR: [
        { name: contains(search) },
        ...(input.ownerId ? [] : [{ user: { name: contains(search) } }, { user: { email: contains(search) } }]),
      ],
    } : {}),
  };
  const [groups, total, owner] = await Promise.all([
    prisma.compareGroup.findMany({
      where,
      select: {
        id: true,
        name: true,
        icon: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true } },
        _count: { select: { channels: true, shares: true } },
        channels: { take: 4, orderBy: { assignedAt: "asc" }, select: { channel: { select: { id: true, logo_url: true, title: true } } } },
      },
      orderBy: SORTS[sort],
      skip: offset,
      take: GROUPS_PAGE_SIZE + 1,
    }),
    prisma.compareGroup.count({ where }),
    input.ownerId
      ? prisma.user.findUnique({ where: { id: input.ownerId }, select: { id: true, name: true, email: true } })
      : Promise.resolve(null),
  ]);
  return {
    groups: groups.slice(0, GROUPS_PAGE_SIZE).map(group => ({
      id: group.id,
      name: group.name,
      icon: group.icon,
      createdAt: group.createdAt.toISOString(),
      owner: group.user,
      channelCount: group._count.channels,
      shareCount: group._count.shares,
      channels: group.channels.map(link => link.channel),
    })),
    hasMore: groups.length > GROUPS_PAGE_SIZE,
    total,
    owner,
  };
}
