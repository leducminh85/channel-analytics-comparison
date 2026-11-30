import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getGroupDetails } from "@/app/actions/groupActions";
import {
  getMonthlyComparisonSettings,
  type MonthlyComparisonSettings,
} from "@/app/actions/monthlyComparisonSettingsActions";
import GroupDetailClient from "@/components/GroupDetailClient";

type DailyStat = {
  date_str: string;
  views: number;
  views_change: number;
  subscribers: number;
  subscribers_change: number;
};

type MonthlyStat = {
  month: string;
  views_gained: number;
};

type Channel = {
  id: string;
  channel_id: string;
  channel_url: string;
  title: string;
  logo_url: string | null;
  subscriberCount: number;
  videoCount: number;
  viewCount: number;
  uploadFrequency: string | null;
  views30Days: number;
  dailyStats: DailyStat[];
  monthlyStats: MonthlyStat[];
};

type CompareGroupDetails = {
  id?: string;
  name: string;
  icon: string | null;
  accessRole: "OWNER" | "EDITOR" | "VIEWER";
  canEdit: boolean;
  canManageShares: boolean;
  canDelete: boolean;
  viewingAsAdmin?: boolean;
  owner?: { id: string; name: string | null; email: string | null };
  channels?: Array<{
    channel: Channel;
  }>;
};

export default async function GroupDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  const { id } = await params;

  let group: CompareGroupDetails;
  let monthlyComparisonSettings: MonthlyComparisonSettings;
  try {
    const result = await Promise.all([
      getGroupDetails(id),
      getMonthlyComparisonSettings(),
    ]);

    group = result[0] as CompareGroupDetails;
    monthlyComparisonSettings = result[1];
  } catch (error) {
    console.error("Error fetching group details:", error);
    redirect("/dashboard");
  }

  if (!group) {
    redirect("/dashboard");
  }

  const channels: Channel[] = (group.channels || []).map((gc) => ({
    ...gc.channel,
    dailyStats: gc.channel.dailyStats || [],
    monthlyStats: gc.channel.monthlyStats || [],
  }));

  return (
    <GroupDetailClient
      group={{
        id,
        name: group.name,
        icon: group.icon,
        canEdit: group.canEdit,
        canManageShares: group.canManageShares,
        canDelete: group.canDelete,
        viewingAsAdmin: Boolean(group.viewingAsAdmin),
        owner: group.owner ?? null,
      }}
      channels={channels}
      monthlyComparisonSettings={monthlyComparisonSettings}
    />
  );
}
