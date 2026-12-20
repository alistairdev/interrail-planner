import { useEffect, type ReactNode } from 'react';

interface ModalDialogProps {
  titleId: string;
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}

/** Accessible modal dialog frame with Escape and backdrop dismissal. */
export function ModalDialog({ titleId, title, onClose, wide = false, children }: ModalDialogProps) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      className="dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={wide ? 'dialog dialog--wide' : 'dialog'}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </div>
  );
}
