"use client";

import { useEffect, useState } from "react";

export const pad = (part: number) => String(part).padStart(2, "0");

export function localDate(moment: Date) {
  return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
}

export function useLocalToday() {
  const [today, setToday] = useState<string>();
  useEffect(() => setToday(localDate(new Date())), []);
  return today;
}
