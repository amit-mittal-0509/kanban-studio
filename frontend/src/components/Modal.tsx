import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";

type Props = { title: string; onClose: () => void; children: ReactNode; wide?: boolean };

// An accessible dialog: Escape and the backdrop close it, focus moves into it when it opens and
// returns to the opener when it closes, and Tab stays inside it.
export const Modal = ({ title, onClose, children, wide }: Props) => {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const target = panel.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panel.current?.querySelector<HTMLElement>("input, textarea, select, button");
    target?.focus();
    return () => opener?.focus();
  }, []);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
    if (event.key !== "Tab" || !panel.current) return;
    const focusable = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])")];
    const [first, last] = [focusable[0], focusable[focusable.length - 1]];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[var(--navy-dark)]/40 p-4 backdrop-blur-sm sm:p-10" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        className={`w-full ${wide ? "max-w-4xl" : "max-w-lg"} rounded-3xl border border-[var(--stroke)] bg-white p-6 shadow-2xl sm:p-8`}
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <h2 id={titleId} className="font-display text-xl font-semibold text-[var(--navy-dark)]">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full border border-[var(--stroke)] px-3 py-1 text-sm text-[var(--gray-text)] hover:text-[var(--navy-dark)]">Close</button>
        </div>
        {children}
      </div>
    </div>
  );
};
