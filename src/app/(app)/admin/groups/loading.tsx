import { Bone } from "@/components/Skeleton";
import { TableSkeleton } from "@/components/PageSkeletons";

export default function Loading() {
  return (
    <div className="mx-auto max-w-7xl space-y-5" aria-busy="true" aria-label="Đang tải">
      <div className="space-y-2"><Bone className="h-7 w-64" /><Bone className="h-4 w-48" /></div>
      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <TableSkeleton rows={8} />
        <TableSkeleton rows={8} title />
      </div>
    </div>
  );
}
