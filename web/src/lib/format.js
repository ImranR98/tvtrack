export const STATE_LIST = [
  { value: 'planned', label: 'Planned', dateKey: 'planned', dateLabel: 'Planned' },
  { value: 'in_progress', label: 'In progress', dateKey: 'inProgress', dateLabel: 'Started' },
  { value: 'finished', label: 'Finished', dateKey: 'finished', dateLabel: 'Finished' },
  { value: 'dropped', label: 'Dropped', dateKey: 'dropped', dateLabel: 'Dropped' },
];

export const STATE_MAP = Object.fromEntries(STATE_LIST.map((state) => [state.value, state]));

export const DATE_FIELDS = [
  { key: 'planned', label: 'Planned', inputLabel: 'Planned date' },
  { key: 'inProgress', label: 'Started', inputLabel: 'Started date' },
  { key: 'finished', label: 'Finished', inputLabel: 'Finished date' },
  { key: 'dropped', label: 'Dropped', inputLabel: 'Dropped date' },
];

export function mediaKey(type, id) {
  return `${type}:${id}`;
}

export function ownParticipant(watch, userId) {
  return watch.participants.find((participant) => participant.userId === userId) ?? null;
}

export function activityDate(watch) {
  return (
    watch.dates.finished ||
    watch.dates.dropped ||
    watch.dates.inProgress ||
    watch.dates.planned ||
    ''
  );
}

export function formatDate(value, { month = 'short', day = 'numeric', year = 'numeric' } = {}) {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', { month, day, year, timeZone: 'UTC' }).format(date);
}

export function formatYear(value) {
  return value ? String(value).slice(0, 4) : '';
}

function monthLabel(key) {
  if (key === 'unknown') return 'Unknown date';
  const [year, month] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function sortByActivity(watches) {
  return [...watches].sort((a, b) => {
    const dateA = activityDate(a);
    const dateB = activityDate(b);
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    return b.id - a.id;
  });
}

export function groupWatches(watches) {
  const groups = [];
  for (const watch of sortByActivity(watches)) {
    const date = activityDate(watch);
    const key = date ? date.slice(0, 7) : 'unknown';
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      group = { key, label: monthLabel(key), items: [] };
      groups.push(group);
    }
    group.items.push(watch);
  }
  return groups;
}

export function formatRating(value) {
  if (value === null || value === undefined) return '';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map((part) => part[0].toUpperCase()).join('');
}

export function formatRuntime(minutes) {
  if (!minutes || minutes <= 0) return '';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

export function todayLocalDate() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}
