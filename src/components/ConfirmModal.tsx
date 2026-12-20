"use client";

import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
  isLoading?: boolean;
}

export default function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmText = "Xác nhận",
  cancelText = "Hủy",
  isDestructive = true,
  isLoading = false,
}: ConfirmModalProps) {
  const titleId = useId();
  useEffect(() => {
    if (!isOpen || isLoading) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  // In <body>: a scrolling or container-query parent would otherwise trap the fixed overlay inside itself.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Overlay */}
      <div 
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm transition-opacity" 
        onClick={isLoading ? undefined : onClose}
      />
      
      {/* Modal Content */}
      <div className="relative w-full max-w-md scale-100 transform overflow-hidden rounded-2xl bg-white p-6 shadow-2xl transition-all">
        <button
          type="button"
          aria-label="Đóng"
          onClick={onClose}
          disabled={isLoading}
          className="absolute right-4 top-4 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className={`mb-4 flex h-12 w-12 items-center justify-center rounded-full ${isDestructive ? 'bg-red-50 text-red-600' : 'bg-[#EEE9FF] text-[#7357FF]'}`}>
            <AlertTriangle className="h-6 w-6" />
          </div>
          
          <h3 id={titleId} className="mb-2 text-lg font-bold text-[#20263A]">{title}</h3>
          <p className="mb-8 max-w-full break-words text-sm text-[#667085]">{description}</p>
          
          <div className="flex w-full flex-col gap-3 sm:flex-row">
            <button
              type="button"
              autoFocus
              onClick={onClose}
              disabled={isLoading}
              className="flex-1 rounded-xl border border-[#E5EAF4] bg-white px-4 py-2.5 text-sm font-semibold text-[#20263A] hover:bg-slate-50 transition-colors disabled:opacity-50"
            >
              {cancelText}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={isLoading}
              className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all disabled:opacity-50 ${
                isDestructive 
                  ? 'bg-red-600 hover:bg-red-700 shadow-red-200' 
                  : 'bg-[#7357FF] hover:bg-[#6344EE] shadow-purple-200'
              }`}
            >
              {isLoading ? (
                <div className="flex items-center justify-center gap-2">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Đang xử lý...
                </div>
              ) : confirmText}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
