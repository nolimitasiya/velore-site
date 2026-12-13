export function parseDemoDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Invalid demo date format.");
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error("Invalid demo calendar date.");
  }

  return date;
}

export function formatDemoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getDemoMonthDays(month: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error("Invalid demo month format.");
  }

  const date = parseDemoDate(`${month}-01`);
  const days: string[] = [];

  while (formatDemoDate(date).slice(0, 7) === month) {
    days.push(formatDemoDate(date));
    date.setUTCDate(date.getUTCDate() + 1);
  }

  return days;
}

export function getDemoDateRange(
  from: string,
  to: string,
): string[] {
  const current = parseDemoDate(from);
  const end = parseDemoDate(to);

  if (current.getTime() > end.getTime()) {
    throw new Error("Invalid demo date range.");
  }

  const dates: string[] = [];

  while (current.getTime() <= end.getTime()) {
    dates.push(formatDemoDate(current));
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return dates;
}
