"use client";

import { useState, useTransition } from "react";
import { Plus, Loader2, X } from "lucide-react";
import { createGroup } from "@/app/actions/groupActions";
import { useRouter } from "next/navigation";

export default function CreateGroupModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    startTransition(async () => {
      try {
        const group = await createGroup(name.trim());
        setName("");
        onClose();
        router.push(`/group/${group.id}`);
        router.refresh();
      } catch (error) {
        console.error("Failed to create group:", error);
      }
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#20263A]/40 backdrop-blur-xs"
        onClick={onClose}
      />

      {/* Modal Card */}
      <div className="relative w-full max-w-md rounded-2xl border border-[#E5EAF4] bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-150">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-xl p-1.5 text-[#667085] transition-colors hover:bg-[#F1F4FF] hover:text-[#20263A]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5">
          <h2 className="text-lg font-bold text-[#20263A]">
            Tạo nhóm so sánh mới
          </h2>
          <p className="mt-1 text-xs text-[#667085]">
            Nhóm so sánh giúp bạn theo dõi và đối chiếu các kênh YouTube cùng lúc.
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <label
            htmlFor="group-name"
            className="mb-1.5 block text-xs font-semibold text-[#667085]"
          >
            Tên nhóm
          </label>
          <input
            id="group-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: Gaming Channels Vietnam"
            className="w-full rounded-xl border border-[#E5EAF4] bg-white px-3.5 py-2.5 text-xs text-[#20263A] placeholder:text-[#98A2B3] transition-colors focus:border-[#7357FF] focus:outline-none focus:ring-2 focus:ring-[#7357FF]/10"
            autoFocus
            disabled={isPending}
          />

          <div className="mt-5 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-[#667085] transition-colors hover:bg-[#F1F4FF] hover:text-[#20263A]"
              disabled={isPending}
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isPending || !name.trim()}
              className="flex items-center gap-1.5 rounded-xl bg-[#7357FF] px-4 py-2 text-xs font-semibold text-white shadow-xs shadow-[#7357FF]/20 transition-all hover:bg-[#6042EC] disabled:opacity-40"
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Tạo nhóm
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
