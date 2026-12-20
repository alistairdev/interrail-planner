import { asInstant, asLocalDate, asTimeZoneId } from '@interrail/core';
import { changeLog, nowInstant, type Database } from '@interrail/db';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from 'uuidv7';
import {
  NotFoundError,
  ValidationError,
  assertCanAccessTrip,
  createLeg,
  createPass,
  createPlace,
  createReservation,
  createSegment,
  createStop,
  createTrip,
  deleteLeg,
  deletePass,
  deletePlace,
  deleteSegment,
  deleteStop,
  deleteTrip,
  findOwned,
  getLeg,
  getPass,
  getPlace,
  getReservation,
  getSegment,
  getStop,
  getTrip,
  listLegs,
  listOwned,
  listPasses,
  listPlaces,
  listReservations,
  listSegments,
  listStops,
  listTrips,
  moveStop,
  reorderStops,
  undoLatest,
  updateLeg,
  updatePass,
  updatePlace,
  updateSegment,
  updateStop,
  updateTrip,
  type ServiceContext,
} from './index.js';
import { createTestDb, createTestUser, type TestUser } from './testHelpers.js';

let db: Database;
let userCounter = 0;

beforeAll(async () => {
  db = await createTestDb();
});

async function nextUser(actor = 'user'): Promise<TestUser> {
  userCounter += 1;
  return createTestUser(db, `test${String(userCounter)}@example.com`, actor);
}

function requireRow<T>(row: T | undefined): T {
  if (row === undefined) {
    throw new Error('Expected row to exist');
  }
  return row;
}

async function makeTrip(ctx: ServiceContext, name = 'Test Trip'): Promise<string> {
  const row = await createTrip(ctx, {
    name,
    startDate: asLocalDate('2027-05-01'),
    budgetTotalMinor: 100_000,
  });
  return row.id;
}

function stopInput(tripId: string, overrides: Record<string, unknown> = {}) {
  return {
    tripId,
    position: 0,
    city: 'Vienna',
    country: 'AT',
    lat: 48.2,
    lon: 16.37,
    timeZone: asTimeZoneId('Europe/Vienna'),
    nights: 1,
    ...overrides,
  };
}

async function makeStop(
  ctx: ServiceContext,
  tripId: string,
  overrides: Record<string, unknown> = {},
) {
  return createStop(ctx, stopInput(tripId, overrides));
}

async function makeLeg(ctx: ServiceContext, tripId: string, fromStopId: string, toStopId: string) {
  return createLeg(ctx, {
    tripId,
    fromStopId,
    toStopId,
    mode: 'train',
    payment: 'pass',
    status: 'idea',
  });
}

function segmentInput(legId: string, position: number) {
  return {
    legId,
    position,
    fromStation: 'Wien Hbf',
    toStation: 'Budapest-Keleti',
    departsAt: asInstant('2027-05-03T08:00:00Z'),
    departsTz: asTimeZoneId('Europe/Vienna'),
    arrivesAt: asInstant('2027-05-03T10:30:00Z'),
    arrivesTz: asTimeZoneId('Europe/Budapest'),
    usesPass: true,
    isNight: false,
  };
}

describe('entity services and undo', () => {
  it('creates, edits and undoes a stop', async () => {
    const { ctx } = await nextUser();
    const tripId = await makeTrip(ctx);
    const created = await makeStop(ctx, tripId, { notes: 'first' });
    expect(created.version).toBe(1);
    expect(created.city).toBe('Vienna');

    const edited = await updateStop(ctx, created.id, {
      city: 'Budapest',
      nights: 3,
      notes: 'edited',
    });
    expect(edited.version).toBe(2);
    expect(await undoLatest(ctx)).not.toBeNull();

    const restored = await getStop(ctx, created.id);
    expect(restored.city).toBe('Vienna');
    expect(restored.nights).toBe(1);
    expect(restored.notes).toBe('first');
    expect(restored.version).toBeGreaterThan(edited.version);
    expect(restored.deletedAt).toBeNull();
  });

  it('creates, edits and undoes a leg with two segments and restores a deleted leg', async () => {
    const { ctx } = await nextUser();
    const tripId = await makeTrip(ctx);
    const fromStop = await makeStop(ctx, tripId, { position: 0, city: 'Vienna' });
    const toStop = await makeStop(ctx, tripId, {
      position: 1,
      city: 'Budapest',
      country: 'HU',
      timeZone: asTimeZoneId('Europe/Budapest'),
    });
    const createdLeg = await makeLeg(ctx, tripId, fromStop.id, toStop.id);
    const segmentOne = await createSegment(ctx, segmentInput(createdLeg.id, 0));
    const segmentTwo = await createSegment(ctx, {
      ...segmentInput(createdLeg.id, 1),
      fromStation: 'Budapest-Keleti',
      toStation: 'Beograd Centar',
      departsAt: asInstant('2027-05-03T11:00:00Z'),
      departsTz: asTimeZoneId('Europe/Budapest'),
      arrivesAt: asInstant('2027-05-03T15:00:00Z'),
      arrivesTz: asTimeZoneId('Europe/Belgrade'),
    });

    const editedLeg = await updateLeg(ctx, createdLeg.id, {
      status: 'confirmed',
      notes: 'edited',
    });
    expect(editedLeg.status).toBe('confirmed');
    await undoLatest(ctx);
    const restoredLeg = await getLeg(ctx, createdLeg.id);
    expect(restoredLeg.status).toBe('idea');
    expect(restoredLeg.notes).toBeNull();
    expect(restoredLeg.version).toBeGreaterThan(editedLeg.version);

    await deleteLeg(ctx, createdLeg.id);
    await expect(getLeg(ctx, createdLeg.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getSegment(ctx, segmentOne.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getSegment(ctx, segmentTwo.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await listSegments(ctx)).toHaveLength(0);

    await undoLatest(ctx);
    expect((await getLeg(ctx, createdLeg.id)).id).toBe(createdLeg.id);
    expect((await getSegment(ctx, segmentOne.id)).id).toBe(segmentOne.id);
    expect((await getSegment(ctx, segmentTwo.id)).id).toBe(segmentTwo.id);
    expect(await listSegments(ctx, createdLeg.id)).toHaveLength(2);
  });

  it('creates, edits and undoes a library place with two links', async () => {
    const { ctx } = await nextUser();
    const created = await createPlace(ctx, {
      name: 'Test Cafe',
      kind: 'food',
      city: 'Vienna',
      country: 'AT',
      status: 'saved',
      links: [
        { url: 'https://example.test/a', label: 'A' },
        { url: 'https://example.test/b', label: 'B' },
      ],
    });
    expect(created.links).toHaveLength(2);

    const edited = await updatePlace(ctx, created.id, {
      name: 'Edited Cafe',
      links: [
        { url: 'https://example.test/c', label: 'C' },
        { url: 'https://example.test/d', label: 'D' },
      ],
    });
    expect(edited.name).toBe('Edited Cafe');
    expect(edited.links.map((link) => link.url).sort()).toEqual([
      'https://example.test/c',
      'https://example.test/d',
    ]);

    await undoLatest(ctx);
    const restored = await getPlace(ctx, created.id);
    expect(restored.name).toBe('Test Cafe');
    expect(restored.version).toBeGreaterThan(edited.version);
    expect(restored.links.map((link) => link.url).sort()).toEqual([
      'https://example.test/a',
      'https://example.test/b',
    ]);
    expect(await listPlaces(ctx)).toHaveLength(1);
    await deletePlace(ctx, created.id);
    await expect(getPlace(ctx, created.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await listPlaces(ctx)).toHaveLength(0);
  });

  it('undoes two different change sets in a row and returns null when empty', async () => {
    const { ctx } = await nextUser();
    expect(await undoLatest(ctx)).toBeNull();

    const tripId = await makeTrip(ctx);
    const stop = await makeStop(ctx, tripId);
    await updateStop(ctx, stop.id, { city: 'Budapest' });
    await updateStop(ctx, stop.id, { nights: 5 });

    const first = await undoLatest(ctx);
    const second = await undoLatest(ctx);
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first).not.toBe(second);

    const restored = await getStop(ctx, stop.id);
    expect(restored.city).toBe('Vienna');
    expect(restored.nights).toBe(1);

    await undoLatest(ctx);
    await expect(getStop(ctx, stop.id)).rejects.toBeInstanceOf(NotFoundError);
    await undoLatest(ctx);
    await expect(getTrip(ctx, tripId)).rejects.toBeInstanceOf(NotFoundError);
    expect(await undoLatest(ctx)).toBeNull();
  });

  it('soft-deletes reservations with their segment and restores them on undo', async () => {
    const { ctx } = await nextUser();
    const tripId = await makeTrip(ctx);
    const fromStop = await makeStop(ctx, tripId, { position: 0 });
    const toStop = await makeStop(ctx, tripId, { position: 1 });
    const leg = await makeLeg(ctx, tripId, fromStop.id, toStop.id);
    const segment = await createSegment(ctx, segmentInput(leg.id, 0));
    const reservation = await createReservation(ctx, {
      segmentId: segment.id,
      required: 'yes',
      booked: false,
    });

    await deleteSegment(ctx, segment.id);
    await expect(getReservation(ctx, reservation.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await listReservations(ctx)).toHaveLength(0);
    await undoLatest(ctx);
    expect((await getReservation(ctx, reservation.id)).id).toBe(reservation.id);
    expect(await listReservations(ctx, segment.id)).toHaveLength(1);

    const otherSegment = await createSegment(ctx, segmentInput(leg.id, 1));
    const otherReservation = await createReservation(ctx, {
      segmentId: otherSegment.id,
      required: 'no',
      booked: false,
    });
    await deleteLeg(ctx, leg.id);
    await expect(getReservation(ctx, otherReservation.id)).rejects.toBeInstanceOf(NotFoundError);
    await undoLatest(ctx);
    expect((await getReservation(ctx, otherReservation.id)).id).toBe(otherReservation.id);
  });

  it('runs concurrent undos without double-applying a change set', async () => {
    const { ctx } = await nextUser();
    const tripId = await makeTrip(ctx);
    const stop = await makeStop(ctx, tripId);
    const [first, second] = await Promise.all([undoLatest(ctx), undoLatest(ctx)]);
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first).not.toBe(second);
    await expect(getStop(ctx, stop.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getTrip(ctx, tripId)).rejects.toBeInstanceOf(NotFoundError);
    expect(await undoLatest(ctx)).toBeNull();
  });

  it('moveStop renumbers positions and undo restores every position', async () => {
    const { ctx } = await nextUser();
    const tripId = await makeTrip(ctx);
    const cities = ['Vienna', 'Budapest', 'Belgrade', 'Sofia'];
    for (const [position, city] of cities.entries()) {
      await makeStop(ctx, tripId, { position, city });
    }
    const before = [...(await listStops(ctx, tripId))].sort((a, b) => a.position - b.position);
    const target = requireRow(before.find((row) => row.city === 'Sofia'));

    await moveStop(ctx, target.id, 0);
    const moved = [...(await listStops(ctx, tripId))].sort((a, b) => a.position - b.position);
    expect(moved.map((row) => row.city)).toEqual(['Sofia', 'Vienna', 'Budapest', 'Belgrade']);
    expect(moved.map((row) => row.position)).toEqual([0, 1, 2, 3]);

    await undoLatest(ctx);
    const restored = [...(await listStops(ctx, tripId))].sort((a, b) => a.position - b.position);
    expect(restored.map((row) => row.id)).toEqual(before.map((row) => row.id));
    expect(restored.map((row) => row.position)).toEqual([0, 1, 2, 3]);
  });

  it('reorderStops updates positions, syncs empty legs, preserves segmented legs and undoes atomically', async () => {
    const { ctx } = await nextUser();
    const tripId = await makeTrip(ctx);
    await createPass(ctx, { tripId, validity: 'P2M', travelDays: 10, class: 2 });
    const a = await makeStop(ctx, tripId, { position: 0, city: 'London' });
    const b = await makeStop(ctx, tripId, { position: 1, city: 'Rome' });
    const c = await makeStop(ctx, tripId, { position: 2, city: 'Paris' });

    const emptyLeg = await createLeg(ctx, { tripId, fromStopId: a.id, toStopId: b.id });
    const segLeg = await createLeg(ctx, { tripId, fromStopId: b.id, toStopId: c.id });
    await createSegment(ctx, {
      legId: segLeg.id,
      position: 0,
      fromStation: 'Roma Termini',
      toStation: 'Paris Gare de Lyon',
    });

    await expect(reorderStops(ctx, tripId, { stopIds: [a.id, b.id] })).rejects.toThrow(
      ValidationError,
    );

    await reorderStops(ctx, tripId, { stopIds: [a.id, c.id, b.id], syncLegs: true });
    const reordered = [...(await listStops(ctx, tripId))].sort((x, y) => x.position - y.position);
    expect(reordered.map((row) => row.id)).toEqual([a.id, c.id, b.id]);

    const legsAfter = await listLegs(ctx, tripId);
    // Empty London->Rome leg is removed; segmented Rome->Paris leg is kept;
    // new London->Paris and Paris->Rome pass legs are added.
    expect(legsAfter.find((l) => l.id === emptyLeg.id)).toBeUndefined();
    expect(legsAfter.find((l) => l.id === segLeg.id)).toBeDefined();
    expect(legsAfter.some((l) => l.fromStopId === a.id && l.toStopId === c.id)).toBe(true);
    expect(legsAfter.some((l) => l.fromStopId === c.id && l.toStopId === b.id)).toBe(true);

    await undoLatest(ctx);
    const undoneStops = [...(await listStops(ctx, tripId))].sort((x, y) => x.position - y.position);
    expect(undoneStops.map((row) => row.id)).toEqual([a.id, b.id, c.id]);
    const undoneLegs = await listLegs(ctx, tripId);
    expect(undoneLegs.map((l) => l.id).sort()).toEqual([emptyLeg.id, segLeg.id].sort());
  });

  it('autoOrganise on a trip automatically orders new stops and syncs legs in one undoable change', async () => {
    const { ctx } = await nextUser();
    const tripRow = await createTrip(ctx, { name: 'Auto Trip', autoOrganise: true });
    expect(tripRow.autoOrganise).toBe(true);

    const london = await createStop(ctx, {
      tripId: tripRow.id,
      position: 0,
      city: 'London',
      country: 'GB',
      lat: 51.5072,
      lon: -0.1276,
      nights: 2,
    });
    const rome = await createStop(ctx, {
      tripId: tripRow.id,
      position: 1,
      city: 'Rome',
      country: 'IT',
      lat: 41.9028,
      lon: 12.4964,
      nights: 3,
    });
    const paris = await createStop(ctx, {
      tripId: tripRow.id,
      position: 2,
      city: 'Paris',
      country: 'FR',
      lat: 48.8566,
      lon: 2.3522,
      nights: 2,
    });

    expect(paris.position).toBe(1);
    const ordered = [...(await listStops(ctx, tripRow.id))].sort((a, b) => a.position - b.position);
    expect(ordered.map((row) => row.id)).toEqual([london.id, paris.id, rome.id]);
    const legs = await listLegs(ctx, tripRow.id);
    expect(legs).toHaveLength(2);
    expect(legs.some((l) => l.fromStopId === london.id && l.toStopId === paris.id)).toBe(true);
    expect(legs.some((l) => l.fromStopId === paris.id && l.toStopId === rome.id)).toBe(true);

    await undoLatest(ctx);
    const afterUndo = [...(await listStops(ctx, tripRow.id))].sort(
      (a, b) => a.position - b.position,
    );
    expect(afterUndo.map((row) => row.id)).toEqual([london.id, rome.id]);
  });

  it('handles trip, pass, leg, segment and stop updates, lists and deletes', async () => {
    const { ctx } = await nextUser();
    const tripRow = await createTrip(ctx, { name: 'Coverage Trip' });
    expect((await getTrip(ctx, tripRow.id)).name).toBe('Coverage Trip');
    expect(await listTrips(ctx)).toHaveLength(1);
    const updatedTrip = await updateTrip(ctx, tripRow.id, { name: 'Renamed Trip' });
    expect(updatedTrip.name).toBe('Renamed Trip');

    const passRow = await createPass(ctx, { tripId: tripRow.id });
    expect(passRow.startDate).toBeNull();
    expect(passRow.travelDays).toBe(7);
    expect(await listPasses(ctx, tripRow.id)).toHaveLength(1);
    expect((await getPass(ctx, passRow.id)).id).toBe(passRow.id);
    expect((await updatePass(ctx, passRow.id, { notes: 'updated' })).notes).toBe('updated');

    const firstStop = await makeStop(ctx, tripRow.id, { position: 0 });
    const secondStop = await makeStop(ctx, tripRow.id, { position: 1 });
    const legRow = await makeLeg(ctx, tripRow.id, firstStop.id, secondStop.id);
    const segmentRow = await createSegment(ctx, segmentInput(legRow.id, 0));
    expect(await listLegs(ctx, tripRow.id)).toHaveLength(1);
    expect(await listSegments(ctx, legRow.id)).toHaveLength(1);
    expect((await updateSegment(ctx, segmentRow.id, { operator: 'Test Rail' })).operator).toBe(
      'Test Rail',
    );
    await deleteSegment(ctx, segmentRow.id);
    await expect(getSegment(ctx, segmentRow.id)).rejects.toBeInstanceOf(NotFoundError);
    await deletePass(ctx, passRow.id);
    await expect(getPass(ctx, passRow.id)).rejects.toBeInstanceOf(NotFoundError);
    await deleteStop(ctx, firstStop.id);
    await expect(getStop(ctx, firstStop.id)).rejects.toBeInstanceOf(NotFoundError);
    await deleteTrip(ctx, tripRow.id);
    await expect(getTrip(ctx, tripRow.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await listTrips(ctx)).toHaveLength(0);
  });

  it('isolates two users and rejects ids already used by another owner', async () => {
    const userA = await nextUser();
    const userB = await nextUser();
    const ctxA = userA.ctx;
    const ctxB = userB.ctx;

    const tripId = await makeTrip(ctxA, 'User A Trip');
    const stop = await makeStop(ctxA, tripId);
    const place = await createPlace(ctxA, { name: 'A Place', kind: 'stay', city: 'Vienna' });
    const pass = await createPass(ctxA, { tripId });
    const toStop = await makeStop(ctxA, tripId, { position: 1, city: 'Budapest' });
    const leg = await makeLeg(ctxA, tripId, stop.id, toStop.id);
    const segment = await createSegment(ctxA, segmentInput(leg.id, 0));
    await updateStop(ctxA, stop.id, { city: 'Edited Vienna' });

    await expect(getStop(ctxB, stop.id)).rejects.toMatchObject({
      name: 'NotFoundError',
      message: 'stop not found',
    });
    await expect(getStop(ctxB, uuidv7())).rejects.toMatchObject({
      name: 'NotFoundError',
      message: 'stop not found',
    });
    for (const attempt of [
      getTrip(ctxB, tripId),
      getPlace(ctxB, place.id),
      getPass(ctxB, pass.id),
      getLeg(ctxB, leg.id),
      getSegment(ctxB, segment.id),
      assertCanAccessTrip(ctxB, tripId),
    ]) {
      await expect(attempt).rejects.toBeInstanceOf(NotFoundError);
    }

    expect(await listTrips(ctxB)).toHaveLength(0);
    expect(await listStops(ctxB)).toHaveLength(0);
    expect(await listPlaces(ctxB)).toHaveLength(0);
    expect(await listPasses(ctxB)).toHaveLength(0);
    expect(await listLegs(ctxB)).toHaveLength(0);
    expect(await listSegments(ctxB)).toHaveLength(0);
    await expect(listStops(ctxB, tripId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(listPasses(ctxB, tripId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(listLegs(ctxB, tripId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(listSegments(ctxB, leg.id)).rejects.toBeInstanceOf(NotFoundError);

    const denied = [
      updateStop(ctxB, stop.id, { city: 'Nope' }),
      deleteStop(ctxB, stop.id),
      updatePlace(ctxB, place.id, { name: 'Nope' }),
      deletePlace(ctxB, place.id),
      updateTrip(ctxB, tripId, { name: 'Nope' }),
      deleteTrip(ctxB, tripId),
      updatePass(ctxB, pass.id, { notes: 'Nope' }),
      deletePass(ctxB, pass.id),
      updateLeg(ctxB, leg.id, { notes: 'Nope' }),
      deleteLeg(ctxB, leg.id),
      updateSegment(ctxB, segment.id, { operator: 'Nope' }),
      deleteSegment(ctxB, segment.id),
    ];
    for (const attempt of denied) {
      await expect(attempt).rejects.toBeInstanceOf(NotFoundError);
    }
    expect((await getStop(ctxA, stop.id)).city).toBe('Edited Vienna');

    expect(await undoLatest(ctxB)).toBeNull();
    expect((await getStop(ctxA, stop.id)).city).toBe('Edited Vienna');

    const tripB = await makeTrip(ctxB, 'User B Trip');
    const duplicateIdAttempt = createStop(ctxB, {
      ...stopInput(tripB),
      id: stop.id,
    });
    await expect(duplicateIdAttempt).rejects.toMatchObject({
      name: 'ValidationError',
      message: 'Invalid id',
    });
    await expect(duplicateIdAttempt).rejects.toBeInstanceOf(ValidationError);
    const malformedAttempt = createStop(ctxB, {
      ...stopInput(tripB),
      id: 'not-a-uuid',
    });
    await expect(malformedAttempt).rejects.toMatchObject({
      name: 'ValidationError',
      message: 'Invalid id',
    });

    const ownId = uuidv7();
    const ownStop = await createStop(ctxB, { ...stopInput(tripB), id: ownId });
    expect(ownStop.id).toBe(ownId);
    expect(await listStops(ctxB, tripB)).toHaveLength(1);
    expect(await findOwned(ctxB, (await import('@interrail/db')).stop, ownId)).not.toBeNull();
    expect(await listOwned(ctxB, (await import('@interrail/db')).stop, undefined)).toHaveLength(1);
  });

  it('writes change_log rows with the right actor and undo flag', async () => {
    const user = await nextUser('user');
    const tokenCtx: ServiceContext = { ...user.ctx, actor: 'claude' };
    const tripId = await makeTrip(user.ctx, 'Log Trip');
    const stop = await makeStop(user.ctx, tripId);
    await updateStop(tokenCtx, stop.id, { nights: 2 });
    await deleteStop(tokenCtx, stop.id);

    const rows = await db.select().from(changeLog).where(eq(changeLog.ownerId, user.ctx.ownerId));
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.actor)).toEqual(['user', 'user', 'claude', 'claude']);
    expect(rows.map((row) => row.entity)).toEqual(['trip', 'stop', 'stop', 'stop']);
    expect(rows[0]?.beforeJson).toBeNull();
    expect(rows[1]?.beforeJson).toBeNull();
    expect(rows[2]?.beforeJson).not.toBeNull();
    expect(rows[3]?.afterJson.deletedAt).not.toBeNull();
    expect(rows.every((row) => !row.isUndo && row.undoneAt === null)).toBe(true);
    expect(new Set(rows.map((row) => row.changeSetId)).size).toBe(4);

    await undoLatest(tokenCtx);
    const afterUndo = await db
      .select()
      .from(changeLog)
      .where(eq(changeLog.ownerId, user.ctx.ownerId));
    expect(afterUndo).toHaveLength(5);
    const undoRow = requireRow(afterUndo.find((row) => row.isUndo));
    expect(undoRow.actor).toBe('claude');
    expect(undoRow.entity).toBe('stop');
    const originalDelete = requireRow(
      afterUndo.find((row) => !row.isUndo && row.undoneAt !== null),
    );
    expect(originalDelete.afterJson.deletedAt).not.toBeNull();
    expect(nowInstant()).toEqual(expect.any(String));
  });
});
