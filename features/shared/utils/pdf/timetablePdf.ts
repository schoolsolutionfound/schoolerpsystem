import { downloadPdf } from './downloadPdf';
import { pdfDate, type PdfDoc } from './pdfDoc';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface TimetableLesson {
  /** 0 is Sunday. */
  day: number;
  period: { label: string; startTime: string; endTime: string };
  subject: string;
  /** Teacher on a class timetable, class on a teacher's. */
  with?: string;
}

/** A week on one landscape page: periods down, days across. */
export function timetableDoc(input: { name: string; title: string; week?: string; lessons: TimetableLesson[] }): PdfDoc {
  const keyOf = (p: TimetableLesson['period']) => `${p.startTime}|${p.endTime}|${p.label}`;
  const periods = [...new Map(input.lessons.map((l) => [keyOf(l.period), l.period])).entries()].sort(([a], [b]) => a.localeCompare(b));
  // Monday to Friday always, the weekend only when there are lessons.
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => (d >= 1 && d <= 5) || input.lessons.some((l) => l.day === d));
  return {
    fileName: `Timetable ${input.name}`,
    title: input.title,
    detail: [input.name, input.week ? `Week of ${pdfDate(input.week)}` : ''].filter(Boolean).join(' · '),
    landscape: true,
    tables: [
      {
        columns: [{ label: 'Period', bold: true }, ...days.map((d) => ({ label: DAYS[d], wide: true }))],
        rows: periods.map(([key, p]) => [
          [p.label, [p.startTime, p.endTime].filter(Boolean).join(' – ')].filter(Boolean).join('\n'),
          ...days.map((d) =>
            input.lessons
              .filter((l) => l.day === d && keyOf(l.period) === key)
              .map((l) => [l.subject, l.with].filter(Boolean).join('\n'))
              .join('\n')
          ),
        ]),
        empty: 'No periods yet.',
      },
    ],
  };
}

export const downloadTimetable = (input: Parameters<typeof timetableDoc>[0]) => downloadPdf(timetableDoc(input));
