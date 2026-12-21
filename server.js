import express from 'express';
import cookieParser from 'cookie-parser';
import { get, all, run, transaction } from './db.js';
import catalogRouter from './catalog.js';
import { getRecommendations } from './recommendations.js';
import { HttpError, sendError } from './tmdb.js';

const PORT = Number(process.env.PORT) || 3000;
const JELLYFIN_URL = (process.env.JELLYFIN_URL || '').replace(/\/+$/, '');
const SESSION_SECRET = process.env.SESSION_SECRET;

const missingConfig = [];
if (!JELLYFIN_URL) missingConfig.push('JELLYFIN_URL');
if (!SESSION_SECRET) missingConfig.push('SESSION_SECRET');
if (missingConfig.length > 0) {
  console.error(`Missing required environment variable(s): ${missingConfig.join(', ')}`);
  process.exit(1);
}

const COOKIE_NAME = 'ourtv_session';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_NOTES_LENGTH = 20000;
const DATE_KEYS = ['planned', 'inProgress', 'finished', 'dropped'];
const STATES = ['planned', 'in_progress', 'finished', 'dropped'];
const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use(cookieParser(SESSION_SECRET));

// ---------------------------------------------------------------------------
// Small validation and state helpers
// ---------------------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireObjectBody(req) {
  if (!isPlainObject(req.body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return req.body;
}

function parsePositiveInteger(value, name) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new HttpError(400, `${name} must be a positive integer`);
  }
  return value;
}

function parsePathId(value, name) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new HttpError(400, `${name} must be a positive integer`);
  }
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new HttpError(400, `${name} must be a positive integer`);
  }
  return id;
}

function parseIdList(value, name, { allowEmpty = false } = {}) {
  if (!Array.isArray(value)) {
    throw new HttpError(400, `${name} must be an array of positive integers`);
  }
  const ids = [];
  for (const [index, item] of value.entries()) {
    if (!Number.isInteger(item) || item <= 0) {
      throw new HttpError(400, `${name}[${index}] must be a positive integer`);
    }
    if (!ids.includes(item)) ids.push(item);
  }
  if (!allowEmpty && ids.length === 0) {
    throw new HttpError(400, `${name} must not be empty`);
  }
  return ids;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function parseDate(value, name) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, `${name} must be a YYYY-MM-DD date`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, `${name} must be a valid calendar date`);
  }
  return value;
}

function parseDateFields(input, prefix = '') {
  if (!isPlainObject(input)) {
    throw new HttpError(
      400,
      prefix ? `${prefix} must be an object` : 'Request body must be an object containing date fields',
    );
  }
  const fields = {};
  for (const [key, value] of Object.entries(input)) {
    if (!DATE_KEYS.includes(key)) {
      throw new HttpError(400, `${prefix ? `${prefix}.` : ''}${key} is not a valid date field`);
    }
    const label = `${prefix ? `${prefix}.` : ''}${key}`;
    fields[key] = value === null ? null : parseDate(value, label);
  }
  return fields;
}

function parseState(value) {
  if (!STATES.includes(value)) {
    throw new HttpError(400, `state must be one of: ${STATES.join(', ')}`);
  }
  return value;
}

function parseRating(value) {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 10) {
    throw new HttpError(400, 'rating must be a number between 1 and 10 or null');
  }
  return value;
}

function parseNotes(value) {
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new HttpError(400, 'notes must be a string or null');
  }
  if (value.length > MAX_NOTES_LENGTH) {
    throw new HttpError(400, `notes must be at most ${MAX_NOTES_LENGTH} characters`);
  }
  return value;
}

function datesFromRow(row) {
  return {
    planned: row.planned_date,
    inProgress: row.in_progress_date,
    finished: row.finished_date,
    dropped: row.dropped_date,
  };
}

function deriveState(dates) {
  if (dates.finished) return 'finished';
  if (dates.dropped) return 'dropped';
  if (dates.inProgress) return 'in_progress';
  return 'planned';
}

function validateWatchDates(dates) {
  if (!dates.planned && !dates.inProgress) {
    throw new HttpError(400, 'A watch requires a planned or in-progress date');
  }
  if (dates.finished && dates.dropped) {
    throw new HttpError(400, 'A watch cannot be both finished and dropped');
  }

  const milestones = [];
  if (dates.planned) milestones.push(['planned', dates.planned]);
  if (dates.inProgress) milestones.push(['in progress', dates.inProgress]);
  if (dates.finished) milestones.push(['finished', dates.finished]);
  else if (dates.dropped) milestones.push(['dropped', dates.dropped]);

  for (let i = 1; i < milestones.length; i += 1) {
    if (milestones[i - 1][1] > milestones[i][1]) {
      throw new HttpError(
        400,
        `${milestones[i][0]} date cannot be before ${milestones[i - 1][0]} date`,
      );
    }
  }
  return dates;
}

function applyState(current, state, date) {
  let next;
  switch (state) {
    case 'planned':
      next = { planned: date, inProgress: null, finished: null, dropped: null };
      break;
    case 'in_progress':
      next = { planned: current.planned, inProgress: date, finished: null, dropped: null };
      break;
    case 'finished':
      next = {
        planned: current.planned ?? (current.inProgress ? null : date),
        inProgress: current.inProgress,
        finished: date,
        dropped: null,
      };
      break;
    case 'dropped':
      next = {
        planned: current.planned ?? (current.inProgress ? null : date),
        inProgress: current.inProgress,
        dropped: date,
        finished: null,
      };
      break;
  }
  return validateWatchDates(next);
}

function initialDates(state, date, supplied) {
  let base;
  switch (state) {
    case 'planned':
      base = { planned: date, inProgress: null, finished: null, dropped: null };
      break;
    case 'finished':
      base = { planned: null, inProgress: null, finished: date, dropped: null };
      break;
    case 'dropped':
      base = { planned: null, inProgress: null, finished: null, dropped: date };
      break;
    default:
      base = { planned: null, inProgress: date, finished: null, dropped: null };
  }

  const merged = { ...base, ...supplied };
  if ((state === 'finished' || state === 'dropped') && !merged.planned && !merged.inProgress) {
    merged.planned = date;
  }
  validateWatchDates(merged);

  const actualState = deriveState(merged);
  if (actualState !== state) {
    throw new HttpError(
      400,
      `Provided dates produce state "${actualState}" instead of "${state}"`,
    );
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

function publicUser(row) {
  return {
    id: row.id,
    jellyfinUserId: row.jellyfin_user_id,
    displayName: row.display_name,
  };
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
}

function setSessionCookie(res, user) {
  res.cookie(
    COOKIE_NAME,
    { userId: user.id, exp: Date.now() + SESSION_MS },
    { ...cookieOptions(), signed: true, maxAge: SESSION_MS },
  );
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

async function authenticateWithJellyfin(username, password) {
  let response;
  let text;
  try {
    response = await fetch(`${JELLYFIN_URL}/Users/AuthenticateByName`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        accept: 'application/json',
        Authorization:
          'MediaBrowser Client="Our TV", Device="Our TV", DeviceId="tvtrack", Version="1.0.0"',
      },
      body: JSON.stringify({ Username: username, Pw: password }),
      signal: AbortSignal.timeout(10_000),
    });
    text = await response.text();
  } catch (err) {
    console.error(`Jellyfin request failed: ${err?.name === 'TimeoutError' ? 'timeout' : err?.message || err}`);
    throw new HttpError(502, 'Jellyfin request failed');
  }

  if (response.status === 401 || response.status === 403) {
    throw new HttpError(401, 'Invalid Jellyfin credentials');
  }
  if (!response.ok) {
    console.error(`Jellyfin login failed (${response.status})`);
    throw new HttpError(502, 'Jellyfin request failed');
  }

  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  const jellyfinId = data?.User?.Id;
  const displayName = data?.User?.Name;
  if (typeof jellyfinId !== 'string' || jellyfinId === '' || typeof displayName !== 'string' || displayName === '') {
    throw new HttpError(502, 'Jellyfin returned an invalid user');
  }
  return { jellyfinId, displayName };
}

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

app.post('/api/auth/login', async (req, res) => {
  const body = requireObjectBody(req);
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (username === '' || password === '') {
    throw new HttpError(400, 'username and password are required');
  }

  const { jellyfinId, displayName } = await authenticateWithJellyfin(username, password);
  run(
    `INSERT INTO users (jellyfin_user_id, display_name)
     VALUES (?, ?)
     ON CONFLICT(jellyfin_user_id) DO UPDATE SET
       display_name = excluded.display_name,
       updated_at = ${NOW_SQL}`,
    jellyfinId,
    displayName,
  );
  const user = get('SELECT * FROM users WHERE jellyfin_user_id = ?', jellyfinId);
  setSessionCookie(res, user);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.status(204).end();
});

app.use('/api', (req, res, next) => {
  const session = req.signedCookies?.[COOKIE_NAME];
  if (
    !isPlainObject(session) ||
    !Number.isInteger(session.userId) ||
    typeof session.exp !== 'number' ||
    session.exp <= Date.now()
  ) {
    clearSessionCookie(res);
    return res.status(401).json({ error: 'Authentication required' });
  }

  const row = get('SELECT * FROM users WHERE id = ?', session.userId);
  if (!row) {
    clearSessionCookie(res);
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.user = publicUser(row);
  next();
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/users', (req, res) => {
  const users = all(
    'SELECT id, display_name FROM users ORDER BY display_name COLLATE NOCASE, id',
  ).map((row) => ({ id: row.id, displayName: row.display_name }));
  res.json({ users });
});

// ---------------------------------------------------------------------------
// Catalog (search and TMDB details)
// ---------------------------------------------------------------------------

app.use('/api', catalogRouter);

// ---------------------------------------------------------------------------
// Watch records
// ---------------------------------------------------------------------------

const WATCH_SELECT = `
  SELECT w.id, w.created_by_user_id, w.planned_date, w.in_progress_date,
         w.finished_date, w.dropped_date, w.created_at, w.updated_at,
         m.media_type, m.tmdb_id
  FROM watch_records w
  JOIN media m ON m.id = w.media_id
`;

function getWatchRow(id) {
  return get(`${WATCH_SELECT} WHERE w.id = ?`, id);
}

function isParticipant(watchId, userId) {
  return Boolean(
    get('SELECT 1 AS ok FROM watch_participants WHERE watch_id = ? AND user_id = ?', watchId, userId),
  );
}

function requireWatchForUser(rawId, userId) {
  const id = parsePathId(rawId, 'id');
  const row = getWatchRow(id);
  if (!row || !isParticipant(id, userId)) {
    throw new HttpError(404, 'Watch not found');
  }
  return row;
}

function serializeWatch(row) {
  const dates = datesFromRow(row);
  const participants = all(
    `SELECT p.user_id, u.display_name, p.rating, p.notes, p.added_at, p.updated_at
     FROM watch_participants p
     JOIN users u ON u.id = p.user_id
     WHERE p.watch_id = ?
     ORDER BY p.user_id`,
    row.id,
  ).map((p) => ({
    userId: p.user_id,
    displayName: p.display_name,
    rating: p.rating,
    notes: p.notes,
    addedAt: p.added_at,
    updatedAt: p.updated_at,
  }));

  return {
    id: row.id,
    media: { type: row.media_type, id: row.tmdb_id },
    state: deriveState(dates),
    dates,
    createdBy: row.created_by_user_id,
    participants,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function assertUsersExist(userIds) {
  if (userIds.length === 0) return;
  const placeholders = userIds.map(() => '?').join(', ');
  const found = new Set(
    all(`SELECT id FROM users WHERE id IN (${placeholders})`, ...userIds).map((row) => row.id),
  );
  const missing = userIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new HttpError(400, `Unknown user ID(s): ${missing.join(', ')}`);
  }
}

function updateWatchDates(watchId, dates) {
  run(
    `UPDATE watch_records
     SET planned_date = ?, in_progress_date = ?, finished_date = ?, dropped_date = ?,
         updated_at = ${NOW_SQL}
     WHERE id = ?`,
    dates.planned,
    dates.inProgress,
    dates.finished,
    dates.dropped,
    watchId,
  );
}

app.get('/api/watches', (req, res) => {
  const rows = all(
    `${WATCH_SELECT}
     JOIN watch_participants p ON p.watch_id = w.id
     WHERE p.user_id = ?
     ORDER BY w.updated_at DESC, w.id DESC`,
    req.user.id,
  );
  res.json({ watches: rows.map(serializeWatch) });
});

app.post('/api/watches', (req, res) => {
  const body = requireObjectBody(req);
  if (body.type !== 'movie' && body.type !== 'tv') {
    throw new HttpError(400, 'type must be "movie" or "tv"');
  }
  const tmdbId = parsePositiveInteger(body.id, 'id');
  const state = body.state === undefined ? 'planned' : parseState(body.state);
  const date = body.date === undefined ? today() : parseDate(body.date, 'date');
  const suppliedDates = body.dates === undefined ? {} : parseDateFields(body.dates, 'dates');
  const dates = initialDates(state, date, suppliedDates);

  const requestedParticipants = body.participants === undefined
    ? []
    : parseIdList(body.participants, 'participants', { allowEmpty: true });
  const participantIds = [req.user.id, ...requestedParticipants.filter((id) => id !== req.user.id)];
  assertUsersExist(participantIds);

  const rating = body.rating === undefined ? null : parseRating(body.rating);
  const notes = body.notes === undefined ? null : parseNotes(body.notes);

  const watchId = transaction(() => {
    run(
      `INSERT INTO media (media_type, tmdb_id) VALUES (?, ?)
       ON CONFLICT(media_type, tmdb_id) DO NOTHING`,
      body.type,
      tmdbId,
    );
    const media = get('SELECT id FROM media WHERE media_type = ? AND tmdb_id = ?', body.type, tmdbId);
    const result = run(
      `INSERT INTO watch_records
         (media_id, created_by_user_id, planned_date, in_progress_date, finished_date, dropped_date)
       VALUES (?, ?, ?, ?, ?, ?)`,
      media.id,
      req.user.id,
      dates.planned,
      dates.inProgress,
      dates.finished,
      dates.dropped,
    );
    const newWatchId = Number(result.lastInsertRowid);
    for (const userId of participantIds) {
      run(
        'INSERT INTO watch_participants (watch_id, user_id, rating, notes) VALUES (?, ?, ?, ?)',
        newWatchId,
        userId,
        userId === req.user.id ? rating : null,
        userId === req.user.id ? notes : null,
      );
    }
    return newWatchId;
  });

  res.status(201).json({ watch: serializeWatch(getWatchRow(watchId)) });
});

app.get('/api/watches/:id', (req, res) => {
  const watch = requireWatchForUser(req.params.id, req.user.id);
  res.json({ watch: serializeWatch(watch) });
});

app.put('/api/watches/:id/state', (req, res) => {
  const watch = requireWatchForUser(req.params.id, req.user.id);
  const body = requireObjectBody(req);
  const state = parseState(body.state);
  const date = body.date === undefined ? today() : parseDate(body.date, 'date');
  const dates = applyState(datesFromRow(watch), state, date);
  updateWatchDates(watch.id, dates);
  res.json({ watch: serializeWatch(getWatchRow(watch.id)) });
});

app.patch('/api/watches/:id/dates', (req, res) => {
  const watch = requireWatchForUser(req.params.id, req.user.id);
  const patch = parseDateFields(req.body, '');
  if (Object.keys(patch).length === 0) {
    throw new HttpError(400, 'At least one date field is required');
  }

  const current = datesFromRow(watch);
  const merged = { ...current, ...patch };
  validateWatchDates(merged);
  const before = deriveState(current);
  const after = deriveState(merged);
  if (after !== before) {
    throw new HttpError(
      400,
      `Changing these dates would change the state from "${before}" to "${after}"; use PUT /api/watches/:id/state`,
    );
  }

  updateWatchDates(watch.id, merged);
  res.json({ watch: serializeWatch(getWatchRow(watch.id)) });
});

app.patch('/api/watches/:id/me', (req, res) => {
  const watch = requireWatchForUser(req.params.id, req.user.id);
  const body = requireObjectBody(req);
  const hasRating = Object.hasOwn(body, 'rating');
  const hasNotes = Object.hasOwn(body, 'notes');
  if (!hasRating && !hasNotes) {
    throw new HttpError(400, 'rating or notes is required');
  }

  const fields = [];
  const params = [];
  if (hasRating) {
    fields.push('rating = ?');
    params.push(parseRating(body.rating));
  }
  if (hasNotes) {
    fields.push('notes = ?');
    params.push(parseNotes(body.notes));
  }
  fields.push(`updated_at = ${NOW_SQL}`);

  run(
    `UPDATE watch_participants SET ${fields.join(', ')} WHERE watch_id = ? AND user_id = ?`,
    ...params,
    watch.id,
    req.user.id,
  );
  res.json({ watch: serializeWatch(getWatchRow(watch.id)) });
});

app.post('/api/watches/:id/participants', (req, res) => {
  const watch = requireWatchForUser(req.params.id, req.user.id);
  const body = requireObjectBody(req);
  const userIds = parseIdList(body.userIds, 'userIds');
  assertUsersExist(userIds);

  transaction(() => {
    for (const userId of userIds) {
      run(
        'INSERT OR IGNORE INTO watch_participants (watch_id, user_id) VALUES (?, ?)',
        watch.id,
        userId,
      );
    }
  });
  res.json({ watch: serializeWatch(getWatchRow(watch.id)) });
});

app.delete('/api/watches/:id/participants/:userId', (req, res) => {
  const watch = requireWatchForUser(req.params.id, req.user.id);
  const userId = parsePathId(req.params.userId, 'userId');
  if (!isParticipant(watch.id, userId)) {
    throw new HttpError(404, 'Participant not found');
  }

  const deleted = transaction(() => {
    run('DELETE FROM watch_participants WHERE watch_id = ? AND user_id = ?', watch.id, userId);
    const remaining = get(
      'SELECT COUNT(*) AS count FROM watch_participants WHERE watch_id = ?',
      watch.id,
    ).count;
    if (remaining === 0) {
      run('DELETE FROM watch_records WHERE id = ?', watch.id);
      return true;
    }
    return false;
  });

  res.json({ watch: deleted ? null : serializeWatch(getWatchRow(watch.id)) });
});

app.delete('/api/watches/:id', (req, res) => {
  const watch = requireWatchForUser(req.params.id, req.user.id);
  run('DELETE FROM watch_records WHERE id = ?', watch.id);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Recommendations
// ---------------------------------------------------------------------------

app.post('/api/recommendations', async (req, res) => {
  const body = requireObjectBody(req);
  const scope = body.scope === undefined ? 'individual' : body.scope;
  if (scope !== 'individual' && scope !== 'shared') {
    throw new HttpError(400, 'scope must be "individual" or "shared"');
  }
  const watchIds = body.watchIds === undefined ? undefined : parseIdList(body.watchIds, 'watchIds');

  const rows = all(
    `SELECT w.id AS watch_id, m.media_type, m.tmdb_id, p.rating AS my_rating,
            (SELECT COUNT(*) FROM watch_participants wp WHERE wp.watch_id = w.id) AS participant_count,
            (SELECT AVG(wp.rating) FROM watch_participants wp
             WHERE wp.watch_id = w.id AND wp.rating IS NOT NULL) AS shared_rating
     FROM watch_participants p
     JOIN watch_records w ON w.id = p.watch_id
     JOIN media m ON m.id = w.media_id
     WHERE p.user_id = ?
     ORDER BY w.id ASC`,
    req.user.id,
  );
  const rowsById = new Map(rows.map((row) => [row.watch_id, row]));

  let selected;
  if (watchIds !== undefined) {
    const invalid = watchIds.filter((id) => {
      const row = rowsById.get(id);
      return !row || (scope === 'shared' && row.participant_count <= 1);
    });
    if (invalid.length > 0) {
      throw new HttpError(400, `Invalid watchIds for this scope: ${invalid.join(', ')}`);
    }
    selected = watchIds.map((id) => rowsById.get(id));
  } else {
    selected = rows.filter((row) => scope === 'individual' || row.participant_count > 1);
  }

  // Individual scope uses only the caller's own rating; shared scope uses the
  // average of every non-null participant rating on the watch.
  const ratingForScope = (row) => (scope === 'shared' ? row.shared_rating : row.my_rating);
  const ignoredUnrated = selected
    .filter((row) => ratingForScope(row) === null)
    .map((row) => ({ watchId: row.watch_id, type: row.media_type, id: row.tmdb_id }));
  const rated = selected
    .filter((row) => ratingForScope(row) !== null)
    .sort((a, b) => a.watch_id - b.watch_id);

  // Rewatches can duplicate a title; the most recent rated watch record wins.
  const uniqueSeeds = new Map();
  for (const row of rated) {
    uniqueSeeds.set(`${row.media_type}:${row.tmdb_id}`, {
      type: row.media_type,
      id: row.tmdb_id,
      rating: ratingForScope(row),
    });
  }
  const seeds = [...uniqueSeeds.values()];

  const result = await getRecommendations(seeds, {
    limit: body.limit,
    language: body.language,
  });
  res.json({ ...result, ignoredUnrated });
});

// ---------------------------------------------------------------------------

app.use(express.static(`${import.meta.dirname}/dist`));

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err, req, res, next) => {
  sendError(res, err);
});

app.listen(PORT, () => {
  console.log(`Our TV listening on http://localhost:${PORT}`);
});
