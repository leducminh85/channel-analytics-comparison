import { Bone } from "@/components/Skeleton";
import { TableSkeleton } from "@/components/PageSkeletons";

export default function Loading() {
  return (
    <div className="mx-auto max-w-7xl space-y-5" aria-busy="true" aria-label="Đang tải">
      <Bone className="h-7 w-56" />
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
        <Bone className="h-5 w-40" />
        <div className="grid grid-cols-3 gap-3">{[0, 1, 2].map(card => <Bone key={card} className="h-16 rounded-xl" />)}</div>
        <Bone className="h-2 w-full rounded-full" />
      </div>
      <Bone className="h-10 w-56 rounded-xl" />
      <TableSkeleton rows={8} />
    </div>
  );
}
