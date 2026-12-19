import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { JourneyOption, LegRecord } from '../data/types';
import type { RunAction } from './actions';
import { FormFooter } from './FormFooter';
import { SegmentFields } from './SegmentFields';
import { journeySegmentDraft, parseSegmentDraft, type SegmentDraft } from './segmentForm';
import { serializeGeometry } from './lookup';

interface LookupDraft {
  draft: SegmentDraft;
  fromZone: string;
  toZone: string;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  geometry: string | null;
}

function draftsFromOption(option: JourneyOption): LookupDraft[] {
  return option.segments.map((segment) => ({
    draft: journeySegmentDraft(segment),
    fromZone: segment.from.timeZone,
    toZone: segment.to.timeZone,
    fromLat: segment.from.lat,
    fromLon: segment.from.lon,
    toLat: segment.to.lat,
    toLon: segment.to.lon,
    geometry: serializeGeometry(segment.geometry),
  }));
}

interface LookupDraftFormProps {
  tripId: string;
  leg: LegRecord;
  option: JourneyOption;
  runAction: RunAction;
  onClose: () => void;
}

export function LookupDraftForm({ tripId, leg, option, runAction, onClose }: LookupDraftFormProps) {
  const dataSource = useDataSource();
  const [drafts, setDrafts] = useState<LookupDraft[]>(() => draftsFromOption(option));
  const [formError, setFormError] = useState<string | null>(null);

  function updateDraft(index: number, patch: Partial<SegmentDraft>) {
    setDrafts((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, draft: { ...item.draft, ...patch } } : item,
      ),
    );
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    let payloads;
    try {
      payloads = drafts.map((item) => ({
        item,
        payload: parseSegmentDraft(item.draft, item.fromZone, item.toZone),
      }));
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid segment');
      return;
    }
    const result = await runAction(async () => {
      for (const existing of leg.segments) {
        await dataSource.deleteSegment(tripId, leg.id, existing.id);
      }
      for (const [index, entry] of payloads.entries()) {
        await dataSource.createSegment(tripId, leg.id, {
          position: index,
          ...entry.payload,
          fromLat: entry.item.fromLat,
          fromLon: entry.item.fromLon,
          toLat: entry.item.toLat,
          toLon: entry.item.toLon,
          geometry: entry.item.geometry,
          source: 'lookup',
        });
      }
    });
    if (result !== 'error') {
      onClose();
    }
  }

  return (
    <form
      className="lookup-draft-form"
      aria-label="Save looked-up option"
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <h4>Review looked-up segments</h4>
      {drafts.map((item, index) => (
        <fieldset key={`${option.id}-${String(index)}`}>
          <legend>Segment {String(index + 1)}</legend>
          <SegmentFields
            draft={item.draft}
            onChange={(patch) => {
              updateDraft(index, patch);
            }}
          />
          <p>
            Local times: {item.fromZone} → {item.toZone}
          </p>
        </fieldset>
      ))}
      <FormFooter submitLabel="Save option" onCancel={onClose} error={formError} />
    </form>
  );
}
