import type { ComponentChildren, JSX } from "preact";
import { useLayoutEffect } from "preact/hooks";
import "./Overlay.css";

interface OverlayProps {
  onClose: () => void;
  children: ComponentChildren;
  onBackgroundClick?: (e: JSX.TargetedMouseEvent<HTMLDivElement>) => void;
  verticalPosition?: "middle" | "bottom";
  className?: string;
  showCloseButton?: boolean;
}

export function Overlay({
  onClose,
  children,
  onBackgroundClick,
  verticalPosition = "middle",
  className = "",
  showCloseButton = true,
}: OverlayProps) {
  useLayoutEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  const handleBackgroundClick = (e: JSX.TargetedMouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && onBackgroundClick) {
      onBackgroundClick(e);
    } else if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const verticalPositionClass =
    verticalPosition === "bottom" ? "overlay-content-bottom" : "";

  return (
    <div className="overlay" onClick={handleBackgroundClick}>
      <div className={`overlay-content ${verticalPositionClass} ${className}`}>
        {showCloseButton && (
          <button className="overlay-close-button" onClick={onClose}>
            ✕
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
