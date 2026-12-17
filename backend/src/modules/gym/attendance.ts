// Check-ins and workout eligibility must roll over at the same midnight,
// even when the server or the member's device is in a different time zone.
const attendanceDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

export function gymAttendanceDate(): string {
  return attendanceDay.format(new Date());
}
