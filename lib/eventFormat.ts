/** "Sat, Jan 10 · 11:00 AM" in the viewer's own time zone. */
export function formatEventWhen(startsAt?: string | null, endsAt?: string | null): string {
  if (!startsAt) return '';
  const s = new Date(startsAt);
  if (Number.isNaN(s.getTime())) return '';
  const day = s.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  let out = `${day} · ${time(s)}`;
  if (endsAt) {
    const e = new Date(endsAt);
    if (!Number.isNaN(e.getTime()) && e.getTime() > s.getTime() && e.toDateString() === s.toDateString()) {
      out += ` – ${time(e)}`;
    }
  }
  return out;
}
