import { dayjs } from './dates.js';

const date = String.raw`\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}`;
const clock = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?`;
const stamp = `(${date}),?\\s+(${clock})`;
const bracketed = new RegExp(`^\\[${stamp}\\][ \\t]*(.*)$`, 'i');
const android = new RegExp(`^${stamp}\\s+-[ \\t]*(.*)$`, 'i');
const clockParts = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?m\.?)?$/i;

type RawMessage = {
  authorPseudo: string;
  body: string;
  date: string;
  clock: string;
  line: number;
};

export type ExportMessage = Pick<RawMessage, 'authorPseudo' | 'body'> & { sentAt: string };

export class ChatExportError extends Error {}

export function sanitizeChatExport(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ChatExportError('The export must be a UTF-8 text file.');
  }

  if (text.includes('\0')) throw new ChatExportError('The export contains binary data.');
  return (
    text
      .replace(/\r\n?/g, '\n')
      // Strip C0/C1 controls except tabs and line breaks.
      // oxlint-disable-next-line no-control-regex
      .replace(/[\x01-\x08\x0b-\x1f\x7f-\x9f]/g, '')
  );
}

export function* readChatExport(text: string): Generator<RawMessage> {
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  let message: RawMessage | undefined;
  let body: string[] = [];
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.replace(/^[\u200e\u200f\ufeff]+/, '');
    const header = line.match(bracketed) ?? line.match(android);
    if (!header) {
      if (message) body.push(line);
      continue;
    }

    if (message) yield { ...message, body: body.join('\n') };
    const parts = header[3].match(/^([^:]+):(?:[ \t](.*)|$)/);
    const authorPseudo = parts?.[1].trim();
    message = authorPseudo
      ? {
          authorPseudo,
          body: '',
          date: header[1],
          clock: header[2],
          line: index + 1,
        }
      : undefined;
    body = message ? [parts?.[2] ?? ''] : [];
  }
  if (message) yield { ...message, body: body.join('\n') };
}

type ParseOptions = {
  timeZone: string;
  dateOrder: 'DMY' | 'MDY';
  overlap: 'earlier' | 'later';
};

export function* parseChatExport(text: string, options: ParseOptions): Generator<ExportMessage> {
  const { timeZone, dateOrder, overlap } = options;
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    throw new ChatExportError('Use a valid IANA time zone, such as Europe/Brussels.');
  }

  const format = 'YYYY-MM-DD HH:mm:ss';
  const offsetsByDay = new Map<string, number[]>();
  for (const message of readChatExport(text)) {
    const [first, middle, last] = message.date.split(/[/.-]/);
    const yearFirst = first.length === 4;
    let year = Number(yearFirst ? first : last);
    if (!yearFirst && last.length === 2) year += 2000;
    const month = Number(yearFirst || dateOrder === 'DMY' ? middle : first);
    const day = Number(yearFirst ? last : dateOrder === 'DMY' ? first : middle);
    const [, hours, minutes, seconds = '00', period] = message.clock.match(clockParts) ?? [];
    const hour = Number(hours);
    const wallHour = period ? (hour % 12) + (period.toLowerCase() === 'p' ? 12 : 0) : hour;
    const pad = (value: number) => String(value).padStart(2, '0');
    const dateKey = `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
    const wallTime = `${dateKey} ${pad(wallHour)}:${minutes}:${seconds}`;
    const wall = dayjs.utc(wallTime, format, true);
    if (!wall.isValid() || (period && (hour < 1 || hour > 12))) {
      throw new ChatExportError(`Invalid timestamp on line ${message.line}.`);
    }

    // Treat the wall-clock fields as UTC temporarily, then test offsets on
    // both sides of that date. Round-tripping distinguishes gaps and overlaps.
    let offsets = offsetsByDay.get(dateKey);
    if (!offsets) {
      offsets = [
        ...new Set(
          [wall.subtract(1, 'day'), wall, wall.add(1, 'day')].map((instant) =>
            instant.tz(timeZone).utcOffset(),
          ),
        ),
      ];
      offsetsByDay.set(dateKey, offsets);
    }
    if (offsets.length === 1) {
      yield {
        authorPseudo: message.authorPseudo,
        body: message.body,
        sentAt: wall.subtract(offsets[0], 'minute').toISOString(),
      };
      continue;
    }
    const instants = offsets
      .map((offset) => wall.subtract(offset, 'minute'))
      .filter((instant) => instant.tz(timeZone).format(format) === wallTime)
      .sort((a, b) => a.valueOf() - b.valueOf());
    const instant = overlap === 'later' ? instants[instants.length - 1] : instants[0];
    if (!instant) {
      throw new ChatExportError(`Timestamp on line ${message.line} does not exist in ${timeZone}.`);
    }
    yield { authorPseudo: message.authorPseudo, body: message.body, sentAt: instant.toISOString() };
  }
}
