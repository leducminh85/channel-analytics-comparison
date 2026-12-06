/** Grey placeholder block shown while content loads (loading skeletons everywhere in the app). */
export function Bone({ className = "" }: { className?: string }) {
  return <span className={`block animate-pulse rounded-md bg-[#EEF1F7] ${className}`} aria-hidden="true" />;
}

/** Placeholder rows for a list or table body. */
export function SkeletonRows({ rows = 6, avatar = false, className = "px-4 py-3" }: { rows?: number; avatar?: boolean; className?: string }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className={`flex items-center gap-3 ${className}`} aria-hidden="true">
          {avatar && <Bone className="h-8 w-8 shrink-0 rounded-full" />}
          <div className="min-w-0 flex-1 space-y-1.5">
            <Bone className={`h-3.5 ${["w-2/3", "w-1/2", "w-3/5"][row % 3]}`} />
            <Bone className="h-3 w-1/3" />
          </div>
          <Bone className="h-3.5 w-12 shrink-0" />
        </div>
      ))}
    </>
  );
}
