# Mobile Web

This platform owns `src/`, `public/`, Web tests, Vite configuration and its public
environment files. Run `npm ci` at the repository root once, then use `npm run dev`,
`npm run build` or `npm test` in this directory. Commands delegate to the root
orchestrator so generated artifacts and verification use one working directory.

Root `dist/` is a disposable publication artifact shared by the Sites, Pages and
Capacitor packaging tasks. It is not a second source tree. Native clients may
implement equivalent features independently against `../../contracts`.
