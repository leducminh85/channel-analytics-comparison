import TopicTagManager from "@/components/TopicTagManager";

// Access is enforced by app/(app)/admin/layout.tsx (ADMIN only) and again in every action.
export default function AdminTagsPage() {
  return <TopicTagManager />;
}
