import { asTimeZoneId, localDateOf, localTimeOf, type LocalDate } from '@interrail/core';
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { normalizeInstant } from '../instant.js';
import { buildTripDocument, type TripDocument, type TripDocumentInput } from './document.js';
import { registerPdfFonts } from './fonts.js';

const styles = StyleSheet.create({
  page: {
    fontFamily: 'NotoSans',
    fontSize: 10,
    lineHeight: 1.4,
    paddingTop: 36,
    paddingBottom: 56,
    paddingHorizontal: 40,
    color: '#1a1a1a',
  },
  title: {
    fontSize: 24,
    fontFamily: 'NotoSans',
    fontWeight: 700,
    // The page's line height is resolved against its 10pt body text, which is too short for
    // the title and makes the next line overlap it.
    lineHeight: 1.2,
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 12,
    marginBottom: 16,
  },
  section: {
    marginBottom: 18,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: 700,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#cccccc',
    paddingBottom: 3,
  },
  dayTitle: {
    fontSize: 12,
    fontWeight: 700,
    marginBottom: 6,
    backgroundColor: '#eeeeee',
    paddingVertical: 3,
    paddingHorizontal: 5,
  },
  card: {
    borderWidth: 1,
    borderColor: '#d0d0d0',
    borderRadius: 2,
    padding: 6,
    marginBottom: 6,
  },
  itemTitle: {
    fontWeight: 700,
    marginBottom: 2,
  },
  line: {
    marginBottom: 1,
  },
  muted: {
    color: '#555555',
  },
  footer: {
    position: 'absolute',
    bottom: 22,
    left: 40,
    right: 40,
    fontSize: 8,
    color: '#555555',
    textAlign: 'center',
  },
});

interface ZonedFields {
  date: LocalDate | null;
  time: string | null;
  zone: string | null;
}

function formatZoned(fields: ZonedFields): string {
  const date = fields.date ?? 'Date not set';
  const time = fields.time ?? 'Time not set';
  return fields.zone === null ? `${date} ${time}` : `${date} ${time} (${fields.zone})`;
}

function formatReservation(
  reservation: TripDocument['days'][number]['segments'][number]['reservations'][number],
): string {
  const parts = [
    reservation.coach === null ? null : `Coach: ${reservation.coach}`,
    reservation.seat === null ? null : `Seat: ${reservation.seat}`,
    reservation.reference === null ? null : `Reference: ${reservation.reference}`,
    `Booked: ${reservation.booked ? 'yes' : 'no'}`,
    `Required: ${reservation.required}`,
  ].filter((part) => part !== null);
  if (reservation.bookByDate !== null) {
    parts.push(`Book by: ${reservation.bookByDate}`);
  }
  return parts.join(' | ');
}

function formatGeneratedAt(at: string): string {
  const zoned = { at: normalizeInstant(at), timeZone: asTimeZoneId('UTC') };
  return `${localDateOf(zoned)} ${localTimeOf(zoned)} UTC`;
}

function Heading({ children }: { children: string }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

function SegmentBlock({ segment }: { segment: TripDocument['days'][number]['segments'][number] }) {
  const descriptor = [
    segment.operator ?? 'Operator not set',
    segment.serviceName ?? 'Service not set',
  ]
    .filter((part) => part.length > 0)
    .join(' · ');
  return (
    <View style={styles.card} wrap={false}>
      <Text style={styles.itemTitle}>
        {segment.fromStation}
        {' -> '}
        {segment.toStation}
      </Text>
      <Text style={styles.line}>
        Departs: {formatZoned(segment.departure)} | Arrives: {formatZoned(segment.arrival)}
      </Text>
      <Text style={styles.line}>
        {descriptor}
        {segment.isNight ? ' | Night train' : ''}
        {segment.usesPass ? ' | Pass day' : ' | Ticket'}
      </Text>
      {segment.reservations.map((reservation) => (
        <Text key={reservation.id} style={styles.line}>
          {formatReservation(reservation)}
        </Text>
      ))}
    </View>
  );
}

function DaySection({ day }: { day: TripDocument['days'][number] }) {
  return (
    <View style={styles.section}>
      <Text style={styles.dayTitle}>{day.date}</Text>
      {day.segments.map((segment) => (
        <SegmentBlock key={segment.id} segment={segment} />
      ))}
      {day.planItems.map((item) => (
        <Text key={item.id} style={styles.line}>
          {item.time ?? item.slot} — {item.name} ({item.kind})
          {item.scheduled ? '' : ' [unscheduled]'}
        </Text>
      ))}
      {day.stays.map((stay) => (
        <View key={stay.id} style={styles.card} wrap={false}>
          <Text style={styles.itemTitle}>
            Stay: {stay.name} ({stay.status})
          </Text>
          <Text style={styles.line}>{stay.address ?? 'Address not set'}</Text>
          <Text style={styles.line}>
            Check-in: {stay.checkInDate}
            {stay.checkInTime === null ? '' : ` ${stay.checkInTime}`} | Check-out:{' '}
            {stay.checkOutDate}
          </Text>
          {stay.reference === null ? null : (
            <Text style={styles.line}>Reference: {stay.reference}</Text>
          )}
        </View>
      ))}
    </View>
  );
}

function Cover({ document }: { document: TripDocument }) {
  return (
    <View style={styles.section}>
      <Text style={styles.title}>{document.title}</Text>
      <Text style={styles.subtitle}>
        Dates: {document.startDate ?? 'Not set'} to {document.endDate ?? 'Not set'}
      </Text>
      {document.pass === null ? (
        <Text>Pass: not set</Text>
      ) : (
        <View>
          <Text>Pass start date: {document.pass.startDate ?? 'Not set'}</Text>
          <Text>
            Pass days used: {document.pass.daysUsed} of {document.pass.daysAllowed}
            {document.pass.estimatedDays > 0
              ? ` (${String(document.pass.estimatedDays)} estimated)`
              : ''}
          </Text>
          {document.pass.validityStart === null || document.pass.validityEnd === null ? null : (
            <Text>
              Valid {document.pass.validityStart} to {document.pass.validityEnd}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

function PassDays({ days }: { days: LocalDate[] }) {
  return (
    <View style={styles.section}>
      <Heading>Pass days used</Heading>
      {days.length === 0 ? (
        <Text style={styles.muted}>No pass days used yet.</Text>
      ) : (
        days.map((date) => <Text key={date}>{date}</Text>)
      )}
    </View>
  );
}

function StillToBook({ bookings }: { bookings: TripDocument['stillToBook'] }) {
  return (
    <View style={styles.section}>
      <Heading>Still to book</Heading>
      {bookings.length === 0 ? (
        <Text style={styles.muted}>Nothing left to book.</Text>
      ) : (
        bookings.map((booking) => (
          <Text key={booking.id} style={styles.line}>
            Book by: {booking.bookByDate ?? 'Not set'} | {booking.operator ?? 'Operator not set'} |{' '}
            {booking.serviceName ?? 'Service not set'} | {booking.fromStation}
            {' -> '}
            {booking.toStation} | Departs:{' '}
            {formatZoned({
              date: booking.departsDate,
              time: booking.departsTime,
              zone: booking.departsZone,
            })}{' '}
            | Required: {booking.required}
          </Text>
        ))
      )}
    </View>
  );
}

function TripDocumentView({
  document,
  generatedAt,
}: {
  document: TripDocument;
  generatedAt: string;
}) {
  const generatedLabel = formatGeneratedAt(generatedAt);
  return (
    <Document title={document.title}>
      <Page size="A4" style={styles.page}>
        <Cover document={document} />
        <PassDays days={document.passDays} />
        <StillToBook bookings={document.stillToBook} />
        <Heading>Day by day</Heading>
        {document.days.map((day) => (
          <DaySection key={day.date} day={day} />
        ))}
        {document.unscheduledPlanItems.length > 0 ? (
          <View style={styles.section}>
            <Heading>Unscheduled plan items</Heading>
            {document.unscheduledPlanItems.map((item) => (
              <Text key={item.id} style={styles.line}>
                {item.name} ({item.kind})
              </Text>
            ))}
          </View>
        ) : null}
        <Text
          fixed
          style={styles.footer}
          render={({ pageNumber, totalPages }) =>
            `Generated ${generatedLabel} · Page ${String(pageNumber)} of ${String(totalPages)}`
          }
        />
      </Page>
    </Document>
  );
}

export async function renderTripPdf(
  fullPlan: TripDocumentInput,
  generatedAt: string,
): Promise<Buffer> {
  registerPdfFonts();
  const document = buildTripDocument(fullPlan);
  return renderToBuffer(<TripDocumentView document={document} generatedAt={generatedAt} />);
}
