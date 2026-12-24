import { CalendarUnavailable } from "@huygen/domain";
import type ICAL from "ical.js";

export const unreadableLine = "x-huygen-unreadable-line";

export function hasUnreadableLine(component: ICAL.Component) {
  return component.hasProperty(unreadableLine);
}

export function unlessUnreadable<Result, Otherwise>(read: () => Result, otherwise: Otherwise): Result | Otherwise {
  try {
    return read();
  } catch (error) {
    if (error instanceof CalendarUnavailable) throw error;
    return otherwise;
  }
}
