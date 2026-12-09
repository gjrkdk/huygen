const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function dayName(date: string) {
  return dayFormat.format(new Date(`${date}T00:00:00Z`)).replace(",", "");
}
