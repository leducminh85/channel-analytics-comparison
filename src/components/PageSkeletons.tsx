import { Bone } from "@/components/Skeleton";

// Route-level loading skeletons (used by loading.tsx): the page's outline while its data streams in.

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Đang tải">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2"><Bone className="h-7 w-64" /><Bone className="h-4 w-80" /></div>
        <Bone className="h-10 w-36 rounded-xl" />
      </div>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        {[0, 1, 2].map(card => (
          <div key={card} className="flex items-center gap-3.5 rounded-2xl border border-[#E5EAF4] bg-white p-4">
            <Bone className="h-11 w-11 rounded-xl" />
            <div className="space-y-2"><Bone className="h-5 w-12" /><Bone className="h-3 w-24" /></div>
          </div>
        ))}
      </div>
      <Bone className="h-4 w-32" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, card) => (
          <div key={card} className="space-y-4 rounded-2xl border border-[#E5EAF4] bg-white p-5">
            <div className="flex items-center gap-3"><Bone className="h-10 w-10 rounded-xl" /><Bone className="h-4 w-40" /></div>
            <div className="flex -space-x-2">{[0, 1, 2, 3].map(logo => <Bone key={logo} className="h-8 w-8 rounded-full border-2 border-white" />)}</div>
            <Bone className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function GroupSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Đang tải">
      <div className="space-y-3">
        <Bone className="h-3 w-24" />
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5"><Bone className="h-11 w-11 rounded-xl" /><Bone className="h-7 w-56" /></div>
          <div className="flex gap-2.5"><Bone className="h-9 w-28 rounded-xl" /><Bone className="h-9 w-9 rounded-xl" /></div>
        </div>
      </div>
      <div className="flex gap-2 border-b border-[#E5EAF4] pb-3">{[0, 1, 2, 3, 4].map(tab => <Bone key={tab} className="h-5 w-24" />)}</div>
      <div className="rounded-2xl border border-[#E5EAF4] bg-white p-5"><Bone className="h-72 w-full rounded-xl" /></div>
      <TableSkeleton rows={6} />
    </div>
  );
}

export function TableSkeleton({ rows = 8, title = false }: { rows?: number; title?: boolean }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-[#E5EAF4] bg-white" aria-hidden="true">
      {title && <div className="flex items-center justify-between border-b border-[#E5EAF4] px-4 py-4"><Bone className="h-5 w-48" /><Bone className="h-9 w-72 rounded-xl" /></div>}
      <div className="divide-y divide-[#F0F2F7]">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="flex items-center gap-4 px-4 py-3.5">
            <Bone className="h-9 w-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5"><Bone className={`h-3.5 ${["w-1/3", "w-1/4", "w-2/5"][row % 3]}`} /><Bone className="h-3 w-1/5" /></div>
            <Bone className="h-3.5 w-16" /><Bone className="hidden h-3.5 w-16 sm:block" /><Bone className="h-8 w-20 rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Đang tải">
      <div className="space-y-2"><Bone className="h-7 w-56" /><Bone className="h-4 w-72" /></div>
      <TableSkeleton rows={6} title />
      <TableSkeleton rows={4} title />
    </div>
  );
}
