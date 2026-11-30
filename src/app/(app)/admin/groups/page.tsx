import AdminGroupsBrowser from "@/components/AdminGroupsBrowser";
import type { AdminGroupSort } from "@/app/actions/adminGroupActions";

// Access is enforced by app/(app)/admin/layout.tsx (ADMIN only) and again in every action.
export default async function AdminGroupsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const pick = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const sort = pick("sort");
  return (
    <AdminGroupsBrowser
      initialOwnerId={pick("owner")}
      initialSearch={pick("q")}
      initialSort={(["newest", "oldest", "channels", "name"].includes(sort) ? sort : "newest") as AdminGroupSort}
    />
  );
}
