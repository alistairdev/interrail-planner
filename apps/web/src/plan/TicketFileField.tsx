import { useId, useState } from 'react';
import { useDataSource } from '../data/context';

interface TicketFileFieldProps {
  fileId: string | null;
  onChange: (fileId: string | null) => void;
  onError: (message: string | null) => void;
  label?: string;
  removeLabel?: string;
  linkLabel?: string;
}

export function TicketFileField({
  fileId,
  onChange,
  onError,
  label = 'Ticket file',
  removeLabel = 'Remove ticket',
  linkLabel = 'View ticket file',
}: TicketFileFieldProps) {
  const dataSource = useDataSource();
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [filename, setFilename] = useState<string | null>(null);

  async function handleChange(file: File | undefined) {
    if (file === undefined) {
      return;
    }
    setUploading(true);
    onError(null);
    try {
      const uploaded = await dataSource.uploadFile(file);
      setFilename(uploaded.filename);
      onChange(uploaded.id);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not upload file');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="ticket-file-field">
      <label htmlFor={inputId}>
        {label}
        <input
          id={inputId}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.heic,.heif,.webp,application/pdf,image/png,image/jpeg,image/heic,image/heif,image/webp"
          disabled={uploading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            void handleChange(file);
          }}
        />
      </label>
      {uploading && <span>Uploading...</span>}
      {fileId !== null && (
        <span className="ticket-file-current">
          <a href={`/api/v1/files/${fileId}`} target="_blank" rel="noreferrer">
            {filename ?? linkLabel}
          </a>
          <button
            type="button"
            onClick={() => {
              setFilename(null);
              onChange(null);
            }}
          >
            {removeLabel}
          </button>
        </span>
      )}
    </div>
  );
}
