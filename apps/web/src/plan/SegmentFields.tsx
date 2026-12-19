import type { SegmentDraft } from './segmentForm';
import { TextField } from './TextField';

interface SegmentFieldsProps {
  draft: SegmentDraft;
  onChange: (patch: Partial<SegmentDraft>) => void;
}

export function SegmentFields({ draft, onChange }: SegmentFieldsProps) {
  return (
    <>
      <TextField
        label="From station"
        value={draft.fromStation}
        onChange={(value) => {
          onChange({ fromStation: value });
        }}
      />
      <TextField
        label="To station"
        value={draft.toStation}
        onChange={(value) => {
          onChange({ toStation: value });
        }}
      />
      <TextField
        label="Departure date"
        type="date"
        value={draft.departsDate}
        onChange={(value) => {
          onChange({ departsDate: value });
        }}
      />
      <TextField
        label="Departure time"
        type="time"
        value={draft.departsTime}
        onChange={(value) => {
          onChange({ departsTime: value });
        }}
      />
      <TextField
        label="Arrival date"
        type="date"
        value={draft.arrivesDate}
        onChange={(value) => {
          onChange({ arrivesDate: value });
        }}
      />
      <TextField
        label="Arrival time"
        type="time"
        value={draft.arrivesTime}
        onChange={(value) => {
          onChange({ arrivesTime: value });
        }}
      />
      <TextField
        label="Operator"
        value={draft.operator}
        onChange={(value) => {
          onChange({ operator: value });
        }}
      />
      <TextField
        label="Service"
        value={draft.serviceName}
        onChange={(value) => {
          onChange({ serviceName: value });
        }}
      />
      <label>
        <input
          type="checkbox"
          checked={draft.usesPass}
          onChange={(event) => {
            onChange({ usesPass: event.target.checked });
          }}
        />
        Uses pass
      </label>
      <label>
        <input
          type="checkbox"
          checked={draft.isNight}
          onChange={(event) => {
            onChange({ isNight: event.target.checked });
          }}
        />
        Night train
      </label>
    </>
  );
}
