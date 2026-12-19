import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { FullPlan, JourneyOption, LegRecord, RoutingStatus, StopRecord } from '../data/types';
import type { RunAction } from './actions';
import { LookupDraftForm } from './LookupDraftForm';
import { LookupPanel } from './LookupPanel';
import { SegmentEditor } from './SegmentEditor';
import { SegmentItem } from './SegmentItem';

interface LegCardProps {
  tripId: string;
  leg: LegRecord;
  fromStop: StopRecord;
  toStop: StopRecord;
  plan: FullPlan;
  routingStatus: RoutingStatus | undefined;
  runAction: RunAction;
  highlightedIds: string[];
}

export function LegCard({
  tripId,
  leg,
  fromStop,
  toStop,
  plan,
  routingStatus,
  runAction,
  highlightedIds,
}: LegCardProps) {
  const dataSource = useDataSource();
  const [mode, setMode] = useState<LegRecord['mode']>(leg.mode);
  const [payment, setPayment] = useState<LegRecord['payment']>(leg.payment);
  const [status, setStatus] = useState<LegRecord['status']>(leg.status);
  const [addingSegment, setAddingSegment] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [pickedOption, setPickedOption] = useState<JourneyOption | null>(null);
  const highlighted = highlightedIds.includes(leg.id);
  const lookupEnabled = routingStatus?.enabled === true;

  async function handleSaveLeg(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction((confirm) =>
      dataSource.updateLeg(
        tripId,
        leg.id,
        { mode, payment, status, version: leg.version },
        confirm,
      ),
    );
  }

  return (
    <section
      id={leg.id}
      className={`leg-card${highlighted ? ' highlighted' : ''}`}
      data-highlighted={highlighted ? 'true' : undefined}
      aria-label={`Leg ${fromStop.city} to ${toStop.city}`}
    >
      <form
        className="leg-form"
        onSubmit={(event) => {
          void handleSaveLeg(event);
        }}
      >
        <label>
          Mode
          <select
            value={mode}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'train' || value === 'bus' || value === 'flight' || value === 'ferry') {
                setMode(value);
              }
            }}
          >
            <option value="train">train</option>
            <option value="bus">bus</option>
            <option value="flight">flight</option>
            <option value="ferry">ferry</option>
          </select>
        </label>
        <label>
          Payment
          <select
            value={payment}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'pass' || value === 'ticket') {
                setPayment(value);
              }
            }}
          >
            <option value="pass">pass</option>
            <option value="ticket">ticket</option>
          </select>
        </label>
        <label>
          Status
          <select
            value={status}
            onChange={(event) => {
              const value = event.target.value;
              if (
                value === 'idea' ||
                value === 'check' ||
                value === 'confirmed' ||
                value === 'booked'
              ) {
                setStatus(value);
              }
            }}
          >
            <option value="idea">idea</option>
            <option value="check">check</option>
            <option value="confirmed">confirmed</option>
            <option value="booked">booked</option>
          </select>
        </label>
        <button type="submit">Save leg</button>
        <button
          type="button"
          onClick={() => {
            void runAction((confirm) => dataSource.deleteLeg(tripId, leg.id, confirm));
          }}
        >
          Delete leg
        </button>
      </form>
      {leg.segments.length === 0 && <p>No times yet (estimate)</p>}
      <div className="segments">
        {leg.segments.map((segment) => (
          <SegmentItem
            key={`${segment.id}-${String(segment.version)}`}
            tripId={tripId}
            leg={leg}
            segment={segment}
            fromZone={fromStop.timeZone}
            toZone={toStop.timeZone}
            runAction={runAction}
            highlighted={highlightedIds.includes(segment.id)}
          />
        ))}
      </div>
      <div className="form-actions">
        {!addingSegment && (
          <button
            type="button"
            onClick={() => {
              setAddingSegment(true);
              setLookupOpen(false);
            }}
          >
            Add segment
          </button>
        )}
        {lookupEnabled && !addingSegment && (
          <button
            type="button"
            onClick={() => {
              setLookupOpen(!lookupOpen);
            }}
          >
            Look up
          </button>
        )}
      </div>
      {addingSegment && (
        <SegmentEditor
          key="new-segment"
          tripId={tripId}
          leg={leg}
          fromZone={fromStop.timeZone}
          toZone={toStop.timeZone}
          initial={null}
          runAction={runAction}
          onClose={() => {
            setAddingSegment(false);
          }}
        />
      )}
      {lookupOpen && routingStatus !== undefined && (
        <LookupPanel
          leg={leg}
          plan={plan}
          fromStop={fromStop}
          toStop={toStop}
          attribution={routingStatus.attribution}
          onPick={(option) => {
            setLookupOpen(false);
            setPickedOption(option);
          }}
          onClose={() => {
            setLookupOpen(false);
          }}
        />
      )}
      {pickedOption !== null && (
        <LookupDraftForm
          key={pickedOption.id}
          leg={leg}
          option={pickedOption}
          runAction={runAction}
          onClose={() => {
            setPickedOption(null);
          }}
        />
      )}
    </section>
  );
}
