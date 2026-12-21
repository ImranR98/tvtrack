# Our TV

A small collaborative movie and TV watch journal for the household. The app is branded **Our TV**; the repository, container image, and deployment resources keep the technical identifier `tvtrack`.

- Single Node.js/Express backend with SQLite and a Svelte 5 + Vite web interface served by the same process.
- Users authenticate through Jellyfin; the app keeps no passwords or local accounts.
- Movies and TV shows are referenced by TMDB ID. Search, catalog details, and recommendations are provided internally by `catalog.js`, `recommendations.js`, and `tmdb.js`.
- Watch records can be shared with other local users, have four milestone dates, and carry personal ratings and notes per participant.
- The UI includes a Jellyfin login screen, a chronological and filterable history journal, add/edit watch dialogs, TMDB detail and episode views, and a granular recommendations view.

## Setup

Requires Node.js 22.13+ (for built-in `node:sqlite` and `--env-file-if-exists`).

```bash
npm install
cp .env.example .env
# Set TMDB_TOKEN (or TMDB_API_KEY), JELLYFIN_URL, and SESSION_SECRET in .env
npm run build
npm start
```

Open `http://localhost:3000` (or your configured `PORT`). `npm run build` compiles the Svelte frontend into `dist/`, which Express serves alongside the API.

### Container

```bash
docker build -t tvtrack .
docker run --rm -p 3000:3000 \
  -e TMDB_API_KEY=your-v3-api-key \
  -e JELLYFIN_URL=http://jellyfin:8096 \
  -e SESSION_SECRET="$(openssl rand -hex 32)" \
  -v tvtrack-data:/data \
  tvtrack
```

The image runs as the non-root `node` user and stores SQLite under `/data/tvtrack.db`. On NFS-backed volumes set `SQLITE_JOURNAL_MODE=DELETE` to avoid WAL shared-memory files.

### Development

Run the API and Vite dev server in two terminals:

```bash
npm run dev:server   # Express on http://localhost:3000, auto-restarts on changes
npm run dev:web      # Vite on http://localhost:5173
```

Open `http://localhost:5173`. Vite proxies `/api` to `http://localhost:3000`; set `API_PROXY_TARGET` if the backend runs elsewhere. The built frontend uses hash routes (`#/`, `#/watch/:id`, `#/recommendations`), so no server catch-all is required.

### Web interface source

```text
web/
├── index.html
├── svelte.config.js
└── src/
    ├── main.js
    ├── App.svelte             # auth bootstrap, header/nav, hash routing
    ├── app.css                # design tokens, shared controls, dialogs, responsive styles
    ├── lib/
    │   ├── api.js             # fetch wrapper and API calls
    │   ├── catalog.js         # cached title/season loading and watch hydration
    │   ├── format.js          # state metadata, dates, sorting, grouping
    │   └── state.svelte.js    # session, watch list, recommendation state
    └── components/
        ├── Login.svelte
        ├── HistoryView.svelte
        ├── WatchCard.svelte
        ├── WatchDetail.svelte
        ├── WatchForm.svelte
        ├── RecommendationsView.svelte
        └── Stars.svelte
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `TMDB_TOKEN` | one of these required | TMDB API Read Access Token, sent as a Bearer token |
| `TMDB_API_KEY` | one of these required | TMDB v3 API key, sent as `?api_key=`; used when `TMDB_TOKEN` is unset |
| `JELLYFIN_URL` | required | Jellyfin server base URL, e.g. `http://localhost:8096` |
| `SESSION_SECRET` | required | Secret used to sign session cookies |
| `PORT` | `3000` | HTTP port |
| `DATABASE_PATH` | `./data/tvtrack.db` | SQLite file path; parent directories are created automatically |
| `SQLITE_JOURNAL_MODE` | `WAL` | SQLite journal mode; use `DELETE` on NFS |
| `NODE_ENV` | unset | `production` marks cookies `Secure` |
| `TMDB_BASE_URL` | `https://api.themoviedb.org/3` | Optional TMDB base URL override |

## Authentication

`POST /api/auth/login` accepts `{ "username", "password" }`, authenticates against Jellyfin's `/Users/AuthenticateByName`, upserts a local user row, and sets a signed, HttpOnly session cookie. Jellyfin passwords and access tokens are never stored.

- `POST /api/auth/logout` clears the cookie.
- `GET /api/auth/me` returns the current user.
- `GET /api/users` lists local users for choosing co-watchers.

A user is added to the local `users` table on their first login, so co-watchers must have logged in at least once before they can be selected. Every `/api` route except login/logout requires a valid session cookie.

## API overview

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Liveness check |
| `POST /api/auth/login` | Log in through Jellyfin |
| `POST /api/auth/logout` | Clear session cookie |
| `GET /api/auth/me` | Current user |
| `GET /api/users` | Local users |
| `GET /api/search?q=&page=&language=` | Search TMDB movies and TV shows |
| `GET /api/movie/:id` | Raw TMDB movie details with shared basic fields |
| `GET /api/tv/:id` | Raw TMDB TV details with shared basic fields |
| `GET /api/tv/:id/season/:seasonNumber` | Raw TMDB season details and episodes |
| `GET /api/watches` | Current user's watch history |
| `POST /api/watches` | Add a watch record |
| `GET /api/watches/:id` | One watch record |
| `PUT /api/watches/:id/state` | Change state |
| `PATCH /api/watches/:id/dates` | Backfill or correct dates without changing state |
| `PATCH /api/watches/:id/me` | Update own rating and notes |
| `POST /api/watches/:id/participants` | Add co-watchers |
| `DELETE /api/watches/:id/participants/:userId` | Remove a co-watcher |
| `DELETE /api/watches/:id` | Delete the watch record |
| `POST /api/recommendations` | Generate recommendations |

Catalog responses keep raw TMDB fields and add canonical basics (`type`, `title`, `date`, `overview`, `vote_average`, `vote_count`, `posterUrl`, `backdropUrl`). Watch responses contain only the media reference (`media: { type, id }`); display metadata is fetched from the catalog routes.

## Watch records

A watch record is one viewing (or planned viewing) of a movie or TV show by one or more users. The same user can have multiple watch records for the same title, for example a solo viewing and a later shared one.

```json
{
  "id": 12,
  "media": { "type": "movie", "id": 27205 },
  "state": "finished",
  "dates": {
    "planned": "2026-12-01",
    "inProgress": "2026-12-02",
    "finished": "2026-12-03",
    "dropped": null
  },
  "createdBy": 1,
  "participants": [
    {
      "userId": 1,
      "displayName": "Alice",
      "rating": 9,
      "notes": "Still holds up.",
      "addedAt": "2026-12-01T10:00:00.000Z",
      "updatedAt": "2026-12-03T20:00:00.000Z"
    }
  ],
  "createdAt": "2026-12-01T10:00:00.000Z",
  "updatedAt": "2026-12-03T20:00:00.000Z"
}
```

State is derived from the dates:

- finished if `finished` is set,
- dropped if `dropped` is set,
- in progress if `inProgress` is set,
- planned otherwise.

Date rules enforced by application validation and SQLite `CHECK` constraints:

- At least one of `planned` or `inProgress` is required.
- `finished` and `dropped` cannot both be set.
- Dates must be chronological: `planned <= inProgress <= finished|dropped`. Equal dates are allowed.
- Dates are plain `YYYY-MM-DD` calendar dates.

### Create

```bash
curl -X POST http://localhost:3000/api/watches \
  -H 'Content-Type: application/json' \
  -b cookies.txt \
  -d '{
    "type": "movie",
    "id": 27205,
    "state": "finished",
    "date": "2026-12-03",
    "dates": { "planned": "2026-12-01", "inProgress": "2026-12-02" },
    "participants": [2],
    "rating": 9,
    "notes": "Still holds up."
  }'
```

- `type` is `movie` or `tv`; `id` is the TMDB ID.
- `state` defaults to `planned`; `date` defaults to today (UTC).
- `participants` lists other local user IDs; the creator is added automatically.
- `rating` and `notes` apply to the creator.
- Optional `dates` lets historical milestones be supplied at creation. The resulting state must equal `state`.

Without optional `dates`, `finished` and `dropped` default `planned` to the same date so the required base date exists.

### Change state

`PUT /api/watches/:id/state` accepts `{ "state": "finished", "date": "2026-12-03" }`; `date` defaults to today (UTC).

- `planned` sets `planned_date = date` and clears in-progress, finished, and dropped.
- `in_progress` sets `in_progress_date = date`, keeps planned, and clears finished/dropped.
- `finished` sets `finished_date = date`, keeps planned/in-progress, and clears dropped. If neither earlier date exists, planned is set to the same date.
- `dropped` does the same using `dropped_date`.

Any participant may change state, dates, participants, or delete the watch.

### Correct and backfill dates

`PATCH /api/watches/:id/dates` accepts any subset of `planned`, `inProgress`, `finished`, `dropped`; `null` clears a date:

```json
{ "planned": "2026-11-30", "inProgress": "2026-12-01" }
```

The resulting dates must satisfy the rules above and must keep the same derived state. Use `PUT /state` to change state. For example, a finished watch can have an earlier in-progress date added or its finished date corrected, but clearing `finished` here is rejected.

### Sharing and personal data

- `POST /api/watches/:id/participants` accepts `{ "userIds": [2, 3] }`. Existing memberships are ignored.
- `DELETE /api/watches/:id/participants/:userId` removes one membership and that user's rating/notes. If the last participant is removed, the watch record is deleted and `{ "watch": null }` is returned.
- `PATCH /api/watches/:id/me` accepts optional `rating` and `notes`; `null` clears either. It only modifies the caller's participant row.
- Ratings and notes are shared with everyone included in the watch: watch responses include every participant’s rating and notes, and the UI shows an “Everyone’s ratings & notes” section in the detail dialog plus note previews on history cards. There is no per-note privacy setting.
- `DELETE /api/watches/:id` deletes the record for everyone.
- Non-participants get `404` for watch routes.

## Recommendations

`POST /api/recommendations`:

```json
{
  "scope": "individual",
  "watchIds": [12, 14, 18],
  "limit": 20,
  "language": "en-US"
}
```

- `scope`: `individual` (default) uses the caller's watch records and each watch's seed rating is the caller's own rating. `shared` restricts to watches with more than one participant and uses the average of all non-null participant ratings on each watch as its seed rating. A shared watch is eligible when any participant has rated it, even if the caller has not.
- `watchIds`: optional granular selection; every ID must belong to the caller and fit the scope.
- Watch records with no rating for the active scope are excluded from the seeds and returned in `ignoredUnrated`.
- If the same title has multiple rated watch records in scope, the most recent one contributes the scope rating.
- `limit` is 1–50, default 20. `language` is an optional TMDB language code.

Response:

```json
{
  "recommendations": [],
  "skippedSeeds": [],
  "ignoredUnrated": [
    { "watchId": 14, "type": "movie", "id": 603 }
  ]
}
```

Seeds are rated 1–10 with 5 neutral. Each seed adds `rating - 5` to every candidate in its TMDB recommendation list. Input seeds are removed, non-positive scores are dropped, and candidates are sorted by score, best position in a liked seed's list, TMDB average rating, then vote count.

## Errors and attribution

Errors use `{ "error": "..." }` with `400` for invalid input, `401` for authentication failures, `404` for unknown routes or unavailable watches, and `502` for Jellyfin or TMDB failures.

This product uses the TMDB API but is not endorsed or certified by TMDB. TMDB's free API is for non-commercial use with attribution; commercial use requires an agreement with TMDB.
