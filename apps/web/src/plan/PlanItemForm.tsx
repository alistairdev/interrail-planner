import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { Place, PlanItemRecord } from '../data/types';
import type { RunAction } from './actions';
import { FormFooter } from './FormFooter';
import { textOrNull } from './format';
import { PlaceOptions } from './PlaceOptions';
import { TextField } from './TextField';

interface PlanItemFormProps {
  tripId: string;
  stopId: string;
  places: Place[];
  runAction: RunAction;
  onClose: () => void;
}

export function PlanItemForm({ tripId, stopId, places, runAction, onClose }: PlanItemFormProps) {
  const dataSource = useDataSource();
  const [placeId, setPlaceId] = useState(places[0]?.id ?? '');
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState<PlanItemRecord['slot']>('unscheduled');
  const [fixedTime, setFixedTime] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (placeId === '') {
      setFormError('Choose a place from the library');
      return;
    }
    const result = await runAction(() =>
      dataSource.createPlanItem(tripId, stopId, {
        placeId,
        date: date === '' ? null : date,
        slot,
        fixedTime: textOrNull(fixedTime),
      }),
    );
    if (result !== 'error') {
      onClose();
    }
  }

  return (
    <form
      className="plan-item-form"
      aria-label="Add plan item"
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <label>
        Place
        <select
          value={placeId}
          onChange={(event) => {
            setPlaceId(event.target.value);
          }}
        >
          <option value="">Choose a place</option>
          <PlaceOptions places={places} />
        </select>
      </label>
      <TextField
        label="Date"
        type="date"
        value={date}
        onChange={(value) => {
          setDate(value);
        }}
      />
      <label>
        Slot
        <select
          value={slot}
          onChange={(event) => {
            const value = event.target.value;
            if (
              value === 'morning' ||
              value === 'afternoon' ||
              value === 'evening' ||
              value === 'unscheduled'
            ) {
              setSlot(value);
            }
          }}
        >
          <option value="unscheduled">unscheduled</option>
          <option value="morning">morning</option>
          <option value="afternoon">afternoon</option>
          <option value="evening">evening</option>
        </select>
      </label>
      <TextField
        label="Fixed time"
        type="time"
        value={fixedTime}
        onChange={(value) => {
          setFixedTime(value);
        }}
      />
      <FormFooter submitLabel="Save plan item" onCancel={onClose} error={formError} />
    </form>
  );
}
