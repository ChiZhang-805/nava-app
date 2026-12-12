# Mobile Web

This platform owns `src/`, `public/`, Web tests, Vite configuration and its public
environment files. Run `npm ci` at the repository root once, then use `npm run dev`,
`npm run build` or `npm test` in this directory. Commands delegate to the root
orchestrator so generated artifacts and verification use one working directory.

## Feature ownership

`src/AppBootstrap.tsx` selects the authentication or application shell.
`src/App.tsx` owns application navigation, route state, and page loading.
Feature screens and their local styles live together in `src/features/`.

| Directory | Screens and flows |
| --- | --- |
| `admin/` | Admin console, catalog product editor, and service status |
| `auth/` | Sign-in, registration, recovery, and onboarding |
| `calendar/` | Personal calendar, date selection, and daily timeline |
| `chat/` | AI conversation, voice call, and conversation history |
| `home/` | Home scene, widget selection and ordering, and retained today view |
| `journal/` | Six-entry recording shell, iframe bridge, and completion flow |
| `notifications/` | Notification inbox and reminder settings |
| `profile/` | Profile, privacy, connected services, and measurements and labs |
| `records/` | Health report, weekly insights, module dashboards, and record editors |
| `rewards/` | Mascot wardrobe and points shop |
| `social/` | Miyou conversations, nearby discovery, and invitations |
| `tasks/` | Growth tasks and today's to-do list |

Shared UI belongs in `src/components/`; cross-feature data access and rules
belong in `src/services/`. Shared CSS is under `src/styles/`.
The embedded journal runtime is under `public/journal/`; changes to its
renderer and changes to the React bridge have separate entry points.
Use direct feature imports so the existing lazy page boundaries stay intact.

Root `dist/` is a disposable publication artifact shared by the Sites, Pages and
Capacitor packaging tasks. It is not a second source tree. Native clients may
implement equivalent features independently against `../../contracts`.
