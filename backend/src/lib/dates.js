const DAY = 24 * 60 * 60 * 1000;

export const toIsoDate = (date) => date.toISOString().slice(0, 10);

export const addDays = (isoDate, days) => toIsoDate(new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY));

export const daysAgo = (days) => addDays(toIsoDate(new Date()), -days);

export const maxDate = (a, b) => (a > b ? a : b);

export const minDate = (a, b) => (a < b ? a : b);

// Splits [start, end] into consecutive windows of at most `size` days.
export function dateWindows(start, end, size) {
  const windows = [];
  for (let from = start; from <= end; from = addDays(from, size)) {
    windows.push([from, minDate(addDays(from, size - 1), end)]);
  }
  return windows;
}
