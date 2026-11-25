import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Download, FileDown, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';

export type ExportFormat = 'xlsx' | 'csv' | 'pdf';

export interface ExportDropdownProps {
  onExport: (format: ExportFormat) => Promise<void> | void;
  label?: string;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  align?: 'left' | 'right';
  className?: string;
  formats?: ExportFormat[];
  variant?: 'default' | 'navy' | 'outline-navy';
}

type MenuPlacement = 'top' | 'bottom';

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  placement: MenuPlacement;
}

const FORMAT_ORDER: ExportFormat[] = ['xlsx', 'csv', 'pdf'];

const FORMAT_CONFIG: Record<
  ExportFormat,
  { label: string; ext: string; icon: React.ReactNode; tone: string }
> = {
  xlsx: {
    label: 'Excel Workbook',
    ext: '.xlsx',
    icon: <FileSpreadsheet size={17} strokeWidth={2} aria-hidden="true" />,
    tone: 'xlsx',
  },
  csv: {
    label: 'CSV Spreadsheet',
    ext: '.csv',
    icon: <FileText size={17} strokeWidth={2} aria-hidden="true" />,
    tone: 'csv',
  },
  pdf: {
    label: 'PDF Document',
    ext: '.pdf',
    icon: <FileDown size={17} strokeWidth={2} aria-hidden="true" />,
    tone: 'pdf',
  },
};

/** Desktop menu width. It is reduced automatically on narrow viewports. */
const MENU_WIDTH = 272;
const VIEWPORT_MARGIN = 8;
const TRIGGER_GAP = 6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Find the next tabbable element after the trigger, skipping the portalled menu. */
function focusNextFromTrigger(trigger: HTMLButtonElement, backwards: boolean, menu: HTMLElement | null) {
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  const focusable = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el === trigger || (!menu?.contains(el) && el.getClientRects().length > 0)
  );
  const index = focusable.indexOf(trigger);
  const fallback = backwards ? focusable[focusable.length - 1] : focusable[0];
  const target = index === -1 ? fallback : focusable[index + (backwards ? -1 : 1)] ?? trigger;
  target?.focus();
}

/**
 * Shared export menu used by every role.
 *
 * The menu is rendered through a portal and positioned with `position: fixed`,
 * so an ancestor card with `overflow: hidden` (or any stacking context) can
 * never clip it. `--z-modal + 100` keeps it above dialogs while still below the
 * toast layer, and the position is recomputed on scroll / resize and flipped
 * above the trigger when there is not enough room below.
 */
export const ExportDropdown: React.FC<ExportDropdownProps> = ({
  onExport,
  label = 'Export',
  disabled = false,
  size = 'sm',
  align = 'right',
  className = '',
  formats = FORMAT_ORDER,
  variant = 'navy',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const menuId = useId();
  const isBusy = exportingFormat !== null;
  const isDisabled = disabled || isBusy;

  const closeMenu = useCallback((returnFocus = false) => {
    setIsOpen(false);
    setPosition(null);
    if (returnFocus) {
      // Wait for the menu to unmount before restoring focus to the trigger.
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(MENU_WIDTH, viewportWidth - VIEWPORT_MARGIN * 2);
    const triggerRect = trigger.getBoundingClientRect();
    const menuHeight = menuRef.current?.getBoundingClientRect().height ?? 0;

    let left = align === 'left' ? triggerRect.left : triggerRect.right - width;
    left = clamp(left, VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN);

    const spaceBelow = viewportHeight - triggerRect.bottom - TRIGGER_GAP - VIEWPORT_MARGIN;
    const spaceAbove = triggerRect.top - TRIGGER_GAP - VIEWPORT_MARGIN;
    const openAbove = menuHeight > 0 && spaceBelow < menuHeight && spaceAbove > spaceBelow;

    const desiredTop = openAbove
      ? triggerRect.top - TRIGGER_GAP - menuHeight
      : triggerRect.bottom + TRIGGER_GAP;
    // Even when the trigger itself is partly off-screen after a reflow, keep the
    // portalled menu inside the viewport rather than letting it render clipped.
    const top = clamp(
      desiredTop,
      VIEWPORT_MARGIN,
      Math.max(VIEWPORT_MARGIN, viewportHeight - menuHeight - VIEWPORT_MARGIN)
    );

    setPosition({
      top,
      left,
      width,
      placement: openAbove ? 'top' : 'bottom',
    });
  }, [align]);

  // Measure the real menu height and anchor it before the browser paints.
  useLayoutEffect(() => {
    if (isOpen) updatePosition();
  }, [isOpen, formats.length, updatePosition]);

  // Keep the portalled menu attached to its trigger while the page scrolls.
  useEffect(() => {
    if (!isOpen) return;

    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updatePosition);
    };

    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (containerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu();
    };

    // Capture so Escape closes this menu first, without also closing a parent modal.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      closeMenu(true);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, closeMenu]);

  // Move focus into the menu so keyboard users can operate it immediately.
  useEffect(() => {
    if (isOpen) {
      const frame = requestAnimationFrame(() => itemRefs.current[0]?.focus());
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [isOpen]);

  const handleSelect = async (format: ExportFormat) => {
    if (isDisabled) return;
    try {
      setExportingFormat(format);
      await onExport(format);
      closeMenu(true);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExportingFormat(null);
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => item !== null);
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }

    if (event.key === 'Tab') {
      event.preventDefault();
      closeMenu();
      if (triggerRef.current) {
        focusNextFromTrigger(triggerRef.current, event.shiftKey, menuRef.current);
      }
      return;
    }

    if (items.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const menu =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            id={menuId}
            className="export-dd__menu"
            data-placement={position?.placement ?? 'bottom'}
            style={{
              top: position?.top ?? 0,
              left: position?.left ?? 0,
              width:
                position?.width ??
                (typeof window === 'undefined'
                  ? MENU_WIDTH
                  : Math.min(MENU_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2)),
              visibility: position ? 'visible' : 'hidden',
            }}
            role="menu"
            aria-label={`${label} options`}
            onKeyDown={handleMenuKeyDown}
          >
            <div className="export-dd__menu-label">Download format</div>
            <div className="export-dd__items">
              {formats.map((format, index) => {
                const config = FORMAT_CONFIG[format];
                const isSelected = exportingFormat === format;

                return (
                  <button
                    key={format}
                    ref={(element) => {
                      itemRefs.current[index] = element;
                    }}
                    type="button"
                    className="export-dd__item"
                    role="menuitem"
                    tabIndex={-1}
                    disabled={isBusy}
                    aria-label={`${config.label} (${config.ext})`}
                    onClick={() => void handleSelect(format)}
                  >
                    <span className={`export-dd__icon export-dd__icon--${config.tone}`} aria-hidden="true">
                      {isSelected ? <Loader2 size={17} className="export-dd__spinner" /> : config.icon}
                    </span>
                    <span className="export-dd__copy">
                      <span className="export-dd__item-title">{config.label}</span>
                      <span className="export-dd__item-ext">
                        {isSelected ? 'Preparing download…' : config.ext}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className={`export-dd ${className}`.trim()} ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`export-dd__trigger export-dd__trigger--${variant} export-dd__trigger--${size}`}
        onClick={() => {
          if (isDisabled) return;
          if (isOpen) {
            closeMenu();
          } else {
            setIsOpen(true);
          }
        }}
        onKeyDown={(event) => {
          if (isDisabled) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setIsOpen(true);
          }
        }}
        disabled={isDisabled}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-busy={isBusy}
        title="Export data as Excel, CSV or PDF"
      >
        {isBusy ? (
          <Loader2 size={15} className="export-dd__spinner" aria-hidden="true" />
        ) : (
          <Download size={15} aria-hidden="true" />
        )}
        <span className="export-dd__trigger-label">
          {isBusy ? `Generating ${exportingFormat?.toUpperCase()}…` : label}
        </span>
        <ChevronDown
          size={15}
          className={`export-dd__chevron${isOpen ? ' export-dd__chevron--open' : ''}`}
          aria-hidden="true"
        />
      </button>
      {menu}
    </div>
  );
};

export default ExportDropdown;
