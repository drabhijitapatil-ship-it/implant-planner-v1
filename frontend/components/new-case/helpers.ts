import React from 'react';

// "HH:MM" (24h) -> "10:00 AM" — used by the open-scheduling-mode picker to
// show existing bookings in a readable form.
export const formatTimeLabelLocal = (t: string): string => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
  if (!m) return t;
  let h = parseInt(m[1], 10);
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m[2]} ${suffix}`;
};

/** FastAPI returns `detail` as an array of objects on 422 validation errors;
 * Alert.alert needs a plain string. */
export const apiErrorText = (err: any, fallback: string): string => {
  const d = err?.response?.data?.detail;
  if (typeof d === "string" && d) return d;
  if (Array.isArray(d) && d.length) {
    return d
      .map((e: any) =>
        typeof e === "string"
          ? e
          : `${(e?.loc || []).filter((l: any) => l !== "body").join(" › ")}: ${e?.msg || ""}`,
      )
      .join("\n");
  }
  return err?.message || fallback;
};
