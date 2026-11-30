# Guitar Practice Cloud — contexte du projet

Application de pratique musicale : bibliothèque de backing tracks, et bientôt karaoké (paroles synchronisées,
enregistrement caméra/micro) et partage entre utilisateurs.

## Stack
- Frontend : `frontend-starter/` — Angular 22, composants standalone, sans zone.js (Signals), `inject()`,
  contrôle de flux `@if` / `@for`, `HttpClient` avec `withXhr()` et deux intercepteurs (auth + erreurs).
- Backend : `backend/` — Node, Express, Mongoose (MongoDB), Multer (fichiers sur disque), JWT.
- Contrat d'API : `API_CONTRACT.md` (à tenir à jour quand une route change).
- Tests frontend : Vitest via `ng test` (jsdom). Pour `localStorage`, utiliser `createFakeStorage()`
  de `src/app/shared/testing/fake-storage.ts` avec `vi.stubGlobal` (Node 25 a un localStorage incomplet).
  Tests backend : dans `backend/test`, avec l'outil déjà en place.

## Commandes
- Frontend : `npm start`, `npm test`, `npm run build` (dans `frontend-starter`).
- Backend : voir `backend/package.json`.

## Règles de travail (OBLIGATOIRES)
1. Travaille UNE étape à la fois, uniquement celle que je demande. Ne commence jamais la suivante.
2. Avant de coder : lis le code existant, annonce en quelques lignes ce que tu vas faire et quels fichiers
   tu vas toucher. Pas de gros refactoring non demandé. Demande avant d'installer une dépendance.
3. Suis les conventions du projet (Signals, services via `inject()`, erreurs affichées à l'utilisateur,
   messages en français, pas de `any` inutile).
4. Sécurité : toute règle d'accès est vérifiée CÔTÉ SERVEUR (propriétaire, public, partagé), y compris sur les
   routes de fichiers. Le guard et l'interface ne sont que du confort. Ne jamais logguer de mot de passe
   ni de JWT ; ne jamais committer de secret.
5. Écris des tests unitaires pour tout ce que tu ajoutes (frontend ET backend). Lance `npm test` et
   `npm run build`, corrige jusqu'à ce que tout passe, et dis-moi honnêtement ce qui n'a pas pu être testé.
6. À la fin de chaque étape, réponds avec exactement : (a) ce qui a été fait, (b) les fichiers créés/modifiés,
   (c) les choix techniques et pourquoi, (d) le résultat des tests, (e) les commandes et clics pour que je
   teste à la main, (f) ce que je dois capturer pour mon rapport. Puis ARRÊTE-TOI et attends mon feu vert.
7. Mets à jour `REPORT.md` à chaque étape (section de l'étape : objectif, travail, choix, tests, limites).
8. Si quelque chose est ambigu ou risqué, pose la question au lieu de deviner.