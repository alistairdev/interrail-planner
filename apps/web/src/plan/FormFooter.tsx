import type { ReactNode } from 'react';

interface FormFooterProps {
  submitLabel: string;
  onCancel: () => void;
  error: string | null;
  children?: ReactNode;
}

export function FormFooter({ submitLabel, onCancel, error, children }: FormFooterProps) {
  return (
    <>
      <button type="submit">{submitLabel}</button>
      {children}
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
