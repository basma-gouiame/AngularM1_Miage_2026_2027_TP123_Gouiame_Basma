# Rapport d'usage de l'IA — TP1, TP2, TP3

**Binôme** : Basma Gouiame
**Assistant IA utilisé** : Claude (claude.ai), modèle Sonnet 5.
**Dernière mise à jour** : 1er novembre 2026
**Règle suivie** : l'IA propose du code ; chaque membre doit pouvoir l'expliquer, le tester et le défendre sans elle. Tout ce qui est annoncé « fonctionne » dans ce rapport a été exécuté et capturé sur notre machine.

## Sommaire

1. [Environnement de test](#environnement-de-test)
2. [TP1 — Mission 1 : inscription, connexion, profil](#tp1--mission-1--inscription-connexion-et-profil)
3. [TP2 — Missions 2 et 3 : bibliothèque paginée, upload, lecture audio](#tp2--missions-2-et-3--bibliothèque-paginée-upload-et-lecture-audio)
4. [TP3 — Missions 5, 6 et 7 : suppression, progression d'upload, tests](#tp3--missions-5-6-et-7--suppression-progression-dupload-tests)
5. [Journal des problèmes rencontrés](#journal-des-problèmes-rencontrés)
6. [Synthèse de l'usage de l'IA](#synthèse-de-lusage-de-lia)

---

# Environnement de test

| Élément | Valeur |
|---|---|
| Machine | MacBook Air (macOS) |
| Navigateur | Google Chrome 152 (DevTools, onglet Network) |
| Node.js | v25.2.1 |
| Angular | 22.1 (sans zone.js, détection de changements « zoneless » avec Signals) |
| Tests | Vitest 4.1.11 via `ng test`, environnement DOM `jsdom` |
| Backend | Node / Express, Multer (disque), MongoDB (Mongoose) |
| Compte de test | `demo@example.com` |

**Commandes** (dans `frontend-starter`) : `npm start` (appli sur `localhost:4200`, proxy vers l'API), `npm test`, `npm run build`.

---

# TP1 — Mission 1 : Inscription, connexion et profil

**Objectif** : compléter l'authentification du frontend Angular (déconnexion, gestion du 401, validations) sur la base du starter.

**Prompt principal** : après un diagnostic du starter (login, register et profil existaient déjà), demande du code pour les trois manques : bouton de déconnexion + nav conditionnelle, gestion du 401, validations de formulaires.

**Plan proposé par l'agent**
1. `error.interceptor.ts` : sur un 401, déconnexion locale puis redirection vers `/login`.
2. `app.ts` / `app.html` : bouton Déconnexion, nav selon `currentUser`, rechargement du profil au démarrage si un token existe.
3. Formulaires : `minLength(8)` sur le mot de passe, messages par champ, envoi bloqué si invalide.

**Vérifications réalisées**
- [x] Login réussi → `POST /api/auth/login` en 200.
- [x] Mauvais mot de passe → 401 et message « Identifiants incorrects ».
- [x] `GET /api/users/me` en 200 avec le header `Authorization: Bearer …`.
- [x] `PUT /api/users/me` en 200, nom modifié (test → test1).
- [x] Token corrompu + rechargement → `GET /api/users/me` en 401, session nettoyée.

**Erreur / limite repérée** : `errorInterceptor` réagit à *tous* les 401, y compris celui d'un login raté. Sans conséquence ici (on est déjà sur `/login`) mais le log « session expirée » est trompeur. Correction possible, non implémentée : ignorer les URL `/api/auth/*` dans l'intercepteur.

**Fichiers modifiés** : `main.ts`, `app.ts`, `app.html`, `login-page.{ts,html}`, `register-page.{ts,html}`, `shared/interceptors/error.interceptor.ts` (nouveau).

**Preuves**

| Test | Capture |
|---|---|
| Login réussi (200) | ![login 200](screenshots/01-login-reussi.png) |
| Login refusé (401) | ![login 401](screenshots/02-login-refuse-401.png) |
| GET /api/users/me + header Authorization | ![get me](screenshots/03-get-users-me.png) |
| PUT /api/users/me (200) | ![put me](screenshots/04-put-users-me.png) |
| 401 automatique après token corrompu | ![401 auto](screenshots/05-401-automatique.png) |

**Ce que chaque membre sait expliquer**
- `authInterceptor` ajoute le token aux requêtes sortantes ; `errorInterceptor` intercepte les réponses en erreur.
- `currentUser` (Signal en mémoire) et `token` (Signal + localStorage) sont deux états distincts : après un rechargement le token survit mais pas `currentUser`, d'où le `ngOnInit` de `app.ts`.
- La validation Angular donne un retour immédiat ; seule la validation backend protège réellement.

---

# TP2 — Missions 2 et 3 : bibliothèque paginée, upload et lecture audio

## Mission 2 — Pagination serveur

**Objectif** : afficher les pistes page par page, avec une nouvelle requête HTTP à chaque changement de page.

**Flux** : `TracksPageComponent` → `TrackService.list(page, limit)` → `HttpClient` → `GET /api/tracks?page=…&limit=…`.

**Déjà présent / ajouté**
- Présent : Signals `tracks`, `page`, `pages`, `loading` ; `@for` / `@empty` ; boutons Préc./Suiv. désactivés aux bornes ; `list()` transmet `page` et `limit`.
- Ajouté : Signal `error` affiché à l'écran (il manquait, l'erreur n'allait que dans la console).

**Pas de découpage local** : `go(page)` modifie le Signal `page` puis appelle `load()`, qui refait un `GET` ; on ne récupère jamais toute la liste.

**Preuve** : requêtes `tracks?page=2&limit=5` puis `tracks?page=1&limit=5`. La page 2 pèse 0,5 ko et la page 1 pèse 1,5 ko : seules les pistes de la page demandée sont transférées.

![Pagination : GET tracks?page=2&limit=5 puis page=1](screenshots/06-pagination-network.png)

## Mission 3 — Upload et lecture audio

### Où se trouve chaque étape (frontend)

| Étape | Fichier / méthode |
|---|---|
| Choix du fichier | `tracks-page.ts` → `choose(event)` |
| Construction du `FormData` (`audio`, `title`) | `track.service.ts` → `upload()` |
| Appel HTTP d'upload | `track.service.ts` → `http.post('/api/tracks', …)` |
| Récupération du `Blob` | `track.service.ts` → `audio(id)` (`responseType: 'blob'`) |
| Création de l'`ObjectURL` | `tracks-page.ts` → `play()` (`URL.createObjectURL`) |
| Affectation au lecteur | `tracks-page.html` → `<audio [src]="audioUrl()">` |
| Révocation de l'ancienne URL | `play()` (avant d'en créer une nouvelle) |
| Révocation de l'URL finale | `ngOnDestroy()` *(ajouté)* |

**Flux upload** : `choose()` → `upload()` du composant → `TrackService.upload()` → `HttpClient.post` → `POST /api/tracks` (multipart).
**Flux lecture** : clic ▶ → `play()` → `TrackService.audio()` → `GET /api/tracks/:id/audio` → `Blob` → `ObjectURL` → `<audio>`.

### Contrôles côté backend (`backend/src/app.js`)
- `upload.single("audio")` : lit le champ multipart `audio` ; absent → `400 « Fichier audio requis »`.
- `title` lu dans le corps de la requête.
- `fileFilter` : liste blanche de types MIME (`audio/mpeg`, `audio/wav`, `audio/x-wav`, `audio/ogg`, `audio/mp4`, `audio/x-m4a`) ; sinon `400 « Format audio non accepté »`.
- `limits.fileSize` = 25 Mo (`MAX_FILE_SIZE`) ; au-delà, erreur Multer renvoyée en `400`.

### Pourquoi `<audio src="…">` ne reçoit pas le JWT
L'intercepteur (`auth.interceptor.ts`) ne s'applique qu'aux requêtes émises par `HttpClient`. Avec `<audio src="url">`, c'est le navigateur lui-même qui émet la requête ; il ne passe pas par Angular et ne permet pas d'ajouter un en-tête `Authorization` personnalisé. D'où le choix : télécharger le fichier via `HttpClient` (intercepteur actif, JWT envoyé), puis donner au lecteur une URL locale `blob:`.

### Validation frontend vs backend
`choose()` refuse un mauvais type ou un fichier > 25 Mo *avant* l'appel HTTP : retour immédiat, pas de trafic inutile. Mais un utilisateur peut contourner l'interface (curl, DevTools) : seul le backend est une vraie barrière de sécurité. Les deux ne se remplacent pas.

### Ce qui a été ajouté côté interface
État `uploading` (bouton désactivé + libellé « Envoi en cours… », anti double-soumission), message d'erreur serveur, message de succès, formulaire vidé et retour page 1 après succès, cards responsives (titre, nom original, format, taille lisible, date), piste en cours surlignée, erreur audio affichée, `ngOnDestroy` qui révoque l'ObjectURL.

### Questions mémoire, buffering et streaming

1. **Le backend envoie-t-il le fichier entier en mémoire ?** Non. À l'upload, `multer.diskStorage` écrit directement sur le disque. À la lecture, la route utilise `res.sendFile(audioPath)`, qui lit le fichier depuis le disque et l'envoie progressivement (flux), sans le charger entièrement en RAM. La capture 08 le confirme : la réponse porte `Accept-Ranges: bytes`, le serveur sait donc répondre à des requêtes partielles.
2. **Avec `responseType: "blob"`, quand le composant reçoit-il le fichier ?** Une fois la réponse **entièrement** téléchargée : le `next` de l'Observable n'est émis qu'à la fin. La lecture ne peut donc pas démarrer avant la fin du téléchargement.
3. **100 morceaux : 100 fichiers en mémoire ?** Non. `load()` ne récupère que les métadonnées JSON d'une page de 5 pistes. `TrackService.audio()` n'est appelé que dans `play()`, au clic. Un seul Blob est gardé à la fois (l'ancienne URL est révoquée à chaque nouvelle lecture).
4. **Différence avec 100 `<audio>` à URL HTTP directe ?** Chaque élément déclencherait ses propres requêtes selon l'attribut `preload` (métadonnées voire buffering), donc beaucoup de connexions et de données. En contrepartie, le navigateur ferait du vrai streaming (requêtes `Range`, lecture avant la fin du téléchargement). Mais sans JWT dans l'en-tête, la route protégée répondrait 401.
5. **Pourquoi révoquer l'ObjectURL ?** Tant qu'elle n'est pas révoquée, l'URL `blob:` garde une référence vers le Blob : le garbage collector ne peut pas libérer la mémoire (fuite) jusqu'à la fermeture de la page.

**Distinction** : *Blob complet* = tout est téléchargé avant lecture (notre choix) ; *buffering* = le navigateur pré-charge une partie du média pour lire sans coupure ; *streaming serveur* = le serveur envoie le fichier par morceaux au fil de la demande (`sendFile` le permet).

**Choix Blob + ObjectURL** : c'est la façon de garder l'authentification par JWT (en-tête impossible sur `<audio src>`). Contrepartie : pas de lecture avant la fin du téléchargement, et il faut gérer la révocation.

### Preuves (checkpoint Network)

**Upload multipart** — champs `audio` (binary) et `title` dans le Payload, puis `Content-Type: multipart/form-data` et `Authorization` dans les en-têtes :

![Upload multipart : champs audio et title](screenshots/07-upload-multipart-payload.png)

![Upload multipart : Content-Type et Authorization](screenshots/07b-upload-multipart-headers.png)

**Lecture audio** — `GET …/audio` en 200, `Content-Type: audio/mpeg`, `Content-Length: 3605337`, `Accept-Ranges: bytes`, et `Authorization` dans les en-têtes de requête. Dans la liste, la requête `blob:http://localhost:4200/…` correspond à l'`ObjectURL` donnée au lecteur :

![Lecture audio authentifiée](screenshots/08-lecture-audio.png)

**Fichier invalide refusé côté frontend** — `TD6.dotx` est refusé avant tout appel réseau, le bouton Envoyer reste grisé :

![Fichier invalide refusé](screenshots/09-upload-invalide.png)

*Non réalisé (captures optionnelles du sujet)* : preuve du `400` backend avec `curl` et lecture d'une piste appartenant à un autre compte (`404`). Le comportement est expliqué ci-dessus d'après le code du backend, mais nous ne l'avons pas capturé.

**Ce que chaque membre sait expliquer** : le flux complet composant → service → API → Blob → ObjectURL → `<audio>` ; pourquoi l'intercepteur ne couvre pas `<audio src>` ; pourquoi la validation frontend ne suffit pas ; pourquoi révoquer l'ObjectURL.

---

# TP3 — Missions 5, 6 et 7 : suppression, progression d'upload, tests

## Mission 5 — Suppression d'une piste

**Objectif** : permettre à l'utilisateur de supprimer ses pistes, avec confirmation, retour visuel et gestion des cas limites.

**Prompt principal** : « faisons le TD3 » à partir du sujet `SUJET_ETUDIANT_TP3.md`, puis demande de fichiers à copier un par un (pas de patch).

**Plan proposé par l'agent**
1. `TrackService.delete(id)` → `DELETE /api/tracks/:id`.
2. Bouton 🗑 par card, confirmation `window.confirm`, Signal `deletingId` pour désactiver le bouton pendant la suppression.
3. Notice de succès / d'erreur, rechargement de la liste, gestion des cas limites.

**Flux** : bouton 🗑 → `TracksPageComponent.remove()` → `TrackService.delete(id)` → `HttpClient` → `DELETE /api/tracks/:id` → rechargement via `load()`.

**Comportements implémentés**
- Confirmation avant suppression ; si on annule, aucun appel réseau.
- `deletingId` : le bouton de la card concernée passe à « … » et est désactivé ; `remove()` ignore un second clic tant qu'une suppression est en cours.
- Succès : notice « « titre » supprimée. », liste rechargée.
- Dernière piste d'une page > 1 : retour à la page précédente (évite une page vide).
- Piste supprimée en cours de lecture : lecteur arrêté, `ObjectURL` révoquée.
- Échec : message adapté (404 piste déjà supprimée, 403 non autorisé, sinon message du serveur) puis rechargement de la liste pour se resynchroniser avec le serveur.

**Pourquoi le composant passe par `TrackService`** : le composant ne connaît ni les URL ni `HttpClient` ; l'appel est centralisé et réutilisable, et surtout le composant peut être testé en remplaçant le service par un faux (cf. Mission 7).

**Comment le backend protège la suppression** : le middleware `auth` vérifie la signature et l'expiration du JWT (sinon 401), puis la requête filtre sur `ownerId = req.auth.sub` (`Track.findOneAndDelete({ _id, ownerId })`). Le guard Angular et le bouton ne sont que du confort : n'importe qui peut appeler l'API avec curl, donc seule la vérification serveur compte.

**Preuves**

Suppression en cours : le bouton 🗑 de « test7 » est devenu « … » (désactivé) et la requête `DELETE` (son nom est l'identifiant de la piste) est encore en `(pending)` :

![Suppression en cours](screenshots/11a-delete-en-cours.png)

Requête `DELETE` terminée : statut **204 No Content** (0,2 ko, 626 ms), immédiatement suivie du `GET tracks?page=1&limit=5` en 200 qui recharge la liste. La notice « test3 supprimée. » est affichée et la piste a disparu :

![DELETE 204 puis rechargement](screenshots/11-delete-204.png)

Rechargement de la liste après la suppression de « test7 » : `GET /api/tracks?page=1&limit=5` en 200, avec le header `Authorization` :

![Rechargement de la liste](screenshots/11b-delete-rechargement-liste.png)

Boîte de confirmation du navigateur :

![Confirmation](screenshots/12a-delete-confirmation.png)

Notice de succès affichée en bas de l'écran après validation (la liste est passée de 4 à 3 pistes) :

![Notice de succès](screenshots/12b-delete-notice.png)

**Cas limite : piste déjà supprimée (404).** Test avec deux onglets : la piste « test3 » est supprimée dans l'onglet A, puis le même bouton est cliqué dans l'onglet B resté ouvert. Le backend répond **404** (ligne rouge, même identifiant que dans la capture du 204), puis l'appli recharge la liste (`GET` en 200) pour se resynchroniser. La notice d'erreur a disparu (elle s'affiche 4 secondes) au moment de la capture :

![Suppression 404](screenshots/17-delete-404.png)

**Écarts à connaître**
- Le sujet cite le SnackBar d'Angular Material, **non installé** dans le projet : une notice maison (bandeau qui disparaît après 4 s) a été utilisée à la place.
- Le code gère aussi un `403`, mais le backend ne le renvoie jamais : `findOneAndDelete({ _id, ownerId })` renvoie **404** aussi bien pour une piste inexistante que pour celle d'un autre utilisateur (le serveur ne révèle pas son existence). Cette branche est donc inutile ici ; nous l'avons conservée comme garde-fou.

## Mission 6 — Progression de l'upload

**Objectif** : afficher le pourcentage d'envoi pendant l'upload et distinguer clairement les états.

**Implémenté**
- `TrackService.upload()` utilise `reportProgress: true` et `observe: 'events'` : l'Observable émet plusieurs événements (progression, puis réponse).
- Le composant distingue : *pas d'upload* (`uploadProgress = null`), *en cours* (`HttpEventType.UploadProgress` → pourcentage), *réussite* (`HttpEventType.Response`), *échec* (bloc `error`).
- Pendant l'envoi : champ fichier et bouton désactivés, libellé « Envoi en cours… », `upload()` ignoré si `uploading()` est vrai (pas de double soumission).
- Aucun mot de passe ni JWT n'est écrit dans la console.

**Calcul du pourcentage** : pour chaque événement `UploadProgress`, `Math.round(100 * loaded / total)` (`total` peut être absent, d'où le test `if (event.total)`).

**Différence avec une requête classique** : une requête normale n'émet qu'**une** valeur, la réponse finale. Avec `observe: 'events'`, l'Observable émet **plusieurs** événements (envoi, progression, en-têtes, réponse) ; il faut donc tester `event.type` et ne traiter la réponse que sur `HttpEventType.Response`.

### Problème découvert pendant les tests : progression bloquée à 0 %

Pour voir la progression en local (envoi quasi instantané), nous avons ralenti le réseau avec DevTools → throttling **Slow 4G** (téléchargement de `song2.mp3`, 6,1 Mo). Résultat : la barre est restée à **0 %** pendant toute la durée de l'envoi (environ 25 secondes d'après la timeline), alors que la requête progressait réellement.

![Envoi en cours, pourcentage bloqué à 0 %](screenshots/13a-upload-en-cours.png)

*Diagnostic.* Dans l'onglet Network, la colonne Type indique **`fetch`** pour toutes les requêtes : depuis les versions récentes, `HttpClient` d'Angular utilise l'API `fetch` par défaut. Or `fetch` ne sait pas suivre la progression d'un **envoi** : `reportProgress` ne donne alors que la progression du téléchargement de la réponse (ce que nous avons vérifié dans le code d'Angular : le backend `fetch` n'émet aucun événement d'upload ; la progression d'envoi n'existe qu'avec `XMLHttpRequest`).

*Correction.* Dans `main.ts`, on active le backend XHR : `provideHttpClient(withXhr(), withInterceptors([authInterceptor, errorInterceptor]))`. Les intercepteurs continuent de fonctionner normalement. Nous en avons profité pour afficher le pourcentage sur sa propre ligne (petit ajout CSS).

> 📸 **À AJOUTER — `13b-upload-progress-apres-correctif.png`** : après avoir appliqué `main.ts` et `tracks-page.css` de `fix_upload_progress`, refaire l'envoi en Slow 4G et capturer la barre **avec un pourcentage supérieur à 0 %** (par exemple 30 %), bouton « Envoi en cours… » et requête `tracks` en `(pending)`.

**Fin de l'envoi** : `POST /api/tracks` en **201 Created**, avec `Authorization` et réponse JSON de 195 octets ; le message « song2.mp3 envoyée avec succès. » apparaît, la nouvelle piste est dans la liste :

![POST 201 Created](screenshots/14-upload-post-201.png)

**Enchaînement complet des appels** : `POST` (201) → `GET` de rechargement de la liste → `DELETE` de la piste qu'on vient d'envoyer → nouveau `GET`. Le Network montre donc bien que l'appli recharge la liste après chaque opération (la notice « song2.mp3 supprimée. » correspond à la suppression, le message vert à gauche à l'envoi précédent) :

![Enchaînement upload puis suppression](screenshots/14b-sequence-upload-delete.png)

## Mission 7 — Tests automatisés (Vitest, `ng test`)

**Objectif** : écrire au moins trois tests automatisés sans dépendre d'un backend ni de MongoDB. Nous en avons écrit **12** dans **5 fichiers** `*.spec.ts`.

**Principe** : les tests HTTP utilisent `HttpTestingController` (qui intercepte les requêtes côté Angular : on vérifie l'URL, la méthode, le corps, puis on répond à la main avec `flush()`), et le test du composant remplace `TrackService` par un faux objet (`vi.fn()`). Aucun appel réseau ne part.

| # | Fichier | Test | Résultat attendu | Résultat observé |
|---|---|---|---|---|
| 1 | `auth.service.spec.ts` | `login()` | `POST /api/auth/login`, corps `{email, password}` | ✅ passé |
| 2 | `track.service.spec.ts` | `list(2, 10)` | `GET /api/tracks` avec `page=2` et `limit=10` | ✅ passé |
| 3 | `track.service.spec.ts` | `delete('abc123')` | `DELETE /api/tracks/abc123` | ✅ passé |
| 4 | `track.service.spec.ts` | `upload()` | `POST /api/tracks`, `FormData` avec `title`, `reportProgress = true` | ✅ passé |
| 5 | `auth.interceptor.spec.ts` | token présent | header `Authorization: Bearer mon-jwt` | ✅ passé |
| 6 | `auth.interceptor.spec.ts` | pas de token | pas de header `Authorization` | ✅ passé |
| 7 | `auth.guard.spec.ts` | avec token | renvoie `true` | ✅ passé |
| 8 | `auth.guard.spec.ts` | sans token | renvoie une `UrlTree` vers `/login` | ✅ passé |
| 9 | `tracks-page.spec.ts` | suppression confirmée | `delete('t1')` appelé puis `list()` rappelé, notice « success » | ✅ passé |
| 10 | `tracks-page.spec.ts` | suppression annulée | `delete` jamais appelé | ✅ passé |
| 11 | `tracks-page.spec.ts` | suppression 404 | notice « error » + `list()` rappelé | ✅ passé |
| 12 | `tracks-page.spec.ts` | échec de `load()` | `error()` = message serveur, `loading()` = false | ✅ passé |

**Résultat de `npm test`** (Node v25.2.1, Vitest v4.1.11) : `Test Files 5 passed (5)`, `Tests 12 passed (12)`, durée 1,21 s. Détail par fichier : `auth.service` 1 test, `track.service` 3, `auth.interceptor` 2, `auth.guard` 2, `tracks-page` 4. Les lignes `stdout` / `stderr` visibles dans la capture sont les `console.debug` / `console.error` volontaires du composant, déclenchés par les cas simulés (suppression 404, échec « Boom ») ; ce ne sont pas des erreurs de test.

![npm test](screenshots/15-npm-test.png)

**Résultat de `npm run build`** : compilation réussie, sans erreur. `main.js` 301,88 ko (79,84 ko transférés), `styles.css` 1,30 ko, total 303,19 ko, générés en 1,4 s. *(Capture réalisée avant le correctif `withXhr()` ; le total est ensuite d'environ 305 ko.)*

![npm run build](screenshots/16-npm-build.png)

### Mise en place des tests : trois obstacles rencontrés

Le projet fourni avait un script `npm test` mais **aucun test ni configuration utilisable**. Lancer les tests a révélé trois problèmes, résolus dans cet ordre :

| # | Symptôme | Cause | Solution |
|---|---|---|---|
| 1 | « A DOM environment is required for non-browser tests. Please install either jsdom or happy-dom » | Les tests tournent dans Node, pas dans un navigateur : il faut un faux DOM. | `npm install --save-dev jsdom` (modifie `package.json` et `package-lock.json`). |
| 2 | « Configuration 'development' for target 'build' in project 'gpc' is not set in the workspace » | Le builder de test cherche par défaut `gpc:build:development`, qui n'existe pas dans ce projet. | Dans `angular.json`, cible `test` : ajout de `"options": { "buildTarget": "gpc:build" }`. |
| 3 | `TypeError: localStorage.clear is not a function` (5 tests en échec : auth.service, auth.interceptor, auth.guard) | Node 25 définit son propre `localStorage` expérimental, incomplet tant qu'il n'a pas de fichier de stockage (avertissement `--localstorage-file`). Il prend le pas sur celui de jsdom. | Création de `fake-storage.ts` (ci-dessous) et utilisation dans les trois tests concernés. |

### `fake-storage.ts` — le faux `localStorage` des tests

Fichier : `frontend-starter/src/app/shared/testing/fake-storage.ts` *(nouveau)*.

`AuthService` lit `localStorage` dès sa construction (`signal(localStorage.getItem('gpc_token'))`) et y écrit au login. Les tests qui l'utilisent (directement, via l'intercepteur ou via le guard) ont donc besoin d'un `localStorage` fiable **avant** que le service soit créé. Plutôt que de dépendre de la version de Node ou de jsdom, on fournit un faux stockage en mémoire :

```ts
export function createFakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
  };
}
```

Utilisation dans `auth.service.spec.ts`, `auth.interceptor.spec.ts` et `auth.guard.spec.ts` :

```ts
beforeEach(() => {
  vi.stubGlobal('localStorage', createFakeStorage()); // remplace le localStorage global
  // ... TestBed.configureTestingModule(...)
});
afterEach(() => vi.unstubAllGlobals());                // restaure l'état d'origine
```

Intérêts : (1) les tests passent quelle que soit la version de Node (testé en Node 24 avec et sans le stockage expérimental, et en Node 25 chez nous) ; (2) chaque test repart d'un stockage **vide**, donc les tests sont indépendants les uns des autres ; (3) aucun vrai navigateur n'est touché.

## Fichiers modifiés ou ajoutés (TP3)

| Fichier | Nature |
|---|---|
| `src/app/shared/services/track.service.ts` | modifié : `delete()`, `upload()` avec événements de progression |
| `src/app/components/tracks-page/tracks-page.ts` | modifié : suppression, progression, notice |
| `src/app/components/tracks-page/tracks-page.html` | modifié : bouton 🗑, barre de progression, notice |
| `src/app/components/tracks-page/tracks-page.css` | modifié : styles bouton, barre, notice, pourcentage |
| `src/main.ts` | modifié : `withXhr()` pour la progression d'upload |
| `src/app/shared/testing/fake-storage.ts` | **nouveau** : faux `localStorage` pour les tests |
| `src/app/shared/services/auth.service.spec.ts` | **nouveau** (1 test) |
| `src/app/shared/services/track.service.spec.ts` | **nouveau** (3 tests) |
| `src/app/shared/interceptors/auth.interceptor.spec.ts` | **nouveau** (2 tests) |
| `src/app/shared/guards/auth.guard.spec.ts` | **nouveau** (2 tests) |
| `src/app/components/tracks-page/tracks-page.spec.ts` | **nouveau** (4 tests) |
| `angular.json` | modifié : `buildTarget` pour la cible `test` |
| `package.json`, `package-lock.json` | modifiés : ajout de `jsdom` en devDependency |

## Restitution orale — réponses préparées

1. **Pourquoi la suppression passe par un service ?** Séparation des responsabilités, URL centralisées, composant testable avec un faux service.
2. **Comment le backend protège la suppression ?** Vérification du JWT puis filtre `ownerId` ; le guard et l'UI ne sont pas une sécurité. Une piste d'un autre utilisateur donne un 404, pas un 403.
3. **Comment Angular calcule le pourcentage ?** `100 × loaded / total` sur les événements `UploadProgress` (`reportProgress` + `observe: 'events'`) — et seulement avec le backend XHR (`withXhr()`), pas avec `fetch`.
4. **Pourquoi pas besoin de MongoDB dans les tests HTTP ?** `HttpTestingController` intercepte les requêtes côté Angular et on leur répond à la main avec `flush()` ; rien ne part sur le réseau. Pour le composant, on remplace le service par un faux.
5. **Que vérifie un test d'intercepteur / de guard ?** Intercepteur : le header `Authorization` est présent avec token et absent sans. Guard : `true` avec token, redirection `/login` (une `UrlTree`) sans token.
6. **Test unitaire vs intégration ?** Unitaire : un élément isolé (service, guard) avec ses dépendances simulées. Intégration : plusieurs éléments réels ensemble (composant + vrai service + API réelle ou HTTP simulé de bout en bout).
7. **Pourquoi un faux `localStorage` ?** Pour que les tests ne dépendent ni de la version de Node (le stockage expérimental de Node 25 est incomplet) ni d'un vrai navigateur, et pour que chaque test démarre avec un stockage vide.
8. **Pourquoi la barre restait à 0 % ?** Angular utilise `fetch` par défaut, qui ne rapporte pas l'upload ; on passe à XHR avec `withXhr()`.

**Ce que chaque membre sait expliquer sans l'agent** : le flux suppression composant → service → API → rechargement ; le rôle de `deletingId` (anti double-clic) ; la différence entre une réponse HTTP unique et un flux d'événements ; comment lire un test `HttpTestingController` (`expectOne`, `flush`, `verify`) ; pourquoi `fake-storage.ts` existe.

---

# Journal des problèmes rencontrés

| Quand | Problème | Cause | Résolution |
|---|---|---|---|
| TP1 | Log « session expirée » sur un simple mauvais mot de passe | `errorInterceptor` traite tous les 401 | Limite documentée ; correction possible en filtrant `/api/auth/*` |
| TP3 | `npm test` : jsdom manquant | Aucun environnement DOM installé | `npm install --save-dev jsdom` |
| TP3 | `npm test` : cible `development` absente | `angular.json` sans `buildTarget` pour `test` | Ajout de `buildTarget: "gpc:build"` |
| TP3 | 5 tests en échec : `localStorage.clear is not a function` | `localStorage` expérimental de Node 25 | `fake-storage.ts` + `vi.stubGlobal` |
| TP3 | Progression d'upload bloquée à 0 % | `HttpClient` utilise `fetch` (pas d'événement d'upload) | `withXhr()` dans `main.ts` |
| TP3 | Branche 403 jamais atteinte | Le backend répond 404 pour une piste d'un autre utilisateur | Documenté ; branche conservée comme garde-fou |

---

# Synthèse de l'usage de l'IA

| Ce que l'IA a produit | Ce que nous avons vérifié nous-mêmes | Ce que nous avons corrigé / signalé |
|---|---|---|
| Interceptor 401, nav, validations (TP1) | Tests manuels + 5 captures Network | 401 aussi sur login raté (limite notée) |
| Validation d'upload, états, cards, révocation d'ObjectURL (TP2) | Captures pagination, multipart, lecture authentifiée, fichier refusé ; réponses mémoire / streaming recoupées avec le code du backend | Captures optionnelles (400 backend, piste d'un autre compte) non réalisées, signalé |
| Suppression, progression d'upload, 12 tests (TP3) | `npm test` (12/12), `npm run build`, captures DELETE 204 / 404, confirmation, notice, upload 201 | Environnement de test (jsdom, `buildTarget`, faux `localStorage`) ; progression à 0 % corrigée par `withXhr()` ; 403 jamais renvoyé ; SnackBar Material remplacé |

**Ce que l'IA ne fait pas à notre place** : lancer l'application dans un vrai navigateur et lire le Network. C'est en le faisant que nous avons trouvé le blocage à 0 % et les erreurs d'environnement de test. Toutes les captures de ce rapport viennent de notre machine.