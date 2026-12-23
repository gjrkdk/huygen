import { CalendarUnavailable } from "@huygen/domain";

export function unlessUnreadable<Result, Otherwise>(read: () => Result, otherwise: Otherwise): Result | Otherwise {
  try {
    return read();
  } catch (error) {
    if (error instanceof CalendarUnavailable) throw error;
    return otherwise;
  }
}
