import { CalendarUnavailable } from "@huygen/domain";
import type ICAL from "ical.js";

export const unreadableLineMarker = "x-huygen-unreadable-line";

export function hasUnreadableLine(component: ICAL.Component) {
  return component.hasProperty(unreadableLineMarker);
}

export function unlessUnreadable<Result, Otherwise>(read: () => Result, otherwise: Otherwise): Result | Otherwise {
  try {
    return read();
  } catch (error) {
    if (error instanceof CalendarUnavailable) throw error;
    return otherwise;
  }
}
