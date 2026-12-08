# NavGuard

NavGuard is a safety-first navigation app that combines intelligent route planning with account-scoped hazard reports. Signed-in users can plan routes, avoid their own reported obstacles such as flooding, debris, and road damage via Dijkstra/OSRM detours, attach photos and GPS coordinates, and monitor weather advisories.

## Highlights

- **Pure React SPA** with modern component architecture, clean state hooks, and high-performance rendering
- **Tailwind CSS Design System** featuring glassmorphism, responsive floating cards, and polished Dark / Light theme switching
- **Interactive OpenStreetMap Map** with Leaflet: custom SVG pin markers, 100m hazard danger-zone circles, and route polylines
- **Intelligent Detour Engine**: Dijkstra / Yen's k-shortest-path fallback and OSRM alternatives that detect and avoid the signed-in user's reported hazards
- **Turn-by-Turn Navigation HUD & Drive Simulator**: Live step-by-step guidance, digital speedometer, and animated vehicle traversal
- **Text-to-Speech Voice Guidance**: Built-in voice assistant alerting drivers of hazards and maneuvers in real time
- **Emergency SOS Safe Haven Finder**: Uses the device's current GPS fix to find nearby hospitals, police stations, and fire stations from OpenStreetMap, then calculates a safe route to a selected facility
- **India-only Navigation**: Address search and route planning are restricted to India; the server rejects endpoints or road paths that leave the country
- **Saved Places & Routes**: Keep account-scoped places and photos in MongoDB, add saved places as ordered route stops, and save/reload complete multi-stop routes
- **Route Safety Audit & GPX / GeoJSON Export**: Grade scoring, obstacle proximity analysis, estimated fuel/CO2 emissions, and standard GPX download
- **Live Address Autocomplete**: Instant search suggestions for origins and destinations powered by Nominatim
- **Private Hazard Reporting**: Each signed-in user can view, confirm, route around, and resolve only their own saved hazards
- **Live Weather Advisory**: Configurable Open-Meteo integration delivering road conditions and 1-click weather hazard reporting (no API key required)
- **Express + MongoDB Backend**: Persists unique accounts, user-owned hazards and saved places, stores private photos in MongoDB, and serves the authenticated REST API and SPA

## Project structure

```text
.
├── backend/
│   ├── src/
│   │   ├── dijkstra-router.js     # Routing engine, OSRM & OpenStreetMap graph
│   │   ├── models/                # MongoDB user, hazard, and saved-place schemas
│   │   └── server.js              # Express app, authentication, SPA hosting, and REST API
│   ├── test/                      # API, image upload, authentication, and routing tests
│   └── test-support/              # Isolated MongoDB test setup
├── frontend/
│   ├── dist/                      # Production Vite build (assets & index.html)
│   ├── src/
│   │   ├── components/            # MapView, HazardModal, HazardsDrawer, Navbar, WeatherAdvisoryCard, Toast
│   │   ├── context/               # HazardContext, ThemeContext
│   │   ├── styles/                # Tailwind CSS & map layer styling (index.css)
│   │   ├── utils/                 # Geocoding, coordinates, and hazard math (geo.js)
│   │   ├── App.jsx                # Top-level React coordinator
│   │   └── index.jsx              # React DOM entry point
│   └── index.html                 # Single-page application root entry
├── shared/
│   └── india-boundary.json        # Natural Earth country boundary used to constrain routing
├── vite.config.mjs                # Vite build & Tailwind configuration with backend proxy
├── package.json
└── README.md
```

## Requirements

- Node.js 20.19+ or 22.12+
- npm 9 or newer
- MongoDB 6 or newer (local or hosted)
- A modern browser

## Quick start

```bash
# 1. Install dependencies
npm install

# 2. Configure MongoDB
cp .env.example .env
# Start a local MongoDB service, or set MONGODB_URI to your MongoDB Atlas URI.
# Keep MongoDB's data directory on persistent storage; NavGuard requires MongoDB
# and will not start if it cannot connect.
# If JWT_SECRET is unset, NavGuard generates a random signing secret in memory.
# It changes on restart; configure a stable value of at least 32 bytes for
# production sessions (Render generates and persists one through render.yaml).

# 3. Build the React frontend
npm run build

# 4. Start the server
npm start
```

Then open [http://localhost:3000](http://localhost:3000) to view NavGuard.
Create an account or sign in before accessing the application. Passwords are
hashed before they are saved in MongoDB. Accounts, hazards, saved places, and
uploaded images are persisted in MongoDB and remain available after restarting
the app, provided MongoDB uses persistent storage. The browser keeps the JWT in
an HttpOnly, SameSite=Strict cookie and stores only the account profile locally.
Session tokens use HS256, the NavGuard issuer and audience, and expire after 24
hours. After upgrading, sign in again once; previous browser-stored tokens are
not accepted. Saved routes remain local to the account.

### Deploying on Render

The root [`render.yaml`](./render.yaml) defines a single Node web service that
builds the Vite frontend and serves it with the Express API.

1. Push this repository to GitHub or GitLab.
2. In Render, choose **New → Blueprint**, connect the repository, and select the
   branch containing `render.yaml`.
3. Provide `MONGODB_URI` when prompted. Use a MongoDB Atlas database and keep
   the URI private; Render generates a persistent `JWT_SECRET` for the service.
4. Apply the Blueprint and wait for `/api/health` to report healthy. Open the
   service URL and register an account.

If you already created the Render web service without applying this Blueprint,
the settings in `render.yaml` are not applied automatically. In the Render
dashboard, open the service's **Environment** settings and add `JWT_SECRET`
using Render's **Generate** option, then save and redeploy to keep sessions
valid across restarts. Without this setting, the service still starts but
generates a new in-memory secret after each restart. A local `.env` file is
ignored by Git and is not uploaded to Render; never commit the signing secret
to the repository.

Render supplies `PORT`; the service uses it automatically. Set `GEMINI_API_KEY`
in the Render service's Environment settings only if you want server-configured
Gemini responses. The free Render plan can sleep when idle; upgrade the service
plan if you need it to remain continuously available. In Atlas, allow the
service's outbound IP addresses shown by Render rather than opening database
access to every IP.

### Development Mode

Run the Express API backend and Vite frontend hot-reloader concurrently:

```bash
# In terminal 1 (Backend API on http://localhost:3000)
npm run dev

# In terminal 2 (Vite Frontend with hot reload & API proxy on http://localhost:5173)
npm run dev:frontend
```

## API

Accounts, hazards, and saved places are persisted in MongoDB. Every endpoint below except
`/api/health`, `/api/auth/register`, and `/api/auth/login` requires an authenticated
session. The browser uses the HttpOnly session cookie, with a CSRF token required
for state-changing requests. Hazard lists, edits, confirmations, routes, and
photographs are scoped to the authenticated account.

Routing accepts only points inside India's Natural Earth country boundary and
discards any OSRM or local road route whose geometry crosses outside it.
Address autocomplete and geocoding are also country-restricted to India.

| Method     | Endpoint             | Description                                                                                                    |
| ---------- | -------------------- | -------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/health`      | Returns service status and timestamp                                                                           |
| `GET`    | `/api/hazards`     | Lists active and scheduled road hazards                                                                        |
| `POST`   | `/api/hazards`     | Creates a hazard, optionally with `coordinates: { lat, lng }` and an image (JPEG, PNG, WebP, GIF up to 5 MB) |
| `DELETE` | `/api/hazards/:id` | Removes or resolves a hazard by ID                                                                             |
| `POST`   | `/api/route`       | Calculates hazard-free routes with Dijkstra over live OpenStreetMap road data                                  |
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Returns service status and timestamp |
| `POST` | `/api/auth/register` | Creates a unique account and returns a signed session |
| `POST` | `/api/auth/login` | Authenticates an account and returns a signed session |
| `GET` | `/api/auth/me` | Returns the authenticated account profile |
| `GET` | `/api/weather?lat=...&lng=...` | Retrieves current weather from the configured weather provider |
| `GET` | `/api/hazards` | Lists the signed-in user's active and scheduled hazards |
| `POST` | `/api/hazards` | Creates a private hazard report, optionally with coordinates and a photo |
| `GET` | `/api/hazards/:id/image` | Serves a photo only to its owner |
| `DELETE` | `/api/hazards/:id` | Removes the signed-in user's hazard |
| `POST` | `/api/hazards/:id/confirm` | Confirms one of the signed-in user's hazards |
| `GET` | `/api/places` | Lists the signed-in user's saved places |
| `POST` | `/api/places` | Saves a named location, optionally with a JPEG, PNG, WebP, or GIF photo |
| `GET` | `/api/places/:id/image` | Serves a saved-place photo only to its owner |
| `DELETE` | `/api/places/:id` | Removes a saved place |
| `POST` | `/api/route` | Calculates routes while avoiding only the signed-in user's hazards |

Example account creation request (`POST /api/auth/register`):

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username":"driver_1","email":"driver@example.com","password":"use-a-long-password"}'
```

Registration and login set an HttpOnly session cookie; the JWT is not returned in
the response body or exposed to frontend JavaScript. The browser sends the cookie
automatically, and the frontend API helper adds the CSRF header for state-changing
requests. Non-browser API clients can use the JWT from the auth response's
`naviguard_session` cookie as a Bearer token.
Saved places are available from the Places dashboard tab, where uploaded photos
are shown at larger size. Photos are image-validated, limited to 5 MB, and
account-scoped; saved routes remain stored locally for the signed-in account.
Multer temporarily holds each upload in memory for validation; sanitized image
bytes and MIME type are saved in the corresponding MongoDB document. No upload
files need to be retained in the backend filesystem. To attach a photo, submit
`POST /api/hazards` as `multipart/form-data` with a
`hazard` JSON string field and an `image` file (JPEG, PNG, WebP, or GIF up to
5 MB). Photo bytes are stored in MongoDB and served through the owner-checked
image endpoint.

Live weather is fetched by the backend using `WEATHER_API_URL`, then shared by
the app's weather display and advisory. The default provider is Open-Meteo and
does not require an API key. `WEATHER_API_TIMEOUT_MS` controls the provider
request timeout. Do not put provider secrets in frontend environment variables.

NavAI voice chat uses the browser's speech-recognition support and requires a
Gemini API key entered in NavAI key settings. The key stays in browser memory for
the current tab only, is sent to the authenticated NavAI endpoint, and is
forwarded to Google in an API-key header. Spoken responses use browser
text-to-speech. You can alternatively set `GEMINI_API_KEY` on the backend for
NavAI's generative text responses. Chat requests have a seven-second deadline;
if the API is unreachable or too slow, NavAI responds with its on-device safety
engine, using the route, saved hazards, and cached weather available in the app.
Offline responses are explicitly labeled and do not claim access to live traffic.

## Running Tests

To run the test suite:

```bash
npm test
```

## License

This project is currently intended for educational and prototype use.
