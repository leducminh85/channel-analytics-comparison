"use server";

import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";

async function checkAdmin() {
  const session = await getServerSession(authOptions);
  console.log("Admin Check Session:", JSON.stringify(session, null, 2));
  if (!session || (session.user as any).role !== "ADMIN") {
    throw new Error("Không có quyền truy cập");
  }
}

const USER_PAGE = 30;

/** Users one page at a time, newest first, optionally filtered by name or email. */
export async function getUsers(input: { search?: string; offset?: number } = {}) {
  await checkAdmin();
  const search = String(input.search ?? "").trim().slice(0, 100);
  const offset = Math.max(0, Math.floor(Number(input.offset) || 0));
  const where = search ? { OR: [{ name: { contains: search, mode: "insensitive" as const } }, { email: { contains: search, mode: "insensitive" as const } }] } : {};
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true, role: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: offset,
      take: USER_PAGE + 1,
    }),
    prisma.user.count({ where }),
  ]);
  return { users: users.slice(0, USER_PAGE), total, hasMore: users.length > USER_PAGE };
}

export async function createUser(data: any) {
  await checkAdmin();
  const { name, email, password, role } = data;

  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    throw new Error("Email đã tồn tại");
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await prisma.user.create({
    data: {
      name,
      email,
      password: hashedPassword,
      role: role || "USER",
    },
  });

  revalidatePath("/admin");
  return user;
}

export async function deleteUser(id: string) {
  await checkAdmin();
  
  const session = await getServerSession(authOptions);
  if ((session?.user as any).id === id) {
    throw new Error("Không thể tự xoá chính mình");
  }

  await prisma.user.delete({
    where: { id },
  });

  revalidatePath("/admin");
  return { success: true };
}

export async function resetPassword(id: string, newPassword: string) {
  await checkAdmin();

  const hashedPassword = await bcrypt.hash(newPassword, 10);

  await prisma.user.update({
    where: { id },
    data: {
      password: hashedPassword,
    },
  });

  return { success: true };
}
