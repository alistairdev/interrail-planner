import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { LegRecord, SegmentRecord, UpdateSegmentInput } from '../data/types';
import type { RunAction } from './actions';
import { FormFooter } from './FormFooter';
import { SegmentFields } from './SegmentFields';
import { initialSegmentDraft, parseSegmentDraft } from './segmentForm';

interface SegmentEditorProps {
  tripId: string;
  leg: LegRecord;
  fromZone: string;
  toZone: string;
  initial: SegmentRecord | null;
  runAction: RunAction;
  onClose: () => void;
}

export function SegmentEditor({
  tripId,
  leg,
  fromZone,
  toZone,
  initial,
  runAction,
  onClose,
}: SegmentEditorProps) {
  const dataSource = useDataSource();
  const departureZone = initial?.departsTz ?? fromZone;
  const arrivalZone = initial?.arrivesTz ?? toZone;
  const [draft, setDraft] = useState(() =>
    initialSegmentDraft(initial, leg.mode === 'train' && leg.payment === 'pass'),
  );
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    let fields;
    try {
      fields = parseSegmentDraft(draft, departureZone, arrivalZone);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid times');
      return;
    }
    let result;
    if (initial === null) {
      result = await runAction(() =>
        dataSource.createSegment(tripId, leg.id, {
          position: leg.segments.length,
          ...fields,
        }),
      );
    } else {
      const update: UpdateSegmentInput = { ...fields, version: initial.version };
      result = await runAction((confirm) =>
        dataSource.updateSegment(tripId, leg.id, initial.id, update, confirm),
      );
    }
    if (result !== 'error') {
      onClose();
    }
  }

  return (
    <form
      className="segment-form"
      aria-label={initial === null ? 'Add segment' : 'Edit segment'}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <SegmentFields
        draft={draft}
        onChange={(patch) => {
          setDraft((current) => ({ ...current, ...patch }));
        }}
      />
      <FormFooter submitLabel="Save segment" onCancel={onClose} error={formError} />
    </form>
  );
}
