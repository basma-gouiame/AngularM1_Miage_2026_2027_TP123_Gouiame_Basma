# Guitar Practice Cloud — Rapport d'évolution

Ce rapport suit l'évolution de l'application après les TP1-3 : visibilité et partage, recherche, amis, paroles (API), enregistrement play-back, Studio, likes, commentaires, notifications, photo de profil et nouveau design. Chaque étape a sa propre section : objectif, travail réalisé, choix techniques, tests et limites.

**Comment le lire.** Les sections sont dans l'ordre chronologique et décrivent chacune l'état **au moment de l'étape**. Le plan du 29/11/2026 a ensuite évolué : karaoké abandonné, paroles retirées de l'interface, play-back à la place de la voix, nouveau design. Les passages devenus obsolètes sont signalés par une note **« État final »**. L'état réel de l'application est résumé ci-dessous et détaillé dans la section **« Bilan »**, à la fin.

## État final (30/11/2026)

| Domaine | État |
|---|---|
| Bibliothèque, visibilité privée / publique, recherche, récents | **Fait** (étapes 1-2) |
| Amis, partage ciblé, révocation | **Fait** (étapes 3-4) |
| Paroles LRC et recherche LRCLIB | **API faite et testée** (étapes 5-5b), **retirée de l'interface** |
| Lecteur karaoké | **Abandonné** (contrainte de temps) |
| Enregistrement play-back (image de la caméra + musique de la piste) | **Fait** (bloc A) |
| Sauvegarde des enregistrements, onglet « Enregistrements » | **Fait** (bloc B) |
| Studio (piano, guitare, séquenceur, export WAV) | **Fait** |
| Likes, « Aimé par », commentaires | **Faits** |
| Notifications dans l'application | **Faites** |
| Photo de profil, espace utilisé | **Faits** |
| Nouveau design (maquette : barre latérale, bannières, icônes SVG) | **Fait** |
| Boucle A-B, playlists, profils publics, partage des enregistrements, jeton média / streaming Range | **Non faits** |

**Tests finaux** : backend **232/232** (15 fichiers), frontend **287/287** (31 fichiers), `npm run build` réussi (bundle initial 494 Ko, 120 Ko transférés).

Le plan ci-dessous a été validé le 29/11/2026, avant toute ligne de code. Il est conservé tel quel pour la traçabilité, avec ses annotations.

---

## Plan validé

### Point de départ (état après TP1-3)
- Bibliothèque **strictement privée** : `Track { ownerId, title, originalName, storedName, mimeType, size }`.
- Routes `GET/POST /api/tracks`, `GET /api/tracks/:id/audio`, `DELETE /api/tracks/:id`, toutes filtrées par `ownerId`.
  Un non-propriétaire reçoit **404** : la ressource reste invisible. On garde ce comportement.
- Angular : page `tracks-page` unique. L'audio est chargé en **Blob via HttpClient puis lu par une ObjectURL**, car le JWT passe dans l'en-tête.
- Tests backend : `node --test`, sans base MongoDB.

Constats qui orientent le plan :
- `backend/src/app.js` est un seul fichier. On en extraira une règle d'accès réutilisable (`accessFilter`, `canRead`), sans réorganiser le reste.
- La lecture en Blob charge le fichier entier en mémoire. On la conserve (~40 Mo pour une performance de 5 min) et on ajoute une progression de téléchargement.
- `Track.toPublic()` renvoie `ownerId`, mais le modèle Angular ne le déclare pas. Il faudra les aligner.
- Le JWT expire après 2 h. Si un envoi échoue en 401, l'enregistrement doit rester en mémoire locale pour pouvoir réessayer après reconnexion.

### Décisions
| Sujet | Décision |
|---|---|
| Visibilité | `private` (par défaut) ou `public`, plus un **partage ciblé** (`sharedWith`) réservé aux **amis** |
| Amis | Demande puis acceptation (modèle `Friendship`) |
| Retrait d'un ami | Annule automatiquement les partages entre les deux comptes, dans les deux sens |
| Tests backend | `mongodb-memory-server` en devDependency, installé à l'étape 1 après confirmation |
| Performances | ~~Vidéo + audio (caméra facultative)~~ **Play-back : image de la caméra + musique de la piste, micro jamais demandé** *(modifié le 30/11/2026, bloc A)*, 640×480 à ~1 Mbps, 5 min max, quota de 500 Mo par utilisateur, privées par défaut |
| Lecteur karaoké *(abandonné le 30/11/2026)* | Étape 6 abandonnée par manque de temps ; pas de paroles défilantes pendant l'enregistrement |
| Suppression d'une piste | Supprime aussi toutes les performances liées (métadonnées et fichiers) |
| Lecture des médias | Blob + ObjectURL conservés ; jeton média et streaming Range reportés en option finale |
| Paroles automatiques *(décision modifiée le 30/11/2026, étape 5b)* | Recherche **à la demande du propriétaire** sur le service public LRCLIB, faite par le serveur ; la case « J'ai le droit d'utiliser ces paroles » reste obligatoire |

### 1. Fonctionnalités
**Karaoké** — *État final : lecteur karaoké abandonné ; paroles gérées par l'API mais absentes de l'interface ; enregistrement remplacé par le play-back (image + musique, sans micro). Voir « Bilan ».*
- Paroles synchronisées au format **LRC** (`[mm:ss.xx] ligne`). Seul le propriétaire peut les saisir, les coller ou importer un fichier .lrc. ~~Aucune récupération automatique depuis un service tiers.~~ *Modifié le 30/11/2026 (étape 5b) : le propriétaire peut aussi lancer une recherche sur le service public LRCLIB, qui pré-remplit l'éditeur.*
- Éditeur de synchronisation : on colle le texte, on lance la piste et on appuie sur « Marquer » (ou Espace) au début de chaque ligne. Un décalage global est réglable.
- Lecteur karaoké : la ligne en cours est surlignée et défile. Cliquer sur une ligne fait sauter la piste à ce moment.
- Enregistrement caméra + micro (ou micro seul) pendant la lecture : compte à rebours 3-2-1, arrêt manuel ou à la fin de la piste, puis aperçu avec Envoyer / Recommencer / Jeter.
- L'enregistrement ne contient que la voix et l'image de l'utilisateur. À la relecture, la vidéo et la piste démarrent ensemble avec un décalage `offsetMs` réglable. Pas de mixage côté serveur.
- Page « Mes performances » : liste, suppression, mêmes règles de visibilité et de partage que les pistes. *État final : onglet « Enregistrements » de la bibliothèque ; visibilité modifiable par l'API, **pas de partage ciblé** des enregistrements.*

**Visibilité et partage**
- Chaque piste et chaque performance est `private` ou `public`.
- Amis : recherche d'un utilisateur par son nom, demande, acceptation ou refus, retrait.
- Partage ciblé avec un ou plusieurs amis. Le serveur refuse (400) un destinataire qui n'est pas ami. Après révocation, l'accès suivant renvoie 404, y compris sur la route qui sert le fichier.
- Un non-propriétaire peut lire, écouter et chanter, mais jamais modifier, supprimer, éditer les paroles ou repartager.
- La bibliothèque a trois onglets : « Mes pistes », « Partagées avec moi », « Public ».

**Recherche et récents**
- Recherche sur le titre et le nom de fichier, sans tenir compte de la casse ni des accents, paginée. Elle ne porte que sur les pistes accessibles : le filtre est appliqué dans la requête MongoDB.
- Filtres : périmètre (mes pistes / partagées / public), « avec paroles ». *État final : le filtre « avec paroles » existe dans l'API, plus dans l'interface.*
- « Récemment ajoutés » : les N dernières pistes accessibles.

**Plus tard** : lecteur A-B (boucle et vitesse), likes, commentaires horodatés, profils publics, playlists. *État final : likes et commentaires (non horodatés) faits, plus les notifications et la photo de profil, non prévues ; le reste n'est pas fait.*

### 2. Écrans
*État final : la bibliothèque (`/tracks`) a 4 onglets (Mes pistes, Partagées avec moi, Public, Enregistrements) ; les écrans 3 à 6 ont été remplacés par `/tracks/:id/playback` (play-back) et l'onglet Enregistrements ; s'y ajoutent `/studio`, `/profile` (photo) et la cloche de notifications. Les emojis ont été remplacés par des icônes SVG.*

0. **Studio test `/studio-test`** : autoriser caméra et micro, aperçu en direct, format choisi par le navigateur, enregistrement de 5 s avec compte à rebours, relecture, taille du fichier, Télécharger / Recommencer. Messages en français si la permission est refusée, s'il n'y a aucun périphérique, si MediaRecorder est absent ou si la page n'est pas en HTTPS.
1. **Bibliothèque `/tracks`** : recherche et filtres, trois onglets. Chaque carte affiche le titre, le propriétaire (si ce n'est pas moi), un badge 🔒 / 🌍 / 👥 « partagée avec N » et 🎤 si elle a des paroles. Actions : Écouter, Karaoké, et pour le propriétaire Paroles, Partager, Visibilité, Supprimer. L'envoi d'une piste permet de choisir sa visibilité.
2. **Récemment ajoutés** : bandeau de 8 cartes en haut de `/tracks`.
3. **Détail `/tracks/:id`** : lecteur, métadonnées, paroles, performances visibles sur la piste, panneau propriétaire.
4. **Éditeur de paroles `/tracks/:id/lyrics`** : texte LRC ou brut, import .lrc, mode Synchroniser, aperçu, erreurs de format signalées ligne par ligne.
5. **Karaoké `/tracks/:id/karaoke`** : aperçu caméra et paroles qui défilent, choix des périphériques, vidéo activable, Démarrer / Arrêter, puis relecture, titre, visibilité et envoi avec progression.
6. **Mes performances `/performances`** : grille de cartes et lecteur synchronisé (décalage réglable, paroles affichées par-dessus).
7. **Fenêtre Partager** : choix Privé / Public, liste d'amis à cocher, liste « Partagée avec » avec un bouton Révoquer par personne.
8. **Amis `/friends`** : recherche, demandes reçues et envoyées, liste d'amis. Retirer un ami affiche un avertissement : ses partages seront annulés.

### 3. Implémentation
**Modèles Mongoose**
- `Track`, champs ajoutés : `visibility`, `sharedWith: [ObjectId<User>]`, `lyrics { lines[{timeMs,text}], offsetMs, source }` (exclu des listes), `searchTitle` (titre normalisé). Index `{visibility, createdAt}`, `{sharedWith}`, `{ownerId, searchTitle}`.
- `Friendship` : `{ requester, recipient, userA, userB, status }`, avec un index unique sur la paire triée `{userA, userB}`.
- `Performance` : `{ ownerId, trackId, storedName, mimeType, size, durationMs, offsetMs, hasVideo, visibility, sharedWith, title }`. Pour la lire, il faut avoir accès à la performance **et** à sa piste.

**Règle d'accès unique** : `accessFilter(userId)` = `{ $or: [ {ownerId: moi}, {visibility: 'public'}, {sharedWith: moi} ] }`. C'est une fonction pure, testée, utilisée par toutes les lectures, y compris les routes de fichiers. Les écritures exigent `ownerId: moi`. Tout refus renvoie 404.

**Routes** (à reporter dans `API_CONTRACT.md` au fil des étapes)
- `GET /tracks?scope=mine|shared|public|all&q=&hasLyrics=` (sans `scope`, comportement actuel), `GET /tracks/recent`, `GET /tracks/:id`, `PATCH /tracks/:id`
- `GET|PUT|DELETE /tracks/:id/shares[/:userId]`
- `GET|PUT|DELETE /tracks/:id/lyrics`
- `GET /users/search?q=` (nom et id seulement, **jamais l'email**)
- `GET /friends`, `POST /friends/requests`, `POST /friends/requests/:id/accept`, `DELETE /friends/requests/:id`, `DELETE /friends/:userId`
- `POST|GET /performances`, `GET|PATCH|DELETE /performances/:id`, `GET /performances/:id/media`, partages identiques aux pistes

**Angular** : services `TrackService` (étendu), `FriendService`, `PerformanceService`, `RecorderService` ; parseur `lrc.ts` (fonction pure) ; ligne courante calculée par un `computed()` à partir d'un signal de temps de lecture ; composants standalone, Signals, `inject()`, messages en français.

**Choix techniques**
- Pas de ffmpeg : on stocke la voix seule avec un décalage, et on resynchronise à la lecture.
- Fichiers sur disque avec Multer (`uploads/tracks`, `uploads/performances`), limites et quota vérifiés côté serveur, contrôle des octets réels du fichier en plus du type MIME déclaré.
- Débit vidéo imposé à MediaRecorder (~8 Mo par minute).
- Recherche par préfixe sur un titre normalisé, saisie utilisateur échappée (pas d'injection ni d'expression régulière coûteuse).

### Risques identifiés
- **Stockage des vidéos** : le disque local n'est pas sauvegardé, les hébergeurs gratuits effacent le disque à chaque déploiement, et Atlas gratuit (512 Mo) ne convient pas aux vidéos. Pour le TP : quotas et nettoyage des fichiers orphelins. Un vrai produit utiliserait un stockage objet (S3 ou équivalent).
- **Formats MediaRecorder** : Chrome, Edge et Firefox produisent du WebM, Safari du MP4. Un enregistrement fait sous Chrome peut être illisible sur un ancien Safari. Les WebM produits n'indiquent souvent pas leur durée, d'où `durationMs` mesuré côté client. L'étape 0 vérifie ces points sur de vrais navigateurs.
- **Latence et écho** : 50 à 300 ms de décalage selon le matériel (davantage en Bluetooth), d'où le décalage réglable. Casque recommandé. L'annulation d'écho dégrade la voix chantée, elle sera désactivée par défaut puis vérifiée.
- **Contexte sécurisé** : la caméra et le micro ne sont accessibles qu'en HTTPS ou sur `localhost`.
- **Tests** : jsdom ne fournit ni MediaRecorder ni getUserMedia. Ces API sont simulées dans les tests unitaires, et l'enregistrement réel n'est vérifié qu'à la main.
- **Droits d'auteur des paroles** : saisie manuelle, champ `source`, case « J'ai le droit d'utiliser ces paroles », paroles jamais plus visibles que la piste. Même déclaration demandée pour rendre une piste publique.
- **Vie privée** : performances privées par défaut, confirmation avant de les rendre publiques, aucun email exposé par la recherche.

### 4. Étapes (une à la fois, avec validation entre chaque)
0. Studio test `/studio-test` (frontend seul)
1. Règle d'accès et visibilité private/public (+ `mongodb-memory-server`)
2. Recherche et récemment ajoutés
3. Amis
4. Partage ciblé et révocation
5. Paroles LRC (parseur, routes, éditeur)
5b. Paroles automatiques (service public LRCLIB, ajoutée le 30/11/2026)
6. ~~Lecteur karaoké~~ — **abandonnée** (contrainte de temps, 30/11/2026)
7. ~~Enregistrement dans le karaoké~~ → **Bloc A : play-back** (caméra + musique de la piste, local, sans envoi)
8. **Bloc B :** envoi et relecture des performances
9. ~~Lecteur A-B~~ — **non fait**
10. **Likes** (fait, avec « Aimé par ») · 11. **Commentaires** (faits, **non horodatés**) · 12. ~~Profils publics~~ (non faits) · 13. ~~Playlists~~ (non faites)
14. ~~Option finale : jeton média court et streaming HTTP Range~~ — **non faite**
15. *Ajoutés hors plan* : Studio, notifications, photo de profil, espace utilisé, nouveau design.

**Vérification à chaque étape** : `npm test` dans `backend`, puis `npm test` et `npm run build` dans `frontend-starter`. Les tests d'accès couvrent propriétaire, ami avec partage, inconnu, piste publique et accès après révocation, sur les routes de métadonnées et de fichiers. Les tests manuels se font avec deux comptes (dont un en fenêtre privée), sur Chrome et Firefox.

---

## Étape 0 — Studio test

### Objectif
Vérifier sur de vrais navigateurs, avant de construire le karaoké, que la caméra, le micro et `MediaRecorder` fonctionnent : format produit, taille, relecture, téléchargement. Créer au passage un `RecorderService` réutilisable aux étapes 7 et 8.

### Travail réalisé
- `RecorderService` (`shared/services/recorder.service.ts`) :
  - Accès à la caméra et au micro via `getUserMedia` (640×480 idéal, traitements audio « visio » désactivés).
  - Choix du format avec `MediaRecorder.isTypeSupported`, dans l'ordre : WebM VP9, WebM VP8, WebM, puis MP4 pour Safari.
  - Signaux d'état `idle | requesting | ready | countdown | recording | recorded | error`, plus `secondsLeft`, `mimeType`, `recording` (Blob), `recordingUrl` et `recordingDurationMs`.
  - Méthodes `requestAccess`, `record(durée, compte à rebours)`, `stop`, `reset`, `release`. `ngOnDestroy` arrête les minuteries, l'enregistreur et les pistes, et révoque l'ObjectURL.
- Page `/studio-test` (`components/studio-test-page`), protégée par `authGuard` :
  - Bouton « Autoriser caméra et micro », aperçu en direct (effet miroir) et format retenu.
  - « Enregistrer 5 s » avec un compte à rebours 3-2-1 puis un indicateur REC.
  - Relecture de l'enregistrement, avec sa taille, sa durée mesurée et son type.
  - Boutons « Télécharger » (`<a download>` sur l'ObjectURL) et « Recommencer ».
- Messages d'erreur en français : page non sécurisée, navigateur sans accès caméra/micro, MediaRecorder absent, permission refusée, aucun périphérique, périphérique déjà utilisé, échec de l'enregistrement. En cas d'erreur, un bouton « Réessayer » apparaît.
- Utilitaire `shared/utils/format-size.ts` et faux médias de test `shared/testing/fake-media.ts`.

### Choix techniques
- **Service fourni par le composant** (`@Injectable()` + `providers: [RecorderService]`), et non `providedIn: 'root'`. Sa durée de vie suit celle de la page : en la quittant, Angular appelle `ngOnDestroy` et la caméra s'éteint. Un singleton aurait laissé la caméra allumée.
- **Accès demandé au clic** et non à l'ouverture de la page : Safari l'exige, et l'utilisateur comprend pourquoi le navigateur lui pose la question.
- **`srcObject` affecté dans un `effect()`** à partir de `viewChild`, car Angular ne permet pas de lier `[srcObject]` dans un template.
- **Traitements audio désactivés** (`echoCancellation`, `noiseSuppression`, `autoGainControl`) : ils sont faits pour la visio et dégradent la voix chantée. L'aperçu est muet, donc aucun larsen.
- **Débits imposés** : 1 Mbps en vidéo et 128 kbps en audio, soit environ 8 Mo par minute, en vue du quota de l'étape 8.
- **Durée mesurée côté client**, car les WebM de MediaRecorder n'indiquent souvent pas leur durée.
- Si aucun type candidat n'est accepté, on laisse le navigateur choisir et on lit le type réel dans `recorder.mimeType`.

### Tests
- `recorder.service.spec.ts` (21 tests) : choix du format (WebM, repli MP4 façon Safari, aucun type, audio seul), extension du fichier, traduction des erreurs, détection des incompatibilités (page non sécurisée, pas de `mediaDevices`, pas de MediaRecorder), accès accordé ou refusé, aucun périphérique, compte à rebours puis 5 s d'enregistrement avec Blob, URL et durée (minuteries simulées), `reset` qui révoque l'URL, erreur de MediaRecorder, `ngOnDestroy` qui arrête les pistes et révoque l'URL, destruction pendant le compte à rebours sans démarrage d'enregistrement.
- `studio-test-page.spec.ts` (7 tests) : état initial, messages d'incompatibilité, refus de permission avec « Réessayer », flux branché sur l'aperçu et format affiché, parcours complet (compte à rebours, REC, relecture, lien de téléchargement `studio-test.webm`, Recommencer), caméra éteinte à la destruction de la page.
- `getUserMedia`, `MediaRecorder`, `isSecureContext` et `URL.createObjectURL` / `revokeObjectURL` sont simulés avec `vi.stubGlobal`.
- Résultat : `npm test` → 7 fichiers, **40 tests réussis** (dont 28 nouveaux) ; `npm run build` → réussi, sans avertissement.

### Limites
- **Le vrai enregistrement n'est pas testé automatiquement** : jsdom ne fournit pas ces API, les tests ne vérifient que la logique autour. La caméra, le micro, le format réel et la lecture doivent être vérifiés à la main dans chaque navigateur.
- La taille n'est pas encore limitée côté client (5 s ≈ 0,6 Mo) ; les limites serveur arriveront à l'étape 8.
- Sous Chrome, la barre de lecture d'un WebM peut afficher une durée inconnue : c'est le comportement connu, d'où la durée mesurée.
- Page technique : aucun lien dans la navigation, on y accède par l'URL.

---

## Étape 1 — Règle d'accès et visibilité private/public

### Objectif
Passer d'une bibliothèque strictement privée à des pistes **privées ou publiques**, avec une règle d'accès unique, vérifiée côté serveur sur les métadonnées **et** sur le fichier audio.

### Travail réalisé
**Backend**
- `src/access.js` : module dédié à la règle d'accès.
  - `accessFilter(userId)` renvoie le filtre MongoDB `{ $or: [{ownerId: moi}, {visibility: 'public'}] }`.
  - `canRead(track, userId)` fait le même test sur un document déjà chargé.
  - `scopeFilter(scope, userId)` combine la règle d'accès et l'onglet (`mine` ou `public`) ; il renvoie `null` pour un onglet inconnu.
- `Track` reçoit le champ `visibility` (`private` par défaut ou `public`) et un index `{visibility, createdAt}`. `toPublic()` renvoie la visibilité.
- `GET /api/tracks?scope=mine|public` :
  - sans `scope`, on obtient `mine`, comme avant ;
  - la règle est appliquée dans la requête MongoDB ;
  - un `scope` inconnu renvoie 400 ;
  - chaque piste porte `ownerName` (jointure limitée au nom, jamais l'email).
- `PATCH /api/tracks/:id` `{title?, visibility?}` :
  - un middleware de validation (`src/validation/track-patch.js`) refuse tout autre champ (par ex. `ownerId`) ;
  - le filtre `{_id, ownerId}` renvoie 404 à un non-propriétaire.
- `GET /api/tracks/:id/audio` charge la piste puis applique `canRead`. La réponse est 404 si l'accès est refusé, comme pour une piste inexistante.
- `POST /api/tracks` accepte un champ `visibility`. Une valeur invalide renvoie 400 et le fichier écrit par Multer est supprimé.
- `DELETE` est inchangé et reste réservé au propriétaire.
- `API_CONTRACT.md` documente l'objet `Track`, la règle d'accès et le détail de chaque route modifiée.

**Frontend**
- Modèle `Track` : `ownerId`, `ownerName?`, `visibility`. Nouveaux types `TrackVisibility`, `TrackScope` et `TrackPatch`.
- `TrackService` : `list(page, limit, scope)`, `update(id, patch)` (PATCH), et `upload(file, title, visibility)`.
- Page bibliothèque :
  - onglets « Mes pistes » / « Public » (`role="tab"`, `aria-selected`) ;
  - titre de la carte et message « aucune piste » adaptés à l'onglet ;
  - badge 🔒 Privée / 🌍 Publique et mention « par … » sur les pistes d'autrui ;
  - ▶ sur toutes les pistes ;
  - cadenas (bascule de visibilité) et 🗑 seulement sur ses propres pistes ;
  - choix de la visibilité à l'upload ;
  - **confirmation** avant de rendre une piste publique, que ce soit avec le cadenas ou à l'upload.

### Choix techniques
- **Une règle, deux formes** : le filtre MongoDB sert aux listes (la base ne renvoie que ce qui est lisible, et la pagination reste juste), le prédicat `canRead` sert à une piste déjà chargée. Un test vérifie sur de vrais documents que les deux donnent le même résultat.
- **Toujours `$and` avec la règle d'accès** dans `scopeFilter` : même si un onglet était mal écrit, aucune piste illisible ne pourrait sortir.
- **404 plutôt que 403** pour un accès refusé : on ne révèle pas l'existence d'une piste privée.
- **Anciennes pistes** : elles n'ont pas le champ `visibility` et ne correspondent donc jamais à `{visibility: 'public'}`. Elles restent privées sans migration, et l'API les présente comme `private`.
- **Liste blanche des champs du PATCH** : impossible de modifier `ownerId` ou `storedName` en les ajoutant au corps de la requête.
- **Nom du propriétaire seulement** (`populate("ownerId", "name")`) : l'email n'est jamais exposé.
- **Côté Angular**, `isOwner()` ne fait que masquer des boutons. Si le profil n'est pas encore chargé, il se fie à l'onglet, car « Mes pistes » ne contient que nos pistes. Le serveur reste la seule barrière.
- `returnDocument: "after"` au lieu de `new: true`, que Mongoose 9 signale comme déprécié.
- **Dépendance ajoutée** : `mongodb-memory-server` (devDependency), qui lance une vraie base MongoDB temporaire pour les tests. Atlas n'est jamais touché.

### Tests
- **Backend** (`backend/test/access.test.js`, 22 nouveaux tests ; total `npm test` : **24/24 réussis**) :
  - fonctions pures : `accessFilter`, `canRead` (dont une piste sans `visibility`), `scopeFilter`, `parseTrackPatch` ;
  - équivalence `canRead` / `accessFilter` sur de vrais documents ;
  - liste : sans scope = mes pistes ; `scope=mine` ; `scope=public` sans aucune piste privée ; `ownerName` présent sans email ni `storedName` ; scope inconnu → 400 ; sans JWT → 401 ;
  - **audio** : le propriétaire lit sa piste privée, un autre utilisateur lit une piste publique, la piste privée d'autrui → 404, identifiant inconnu ou mal formé → 404 ;
  - **PATCH** : le propriétaire passe en public puis en privé, et l'autre utilisateur perd aussitôt l'accès au fichier ; le propriétaire renomme ; un autre utilisateur reçoit 404 sur une piste privée comme publique ; visibilité inconnue ou `ownerId` → 400 ;
  - DELETE de la piste publique d'autrui → 404 ;
  - upload : visibilité par défaut privée, visibilité publique enregistrée, valeur invalide → 400 et fichier supprimé ;
  - ancienne piste sans `visibility` : jamais visible ni lisible par un autre.
- **Frontend** (`npm test` : **59/59 réussis**, dont 19 nouveaux) :
  - service : `scope` par défaut et `public`, `update` en PATCH, visibilité transmise à l'upload ;
  - composant : chargement initial `mine` ; changement d'onglet (page 1, scope public, `aria-selected`, titre, message vide) ; `isOwner` (y compris profil non chargé) ; affichage ▶ / 🗑 / cadenas / « par Bob » / badges ; bascule de visibilité (confirmation acceptée ou annulée, retour en privé sans confirmation, rechargement dans l'onglet Public, erreur 404) ; upload public confirmé avec `'public'` transmis, annulé, ou privé sans confirmation ;
  - les tests existants de suppression et de chargement sont conservés.
- `npm run build` (frontend) : réussi. Le backend n'a pas de script de build ; `node --check` passe sur tous les fichiers de `src`.

### Limites
- L'audio reste chargé en Blob via HttpClient (décision du plan) : une piste publique se télécharge entièrement avant la lecture.
- `GET /api/tracks/:id` (détail d'une piste) n'existe pas encore : il arrivera avec la page détail.
- Le titre est modifiable par l'API (PATCH), mais l'interface ne propose pas encore de le renommer.
- `npm audit` signale des vulnérabilités dans des dépendances **déjà présentes** (body-parser, mongoose, multer, proxy-addr), pas dans `mongodb-memory-server`. Elles n'ont pas été corrigées : à décider séparément.
- Les tests du composant utilisent un faux `TrackService` : l'intégration réelle front ↔ back n'est vérifiée qu'à la main.

---

## Étape 2 — Recherche et « Récemment ajoutés »

### Objectif
Retrouver une piste par son titre ou son nom de fichier, sans se soucier des majuscules ni des accents, et voir d'un coup d'œil les dernières pistes accessibles. La règle d'accès de l'étape 1 doit rester appliquée.

### Travail réalisé
**Backend**
- `src/search.js`, module de recherche en fonctions pures :
  - `normalizeText` : minuscules, accents retirés via NFD, ligatures œ/æ développées, espaces réduits ;
  - `escapeRegex` : échappe tous les caractères spéciaux ;
  - `wordPrefixRegex` : construit le motif « un mot commence par » ;
  - `searchFilter(q)` : un `$or` titre / nom de fichier par mot, au plus 5 mots et 100 caractères ; `null` si la saisie est vide.
- `Track` :
  - champs internes `searchTitle` et `searchName` (`select: false`, jamais renvoyés au client) ;
  - recalcul à la création (hook `pre("validate")`) et quand le titre change par PATCH (hook `pre("findOneAndUpdate")`) ;
  - `Track.backfillSearchFields()` remplit les pistes qui n'ont pas ces champs ;
  - `server.js` lance ce remplissage au démarrage et journalise le nombre de pistes complétées. Un échec n'empêche pas l'API de démarrer.
- `GET /api/tracks?q=` : la recherche est ajoutée en `$and` au filtre de `scopeFilter`, la pagination ne change pas, et `q` fourni plusieurs fois renvoie 400.
- `GET /api/tracks/recent?limit=8` :
  - renvoie les dernières pistes accessibles (`accessFilter`), triées par date décroissante ;
  - `limit` est ramené entre 1 et 20 (8 par défaut) ;
  - réponse `{ items }` avec `ownerName` et `visibility`.
- Fonction `toListItem` partagée par la liste et les récents (même format, jamais d'email).
- `API_CONTRACT.md` : paramètre `q`, route `/tracks/recent`, champs internes jamais exposés.

**Frontend**
- `TrackService.list(page, limit, scope, q)` n'envoie `q` que s'il n'est pas vide. Nouvelle méthode `recent(limit = 8)`.
- Barre de recherche dans la bibliothèque :
  - debounce RxJS de 300 ms ;
  - retour à la page 1, onglet actif conservé ;
  - bouton ✕ « Effacer » qui recharge immédiatement ;
  - message « Aucun résultat pour « … » dans mes pistes / les pistes publiques » ;
  - les erreurs du serveur sont affichées.
- Les réponses arrivées dans le désordre sont ignorées : un numéro de requête empêche une ancienne recherche lente d'écraser la nouvelle.
- Composant `RecentTracksComponent`, le bandeau « Récemment ajoutés » :
  - 8 cartes au maximum, avec titre, auteur (« vous » pour ses pistes), date, badge 🔒/🌍 et ▶ ;
  - défilement horizontal ;
  - mis à jour après un envoi, un changement de visibilité ou une suppression.
- Utilitaire `shared/utils/format-date.ts`.

### Choix techniques
- **Champs normalisés stockés** plutôt que normalisés à chaque requête : MongoDB ne sait pas ignorer les accents dans une regex. On compare donc une saisie normalisée à des copies déjà normalisées.
- **`searchName` en plus de `searchTitle`** : la recherche sur le nom de fichier doit aussi ignorer les accents (« noel » trouve « Archive-Noël.mp3 »). Une regex avec l'option `i` sur `originalName` aurait ignoré la casse mais pas les accents.
- **Préfixe de mot** avec le motif `(?:^|[^a-z0-9])terme` : « blu » trouve « Blues » et « Café Blues », mais « lues » ne trouve rien.
- **Sécurité de la regex** : la saisie est entièrement échappée, donc prise littéralement. Le motif n'a aucune répétition imbriquée (pas de ReDoS), et la saisie est tronquée à 100 caractères et 5 mots.
- **La recherche ne fait que restreindre** (`$and` avec la règle d'accès) : impossible d'élargir le résultat par la saisie.
- **Remplissage au démarrage** plutôt qu'à chaque requête : il est fait une fois, sans coût ensuite, et testé. La recherche n'a pas besoin de gérer les pistes sans champ.
- **Hook de requête** pour le PATCH : `findOneAndUpdate` ne déclenche pas les hooks de document, donc `searchTitle` est ajouté à la mise à jour quand `title` change.
- **Le debounce compare à la recherche appliquée** (`searchTerm`), pas à la frappe précédente. Ainsi « Effacer » recharge tout de suite sans requête en double 300 ms plus tard, et retaper la même recherche après l'avoir effacée la relance.

### Tests
- **Backend** (`backend/test/search.test.js`, 23 nouveaux ; total **47/47 réussis**) :
  - fonctions pures : normalisation, échappement, préfixe de mot, filtre vide et nombre de mots borné ;
  - casse (`BLUES`) ; accents dans les deux sens (`ete` et `ÉTÉ`, y compris par le nom de fichier) ; préfixe (`blu` oui, `lues` non, second mot) ; plusieurs mots ; nom de fichier ;
  - saisies spéciales (`.*(`, `(a+)+$`, `[`, `\`, `.*`, `$where`, JSON) : 200 et aucun résultat ; saisie de 6 000 caractères : réponse en moins d'1 s ;
  - `q` vide ou blanc = liste normale ; `q` fourni deux fois → 400 ;
  - **piste privée d'autrui jamais trouvée** par `q`, dans les deux onglets, ni présente dans `recent` ;
  - pagination de la recherche ; champs `searchTitle` / `searchName` jamais renvoyés ;
  - PATCH du titre qui recalcule `searchTitle` ; PATCH de la visibilité seule qui n'y touche pas ;
  - **`backfillSearchFields()`** : une piste insérée sans les champs est introuvable avant le remplissage, puis trouvée par le titre et par le nom de fichier ; un second appel ne complète rien ;
  - `recent` : mes pistes et les publiques, tri par date, `ownerName` et `visibility` présents sans email ni champ interne, `limit` borné (défaut 8, `3`, `1000`→20, `-5`→1, `abc`→8) ;
  - 401 sans JWT sur `?q=` et sur `/recent`.
- **Frontend** (**84/84 réussis**, 25 nouveaux) :
  - service : `q` absent si vide, `q` nettoyé et transmis avec `scope`, `recent()` avec `limit=8` ;
  - page, avec faux timers :
    - taper vite n'envoie **qu'une requête**, après 300 ms ;
    - la recherche remet la page à 1 et garde l'onglet ;
    - le changement d'onglet conserve la recherche ; des espaces en plus ne relancent rien ;
    - Effacer recharge immédiatement, sans doublon, et l'on peut retaper la même recherche ;
    - une réponse lente ignorée ; « aucun résultat » ; erreur affichée ; bouton ✕ ;
  - bandeau : chargé à l'ouverture, rechargé après un changement de visibilité, un envoi ou une suppression ; erreur ; ▶ lance la lecture ;
  - `RecentTracksComponent` : titre, auteur (« vous » / « Bob »), date, badges, 8 cartes au maximum, sortie `play`, message vide, erreur, piste en cours mise en évidence.
- `npm run build` (frontend) : réussi, sans avertissement. Le backend n'a pas de build ; `node --check` passe sur tout `src/`.

### Limites
- La regex de préfixe de mot ne peut pas utiliser d'index : chaque recherche parcourt les pistes accessibles du périmètre. C'est suffisant pour le TP ; à grande échelle, il faudrait un index texte ou Atlas Search.
- Pas de tolérance aux fautes de frappe (« bleus » ne trouve pas « blues »).
- Le remplissage au démarrage traite toutes les pistes concernées en une seule fois. Pour une très grosse base, il faudrait le faire par lots.
- Le bandeau ne se met pas à jour quand un **autre** utilisateur publie une piste : il faut recharger la page ou faire une action.
- `formatDate` est dans `shared/utils`, mais `tracks-page` garde sa propre copie (pas de refactoring non demandé).

---

## Étape 3 — Amis

### Objectif
Permettre aux utilisateurs de se trouver par leur nom, de s'inviter et de devenir amis. Cette relation servira à l'étape 4 à choisir avec qui partager une piste. Le serveur doit contrôler chaque droit et ne jamais exposer d'email.

### Travail réalisé
**Backend**
- `models/Friendship.js` : `{ requester, recipient, userA, userB, status: pending|accepted, createdAt }`.
  - `userA` et `userB` forment la paire **triée** (`userA < userB`), déduite automatiquement dans un hook.
  - L'**index unique** `{userA, userB}` interdit d'avoir à la fois A→B et B→A.
  - Refuser, annuler ou retirer supprime le document.
- `User.searchName` : nom normalisé (`select: false`), calculé à la création, recalculé au renommage (`PUT /users/me`, par hook de requête).
  - `User.backfillSearchNames()` remplit les comptes existants ; `server.js` l'appelle au démarrage et journalise le nombre de comptes complétés.
- `search.js` : extraction de `searchTerms()` (normalisation, troncature, découpage, bornes), réutilisée par `searchFilter` (comportement inchangé) et par la recherche d'utilisateurs.
- `routes/friends.js`, un `express.Router` monté sur `/api` :
  - `GET /users/search` : au moins 2 caractères, 10 résultats au plus, moi exclu, avec la relation de chacun (`none` / `friend` / `request-sent` / `request-received`) ;
  - `GET /friends` : amis, invitations reçues et envoyées ;
  - `POST /friends/requests` : 400 pour soi-même, 404 pour un inconnu ou un identifiant mal formé, 409 si déjà amis ou déjà invité ; une **invitation croisée** rend les deux amis ;
  - `POST /friends/requests/:id/accept` : destinataire uniquement ;
  - `DELETE /friends/requests/:id` : refus par le destinataire ou annulation par l'expéditeur ;
  - `DELETE /friends/:userId` : l'un ou l'autre des deux amis ;
  - tout ce qui ne me concerne pas → 404 ; seuls `id` et `name` sont renvoyés.
- `API_CONTRACT.md` : règles communes, formats `UserResult` / `FriendRequest`, et détail des 6 routes.

**Frontend**
- Modèles `friend.model.ts` et `FriendService` (`overview`, `search`, `invite`, `accept`, `deleteRequest`, `removeFriend`).
- Page `/friends` (protégée par `authGuard`) :
  - **recherche** avec debounce de 300 ms : aucune requête et un message d'aide sous 2 caractères, bouton ✕, « aucun utilisateur trouvé », réponses anciennes ignorées ;
  - **bouton selon la relation** : Inviter / Invitation envoyée (désactivé) / Accepter / ✓ Ami (désactivé) ;
  - **trois sections** : Mes amis (Retirer), Invitations reçues (Accepter / Refuser), Invitations envoyées (Annuler), chacune avec un compteur et un état vide ;
  - **confirmation** avant de retirer un ami : « Retirer X de vos amis ? Ses partages seront annulés. » ;
  - après chaque action, réussie ou non, la page recharge les listes et relance la recherche pour refléter l'état réel du serveur ; messages de succès et d'erreur (404, 409, autres).
- Lien **« Amis »** dans la navigation, affiché seulement quand on est connecté.

### Choix techniques
- **Paire triée et index unique** : la règle « une seule relation par couple » est garantie par la base, y compris si deux invitations partent en même temps. Le doublon renvoie 409 grâce au code d'erreur 11000.
- **Invitation croisée** : si B invite A alors que A avait invité B, on accepte l'invitation de A au lieu d'en créer une seconde. Le bouton « Accepter » de la recherche s'appuie là-dessus, car un résultat de recherche ne connaît pas l'identifiant de l'invitation.
- **404 plutôt que 403** pour une invitation ou une amitié qui ne me concerne pas, comme pour les pistes : on ne révèle rien.
- **`auth` passé route par route**, sans `router.use(auth)`. Le routeur est monté sur `/api`, et un `router.use(auth)` s'appliquerait à toute requête qui le traverse. Un test dédié vérifie que chacune des 6 routes répond 401 et que `/api/health`, `/api/auth/register` et `/api/auth/login` restent publiques.
- **Ne renvoyer que `id` et `name`** : la jointure (`populate`) est limitée à `name`. Le helper de test contrôle **chaque** réponse (pas de `@`, `email`, `searchName` ni `passwordHash`).
- **Nom normalisé stocké** (`searchName`) pour ignorer les accents, avec remplissage des anciens comptes au démarrage : même démarche qu'à l'étape 2 pour les pistes.
- **Identifiants contrôlés avant la requête** (24 caractères hexadécimaux) : un objet comme `{ "$ne": null }` envoyé dans `userId` est refusé (404) avant d'atteindre MongoDB.
- **Côté Angular**, le debounce compare à la recherche réellement envoyée, et un numéro de requête écarte les réponses arrivées dans le désordre (comme à l'étape 2). Chaque action resynchronise la page avec le serveur au lieu de modifier les listes localement.

### Tests
- **Backend** (**108/108 réussis**, dont 61 nouveaux à cette étape) :
  - `friends-auth.test.js` (27) : chacune des 6 routes répond 401 **sans JWT**, avec un **jeton illisible**, une **mauvaise signature** et un **jeton expiré** ; `/api/health`, `register` et `login` restent accessibles sans JWT ; avec un JWT valide, la route répond.
  - `friends.test.js` (27) :
    - fonctions pures (`isObjectId`, `relationFor`, `sortedPair`) ; index unique contre le doublon croisé ; paire triée automatique ;
    - invitation (201, visible des deux côtés), déjà envoyée → 409, déjà amis → 409 dans les deux sens, soi-même → 400, inconnu / mal formé / `{ $ne: null }` → 404, `userId` absent → 400, **invitation croisée** → amis avec un seul document ;
    - **acceptation par le destinataire seul** (expéditeur et tiers → 404 ; déjà acceptée → 404) ;
    - refus (puis réinvitation possible), annulation, **tiers → 404**, amitié acceptée non supprimable par la route des invitations ;
    - retrait par l'un **ou** l'autre, puis 404 ; non-ami, invitation en attente, soi-même, mal formé, tiers → 404 ;
    - recherche : casse et accents, début de mot, seulement `id` / `name` / `relation`, **2 caractères minimum** (`""`, `a`, `"  b  "`, `é` → 400), saisies spéciales sans résultat, **10 résultats au plus**, **soi-même exclu**, **les quatre relations** correctes et inversées vues de l'autre côté ;
    - **aucun email** : vérifié sur chaque réponse.
  - `user-search-name.test.js` (5) : `searchName` à la création, au renommage par `PUT /users/me`, absent de toutes les réponses et de `toPublic()`, `backfillSearchNames()`, et **démarrage réel de `server.js`** contre la base en mémoire (compte complété et ligne de log présente).
  - `search.test.js` (+2) : `searchTerms` (normalisation, troncature avant découpage, 5 mots au plus) ; `searchFilter` utilise exactement les mêmes mots.
- **Frontend** (**111/111 réussis**, 27 nouveaux) :
  - `FriendService` (6) : méthode et URL de chaque appel, `q` nettoyé, corps `{ userId }` ;
  - page `/friends` (18) :
    - trois sections et leurs boutons, états vides, erreur de chargement ;
    - Accepter / Refuser / Annuler ;
    - Retirer **avec la confirmation « Ses partages seront annulés »**, et rien n'est envoyé si l'on annule ;
    - échec 404 et 409 affichés avec resynchronisation ;
    - **debounce avec faux minuteurs** (une seule requête après 300 ms) ; moins de 2 caractères → aucune requête ; Effacer ; réponse lente ignorée ; aucun résultat ; erreur de recherche ;
    - **bouton adapté à chaque relation** (libellé et désactivation) ; Inviter relance la recherche ; Accepter passe par l'invitation croisée ; aucune action sur « envoyée » et « ami » ;
  - navigation (3) : lien « Amis » absent déconnecté, présent vers `/friends` une fois connecté, disparaît à la déconnexion.
- `npm run build` (frontend) : réussi, sans avertissement. `node --check` passe sur tout `backend/src`.

### Limites
- **« Ses partages seront annulés »** : le message est affiché dès maintenant, mais l'annulation réelle des partages sera ajoutée à `DELETE /friends/:userId` à l'étape 4, quand les partages existeront.
- La recherche d'utilisateurs, comme celle des pistes, ne peut pas utiliser d'index (regex de début de mot) : suffisant pour le TP.
- Tout utilisateur connecté peut trouver n'importe quel autre par son nom : il n'y a pas encore de réglage de confidentialité du profil.
- Pas de notification en temps réel : une invitation reçue n'apparaît qu'au chargement de la page ou après une action.
- Un compte supprimé laisserait des relations orphelines. Elles sont ignorées à l'affichage, mais pas nettoyées (il n'existe pas encore de suppression de compte).
- Les tests de la page utilisent un faux `FriendService` : l'échange réel entre l'interface et le serveur se vérifie à la main.

---

## Étape 4 — Partage ciblé et révocation

### Objectif
Permettre au propriétaire d'une piste de la partager avec certains **amis acceptés**, de voir avec qui elle est partagée et de **révoquer** un partage. La règle d'accès unique devient « propriétaire, publique **ou partagée avec moi** ». Elle reste vérifiée côté serveur, y compris sur le fichier audio. Retirer un ami annule les partages entre les deux comptes, dans les deux sens.

### Travail réalisé
**Backend**
- `Track.sharedWith: [ObjectId<User>]` (vide par défaut) et index `{sharedWith, createdAt}` pour l'onglet « Partagées avec moi ».
- `access.js` :
  - `accessFilter` = `$or [ {ownerId: moi}, {visibility: 'public'}, {sharedWith: moi} ]` ;
  - `canRead` reçoit le même troisième cas ;
  - nouveau `scope=shared` = `{sharedWith: moi, ownerId ≠ moi}`, toujours combiné en `$and` avec la règle d'accès.
  - La liste, la recherche, les récents et `GET /tracks/:id/audio` en profitent sans autre changement.
- `validation/shares.js` : `parseShareBody` valide `{ userIds }` (liste, identifiants bien formés, autres champs refusés, doublons retirés, 50 au plus, pas soi-même) et le middleware `validateShareBody`.
- `sharing.js` :
  - `acceptedFriendIds(me, ids)` : qui, parmi `ids`, est un ami **accepté** ;
  - `revokeSharesBetween(a, b)` : deux `updateMany` + `$pull`, un par sens.
- `routes/shares.js` (routeur monté sur `/api`, `auth` passé route par route, propriétaire uniquement) :
  - `GET /tracks/:id/shares` → `{ items: [{id, name}] }` ;
  - `PUT /tracks/:id/shares` remplace la liste. Il renvoie 400 si un identifiant n'est pas un ami accepté, et **rien n'est modifié** dans ce cas ;
  - `DELETE /tracks/:id/shares/:userId` → 204, ou 404 si la personne n'est pas dans le partage.
- `DELETE /friends/:userId` appelle `revokeSharesBetween` après la suppression de l'amitié et journalise le nombre de partages annulés.
- Réponses :
  - `sharedWith` n'est **jamais** renvoyé ;
  - le propriétaire reçoit `sharedCount` (listes, récents, `POST`, `PATCH`) ;
  - un destinataire ne reçoit pas ce champ.
- `package.json` : `npm test` lance les fichiers de test l'un après l'autre (`--test-concurrency=1`, voir les choix techniques).
- `API_CONTRACT.md` : règle d'accès, `scope=shared`, `sharedCount`, détail des 3 routes et effet du retrait d'un ami.

**Frontend**
- Modèle : `TrackScope` reçoit `'shared'`, `Track` reçoit `sharedCount?`, et un nouveau type `ShareRecipient`.
- `TrackService` : `shares(id)`, `setShares(id, userIds)` (PUT), `revokeShare(id, userId)`.
- Bibliothèque :
  - troisième onglet **« Partagées avec moi »**, avec titre, message vide et message « aucun résultat » propres à cet onglet ;
  - badge **👥 « partagée avec N »** sur mes pistes partagées ;
  - badge **👥 « Partagée avec vous »** sur une piste privée d'autrui ;
  - bouton **👥 Partager** sur mes pistes uniquement.
- Le bandeau « Récemment ajoutés » affiche les mêmes badges.
- Nouveau composant `share-dialog` (fenêtre **Partager**) :
  - visibilité **Privé / Public**, avec confirmation avant de rendre publique ;
  - **amis à cocher** (seulement ceux qui n'ont pas encore accès), puis « Partager » ;
  - liste **« Partagée avec (N) »** avec un bouton **Révoquer** par personne ;
  - messages de succès et d'erreur en français ;
  - fermeture par ✕, par un clic sur le fond ou par Échap.
- `publicConfirmation` est déplacé dans `shared/utils/public-confirmation.ts` pour être partagé par la page et la fenêtre. Il est ré-exporté par `tracks-page`, donc les imports existants restent valables.

### Choix techniques
- **Une seule règle, trois cas** : le partage est ajouté à `accessFilter` / `canRead` et non dans chaque route. Toutes les lectures, dont la route du fichier, en héritent. Le test d'équivalence entre le filtre et le prédicat est rejoué avec des pistes partagées.
- **Propriétaire uniquement sur `/shares`** : la piste est cherchée avec `{_id, ownerId: moi}`. Un destinataire reçoit donc 404 : il ne peut ni voir la liste, ni repartager, ni révoquer. Même principe que `PATCH` et `DELETE`.
- **`PUT` remplace la liste entière** et vérifie **tous** les identifiants avant d'écrire. Une requête invalide ne laisse jamais un état à moitié appliqué. La fenêtre envoie « destinataires actuels + cochés ».
- **Amis acceptés seulement** : une invitation en attente ne suffit pas (testé). Un utilisateur inexistant donne aussi 400, avec le même message, sans révéler s'il existe.
- **Ne pas exposer `sharedWith`** : un destinataire ne doit pas apprendre avec qui d'autre la piste est partagée. Le propriétaire n'a besoin que du nombre dans les listes, et de la liste nominative (id + nom) dans la fenêtre.
- **Retrait d'un ami = `$pull` dans les deux sens** : la règle d'accès n'a pas besoin de vérifier l'amitié à chaque lecture. Les partages restent cohérents avec les amitiés.
- **« Partagée avec vous »** n'est affiché que pour une piste privée d'autrui : le serveur ne la renvoie que si elle m'est partagée, sans exposer `sharedWith`.
- **Tests backend en série** : avec 7 fichiers lancés en parallèle (une base en mémoire chacun), deux tests existants devenaient instables. Le test d'upload compte les fichiers du dossier partagé `data/uploads`, où le nouveau fichier de test écrit en même temps. La pagination de la recherche échouait aussi sous charge. Chaque fichier passe seul ; en série, la suite complète passe à chaque fois (vérifié 4 fois). C'est un changement de configuration, pas de code.
- Erreurs de la fenêtre : après un échec, on recharge l'état depuis le serveur **sans effacer le message d'erreur**. Les tests ont révélé ce défaut dans la première version, il est corrigé.

### Tests
- **Backend** (**131/131 réussis**, dont 23 nouveaux dans `test/shares.test.js`, plus la mise à jour du test pur d'`accessFilter`) :
  - fonctions pures : `canRead` avec partage (dont des ObjectId), `scopeFilter('shared')`, `parseShareBody` (valide, doublons, liste vide, 9 corps invalides dont `{ $ne: null }`, soi-même, plus de 50) ;
  - **matrice d'accès** :
    - **propriétaire** : 200 ;
    - **ami avec partage** : 200 sur le fichier, et la piste est dans `scope=shared` et dans les récents ;
    - **ami sans partage** sur une autre piste : 404 ;
    - **inconnu** : 404 sur le fichier, absente des listes et des récents ;
    - **piste publique** : lisible par un inconnu, mais absente de « partagées » ;
    - une piste partagée n'apparaît pas dans `scope=public` ;
  - équivalence `canRead` / `accessFilter` sur de vrais documents pour 4 utilisateurs ; `scope=shared` sans mes propres pistes ;
  - `GET /shares` : id + nom pour le propriétaire ; destinataire, inconnu, piste inconnue, id mal formé → 404 ;
  - `PUT /shares` :
    - partage puis liste vide (l'accès disparaît) ;
    - inconnu, **invitation en attente**, mélange ami + non-ami → 400 **sans modification** ;
    - utilisateur inexistant, soi-même, corps invalide → 400 ;
    - **le destinataire ne peut pas repartager** (404) ; piste inconnue → 404 ;
  - un destinataire ne peut ni `PATCH` ni `DELETE` la piste (404) ;
  - **révocation** :
    - 204, puis **404 sur le fichier audio**, piste absente de `scope=shared` et des récents ;
    - le propriétaire garde l'accès ;
    - une seconde révocation → 404 ;
    - seul le propriétaire peut révoquer ;
  - `sharedCount` : visible du propriétaire (liste, récents, PATCH), absent pour le destinataire ;
  - **retrait d'un ami** : les partages sont annulés dans les deux sens (fichier → 404, listes, `GET /shares`). Le partage avec une autre amie reste valable. On ne peut plus repartager (400) ;
  - 401 sans JWT sur les 3 routes ;
  - **chaque réponse** est contrôlée : pas d'`@`, d'`email`, de `passwordHash`, de `sharedWith` ni de `storedName`.
- **Frontend** (**138/138 réussis**, 27 nouveaux) :
  - `TrackService` (4) : `scope=shared`, GET / PUT `{userIds}` / DELETE des partages ;
  - `ShareDialogComponent` (15) :
    - chargement : amis et destinataires, seuls les amis sans accès sont cochables ;
    - états vides ; erreur 404 ;
    - « Partager » désactivé sans coche ; envoi de la liste **complète** ; décocher ;
    - refus 400 affiché et resynchronisation ;
    - Révoquer (DELETE, liste mise à jour, compte émis) ; révocation en double (404) ;
    - Public avec confirmation, annulé, Privé sans confirmation ; erreur de visibilité ;
    - fermeture par ✕ / fond / Échap ; messages d'erreur ;
  - page bibliothèque (7) :
    - 3 onglets et `scope=shared` ;
    - « aucun résultat » propre à l'onglet ;
    - carte partagée avec moi (badge, propriétaire, aucun bouton de modification) ;
    - badge « partagée avec N » (absent si 0) ;
    - le bouton 👥 ouvre la fenêtre et ✕ la ferme ;
    - `onShareChanged` met à jour la carte et le bandeau, et recharge l'onglet Public ;
  - bandeau récents (1) : badges de partage.
- `npm run build` (frontend) : réussi, sans avertissement. `node --check` passe sur tout `backend/src`.

### Limites
- **Course possible** entre le retrait d'un ami et un `PUT /shares` lancé au même instant : la vérification d'amitié et l'écriture ne sont pas dans une transaction. Dans ce cas rare, un partage pourrait subsister après le retrait (le propriétaire peut le révoquer). Une transaction MongoDB demanderait un replica set.
- Un partage garde son effet quand la piste passe en publique puis redevient privée : c'est voulu (les partages sont conservés).
- Pas de notification au destinataire : la piste apparaît dans son onglet au prochain chargement.
- Les tests de la page et de la fenêtre utilisent de faux services : l'échange réel entre l'interface et le serveur se vérifie à la main.
- Le lancement des tests backend en série rend la suite plus lente (~9 s). Pour revenir au parallèle, il faudrait donner à chaque fichier son propre dossier d'uploads, ce qui demande une modification de `app.js` hors périmètre.

---

## Étape 5 — Paroles LRC

> **État final** : l'**API** décrite ici existe toujours et reste testée. L'**éditeur** `/tracks/:id/lyrics`, le lien « Paroles », le badge 🎤 et la case « Avec paroles » ont été **retirés de l'interface** (voir « Ajustements avant le bloc B »).

### Objectif
Permettre au propriétaire d'une piste d'ajouter des paroles, synchronisées au format LRC (`[mm:ss.xx] ligne`) ou en texte brut. Il peut les saisir, les coller, importer un fichier `.lrc`, ou les synchroniser en écoutant la piste. Les paroles ne sont **jamais plus visibles que la piste**, le texte n'est jamais interprété comme du HTML, et l'utilisateur doit déclarer avoir le droit de les utiliser.

### Travail réalisé
**Backend**
- `src/lrc.js`, le parseur (fonctions pures) :
  - horodatages `[mm:ss]`, `[mm:ss.x]`, `[mm:ss.xx]` et `[mm:ss.xxx]` ;
  - plusieurs horodatages par ligne donnent une entrée chacun ;
  - tri stable par temps ;
  - métadonnées `[ar:]`, `[ti:]`… ignorées, `[offset:]` lu ;
  - un horodatage seul est gardé comme pause ;
  - texte brut sans horodatage accepté (`timeMs: null`) ;
  - erreurs `{ line, message }` ligne par ligne ;
  - fonctions `toLrc` et `formatTimestamp` pour réécrire le texte.
- `src/validation/lyrics.js` : `parseLyricsBody` vérifie `{ text, offsetMs?, source?, rightsConfirmed }` (liste blanche, `rightsConfirmed === true` obligatoire) et **reparse le texte** côté serveur.
- `Track` :
  - sous-document `lyrics { lines[{timeMs, text}], offsetMs, source, rightsConfirmedAt, updatedAt }` en `select: false` ;
  - booléen `hasLyrics`, renvoyé dans les listes, les récents, `POST` et `PATCH`.
- `src/routes/lyrics.js` :
  - `GET /tracks/:id/lyrics` applique **`canRead`**, la règle de la piste, et renvoie `{ track: {id, title, ownerId, ownerName}, lyrics | null }` ;
  - `PUT` et `DELETE` sont réservés au propriétaire, avec 404 pour les autres. L'appartenance est vérifiée **avant** le corps de la requête.
- `GET /tracks?hasLyrics=true` : filtre combiné en `$and` avec la règle d'accès et la recherche ; 400 pour toute autre valeur.
- Gestionnaire d'erreurs : un corps JSON de plus de 100 ko renvoie **413 en JSON** (avant, c'était la page d'erreur HTML d'Express).
- `API_CONTRACT.md` : format LRC accepté, limites, objet `Lyrics`, les 3 routes et le filtre.

**Frontend**
- `shared/utils/lrc.ts` : copie TypeScript du parseur, avec `textLinesForSync` en plus (retire horodatages et métadonnées avant la synchronisation).
- Modèle `lyrics.model.ts`. `Track.hasLyrics?`. `TrackService` : `list(…, hasLyrics)`, `lyrics`, `saveLyrics`, `deleteLyrics`.
- **Éditeur `/tracks/:id/lyrics`** (`authGuard`) :
  - **saisie** : zone de texte (LRC ou brut) et import `.lrc` / `.txt`. Le décalage d'une balise `[offset:]` est repris ;
  - **aperçu en direct** : chaque ligne avec son temps et son texte, et le mode (synchronisées ou non) ;
  - **erreurs de format ligne par ligne**, celles calculées en direct et celles renvoyées par le serveur ;
  - **réglages** : décalage global (champ et boutons ±100 ms, entre −10 000 et 10 000), source, case **« J'ai le droit d'utiliser ces paroles »** obligatoire (décochée à chaque ouverture) ;
  - **actions** : Enregistrer (désactivé s'il y a des erreurs, si la case n'est pas cochée ou si le décalage est invalide), puis Supprimer avec confirmation ;
  - **mode « Synchroniser »** :
    - la piste est chargée en Blob et lue dans un lecteur ;
    - la ligne courante est mise en évidence ;
    - **Marquer** ou la touche **Espace** horodate la ligne ;
    - « Annuler la dernière » efface le dernier marquage ;
    - **Terminer** écrit le LRC trié dans la zone de texte, « Abandonner » garde le texte d'origine ;
  - **non-propriétaire** : un message, sans formulaire ;
  - l'ObjectURL est révoquée quand on quitte la page.
- **Bibliothèque** : case **« 🎤 Avec paroles »**, combinée avec l'onglet et la recherche (retour à la page 1), messages vides adaptés, icône **🎤** sur les cartes et dans le bandeau des récents, lien **« Paroles »** vers l'éditeur sur mes pistes uniquement.

### Choix techniques
- **Le serveur reparse toujours le texte** : il reçoit `text` et non des lignes déjà calculées, pour qu'un client modifié ne puisse pas enregistrer des lignes non triées ou trop longues. Le parseur TypeScript ne sert qu'au confort : aperçu et erreurs pendant la frappe.
- **Deux copies du parseur** (JS et TS) : backend et frontend sont deux projets séparés, sans paquet commun. Pour éviter qu'ils divergent, **les mêmes cas sont testés des deux côtés** (`backend/test/lrc.test.js` et `shared/utils/lrc.spec.ts`).
- **Lecture = `canRead` de la piste**, sans règle propre aux paroles. Si la piste redevient privée ou si le partage est révoqué, les paroles disparaissent avec elle (testé).
- **`select: false` et `hasLyrics` stocké** : les listes ne chargent jamais les paroles (jusqu'à 20 000 caractères par piste) mais peuvent afficher 🎤 et filtrer. Une ancienne piste sans ce champ vaut `false`.
- **`GET /lyrics` renvoie un résumé de la piste** (titre, propriétaire) : l'éditeur s'ouvre en une requête, sans créer maintenant une route `GET /tracks/:id` prévue avec la page détail.
- **Appartenance avant validation** pour `PUT` : un non-propriétaire reçoit 404 et non un 400 qui confirmerait l'existence de la piste.
- **Limites** :
  - 20 000 caractères : un texte au maximum, même accentué, tient sous la limite de 100 ko d'`express.json`, et un corps plus gros reçoit 413 ;
  - 500 entrées, 200 caractères par ligne, horodatage de 99:59.999 au plus, décalage de ±10 s, source de 200 caractères ;
  - caractères de contrôle refusés.
- **Jamais de HTML** : le texte est stocké tel quel (rien à « nettoyer ») et affiché **uniquement par interpolation** Angular, qui l'échappe. Aucun `innerHTML` n'est utilisé. Un test vérifie que `<img onerror>` et `<script>` s'affichent comme du texte sans créer d'élément.
- **Droits** : `rightsConfirmed` doit valoir exactement `true` (`"true"` est refusé). La date est conservée (`rightsConfirmedAt`) mais n'est pas renvoyée. La case est décochée à chaque ouverture : on confirme à chaque enregistrement.
- **Synchronisation** : le temps vient de `audio.currentTime` au moment du marquage. Revenir en arrière dans la lecture est permis, et le résultat est trié comme côté serveur. La touche Espace ne marque pas quand le focus est dans un champ ou sur un bouton : sur le bouton Marquer, c'est son clic qui marque, sans doublon.
- Les tests ont révélé deux défauts de la première version, corrigés avant la fin : un message lu hors Signal dans le template (pas de mise à jour sans zone.js), et une balise `<audio>` affichée avec un `src` vide avant le chargement.

### Tests
- **Backend** (**159/159 réussis**, dont 28 nouveaux) :
  - `lrc.test.js` (11) :
    - les 4 formats d'horodatage, plusieurs horodatages par ligne, tri stable, texte brut ;
    - métadonnées, `[offset:]`, BOM, pause ;
    - **erreurs avec le bon numéro de ligne** (horodatage manquant, secondes à 75, `[1:2]`, décalage invalide) ;
    - limites (texte, lignes, longueur, caractères de contrôle, tabulation acceptée) ;
    - HTML conservé tel quel ; aller-retour `toLrc` ;
    - `parseLyricsBody` (priorité du décalage, droits absents ou `"true"`, champs inconnus, décalage décimal ou hors bornes, source trop longue, texte vide, erreurs ligne par ligne).
  - `lyrics.test.js` (17) :
    - PUT synchronisé (tri, source, décalage, `rightsConfirmedAt` en base) ;
    - texte brut ; remplacement ; `lyrics: null` sans paroles ;
    - **sans la case → 400 sans enregistrement** ;
    - erreurs ligne par ligne → 400 ;
    - 7 cas de limites → 400 ; **413** au-delà de 100 ko ; HTML conservé ;
    - **lecture** : propriétaire 200, ami **sans** partage 404, inconnu 404, **ami avec partage** 200, **piste publique** 200 pour un inconnu ;
    - **après révocation** du partage → 404 ; publique puis privée → 404 ;
    - **écriture** : destinataire, inconnu, piste publique d'autrui → 404 pour PUT (y compris avec un corps invalide) et DELETE, paroles intactes ;
    - DELETE 204 puis 404, `hasLyrics` remis à `false` ;
    - listes, récents et PATCH : `hasLyrics` présent, **paroles jamais incluses** ;
    - filtre `hasLyrics=true` : pas de piste privée d'autrui même avec paroles, combiné avec la recherche ;
    - filtre invalide ou répété → 400 ; ancienne piste = sans paroles ; 401 sans JWT ;
    - chaque réponse est contrôlée : ni email, ni `storedName`, ni `rightsConfirmedAt`, ni `sharedWith`.
- **Frontend** (**174/174 réussis**, 36 nouveaux) :
  - `lrc.spec.ts` (10) : mêmes cas que le backend, plus `textLinesForSync` ;
  - `TrackService` (2) : `hasLyrics` envoyé seulement si actif ; GET / PUT / DELETE des paroles ;
  - éditeur (20) :
    - chargement et formulaire ; sans paroles ; non-propriétaire ; profil pas encore chargé ; 404 ;
    - erreurs en direct ligne par ligne ; texte brut ; **HTML affiché comme du texte** ;
    - Enregistrer bloqué sans la case puis envoi complet ; erreurs du serveur ; bornes du décalage ;
    - Supprimer avec ou sans confirmation ;
    - import (décalage repris, extension refusée, fichier trop gros) ;
    - **synchronisation** : sans texte, marquage avec retour en arrière puis LRC trié, **Espace** (ignorée dans un champ), annulation, abandon, audio indisponible, ObjectURL révoquée ;
  - bibliothèque (3) : filtre (page 1, onglet et recherche conservés, pas de rechargement en double), messages vides, 🎤 et lien « Paroles » seulement sur mes pistes ;
  - bandeau récents (1) : 🎤.
  - Les 10 tests existants qui vérifiaient l'appel `list(…)` ont été mis à jour pour le nouveau paramètre `hasLyrics` (`false`).
- `npm run build` (frontend) : réussi, sans avertissement. `node --check` passe sur tout `backend/src`.

### Limites
- **Le vrai lecteur audio n'est pas testé automatiquement** : jsdom ne lit pas d'audio, `currentTime` est simulé. La précision du marquage (réflexes, latence du navigateur) se vérifie à la main ; le décalage global sert à la corriger.
- Les deux parseurs sont des copies : une modification doit être faite des deux côtés. Les tests communs le signalent, mais seulement si l'on pense à ajouter le cas des deux côtés.
- Le filtre « avec paroles » n'a pas d'index dédié : il restreint une requête déjà filtrée par la règle d'accès. C'est suffisant pour le TP.
- La synchronisation traite chaque ligne de texte une fois : un refrain répété doit apparaître plusieurs fois dans le texte pour être marqué plusieurs fois.
- La confirmation des droits est déclarative : rien ne vérifie réellement les droits d'auteur.
- Pas de lecteur karaoké ni d'affichage des paroles aux autres utilisateurs dans l'interface : c'est l'étape 6. L'API les sert déjà à qui peut lire la piste.
- Les tests de pages utilisent de faux services : l'échange réel entre l'interface et le serveur se vérifie à la main.

---

## Étape 5b — Paroles automatiques (LRCLIB)

> **État final** : la route `GET /tracks/:id/lyrics/search` existe et reste testée, mais le bouton « Rechercher les paroles » a disparu avec l'éditeur. Aucun appel à LRCLIB n'est donc plus déclenché par l'interface.

### Changement de décision du plan
Le plan validé le 29/11/2026 excluait toute « récupération automatique depuis un service tiers », à cause du risque lié aux droits d'auteur des paroles. Le 30/11/2026, cette décision a été **modifiée sur demande explicite, validée le jour même avant tout code**.
- **Raison** : il s'agit d'un projet universitaire, et la saisie manuelle de paroles synchronisées est longue.
- **Garde-fous conservés** :
  - la recherche n'est lancée **que par le propriétaire**, à la demande ;
  - rien n'est enregistré automatiquement ;
  - la case **« J'ai le droit d'utiliser ces paroles » reste obligatoire** à l'enregistrement ;
  - la source est pré-remplie (« LRCLIB — Artiste – Titre ») pour garder la trace de la provenance.
- **Choix du service** : **LRCLIB** (`https://lrclib.net`), retenu après lecture de sa documentation (`/docs.md`) :
  - aucune clé API, et une recherche (`/api/search`) où l'artiste est facultatif ;
  - le service demande que le client s'identifie par son `User-Agent`. Nous utilisons l'identifiant générique `GuitarPracticeCloud-TP/1.0`, sans information personnelle ;
  - **la documentation n'indique ni licence ni conditions d'utilisation des paroles**. Leur statut juridique n'est donc pas garanti par le service, d'où la case des droits.

### Objectif
Dans l'éditeur, un bouton « Rechercher les paroles » interroge, **via notre serveur uniquement**, le service public LRCLIB à partir du titre de la piste et d'un artiste facultatif. Le résultat pré-remplit l'éditeur ; le propriétaire vérifie, coche la case des droits et enregistre.

### Travail réalisé
**Backend**
- `src/lyrics-provider.js` :
  - `createLrclibClient({ fetch, baseUrl, timeoutMs, maxBytes })` appelle `GET https://lrclib.net/api/search?track_name=&artist_name=` avec le `User-Agent` générique ;
  - délai de **5 s** (`AbortSignal.timeout`), redirections refusées ;
  - réponse lue **avec une limite de 1 Mo** (`Content-Length` puis lecture par morceaux), et `Content-Type` JSON vérifié (LRCLIB renvoie certaines erreurs en texte brut) ;
  - `toCandidate` / `selectCandidates` : paroles synchronisées, sinon texte brut. Chaque texte est limité à **20 000 caractères** et passé dans **le même `parseLrc`** que `PUT /lyrics`. Un résultat instrumental, vide ou invalide est ignoré. Les paroles synchronisées passent en premier, **5 candidats** au plus, avec le texte **normalisé par notre parseur** ;
  - **relance une seule fois sans l'artiste** si rien d'utilisable n'est trouvé avec lui (`artistIgnored: true`) ;
  - erreurs traduites en `LyricsProviderError` : délai dépassé → 504, service injoignable ou réponse illisible / trop grosse → 502, 429 du service → 503 (`Retry-After` journalisé, pas de relance automatique), 404 → aucun résultat ;
  - `createRateLimiter` : **10 recherches par minute et par utilisateur**, en mémoire.
- `src/routes/lyrics.js` : `GET /tracks/:id/lyrics/search?artist=`, JWT, **propriétaire uniquement** :
  - l'artiste est validé (texte simple, 100 caractères au plus) ;
  - l'appartenance est vérifiée **avant** la limite et avant tout appel externe ;
  - 429 avec `Retry-After: 60` si la limite est atteinte ;
  - **rien n'est enregistré**.
- `createApp({ lyricsProvider, lyricsSearchLimiter })` : le client et le limiteur sont **injectables**. Par défaut, c'est le vrai client LRCLIB.
- `API_CONTRACT.md` : route, données envoyées au tiers, relance, limites, réponse et codes d'erreur.

**Frontend**
- Modèles `LyricsCandidate` et `LyricsSearchResult`. `TrackService.searchLyrics(id, artist)` n'envoie l'artiste que s'il est renseigné.
- Éditeur de paroles :
  - champ **« Artiste (facultatif) »** et bouton **« 🔍 Rechercher les paroles »** ;
  - le premier candidat pré-remplit le texte, le décalage et la **source**. La **case des droits est décochée** : Enregistrer reste désactivé tant qu'elle ne l'est pas ;
  - **confirmation** avant de remplacer un texte déjà saisi, sauf s'il s'agit du candidat précédent non modifié ;
  - liste des autres candidats (⏱ synchronisé / 📝 brut, artiste, album) pour en changer ;
  - messages : relance sans l'artiste, aucun résultat (« même sans l'artiste »), service indisponible, trop de recherches, piste introuvable.

### Choix techniques
- **Seul le serveur appelle le service** :
  - l'adresse est fixée dans le code : aucune saisie ne peut faire appeler un autre hôte, pas de SSRF ;
  - seuls le titre (lu en base, pas envoyé par le client) et l'artiste partent chez le tiers ;
  - le navigateur ne voit jamais LRCLIB.
- **`/api/search` plutôt que `/api/get`** : `/api/get` exige l'artiste, or il est facultatif chez nous.
- **Même parseur que l'enregistrement** : un candidat proposé passe forcément `PUT /lyrics`, sauf si l'utilisateur le modifie entre-temps. Les candidats que notre parseur refuse ne sont jamais montrés.
- **Relance sans l'artiste comptée comme une seule recherche** pour la limite par utilisateur. Elle n'a lieu qu'une fois : au plus deux appels au service par clic.
- **Limite par utilisateur** : la limite de LRCLIB est par IP, donc partagée par tous nos utilisateurs. Un utilisateur ne doit pas pouvoir épuiser le quota des autres.
- **Injection de dépendance** plutôt qu'un mock global de `fetch` : les tests fournissent un faux service, et aucun appel réseau réel n'est possible dans la suite.
- La recherche ne déclenche pas la case des droits à la place de l'utilisateur : la décision reste humaine et explicite.

### Tests
- **Backend** (**177/177 réussis**, 18 nouveaux dans `test/lyrics-search.test.js`, **aucun appel réseau** : le service est simulé par une fausse fonction `fetch` qui renvoie de vrais objets `Response`) :
  - fonctions pures :
    - `toCandidate` : texte normalisé, champs tronqués à 200 caractères, repli sur le texte brut, rejet des pistes instrumentales, vides, trop longues ou avec caractère de contrôle ;
    - `selectCandidates` : synchronisées d'abord, 5 au plus ;
    - limiteur (fenêtre glissante, par utilisateur) ;
  - client :
    - URL `https://lrclib.net/api/search`, paramètres encodés, **`User-Agent: GuitarPracticeCloud-TP/1.0`**, signal de délai, redirections refusées ;
    - **relance une seule fois sans l'artiste**, pas de troisième essai, pas de relance sans artiste saisi ;
    - des résultats inutilisables comptent comme « rien » ;
    - 404 = aucun résultat ;
    - **délai dépassé → 504** ; injoignable / 500 / texte brut / JSON cassé / pas un tableau → 502 ; 429 → 503 ;
    - réponse trop volumineuse (en-tête ou lecture) → 502 ;
  - route :
    - le propriétaire reçoit les candidats, titre lu en base et artiste nettoyé ;
    - **rien n'est enregistré** ;
    - destinataire d'un partage, inconnu, piste publique d'autrui, piste inconnue ou id mal formé → 404 **sans appel au service** ;
    - artiste trop long ou répété → 400 ; 401 ;
    - erreurs 502 / 503 / 504 relayées ;
    - **429 avec `Retry-After`** à la 4ᵉ recherche (limite de test : 3), sans effet sur un autre utilisateur ;
    - de bout en bout avec le vrai client sur un faux service (relance sans l'artiste).
- **Frontend** (**181/181 réussis**, 7 nouveaux) :
  - service : `artist` envoyé seulement s'il est renseigné ;
  - éditeur :
    - pré-remplissage (texte, source, case décochée, Enregistrer bloqué jusqu'à la case, source envoyée) ;
    - liste de candidats et changement sans confirmation ;
    - confirmation avant d'écraser un texte (annuler le garde) ;
    - messages « sans l'artiste » et « aucun résultat » ;
    - erreurs 503 et 404 ;
    - `candidateSource`.
- `npm run build` (frontend) : réussi, sans avertissement. `node --check` passe sur tout `backend/src`.

### Limites
- **Le vrai service LRCLIB n'a pas été appelé** pendant le développement ni par les tests. Le format de réponse vient de sa documentation et doit être vérifié à la main (voir ci-dessous).
- **Droits d'auteur** : LRCLIB n'indique pas de licence. La case des droits est déclarative et ne garantit rien juridiquement. Acceptable pour un projet universitaire, pas pour un produit.
- **Vie privée** : le titre d'une piste privée part chez un tiers quand son propriétaire clique sur le bouton. L'interface l'indique (« sur le service public LRCLIB »).
- **Pertinence** : la recherche se fait par le titre (et l'artiste). Un titre de piste peu parlant (« prise 3 ») ne trouvera rien. La durée de la piste, que LRCLIB recommande pour départager, n'est pas envoyée, car nous ne la stockons pas.
- **Limiteur en mémoire** : remis à zéro au redémarrage, et non partagé si l'on lançait plusieurs instances du serveur.
- Pas de cache : chercher deux fois le même titre appelle deux fois le service.

---

## Changements de plan du 30/11/2026 (avant le bloc A)

- **Abandon du lecteur karaoké (étape 6)** et des paroles défilantes pendant l'enregistrement. **Raison : contrainte de temps.** Les paroles restent saisissables et enregistrables (étapes 5 et 5b), mais elles ne sont pas affichées pendant la lecture ou l'enregistrement.
- **« Voix + image » devient « image + musique de la piste » (play-back).** Le plan prévoyait d'enregistrer la voix au micro et de la resynchroniser à la lecture avec un décalage `offsetMs`. L'utilisatrice ou l'utilisateur ne veut pas enregistrer sa voix : la vidéo contient **l'image de la caméra et le son de la piste elle-même**, comme un clip « TikTok » en play-back.
  - **Raison** : c'est l'usage voulu. De plus, la synchronisation est gratuite (la musique est enregistrée dans la même vidéo), donc il n'y a plus de décalage voix/musique à régler, ni de problème de larsen ou d'écho.
  - Le **micro n'est jamais demandé** (`getUserMedia({ video, audio: false })`).
- Les anciennes étapes 7 et 8 deviennent les **blocs A** (enregistrement local) et **B** (sauvegarde des performances, inchangé).

## Bloc A — Play-back (caméra + musique de la piste)

> **État final** : le lien « 🎤 Chanter » est devenu « Enregistrer » (icône SVG). Le titre de la page vient de l'URL (`?title=`) et non plus de `GET /lyrics`. Un curseur permet de choisir le point de départ de la musique (voir « Ajustements avant le bloc B »).

### Objectif
Depuis la bibliothèque (« 🎤 Chanter »), se filmer pendant que la piste joue :
- compte à rebours 3-2-1, puis la musique et l'enregistrement démarrent ensemble ;
- arrêt manuel ou à la fin de la piste ;
- aperçu avec Recommencer, Télécharger et Jeter.

La vidéo contient l'image de la caméra et le son de la piste, mélangés **dans le navigateur**. L'envoi au serveur vient au bloc B.

### Travail réalisé
- **`PlaybackAudioService`** (`shared/services/playback-audio.service.ts`), fourni par la page :
  - `connect(<audio>)` : un seul `AudioContext`, puis `createMediaElementSource` (une seule fois par balise, le résultat est réutilisé) ;
  - la source est reliée à **`ctx.destination`** (la musique reste audible dans les haut-parleurs ou le casque) **et** à un `createMediaStreamDestination()`, dont la piste audio est renvoyée ;
  - `resume()` (contexte souvent « suspendu » avant un clic), `close()` et `ngOnDestroy()` ferment le contexte et arrêtent la piste ;
  - `unsupportedReason()` : message français si Web Audio est absent. `webkitAudioContext` (ancien Safari) est accepté.
- **`RecorderService`**, étendu sans changer le comportement du studio test :
  - `requestAccess(video, microphone = true)` : avec `microphone = false`, **`audio: false`** ;
  - `unsupportedReason(cameraOnly)` et `describeMediaError(error, cameraOnly)` donnent des messages qui ne parlent que de la caméra ;
  - `record(durée, compte à rebours, { audioTracks, onStart })` : à la fin du compte à rebours, MediaRecorder reçoit `new MediaStream([vidéo de la caméra + piste de la musique])`, et **`onStart` est appelé juste après `recorder.start()`**. La page y lance la musique.
- **Page `/tracks/:id/playback`** (`components/playback-page`, `authGuard`) :
  - **chargement** : le titre vient de `GET /tracks/:id/lyrics` (résumé de la piste, même règle de lecture), la piste est chargée en Blob et lue par ObjectURL dans une balise `<audio>` sans contrôles, pilotée par la page ;
  - **navigateur incompatible** (page non HTTPS, pas de caméra, pas de `MediaRecorder`, pas de Web Audio) : message français, aucun bouton, pas de plantage ;
  - **parcours** :
    - « 📷 Activer la caméra » : vidéo seule, aperçu en miroir ;
    - « ▶ Démarrer (3-2-1) » : la musique repart de 0 et démarre avec l'enregistrement ;
    - indicateur « ● REC » avec le temps restant ;
    - arrêt par **« ■ Arrêter »**, par la **fin de la piste** (événement `ended`) ou au bout de la durée de la piste, **5 min au plus** ;
  - **aperçu** de la vidéo (image + musique), avec durée, taille et format ;
  - **actions** :
    - **↺ Recommencer** : jette la prise et relance aussitôt le compte à rebours ;
    - **⬇ Télécharger** : fichier `playback-<titre>.webm` ou `.mp4` ;
    - **🗑 Jeter** : avec confirmation, retour à l'aperçu caméra ;
  - **en quittant la page** : musique en pause, ObjectURL de la piste révoquée. Les services fournis par la page sont détruits avec elle, ce qui **coupe la caméra**, révoque l'URL de la vidéo et **ferme l'AudioContext**.
- **Bibliothèque** : lien **« 🎤 Chanter »** sur **chaque carte**, donc sur toute piste que je peux lire (la liste est déjà filtrée par le serveur), vers `/tracks/:id/playback`.
- `API_CONTRACT.md` : **inchangé**, aucune route ajoutée ni modifiée.

### Choix techniques
- **Mélange dans le navigateur, pas de ffmpeg** : la piste audio issue de Web Audio est simplement ajoutée au flux vidéo de la caméra. MediaRecorder produit une vidéo déjà synchronisée, sans traitement serveur.
- **Deux sorties pour une même source** : `createMediaElementSource` détourne le son de la balise `<audio>`. Sans la connexion à `ctx.destination`, la musique deviendrait muette pendant l'enregistrement.
- **Une seule source par balise** : le navigateur lève une erreur si l'on appelle `createMediaElementSource` deux fois sur la même balise, d'où la réutilisation (Recommencer) et le test dédié.
- **Démarrage synchronisé** : la musique est lancée dans `onStart`, c'est-à-dire juste après `MediaRecorder.start()`, et non à la fin d'un `setTimeout` séparé. Les deux partent sur le même tour de boucle.
- **`resume()` au clic** : Chrome et Safari créent l'`AudioContext` suspendu tant que l'utilisateur n'a pas interagi.
- **Services fournis par la page** (`providers`), comme au studio test : leur durée de vie suit la page, donc la caméra et l'AudioContext sont libérés en la quittant.
- **Le titre est lu via `GET /lyrics`**, qui renvoie déjà le résumé de la piste avec la règle de lecture : aucune route nouvelle n'a été créée pour ce bloc.
- **Pas de micro** : moins de permissions demandées, pas de larsen, et un message d'erreur centré sur la caméra.

### Tests
- **Frontend : 205/205 réussis**, dont 24 nouveaux. `AudioContext`, `MediaStream`, `getUserMedia`, `MediaRecorder`, `play()` et `pause()` sont **simulés** (jsdom ne les fournit pas). Faux objets dans `shared/testing/fake-audio-context.ts` et `fake-media.ts`.
  - `PlaybackAudioService` (6) :
    - source reliée **aux haut-parleurs et au flux**, piste renvoyée ;
    - **une seule** `createMediaElementSource` par balise ;
    - `resume()` ;
    - **fermeture** du contexte et arrêt de la piste à la destruction ;
    - navigateur sans Web Audio (message, erreur explicite) ; `webkitAudioContext`.
  - `RecorderService` (+4) :
    - **`audio: false`** demandé ;
    - messages « caméra seule » ;
    - flux enregistré = **vidéo de la caméra + musique**, sans micro ;
    - `onStart` appelé exactement à la fin du compte à rebours ;
    - studio test inchangé.
  - page play-back (13) :
    - durée maximale et nom de fichier ; chargement ; piste 404 ;
    - **sans Web Audio** et **sans MediaRecorder** : message français, aucun bouton ;
    - caméra refusée (« Réessayer ») ; micro jamais demandé ;
    - parcours complet avec faux minuteurs : **3-2-1, puis musique et enregistrement ensemble**, piste audio enregistrée = celle de l'AudioContext, **fin de piste**, aperçu, lien de téléchargement ;
    - Arrêter ; durée maximale ; Recommencer (branchement réutilisé) ; Jeter (confirmation) ;
    - **quitter la page** : caméra coupée, AudioContext fermé, ObjectURL révoquée.
  - bibliothèque (1) : « 🎤 Chanter » sur mes pistes et sur celles d'autrui.
- `npm run build` : réussi, sans avertissement. Backend : inchangé (177/177 à l'étape 5b).

### Limites
- **Le vrai mélange audio n'est pas testé automatiquement** : jsdom n'a ni Web Audio, ni caméra, ni MediaRecorder. Le son présent dans la vidéo, la synchronisation, le volume et le format doivent être vérifiés à la main sur Chrome, Firefox et Safari.
- **Latence de la caméra** : l'image peut avoir quelques dizaines de millisecondes de retard sur la musique selon le matériel. Ce n'est pas corrigé.
- Sous Chrome, la vidéo WebM produite n'indique souvent pas sa durée (comportement connu de MediaRecorder) : la durée affichée est mesurée.
- **Rien n'est encore envoyé au serveur** : fermer la page perd la prise (sauf si elle a été téléchargée). C'est le bloc B.
- La musique est chargée entièrement en mémoire (Blob) avant de pouvoir démarrer, comme pour la lecture classique.

---

## Ajustements avant le bloc B (30/11/2026)

### 1. Paroles retirées de l'interface (simplification)
- **Retirés du frontend** :
  - lien « Paroles », badge 🎤 (cartes et bandeau des récents), case « Avec paroles » ;
  - route `/tracks/:id/lyrics` et page de l'éditeur ;
  - parseur `shared/utils/lrc.ts`, `lyrics.model.ts`, méthodes de paroles de `TrackService` et leurs tests (43 tests frontend retirés avec le code).
- **Raison** : simplifier l'application, puisque le lecteur karaoké est abandonné. Sans affichage pendant la lecture, l'éditeur n'avait plus d'usage dans le parcours.
- **L'API reste** : `GET|PUT|DELETE /tracks/:id/lyrics`, `GET /tracks/:id/lyrics/search` et `?hasLyrics=` sont inchangés et toujours documentés dans `API_CONTRACT.md`. Les tests backend (177) passent toujours, sans modification.
- **Titre de la page play-back** : elle n'appelle plus `GET /tracks/:id/lyrics`. La bibliothèque transmet le titre dans l'URL (`/tracks/:id/playback?title=…`). Ce titre ne sert qu'à l'affichage, par interpolation (pas de HTML). L'accès réel à la piste reste vérifié par le serveur sur `GET /tracks/:id/audio`. Sans paramètre, la page affiche « Piste ».

### 2. Point de départ de la musique
- **Réglage** : un curseur « Commencer la musique à mm:ss », de 0 à la durée de la piste (lue sur l'événement `loadedmetadata`), avec un bouton « ▶ Écouter à partir d'ici » / « ■ Arrêter l'écoute ».
- **Au départ de l'enregistrement** :
  - au « Démarrer », `currentTime` prend la valeur choisie ;
  - après le 3-2-1, la musique et l'enregistrement partent ensemble, à partir de ce point ;
  - la durée maximale devient « durée de la piste − départ » (5 min au plus) ;
  - le curseur est bloqué pendant l'enregistrement.
- **Tests** : bornes du curseur, écoute depuis le point choisi, départ de la musique à ce point, arrêt automatique à la fin du reste de la piste (faux minuteurs, durée et position simulées sur la balise audio).

### 3. Style
- **Cartes de la bibliothèque** :
  - contenu en colonne : titre complet qui passe à la ligne (`overflow-wrap: anywhere`), badges, nom du fichier (tronqué avec « … »), taille et date ;
  - puis une **rangée d'actions séparée** en `flex-wrap`, qui reste dans la carte quelle que soit sa largeur ;
  - « 🎤 Chanter » devient **« 🎥 Enregistrer »**.
- **Page play-back** :
  - les deux colonnes passent l'une sous l'autre sur un écran étroit ;
  - scène 4:3 commune à la caméra et à l'aperçu, limitée à 60 % de la hauteur d'écran ;
  - vidéo en `object-fit: contain` ;
  - boutons alignés en rangée avec retour à la ligne.

### Tests
- **Frontend : 167/167** (205 − 43 tests de paroles retirés + 5 nouveaux). `npm run build` réussit.
- **Backend : 177/177**, inchangé.
- **Non testé automatiquement** : le rendu visuel (largeurs, retours à la ligne) se vérifie à la main, sur grand écran et en largeur de téléphone.

---

## Bloc B — Sauvegarde des performances

### Objectif
Envoyer au serveur la vidéo play-back enregistrée au bloc A, et la retrouver dans un 4ᵉ onglet « Enregistrements » de la bibliothèque (lecture, titre, suppression). Le serveur contrôle les limites, le quota et les droits sur la piste. Les accès refusés répondent 404, y compris sur la vidéo elle-même.

### Travail réalisé
**Backend**
- **Modèle** `models/Performance.js` : `{ ownerId, trackId, title (120 car.), storedName (select: false), mimeType, size, durationMs, visibility (private par défaut) }`, avec un index `{ ownerId, createdAt }`.
- **Règle d'accès** : `access.js` reçoit `canReadPerformance(perf, track, moi)` (fonction pure) : **piste lisible** (règle existante) **et** (propriétaire **ou** performance publique).
- **Stockage** `performance-storage.js` :
  - dossier dédié `data/uploads/performances` ;
  - `baseMimeType` (`video/webm;codecs=…` → `video/webm`) ;
  - `matchesSignature` contrôle les **octets réels** du fichier (WebM : `1A 45 DF A3` ; MP4 : `ftyp` aux octets 4 à 7) ;
  - `removePerformanceFile` ;
  - `cleanupOrphanPerformanceFiles` supprime les fichiers sans document, avec un délai de grâce d'1 h.
- **Validation** `validation/performance.js` : champs du `POST` (trackId, durée de 1 à 302 000 ms, titre, visibilité) et du `PATCH` (liste blanche `title` / `visibility`).
- **Routes** `routes/performances.js`, avec `auth` passé **avant** Multer :
  - **`POST /performances`** :
    - Multer avec un nom aléatoire, 50 Mo au plus (413), types WebM / MP4 ;
    - puis, dans l'ordre : champs, octets réels, **piste lisible** (sinon 404), **quota de 500 Mo** par utilisateur (413) ;
    - **chaque refus supprime le fichier reçu** ;
    - titre par défaut « Play-back — *titre de la piste* » ;
  - **`GET /performances`** : mes enregistrements dont la piste m'est encore lisible (règle appliquée dans la requête MongoDB), paginés, avec `trackTitle` ;
  - **`GET /performances/:id`** et **`GET /performances/:id/media`** : `canReadPerformance`, sinon **404** ;
  - **`PATCH /performances/:id`** : propriétaire et piste encore lisible ;
  - **`DELETE /performances/:id`** : propriétaire (même sans accès à la piste), document **et** fichier.
- **Cascade** : supprimer une piste (`DELETE /tracks/:id`) supprime aussi **toutes** ses performances (de tous les utilisateurs) et leurs fichiers.
- **Démarrage** : `server.js` lance le nettoyage des orphelins (non bloquant, journalisé).
- `createApp({ performanceQuotaBytes })` : quota injectable pour les tests.
- `API_CONTRACT.md` : objet `Performance`, règle d'accès, les 6 routes, la cascade et les orphelins.

**Frontend**
- `PerformanceService` :
  - `upload` envoie le **type de base** (voir les choix techniques), avec suivi de progression ;
  - `list`, `media` (Blob), `delete`.
- **Page play-back**, une fois la prise terminée :
  - champ « Titre de l'enregistrement » (titre par défaut en indication) ;
  - bouton **« 💾 Enregistrer dans mes enregistrements »** avec progression, puis « ✓ Enregistrée » et un lien vers l'onglet ;
  - pas de double envoi de la même prise ; une nouvelle prise (Recommencer) peut être envoyée ;
  - erreurs en français (quota, taille, piste inaccessible) avec le conseil de télécharger la vidéo.
- **Bibliothèque** : 4ᵉ onglet **« 🎥 Enregistrements »**, aussi ouvert directement par `/tracks?tab=recordings`. Composant `recordings-list` :
  - cartes avec titre, piste, durée, taille et date ;
  - **▶ Lire** : vidéo chargée en Blob puis lue par ObjectURL (révoquée en changeant de vidéo ou en quittant) ;
  - **🗑 Supprimer** avec confirmation ;
  - pagination, état vide, erreurs.

### Choix techniques
- **Type MIME de base à l'envoi** : MediaRecorder produit `video/webm;codecs=vp9,opus`, et un essai a montré que **Multer (busboy) ne sait pas lire ce type** (la virgule dans le paramètre) : il le remplace par `text/plain`, et la vidéo serait refusée. Le frontend envoie donc `video/webm` ou `video/mp4`. Un test backend documente ce cas.
- **Octets réels en plus du type déclaré** : le type MIME vient du client et peut mentir. Les premiers octets prouvent que c'est bien un conteneur WebM ou MP4.
- **Lecture d'une performance = piste lisible ET (propriétaire ou publique)** : la vidéo contient la musique de la piste, elle n'est jamais plus visible qu'elle. Après la révocation d'un partage, l'auteur lui-même ne peut plus la lire, mais **peut toujours la supprimer** : on garde la main sur ses propres données.
- **Quota calculé en base** (`$group` sur `size`) au moment de l'envoi, une fois la taille réelle connue.
- **Ordre des contrôles** : authentification avant Multer (aucun fichier écrit sans JWT), puis contrôles peu coûteux, puis base de données. Tout refus passe par une seule fonction `reject`, qui supprime le fichier.
- **Orphelins** : cascade à la suppression d'une piste, suppression immédiate en cas de refus, et nettoyage au démarrage pour les cas restants (plantage entre l'écriture du fichier et la base). Le délai d'1 h évite d'effacer un envoi en cours.
- **4ᵉ onglet dans la bibliothèque** plutôt qu'une page séparée : c'était la demande, et l'onglet réutilise la mise en page des cartes. Il est piloté par un signal distinct du `scope` des pistes (ce n'est pas un périmètre de l'API `/tracks`).
- Les tests ont révélé un défaut de la première version, corrigé : après une lecture refusée (404), le rechargement de la liste effaçait le message d'erreur.

### Tests
- **Backend : 197/197 réussis**, dont 20 nouveaux dans `test/performances.test.js` (base en mémoire, vraies requêtes HTTP) :
  - fonctions pures : type de base, signatures WebM / MP4, `canReadPerformance` (dont « publique mais piste illisible » et « auteur après révocation »), validation des champs et du PATCH ;
  - **envoi** :
    - WebM sur ma piste → 201 (titre par défaut, privée, fichier présent) ; MP4 avec titre et visibilité ;
    - sur une piste partagée avec moi → 201 ;
    - **piste privée d'autrui, inconnue, mal formée ou absente → 404 sans fichier restant** ;
    - **10 refus → 400 sans fichier restant** (type déclaré, contenu qui n'est pas une vidéo, octets WebM déclarés MP4, durées, visibilité, titre, fichier absent, type avec `;codecs=`) ;
    - **plus de 50 Mo → 413**, fichier partiel supprimé ;
    - **quota dépassé → 413**, fichier supprimé, autre utilisateur non concerné ;
    - sans JWT → 401 et rien n'est écrit ;
  - **matrice d'accès** (métadonnées **et** vidéo) :
    - **propriétaire** 200 ;
    - **ami** et **inconnu** → 404 sur une performance privée ;
    - performance privée d'un ami sur **ma** piste → 404 pour moi, puis 200 une fois publique ;
    - **publique sur une piste publique** → lisible par un inconnu, puis **404 quand la piste redevient privée** ;
    - **après révocation du partage** → 404 pour son auteur (GET, vidéo, PATCH), absente de sa liste, mais suppression possible ;
    - identifiants inconnus ou mal formés → 404 ; 401 ;
  - PATCH (propriétaire, autre → 404 même publique, `ownerId` → 400) ;
  - DELETE (autre → 404 ; propriétaire → 204, fichier supprimé, vidéo 404) ;
  - liste (seulement les miennes, `trackTitle`, pagination) ;
  - **cascade à la suppression d'une piste** (performances de deux utilisateurs et fichiers) ;
  - **nettoyage des orphelins** (ancien supprimé, récent et connu gardés) ;
  - chaque réponse est contrôlée : ni `storedName` ni email ;
  - après la suite, le dossier `data/uploads/performances` est vide.
- **Frontend : 184/184 réussis**, dont 17 nouveaux :
  - `PerformanceService` (4) : type de base, champs multipart, titre omis si vide, routes ;
  - `RecordingsListComponent` (8) : affichage, vide, erreur, lecture et révocation, 404, suppression (avec ou sans confirmation), suppression de la vidéo en lecture, pagination et révocation en quittant ;
  - page play-back (4) : envoi (piste, durée, titre, progression, pas de double envoi, lien), quota (413), 404, nouvelle prise ;
  - bibliothèque (1) : onglet « Enregistrements » et retour aux pistes.
- `npm run build` : réussi, sans avertissement. `node --check` passe sur tout `backend/src`.

### Limites
- **La durée n'est pas vérifiée par le serveur** : elle est mesurée par le navigateur (les WebM de MediaRecorder n'indiquent souvent pas leur durée) et seulement bornée (5 min + 2 s). Seule la taille (50 Mo) est une vraie limite. Vérifier la durée réelle demanderait ffprobe côté serveur.
- **Quota** : deux envois simultanés du même utilisateur peuvent dépasser légèrement le quota (contrôle puis écriture sans verrou).
- **Lecture en Blob** : la vidéo est téléchargée entièrement avant de démarrer (comme l'audio). Pas de streaming HTTP Range (option finale du plan).
- **Disque local** : les vidéos ne sont pas sauvegardées et disparaîtraient avec le serveur. Un vrai produit utiliserait un stockage objet (S3 ou équivalent), comme prévu dans les risques du plan.
- L'interface ne permet pas encore de rendre une performance publique ni de la renommer : l'API le permet (`PATCH`).
- Les tests de pages utilisent de faux services : l'envoi réel d'une vraie vidéo se vérifie à la main.

---

## Studio

### Objectif
Une page `/studio` de création musicale, entièrement dans le navigateur avec Web Audio et sans fichier de sons :
- un piano jouable à la souris et au clavier d'ordinateur ;
- un séquenceur 16 pas (grosse caisse, caisse claire, charleston, basse) avec tempo réglable et lecture en boucle ;
- l'enregistrement du résultat et son ajout à la bibliothèque.

Une guitare (cordes pincées Karplus-Strong) était prévue « s'il reste du temps » : elle est faite. Temps alloué : 1 h 30.

### Format : WebM → WAV dans le navigateur
- **Problème** : MediaRecorder enregistre en WebM/Opus (Chrome, Firefox) ou MP4/AAC (Safari), alors que le backend n'accepte que MP3, WAV, OGG et M4A.
- **Solution retenue** : à la fin de la prise, le navigateur **décode** l'enregistrement (`AudioContext.decodeAudioData`) puis l'**encode en WAV** PCM 16 bits **mono** avec une fonction pure (`encodeWav`). Le WAV est déjà accepté (`audio/wav`) : **aucune route ni aucun fichier backend n'est modifié**.
- **Taille** : un WAV mono à 48 kHz pèse environ 5,8 Mo par minute, et le backend accepte 25 Mo. La prise est donc limitée à **2 minutes** (environ 11,5 Mo), avec arrêt automatique.
- **Alternatives écartées** :
  - ajouter `audio/webm` côté serveur : changement d'API, et le WebM n'est pas lu par tous les navigateurs (Safari) ;
  - encoder en MP3 : demande une bibliothèque externe ;
  - capturer le PCM directement (AudioWorklet) : plus long à écrire et à tester.

### Travail réalisé
- **Logique pure, testée sans navigateur** :
  - `shared/utils/music.ts` :
    - fréquence d'une note (la4 = 440 Hz, tempérament égal) et nom français (« Do4 ») ;
    - correspondance clavier d'ordinateur → notes, par **position physique** (`event.code`), libellés AZERTY ;
    - motifs du séquenceur (vide, par défaut, `toggleStep` sans mutation, `voicesAt`) ;
    - BPM borné entre 60 et 180, durée d'un pas (double croche) ;
    - **planification à anticipation** (`scheduleSteps`) : pas à programmer avant `maintenant + 0,1 s`, à l'instant exact de l'horloge audio, en **bouclant sur 16**, et reprise après un long retard (onglet en arrière-plan) ;
  - `shared/utils/wav.ts` : `mixToMono`, `encodeWav` (en-tête RIFF/WAVE, écrêtage) et **`karplusStrong`** (bruit initial d'une période, puis moyenne amortie, avec un générateur aléatoire injectable pour des tests déterministes).
- **`StudioAudioService`**, fourni par la page :
  - un seul `AudioContext`, avec un **volume général** relié aux haut-parleurs **et** à un `createMediaStreamDestination` (le flux enregistré) ;
  - **instruments synthétisés** :
    - piano : oscillateur triangle + octave sinus, enveloppe percussive ;
    - guitare : tampon Karplus-Strong ;
    - grosse caisse : sinus de 150 à 40 Hz ;
    - caisse claire et charleston : bruit blanc et passe-haut à 1 200 / 7 000 Hz ;
    - basse : dent de scie et passe-bas ;
  - **séquenceur** : une minuterie de 25 ms planifie les sons sur l'horloge audio (précise) ; la surbrillance du pas courant suit le son ;
  - `close()` / `ngOnDestroy` : arrêt du séquenceur et **fermeture de l'AudioContext**.
- **`StudioRecorderService`**, fourni par la page :
  - MediaRecorder sur le flux du volume général (type audio choisi par `pickMimeType`) ;
  - 2 minutes au plus, avec décompte ;
  - à l'arrêt : décodage puis `mixToMono` puis `encodeWav`, et un Blob `audio/wav` ;
  - messages français : MediaRecorder absent, échec, conversion impossible, prise vide ;
  - Recommencer révoque l'ObjectURL.
- **Page `/studio`** (`authGuard`), lien **« Studio »** dans la navigation (connecté uniquement) :
  - **clavier** : do4 à do5 (13 touches dont 5 noires), au pointeur et au clavier d'ordinateur. Les répétitions, les raccourcis et la saisie dans un champ sont ignorés. Choix **🎹 Piano / 🎸 Guitare** ;
  - **séquenceur** : grille 4 × 16 (cases `aria-pressed`, temps marqués, pas courant surligné), tempo (curseur de 60 à 180), note de basse (do2 à si2), « ▶ Lecture en boucle / ■ Arrêter », « Effacer ». Le motif par défaut est un rythme rock simple ;
  - **enregistrement** : « ● Enregistrer » (tout ce qui est joué), « ● REC » avec décompte, « Conversion en WAV… », puis **écoute**, **⬇ Télécharger** (`studio-<titre>.wav`), **↺ Recommencer**, et **📚 Ajouter à ma bibliothèque** ;
  - **ajout à la bibliothèque** : titre saisi, via le `TrackService.upload` existant, **visibilité privée**, avec progression, sans double envoi, et lien vers la bibliothèque ;
  - **navigateur sans Web Audio** : message français, aucun studio. **Sans MediaRecorder** : on peut jouer, l'enregistrement affiche un message.

### Choix techniques
- **Planification à anticipation** plutôt qu'un `setInterval` qui jouerait directement les sons : les minuteries JavaScript dérivent de plusieurs millisecondes, alors que l'horloge audio est exacte. On programme donc les sons un peu à l'avance, à leur instant précis. C'est la méthode recommandée pour Web Audio.
- **Logique pure séparée** (`music.ts`, `wav.ts`) : la partie « intelligente » (notes, boucle, planification, WAV, Karplus-Strong) se teste sans navigateur ni simulation.
- **Une seule sortie pour tout** : le volume général est enregistré tel qu'on l'entend, sans pistes multiples ni mixage.
- **Synthèse uniquement** : oscillateurs, bruit et filtres simples font partie du son des instruments. Il n'y a ni échantillon, ni effet (réverbération, écho…), ni piste multiple, comme demandé.
- **Mono 16 bits** : deux fois plus léger que la stéréo, et suffisant pour ces sons synthétisés.
- **Clavier par position physique** (`event.code`) : la même disposition « piano » fonctionne en AZERTY et en QWERTY. Les lettres affichées sont celles de l'AZERTY.

### Tests
- **Frontend : 219/219 réussis**, dont 35 nouveaux. `AudioContext` (nœuds, paramètres, tampons, `decodeAudioData`) et `MediaRecorder` sont **simulés** (`shared/testing/fake-studio-audio.ts`, `fake-media.ts`) :
  - `music.spec.ts` (8) : fréquences (la4 = 440, octaves, do4 ≈ 261,63), noms, touches noires, clavier (13 touches, libellés AZERTY), durée d'un pas et bornes du BPM, motifs, **planification** (instants exacts, horizon, **boucle après le 16ᵉ pas**, reprise après retard) ;
  - `wav.spec.ts` (4) : mono, **en-tête WAV octet par octet**, conversion 16 bits et écrêtage, **Karplus-Strong** (longueur, amortissement, récurrence exacte) ;
  - `StudioAudioService` (8) :
    - un seul contexte, volume général relié **aux haut-parleurs et au flux** ;
    - `resume` ;
    - piano (fréquences, démarrage) ;
    - guitare (tampon Karplus-Strong) ;
    - **séquenceur** : grosse caisse et basse planifiées à l'instant exact, puis **retour de la grosse caisse après 16 pas** ;
    - caisse claire et charleston filtrées ;
    - arrêt ; **fermeture de l'AudioContext** ; navigateur sans Web Audio ;
  - `StudioRecorderService` (4) :
    - flux enregistré en audio, **conversion en WAV mono** (taille, moyenne des canaux) ;
    - arrêt automatique à 2 minutes ;
    - conversion impossible ;
    - Recommencer, absence de MediaRecorder, nom de fichier ;
  - page Studio (10) :
    - sans Web Audio, sans MediaRecorder ;
    - clavier à l'écran et clavier d'ordinateur (répétition, touche inconnue, champ de saisie ignorés, touche relâchée) ;
    - guitare ;
    - grille, tempo borné, note de basse, Effacer ;
    - lecture et arrêt ;
    - **parcours complet** : enregistrement, WAV, écoute, nom de téléchargement, **ajout en `audio/wav`, privé, avec le titre saisi**, progression, pas de double envoi ;
    - erreur d'envoi et Recommencer ;
    - **AudioContext fermé en quittant** ;
  - navigation (1) : lien « Studio » seulement une fois connecté.
- `npm run build` : réussi, sans avertissement. **Backend non modifié** (197/197 au bloc B).

### Limites
- **Le son réel n'est pas testé automatiquement** (jsdom n'a pas Web Audio). Le timbre, la précision du tempo, la latence du clavier et le WAV produit se vérifient à la main.
- **La conversion dépend de `decodeAudioData`** : Chrome et Firefox décodent le WebM/Opus, Safari son MP4/AAC. Un navigateur qui ne saurait pas relire sa propre prise afficherait « La conversion en WAV a échoué ».
- **Latence du clavier** : quelques dizaines de millisecondes selon le système, non compensées. L'enregistrement capte le son tel qu'on l'entend.
- **Une seule boucle, non sauvegardée** : le motif du séquenceur est perdu en quittant la page. Une seule note de basse par motif, une octave de clavier, pas de notes tenues (chaque note a une durée fixe).
- **Pistes « Studio »** : elles sont enregistrées comme n'importe quelle piste (WAV privée), sans marque particulière.
- La page technique `/studio-test` (étape 0) existe toujours, sous une autre adresse.

### Studio — nouveau design (piano et guitare réalistes)
La logique est inchangée (synthèse, séquenceur, enregistrement WAV) ; seuls l'interface et les instruments affichés évoluent.

**Travail réalisé**
- **Plus de sélecteur Piano / Guitare** : les deux instruments sont affichés ensemble, le piano en haut, le manche au milieu, le séquenceur et l'enregistrement en dessous.
- **Piano réaliste**, de do4 à do6 (2 octaves : 15 blanches, 10 noires) :
  - touches blanches hautes, arrondies en bas ; touches noires placées à cheval entre deux blanches. Leur position est calculée par la fonction pure `pianoLayout` (index de la blanche de gauche), pas écrite à la main ;
  - **effet d'appui** : la touche s'enfonce de 3 px, change de teinte et son ombre diminue ;
  - nom de la note sur chaque touche, et lettre du clavier d'ordinateur en petit ;
  - **souris, toucher et clavier** :
    - au toucher, glisser le doigt joue chaque nouvelle touche survolée une fois (événements pointeur + `elementFromPoint`), ce qui marche aussi à la souris bouton enfoncé ;
    - le clavier d'ordinateur va maintenant jusqu'à fa5 : O L P M Ù en AZERTY (O L P ; ' en QWERTY).
- **Guitare réaliste**, un manche vu de côté :
  - bois de palissandre (dégradé et veinage), tête claire avant le sillet ivoire ;
  - **12 frettes métalliques** placées selon la règle réelle (les cases rétrécissent vers l'aigu) ;
  - **repères** aux cases 3, 5, 7, 9 et double point à la 12 ;
  - **6 cordes d'épaisseurs différentes** : graves filées en bronze doré, aiguës en acier gris. Elles sont affichées comme en tablature, Mi aigu en haut ;
  - **clic sur une corde à une case** (ou à vide, devant le sillet) : la note sonne, la corde **vibre** 0,6 s (animation) et un point marque la case ;
  - **accords prédéfinis** Mi mineur, Do, Sol, Ré, La mineur : un clic place les doigts sur le manche (○ corde à vide, ✕ corde étouffée devant le sillet) et **gratte** l'accord, du grave à l'aigu, une corde toutes les 30 ms. « Cordes à vide » retire l'accord. **« 🤚 Gratter »** rejoue l'accord choisi, ou les 6 cordes à vide ;
  - **accordage standard** Mi2 La2 Ré3 Sol3 Si3 Mi4. La note et la fréquence de chaque case sont déduites de la corde et de la case.
- **Responsive** : le piano et le manche défilent horizontalement sur petit écran. Couleurs reprises du site (vert `#1d755e`, fond `#123d32`), ombres douces.
- **Logique pure** :
  - nouveau `shared/utils/guitar.ts` : `STANDARD_TUNING`, `fretMidi`, `fretFrequency`, `fretPositions`, `fretCenter`, `stringGauge`, `isWound`, `CHORDS`, `chordNotes`, `pitchClasses`, `strumTimes` ;
  - dans `music.ts` : `PIANO_RANGE`, `pianoLayout`, `KEYBOARD_MAP_EXTRA`, `ALL_KEYBOARD_KEYS`. `KEYBOARD_MAP` et `PIANO_NOTES` sont inchangés.

**Choix techniques**
- **Manche en HTML/CSS** plutôt qu'en SVG ou en canvas : chaque case est un vrai `<button>` avec un libellé accessible (« Corde 2 (Si), case 3 : Ré4 »), cliquable et testable comme le reste de l'interface.
- **Positions des frettes calculées** (`1 − 2^(−n/12)`) : le manche a les proportions d'une vraie guitare, et le test vérifie le rapport `2^(−1/12)` entre deux cases voisines.
- **Accords vérifiés par leurs notes** : le test calcule les classes de hauteur de chaque forme (par exemple Do = {do, mi, sol}). Une case mal saisie serait donc détectée.
- **Glissé au toucher** : le piano bloque le défilement tactile (`touch-action: none`) pour que le doigt joue les touches. Sur petit écran, on fait défiler le clavier en glissant juste en dessous, dans la marge de défilement.

**Tests**
- **Frontend : 234/234 réussis.** 17 nouveaux, 2 tests de la page retirés car l'interface a changé (clavier de 13 touches, sélecteur Piano / Guitare), et 1 test adapté : la touche « P », utilisée comme « touche non attribuée », joue maintenant ré#5, et le test utilise « X ».
  - `guitar.spec.ts` (7) :
    - accordage ;
    - **notes du manche** (case 5 de Mi = La à vide, case 4 de Sol = Si à vide, La4 = 440 Hz, octave à la 12ᵉ case) ;
    - corde ou case invalide ;
    - frettes (bornes, cases décroissantes, rapport 2^(−1/12)) ;
    - épaisseurs et cordes filées ;
    - **les 5 accords** par leurs notes, avec les cordes étouffées ;
    - instants du grattage ;
  - `music.spec.ts` (+2) : 2 octaves et placement des touches noires (aucune entre mi-fa et si-do) ; touches prolongées et libellés AZERTY ;
  - page (+8) :
    - instruments affichés ensemble au-dessus du séquenceur ;
    - piano 15 + 10 touches avec nom et lettre ;
    - **appui et glissé** (chaque touche survolée une seule fois, rien après le lever du doigt) ;
    - touche L ;
    - **manche** (6 cordes d'épaisseurs croissantes, filées en bas, 12 frettes, 5 repères dont un double, sillet, 13 cases par corde) ;
    - **clic sur une case** (bonne note, vibration puis arrêt après 600 ms) ;
    - **accord de Do** (3 doigts, 1 corde étouffée, 2 à vide, 5 notes du grave à l'aigu, Gratter) ;
    - cordes à vide.
- `npm run build` : réussi, sans avertissement. **Backend non modifié.**

**Limites**
- Le rendu visuel (bois, ombres, vibration, défilement sur téléphone) **n'est pas testé automatiquement** : à vérifier à la main.
- Un accord de guitare ne se tient pas : chaque corde sonne 1,5 s (Karplus-Strong). Pas de barrés ni d'accords au-delà des 5 proposés.
- Le glissé repose sur `elementFromPoint`, simulé dans les tests (jsdom ne calcule pas la mise en page).

### Studio — correctif d'affichage (grand rectangle vert)
- **Symptôme** : sur `/studio`, un grand rectangle vert vertical (environ 170 px de large, liseré orange à gauche) masquait le piano et la guitare.
- **Cause** : les cases du **séquenceur** et celles du **manche** portaient la même classe `.cell`. La règle du manche (`position: absolute; top: 0; height: 100%`), écrite plus bas dans la feuille de style, s'appliquait aussi aux 64 cases du séquenceur. Sans parent positionné, ces cases étaient étirées sur toute la hauteur de la page et empilées par-dessus les instruments :
  - le vert venait des pas actifs (`.cell.on`) ;
  - le liseré orange venait du pas courant (`.cell.current`) ;
  - plusieurs pas actifs voisins formaient le bloc.
- **Correctif** : les cases du manche ont leur propre classe, `.fret-cell`. Le séquenceur garde `.cell`. Aucun autre changement de design.
- **Vérifications** :
  - aucune autre classe de mise en page n'est partagée entre le manche, le piano et le séquenceur (seulement `row`, `scroll-x` et `hint`, qui ne positionnent rien) ;
  - la page n'a pas de media query propre. Le bug ne dépendait pas de la largeur de la fenêtre, il ne réapparaît donc à aucune largeur.
- **Test de non-régression** : le style **calculé** des 64 cases du séquenceur n'est pas `absolute`, alors que celui des cases du manche l'est. Ça prouve que la feuille de style est bien appliquée dans le test. Aucune case ne porte la classe de l'autre instrument.
- **Résultats** : frontend **235/235**, build réussi.

---

## Likes et commentaires

### Objectif
Permettre d'aimer une piste (♥ avec compteur) et de la commenter (panneau dépliable sous la carte), en version simple, limitée à 1 heure. La règle d'accès existante est réutilisée : on ne peut aimer ou commenter que ce que l'on peut lire.

### Travail réalisé
**Backend**
- **Modèles** :
  - `Like { trackId, userId }` avec un **index unique** sur la paire ;
  - `Comment { trackId, authorId, text (1 à 500), createdAt }` avec un index `{ trackId, createdAt }`.
- **`routes/social.js`**. Chaque route commence par `readableTrack`, c'est-à-dire **`canRead`** sur la piste ; sinon **404** :
  - `PUT /tracks/:id/like` et `DELETE /tracks/:id/like` : **idempotents** (upsert / deleteOne), ils renvoient `{ likeCount, likedByMe }` ;
  - `GET /tracks/:id/comments` : du plus ancien au plus récent, 100 au plus. L'auteur est réduit à `{ id, name }`, avec `canDelete` calculé ;
  - `POST /tracks/:id/comments` : `parseCommentText` (chaîne, espaces retirés, 1 à 500 caractères, sinon 400) ;
  - `DELETE /tracks/:id/comments/:commentId` : par l'**auteur**, ou par le **propriétaire de la piste**, qui peut modérer. Le filtre MongoDB contient `trackId` (un commentaire ne se supprime pas via l'URL d'une autre piste) et, pour un non-propriétaire, `authorId: moi`. Sinon 404.
- **Listes** : `withLikes` ajoute `likeCount` et `likedByMe` aux pistes de `GET /tracks` (tous les onglets) et de `GET /tracks/recent`, en **deux requêtes pour toute la page** (une agrégation par piste, et mes likes).
- **Suppression d'une piste** : `deleteTrackSocial` supprime ses likes et ses commentaires.
- `API_CONTRACT.md` : objet `Comment`, `likeCount` / `likedByMe`, les 5 routes et leurs erreurs.

**Frontend**
- `TrackService` : `like`, `unlike`, `comments`, `addComment` (texte nettoyé), `deleteComment`.
- **Cartes de la bibliothèque** :
  - bouton **♡ N / ♥ N** (`aria-pressed`, rouge quand j'aime). L'état affiché est celui renvoyé par le serveur, sans double clic. Sur un 404, message et rechargement ;
  - bouton **💬** (`aria-expanded`) qui déplie ou replie le panneau sous la piste, et affiche le nombre de commentaires une fois chargé.
- **Composant `comments-panel`** :
  - liste avec auteur (nom seulement), date et texte **affiché par interpolation** (jamais en HTML), retours à la ligne conservés ;
  - zone de saisie avec `maxlength` 500 et compteur ; « Publier » est désactivé si le texte est vide ou blanc ;
  - **🗑** seulement si `canDelete`, avec confirmation ;
  - erreurs en français. Après un 404, le message reste affiché pendant la resynchronisation.

### Choix techniques
- **Une seule porte d'entrée** (`readableTrack` = `canRead`) pour les 5 routes : la règle d'accès n'est pas recopiée, et un partage révoqué coupe tout d'un coup (like, lecture, ajout et suppression des commentaires).
- **Like idempotent avec index unique** : aimer deux fois, ou deux clics simultanés, ne crée jamais de doublon. Le cas de l'erreur 11000 est géré, et la réponse renvoie toujours le vrai compteur.
- **`canDelete` calculé par le serveur** : l'interface n'affiche 🗑 que là où c'est permis. Le serveur revérifie quand même à la suppression (filtre `authorId` ou propriétaire).
- **Compteurs en deux requêtes par page** (agrégation `$group` et `find` de mes likes), et non une requête par carte.
- **Commentaires chargés à l'ouverture du panneau** seulement : la liste des pistes reste légère, et seul le nombre de likes y figure.

### Tests
- **Backend : 211/211 réussis**, dont 14 nouveaux dans `test/social.test.js`. Chaque réponse est contrôlée (ni email, ni `passwordHash`, `storedName` ou `sharedWith`) :
  - `parseCommentText` (espaces, 500 oui, 501 non, blanc, non textuel) ; index unique des likes ;
  - like / unlike **idempotents** avec compteur et `likedByMe` par utilisateur ;
  - `likeCount` / `likedByMe` dans `GET /tracks` (mine, shared, public) et `/recent`, selon l'utilisateur ;
  - commentaires : texte nettoyé, auteur `{ id, name }`, ordre, `canDelete` selon l'utilisateur ; 5 textes invalides → 400 ; HTML conservé tel quel ;
  - suppression : **auteur** 204, **propriétaire de la piste** 204, **autre commentateur 404**, déjà supprimé ou id inconnu / mal formé → 404 ;
  - un commentaire ne se supprime pas via l'URL d'une autre piste ;
  - **matrice d'accès sur les 5 routes** :
    - piste privée : **inconnu 404** et **ami sans partage 404** partout, rien n'est créé ;
    - **ami avec partage** : 200 / 201, puis **404 partout après révocation**. La propriétaire garde la main sur le commentaire ;
    - **piste publique** : tout utilisateur, puis 404 quand elle redevient privée ;
    - piste inconnue ou mal formée → 404 ; **401** sur les 5 routes ;
  - **suppression de la piste** : ses likes et commentaires disparaissent, pas ceux d'une autre piste.
- **Frontend : 249/249 réussis**, dont 14 nouveaux :
  - `TrackService` (2) : méthodes et URL, texte nettoyé ;
  - `CommentsPanelComponent` (8) :
    - chargement (nom de l'auteur, date, texte, nombre émis) ;
    - 🗑 seulement si `canDelete` ;
    - **texte HTML affiché comme du texte** ;
    - Publier (désactivé si vide ou blanc, compteur, ajout, champ vidé) ;
    - `maxlength` et refus du serveur ;
    - suppression avec ou sans confirmation ;
    - 404 conservé ;
    - liste vide ;
  - bibliothèque (4) : ♥ et compteur, aimer puis ne plus aimer (état du serveur), 404, panneau 💬 déplié puis replié avec le nombre.
- `npm run build` : réussi, sans avertissement. `node --check` passe sur tout `backend/src`.

### Limites
- **100 commentaires au plus** par piste, sans pagination ni modification d'un commentaire.
- Les likes et commentaires n'apparaissent que dans la liste principale de la bibliothèque, pas dans le bandeau « Récemment ajoutés » (l'API y renvoie pourtant `likeCount`).
- Le nombre de commentaires d'une carte n'est connu qu'après l'ouverture de son panneau.
- Pas de notification au propriétaire d'une piste commentée, ni de signalement de commentaire abusif. La modération se limite à la suppression par le propriétaire de la piste.
- Les tests de composants utilisent de faux services : l'échange réel se vérifie à la main avec deux comptes.

### Likes — liste « Aimé par … » (propriétaire)

**Travail réalisé**
- **Backend** : `GET /tracks/:id/likes`, dans `routes/social.js` :
  - **propriétaire uniquement** : la piste est cherchée avec `{ _id, ownerId: moi }`, donc tout autre utilisateur reçoit **404**, même sur une piste publique ou partagée qu'il peut lire, et même s'il l'a aimée ;
  - réponse `{ items: [{ id, name, createdAt }] }` (`createdAt` = date du « j'aime »), de la **plus récente à la plus ancienne** (avec `_id` pour départager deux likes à la même milliseconde), 200 au plus, **sans email** ;
  - un like retiré n'y figure plus, et un compte supprimé est ignoré.
- **Frontend** :
  - `TrackService.likers(id)` ;
  - composant **`likers-list`** : titre « ♥ Aimé par… », noms et dates affichés par interpolation, « Personne n'a encore aimé cette piste. » si la liste est vide, message en cas de 404 ;
  - **cartes** : le bouton ♥ ne contient plus que le cœur (aimer / ne plus aimer, pour toutes les pistes lisibles). Le compteur est à côté :
    - **sur mes pistes**, un bouton (`aria-expanded`) qui déplie ou replie la liste sous la carte ;
    - **sur les pistes des autres**, un simple nombre ;
  - aimer ou ne plus aimer ma piste referme la liste ouverte, qui serait sinon périmée. Elle est rechargée à la prochaine ouverture.
- `API_CONTRACT.md` : ligne du tableau et détail de la route, en précisant que la règle est plus stricte que `canRead`.

**Choix techniques**
- **Règle plus stricte que les autres routes sociales** : lire la piste ne suffit pas pour voir qui l'aime, il faut en être le propriétaire. Le filtre `ownerId` est appliqué dans la requête, comme pour `PATCH` et les partages.
- **Le bouton n'est montré que sur mes pistes** (`isOwner`), ce qui n'est qu'un confort : le serveur refuse de toute façon.

**Tests**
- **Backend : 214/214** (+3 dans `social.test.js`, avec le contrôle « aucun email » sur chaque réponse) :
  - la propriétaire reçoit 200 avec id, nom et date, **triés du plus récent au plus ancien** (elle peut aimer sa propre piste) ;
  - **404** pour un ami avec partage qui a aimé la piste, pour une inconnue sur une **piste publique**, pour une piste inconnue ou un id mal formé ; 401 sans JWT ;
  - liste vide, puis **like retiré qui disparaît** de la liste.
- **Frontend : 258/258** (+9) :
  - service (1) ;
  - `likers-list` (4) : noms et dates dans l'ordre, liste vide, nom en HTML affiché comme du texte, 404 ;
  - bibliothèque (4) : compteur cliquable sur mes pistes seulement, ouverture et fermeture de la liste, aucune requête sur la piste d'un autre, liste refermée après un like.
  - **3 tests existants adaptés** : ils lisaient « ♡ 3 » dans le bouton ♥. Le cœur et le compteur sont maintenant deux éléments distincts.
- `npm run build` : réussi, sans avertissement.

**Limites**
- 200 personnes au plus, sans pagination.
- Pas d'avatar ni de lien vers un profil (les profils publics ne sont pas faits).

---

## Notifications dans l'application

### Objectif
Version minimale, en 40 minutes : prévenir l'utilisateur, dans l'application, des invitations, acceptations, partages, likes et commentaires qui le concernent, avec une cloche 🔔 dans la navigation.

### Travail réalisé
**Backend**
- **Modèle** `Notification { userId, type, actorId, trackId?, read, createdAt }`, avec 5 types (`friend-request`, `friend-accepted`, `track-shared`, `track-liked`, `track-commented`) et un index `{ userId, createdAt }`.
- **`src/notify.js`** : `notify()` ignore les actions sur soi-même et **ne lève jamais d'erreur** : tout échec est attrapé et journalisé. Il est appelé au moment de l'action :
  - invitation : `friend-request` au destinataire ;
  - acceptation, et invitation croisée : `friend-accepted` à celui qui avait invité ;
  - `PUT /shares` : `track-shared` aux **nouveaux** destinataires seulement (la liste d'avant est relue) ;
  - like : `track-liked` au propriétaire, **au premier like seulement** (`upsertedCount`) ;
  - commentaire : `track-commented` au propriétaire.
- **`routes/notifications.js`** :
  - `GET /notifications` : **les miennes uniquement**, les 30 dernières, avec `unreadCount` (toutes mes non lues). L'acteur est réduit à `{ id, name }`. La piste vaut `{ id, title }` seulement si elle m'est encore lisible (`canRead`), sinon `null` ;
  - `POST /notifications/read` : tout marquer comme lu.
- Supprimer une piste supprime ses notifications.
- `API_CONTRACT.md` : tableau des déclencheurs, format, les 2 routes.

**Frontend**
- `NotificationService` (racine) : signaux `items`, `unreadCount` et `error`, avec `start()` / `stop()` / `refresh()` / `markAllRead()` :
  - **interrogation toutes les 30 s** ; un deuxième `start()` ne crée pas de seconde minuterie ;
  - une erreur affiche un message sans arrêter l'interrogation.
- `AppComponent` : un `effect` démarre l'interrogation dès qu'un utilisateur est connecté et l'**arrête à la déconnexion**. `ngOnDestroy` l'arrête **en quittant l'application**.
- **`notification-bell`**, dans la navigation et seulement une fois connecté :
  - 🔔 avec une **pastille** du nombre de non lues (« 9+ » au-delà) ;
  - liste déroulante rafraîchie à l'ouverture, avec les non lues mises en évidence ;
  - « Tout marquer comme lu » ; Échap ferme la liste.
- **Phrases** produites par une fonction pure, `notificationText` :
  - « Bob vous a invité », « Bob a accepté votre invitation » ;
  - « Bob a partagé « Titre » avec vous », « Bob a aimé « Titre » », « Bob a commenté « Titre » » ;
  - « … une piste (plus accessible) » quand le titre est masqué.
  - Affichage par interpolation : jamais de HTML.

### Choix techniques
- **`notify()` ne lève jamais d'erreur** : la notification est un « bonus ». Si sa base est indisponible, l'invitation, le like ou le commentaire aboutissent quand même. Un test le vérifie en simulant une panne de `Notification.create`.
- **Pas de doublon inutile** : un like répété ne renotifie pas (seule une vraie création compte), et un partage n'est notifié qu'aux nouveaux destinataires.
- **Titre masqué après révocation** : la règle `canRead` est réappliquée **à la lecture** des notifications, et non au moment de leur création. Un partage révoqué cache donc le titre même pour une notification ancienne.
- **Interrogation** (`setInterval` de 30 s) plutôt que WebSocket : c'est le plus simple, sans dépendance, et suffisant pour une version minimale.

### Tests
- **Backend : 224/224 réussis**, dont 10 nouveaux dans `test/notifications.test.js`. Chaque réponse est contrôlée (ni email ni champ interne) :
  - `notify()` : rien pour soi-même, panne simulée sans exception ;
  - **invitation → `friend-request`** (et rien pour l'expéditeur), **acceptation → `friend-accepted`** ; invitation croisée ;
  - **partage → `track-shared`** seulement pour les nouveaux destinataires ;
  - **like** (une seule notification malgré deux likes), **commentaire**, et **rien sur sa propre piste** ;
  - **panne de la création de notifications** : like 200, commentaire 201 et invitation 201 aboutissent quand même ;
  - `GET` : seulement les miennes, plus récentes d'abord, **30 au plus**, `unreadCount` total, acteur `{ id, name }`, titre de piste ;
  - `POST /read` : seulement les miennes ;
  - **partage révoqué → `track: null`** et titre absent de la réponse ;
  - 401 sans JWT.
- **Frontend : 269/269 réussis**, dont 11 nouveaux :
  - `notificationText` (3) : les 5 phrases, piste masquée, pastille « 9+ » ;
  - `NotificationService` (3) : **appel immédiat puis toutes les 30 s** (faux minuteurs), pas de double minuterie, `stop()` vide et arrête, erreur sans arrêt, tout marquer comme lu ;
  - `NotificationBellComponent` (4) : pastille, ouverture avec rafraîchissement et phrases, **nom piégé affiché comme du texte**, tout marquer comme lu, Échap, liste vide ;
  - navigation (1) : **cloche et interrogation seulement une fois connecté**, arrêt à la déconnexion et à la destruction de l'application.
- `npm run build` : réussi, sans avertissement.

### Limites
- **Pas de temps réel** : une notification apparaît au plus 30 s après l'action (ou à l'ouverture de la cloche).
- Pas de lien cliquable vers la piste ou la page Amis, pas de lecture individuelle (tout ou rien), pas de suppression, et pas de regroupement (« Bob et 3 autres ont aimé »).
- Les notifications anciennes ne sont jamais purgées (seulement avec leur piste).
- L'interrogation continue même si l'onglet est en arrière-plan.

---

## Refonte du style — thème « rock / scène »

> **État final** : ce premier thème (Bebas Neue, rouge `#e11d2e`) a été **remplacé** par le design de la maquette (police Inter, accent `#e0174d`, barre latérale) : voir « Nouvelle mise en page ». Les principes (variables CSS, contrastes, focus, responsive) ont été conservés.

### Objectif
Remplacer le design par défaut par une direction artistique rock / scène, **sans toucher à la logique ni aux tests** : fond noir charbon texturé, accent rouge sang `#e11d2e`, second accent ambre, texte blanc cassé, titres en police condensée (Bebas Neue) et texte en Inter.

### Travail réalisé
1. **Variables globales** (`src/styles.css`, `:root`) :
   - **couleurs** : fonds `--bg`, `--surface`, `--surface-2`, `--surface-3` ; texte `--text`, `--text-muted`, `--text-dim` ; accents `--red`, `--red-text`, `--amber` ; états `--success`, `--info` ; bordures ;
   - **polices** : `--font-display`, `--font-body` ;
   - **rayons**, **ombres** et **lueurs** (`--glow-red`) ;
   - **styles de base** : en-tête, bandeau de page, cartes, champs (dont le bouton de fichier), boutons principal / secondaire / danger, onglets, badges, barre de progression, focus clavier, texte réservé aux lecteurs d'écran, barres de défilement.
   - Hors matériaux des instruments du Studio, **plus aucune couleur écrite en dur dans les composants** (vérifié par recherche dans tous les `.css`).
2. **Polices** : Bebas Neue et Inter via Google Fonts (`index.html`), avec des polices de repli si le réseau est indisponible.
3. **Ambiance de scène** : deux projecteurs en dégradé radial (rouge à gauche, ambre à droite) en haut de page, un grain très léger (bruit SVG en ligne, sans fichier) et un dégradé charbon. En-tête avec le logo en grandes lettres lumineuses et une **fine ligne rouge** en dessous.
4. **Pages et composants retouchés** :
   - **Connexion / inscription / profil** : uniquement par les styles globaux (cartes, champs, boutons) ;
   - **Bibliothèque** :
     - cartes sombres avec une ombre rouge discrète au survol, et une rangée d'actions qui passe à la ligne ;
     - « 🎥 Enregistrer » en rouge plein, ♥ aimé en rouge, 💬 ouvert en ambre ;
     - onglets soulignés de rouge, recherche, notice ;
   - **Récemment ajoutés** : liseré rouge en haut des cartes ;
   - **Fenêtre Partager** : fond flouté, liseré rouge, boutons Privé / Public ;
   - **Commentaires** (liseré ambre) et **« Aimé par »** (teinte rouge) ;
   - **Amis** : compteurs en pastilles rouges, relations établies grisées mais lisibles ;
   - **Enregistrements** : cartes et lecteur vidéo ;
   - **Play-back** : scène noire, « ● REC » lumineux, curseur et zone d'enregistrement harmonisés ;
   - **Studio** :
     - cadre du piano noir avec liseré rouge, touches enfoncées teintées de rouge ;
     - **manche en bois, frettes, cordes et touches conservés** ;
     - pads du séquenceur sombres, rouges allumés avec une lueur, pas courant en ambre ;
     - accords contournés, « Gratter » en ambre ;
   - **Notifications** : pastille rouge cerclée, liste avec les non lues en rouge ;
   - **Studio test** : couleurs remplacées par les variables.

### Accessibilité et responsive
- **Contrastes** (texte sur fond, au moins 4,5:1) :
  - `--text` sur fond ≈ 17:1, `--text-muted` ≈ 8:1, `--text-dim` ≈ 5,2:1 ;
  - blanc sur rouge `#e11d2e` ≈ 4,6:1 ;
  - le rouge `#e11d2e` **en texte** sur fond sombre n'atteint qu'environ 4:1. Il ne sert donc qu'aux aplats et aux bordures ; le texte rouge utilise `--red-text` (`#ff5a67`, ≈ 6:1).
- **Focus clavier** : contour ambre de 3 px sur tous les éléments interactifs.
- **Responsive** :
  - les cartes de pistes et d'enregistrements prennent toute la largeur sur téléphone ;
  - le piano, le manche et le séquenceur défilent **dans leur carte** ;
  - le champ de fichier et les badges ne débordent plus ;
  - l'en-tête passe sur deux lignes.

### Vérification visuelle
- **13 captures** prises avec Chrome sans interface, piloté par le protocole DevTools (script de travail, hors du projet), sur le site construit (`dist`). Les appels `/api` sont interceptés avec des données fictives : **aucun backend ni base de données utilisés**.
- **Pages capturées** : connexion, inscription, bibliothèque, bibliothèque avec commentaires et « Aimé par », fenêtre Partager, Enregistrements, notifications ouvertes, Amis, Play-back, Studio. En **390 px** de large : bibliothèque, Studio, Amis.
- Le script mesure aussi un éventuel **débordement horizontal** : aucun, sur aucune page.
- **Défauts trouvés grâce aux captures, puis corrigés** :
  - le champ de fichier dépassait de la carte « Importer » ;
  - le badge « partagée avec 2 » se coupait ou débordait dans le bandeau des récents ;
  - dans la fenêtre Partager, le bouton ✕ passait sous un titre long, car le style global de `<header>` s'appliquait aussi à l'en-tête de la fenêtre ;
  - les compteurs de la page Amis étaient écrasés.

### Tests
- **Frontend : 269/269, sans aucune modification des tests** (aucun texte visible n'a changé). `npm run build` réussi, sans avertissement. Backend non concerné.

### Limites
- Les polices viennent de Google Fonts : sans réseau, les polices de repli (Impact, system-ui) prennent le relais.
- **Constat hors périmètre, non corrigé** : `index.html` n'a pas de `<base href="/">`, déjà absent dans la version d'origine. Sur un serveur statique, recharger une adresse imbriquée (par ex. `/tracks/:id/playback`) charge `main.js` au mauvais chemin et affiche une page blanche. Ajouter `<base href="/">` le corrigerait ; ce n'est pas du style, donc c'est laissé à votre décision.

---

## Nouvelle mise en page (maquette « bibliothèque ») et photo de profil

### Objectif
Reproduire fidèlement la maquette fournie : barre latérale, barre supérieure, bannière avec image, cartes horizontales, bloc d'import, onglets avec icônes, état vide illustré. Appliquer la même charte aux autres pages, avec uniquement des données réelles, et ajouter la photo de profil.

### Ce qui a été reçu et ce qui a été suivi
- **Une seule maquette** a été reçue : celle de la **bibliothèque**. Les trois autres images jointes sont les **photos des bannières**.
- Pour **Profil, Studio et Amis**, la mise en page suit la **description écrite** des consignes, et non une maquette.
- Les images sont des **`.png`** (`guitare-hero.png`, `hero-studio.png`, `hero-communaute.png`) et non des `.jpg` : ce sont ces fichiers qui sont utilisés.

### Travail réalisé
**Gabarit commun** (`AppComponent`)
- **Barre latérale** :
  - logo, puis Accueil, Mes pistes, Partagées avec moi, Public, Enregistrements, Amis, Studio. L'élément actif est une pilule au dégradé rouge ;
  - les onglets de la bibliothèque sont pilotés par `?tab=…`, et la page **suit ce paramètre**, y compris sans la recharger ;
  - la **jauge d'espace réellement utilisé** (route `GET /users/me/usage`) est **masquée si la donnée manque** ;
  - la carte **« Créez votre musique »** mène à `/studio` ;
  - **mon vrai nom et ma vraie photo** (initiales par défaut) sont affichés en bas.
- **Barre supérieure** :
  - champ « Rechercher une piste… » avec **⌘K / Ctrl+K**, qui met le focus sur la recherche de la bibliothèque ; depuis une autre page, il y redirige d'abord ;
  - lien Studio, cloche (icône SVG, pastille rouge), photo et nom, Déconnexion.
- **Mobile** (moins de 960 px) : la barre latérale se **replie** derrière un bouton menu, avec fond assombri. Échap ou un clic sur le fond la referme.
- **Bannières** : image à droite sous un **dégradé rouge-rose**, étiquette avec trait rouge, grand titre, sous-titre. Si une image manque, un **dégradé de repli** prend le relais (calque CSS sous l'image).

**Bibliothèque**
- **Bannière** « Backing Tracks » avec le bouton « Commencer à écouter » (lance la première piste affichée ; désactivé s'il n'y en a pas).
- **« Récemment ajoutés »** :
  - cartes horizontales avec une **pochette en dégradé propre à chaque piste** (déduite de son identifiant, donc stable) ;
  - auteur, date avec icône, pastille Publique/Privée, bouton ▶ rond ;
  - **« Tout voir »** ouvre l'onglet « Mes pistes ». Pas de menu « … ».
- **Bloc Importer** :
  - zone pointillée avec **glisser-déposer ET clic**, même validation (format, taille) et même envoi qu'avant ;
  - **état visuel au survol** avec un fichier, messages en français ;
  - formats réels : « MP3, WAV, OGG, M4A, 25 Mo max ».
- **Onglets avec icônes**, **état vide illustré**, **icônes SVG** sur toutes les actions des cartes, à la place des emojis.

**Autres pages** : la même charte, avec une image de bannière par page.
- **Amis** : image de concert ; avatar, nom et « Retirer » contouré ; pastilles de compteur ; icône d'avion en papier quand une liste d'invitations est vide.
- **Studio** : image du micro ; accords en pilules, « Cordes à vide » en rouge, « Gratter » en ambre.
- **Play-back**, **Enregistrements**, **notifications**, **fenêtre Partager**, **connexion / inscription** : charte commune et icônes SVG.

**Photo de profil**
- **Backend** (`routes/avatars.js`) : `PUT` et `DELETE /users/me/avatar`, `GET /users/:id/avatar` (JWT, 404 si absente). Fichiers dans `data/avatars`, **nom aléatoire**, **contenu réel vérifié** (premiers octets), 2 Mo au plus, **une seule photo par utilisateur** (l'ancienne est supprimée). Aucun email dans les réponses.
- **Chargement côté Angular**, comme proposé : `AvatarService` charge la photo **en Blob avec `HttpClient`** (le JWT passe par l'intercepteur) puis l'affiche par une **ObjectURL** :
  - **cache par utilisateur** (un Signal partagé : une seule requête même si la photo est affichée à plusieurs endroits) ;
  - un **404 est mémorisé** comme « pas de photo » ;
  - le cache est **invalidé** après un envoi ou une suppression, et **entièrement vidé à la déconnexion** (ObjectURL libérées).
- **Composant `<app-avatar>`** : la photo, ou les **initiales** en repli. Il est utilisé dans la barre latérale, la barre du haut, le profil, la page Amis et la recherche d'utilisateurs.
- **Page Profil** :
  - bannière « Mon Profil » ;
  - grande photo ronde à contour rouge avec un **crayon** pour choisir une image (validation dans le navigateur, revérifiée par le serveur), **aperçu avant envoi**, « Enregistrer la photo » / « Annuler », puis **« Supprimer la photo »** ;
  - nom, **mon** email, « Membre depuis le … », séparateur vertical, puis le formulaire « Nouveau nom » avec un bouton pleine largeur et des messages en français ;
  - pas de badge « vérifié ».

### Choix techniques
- **Gabarit dans `AppComponent`** : la barre latérale est un `<nav>`, ce qui garde les liens « Amis » et « Studio » vérifiés par les tests.
- **Variables CSS** : la nouvelle charte ne change que les valeurs (police **Inter** pour les titres comme pour le texte, accent `#e0174d`, rayons 10, 16 et 22 px, pilules), pas les noms. Les composants n'ont donc pas eu à être réécrits.
- **Contrastes** :
  - blanc sur l'accent `#e0174d` ou le dégradé `#e0174d → #c4103f` : au moins 4,8:1. Le rose vif `#ff3d6e` ne sert qu'au décor, jamais sous du texte ;
  - texte rose `#ff5c85` ≈ 5,9:1 ; texte secondaire au moins 5,5:1.
- **Accessibilité** : **focus clavier** ambre visible partout, y compris sur les champs de fichier masqués (`:focus-within` sur leur étiquette). **`prefers-reduced-motion`** coupe animations et transitions.
- **Pas de changement de format pour les amis et la recherche** : un test exige exactement `{ id, name, relation }`. Le client demande donc la photo et garde le 404 en cache, au lieu d'un champ `hasAvatar` dans ces listes.
- **Défaut trouvé grâce aux captures, puis corrigé** : la règle globale `input[type='file'] { width: 100% }` l'emportait sur `.visually-hidden`. Le champ de fichier masqué élargissait la page à 1 635 px. `.visually-hidden` est désormais prioritaire (`!important`, pratique courante pour cette classe utilitaire).

### Tests
- **Backend : 232/232** (+8) :
  - `usage.test.js` (2) : somme de mes pistes et de mes enregistrements uniquement, quota réel, compte vide, 401 ;
  - `avatars.test.js` (6) :
    - signatures JPEG, PNG et WebP, contenu falsifié refusé ;
    - envoi, lecture par un autre utilisateur avec le bon type et `nosniff`, `hasAvatar` ;
    - **remplacement qui supprime l'ancienne photo**, nom aléatoire ;
    - refus (type, contenu, taille, absence) **sans fichier restant** ;
    - suppression, 404, 401 ;
    - aucun email.
- **Frontend : 286/286** (+17) :
  - glisser-déposer (survol, dépôt, même validation, ignoré pendant un envoi) ;
  - « Commencer à écouter » ;
  - `AvatarService` (Blob, cache, 404 mémorisé, invalidation, envoi) ;
  - `<app-avatar>` (photo ou initiales) ;
  - page Profil (données réelles, aperçu puis envoi, refus, suppression) ;
  - jauge réelle, lien vers le Studio, nom réel, Ctrl+K.
  - **Tests existants mis à jour**, avec les mêmes vérifications : le texte des badges et des onglets sans emoji (« Publique », « Enregistrements »…), l'état « aimé » lu sur la classe `liked` au lieu du caractère ♥, et des services simulés ajoutés aux specs (`UsageService`, `AvatarService`).
- `npm run build` : réussi, sans avertissement.
- **Captures** (Chrome sans interface, API simulée, aucun backend) de toutes les pages en 1 280 px et en 390 px, avec le menu mobile ouvert, puis comparaison avec la maquette. **Aucun débordement horizontal.**

### Crédits des images
**À COMPLÉTER** : source, auteur et licence de chaque image (non fournis, rien n'est inventé ici).

| Fichier | Utilisation | Source | Auteur | Licence |
|---|---|---|---|---|
| `frontend-starter/public/images/guitare-hero.png` | Bannières Bibliothèque, Profil, Play-back | À COMPLÉTER | À COMPLÉTER | À COMPLÉTER |
| `frontend-starter/public/images/hero-studio.png` | Bannière Studio | À COMPLÉTER | À COMPLÉTER | À COMPLÉTER |
| `frontend-starter/public/images/hero-communaute.png` | Bannière Amis | À COMPLÉTER | À COMPLÉTER | À COMPLÉTER |

### Limites
- Seule la maquette de la bibliothèque a servi de référence visuelle directe. Les pages Profil, Studio et Amis suivent la description écrite.
- Les captures utilisent une **API simulée** : la mise en page est vérifiée, pas les échanges réels. L'envoi d'une vraie photo se vérifie à la main.
- Les images de bannière pèsent 0,9 à 1,7 Mo (PNG) : une version WebP ou JPEG compressée accélérerait le chargement.
- La photo d'un utilisateur est mise en cache côté navigateur jusqu'à la déconnexion. Si un ami change de photo, elle ne se met à jour qu'au prochain chargement de l'application.

### Correctif : suppression des doublons de navigation
- **Retirés** : le bloc utilisateur (avatar et nom) en bas de la barre latérale, le lien « Studio » sous « Amis » dans la barre latérale, et le lien « Studio » à côté de la cloche dans la barre supérieure.
- **Accès conservés** :
  - le Studio, par la carte **« Créez votre musique » → « Ouvrir le Studio »** de la barre latérale, présente sur toutes les pages. Sans le bloc utilisateur, elle tient désormais dans une fenêtre de 900 px de haut sans défilement. Sur mobile, elle est dans le menu replié, visible dès son ouverture ;
  - le profil, par **« Profil (nom) »** dans la barre supérieure, avec la photo ou les initiales.
- `/studio` reste protégée par `authGuard`. Un nouveau test (`routes.spec.ts`) le vérifie.
- **Tests de navigation mis à jour** :
  - le test du lien « Studio » vérifie maintenant le lien « Ouvrir le Studio » vers `/studio`, toujours **seulement une fois connecté**, et l'absence de tout autre lien `/studio` dans la navigation et dans la barre du haut ;
  - le test de la barre latérale vérifie le vrai nom dans « Profil (…) » au lieu du bloc retiré.
- **Résultats** : frontend **287/287**, build réussi. Backend non concerné (232/232).

---

## Bilan

### Ce qui est fait
- **Bibliothèque** :
  - envoi de pistes (MP3, WAV, OGG, M4A, 25 Mo), par sélecteur ou par glisser-déposer ;
  - visibilité privée / publique, 4 onglets, recherche sans casse ni accents (paginée, règle d'accès appliquée dans la requête), bandeau « Récemment ajoutés » ;
  - lecture en Blob.
- **Amis et partage** :
  - invitations, acceptation, refus, retrait ;
  - partage ciblé avec des amis acceptés uniquement ; révocation (l'accès suivant, y compris au fichier, répond 404) ;
  - retirer un ami annule les partages dans les deux sens.
- **Paroles** (API seulement) : parseur LRC, routes de lecture et d'écriture avec les mêmes droits que la piste, recherche LRCLIB faite par le serveur.
- **Play-back** :
  - vidéo avec l'image de la caméra et la musique de la piste (Web Audio), sans micro ;
  - compte à rebours, point de départ réglable, arrêt manuel ou en fin de piste ;
  - aperçu, téléchargement, envoi au serveur.
- **Enregistrements** : stockage sur disque avec contrôle des octets réels, 50 Mo par vidéo, quota de 500 Mo, droits sur la piste vérifiés, nettoyage des orphelins ; onglet de lecture et de suppression.
- **Studio** : piano 2 octaves (souris, toucher, clavier), guitare Karplus-Strong (cases, accords, grattage), séquenceur 16 pas, enregistrement converti en WAV dans le navigateur et ajouté à la bibliothèque.
- **Social** :
  - likes (et « Aimé par », visible du propriétaire seulement) ;
  - commentaires (texte affiché sans HTML ; supprimés par leur auteur ou par le propriétaire de la piste) ;
  - notifications dans l'application (5 types, interrogation toutes les 30 s).
- **Compte** : photo de profil (JPEG, PNG ou WebP, 2 Mo, contenu vérifié, une seule par utilisateur), affichée partout avec les initiales en repli ; jauge de l'espace réellement utilisé.
- **Design** :
  - gabarit de la maquette : barre latérale repliable sur mobile, barre supérieure avec ⌘K / Ctrl+K, bannières avec image ;
  - icônes SVG, contrastes d'au moins 4,5:1, focus clavier visible, `prefers-reduced-motion` respecté, aucun débordement horizontal à 390 px.

### Ce qui a été abandonné ou n'a pas été fait
| Élément | Décision | Raison |
|---|---|---|
| Lecteur karaoké (paroles qui défilent, saut à une ligne) | Abandonné | Contrainte de temps |
| Paroles dans l'interface (éditeur, synchronisation, recherche LRCLIB, badge, filtre) | Retirées de l'interface, **API conservée** | Simplification, une fois le karaoké abandonné |
| Enregistrement de la voix au micro | Remplacé par le **play-back** (image + musique) | Choix d'usage. La synchronisation est garantie, sans larsen |
| Boucle A-B (boucle et vitesse) | Non faite | Priorité donnée aux autres fonctionnalités |
| Playlists | Non faites | Idem |
| Profils publics | Non faits | Idem |
| Partage ciblé des enregistrements | Non fait | Seule la visibilité privée / publique existe (par l'API) ; aucun réglage dans l'interface |
| Commentaires horodatés | Non faits | Commentaires simples seulement |
| Jeton média court et streaming HTTP Range | Non faits | Lecture des médias en Blob conservée |

### Limites de sécurité connues
- **Jeton JWT dans le `localStorage`** (2 h, sans renouvellement ni révocation) : une faille XSS permettrait de le voler. Aucune insertion de HTML n'est faite (interpolation Angular partout), mais le stockage reste exposé. La déconnexion est seulement côté client.
- **Secret JWT de repli** écrit dans le code (`app.js`) si `JWT_SECRET` est absent : à ne jamais utiliser hors d'un poste de développement. Le README le signale.
- **CORS ouvert** à toutes les origines (`cors()` sans liste).
- **Pas de limitation de débit** sur la connexion, l'inscription ni les envois (seule la recherche LRCLIB est limitée, en mémoire). La force brute sur les mots de passe n'est pas freinée.
- **Pistes audio** : seul le type MIME déclaré est contrôlé (les vidéos et les photos ont, elles, une vérification des octets réels).
- **Fichiers sur le disque local** : pas de sauvegarde, pas d'antivirus, perdus si le serveur est réinstallé. Un vrai produit utiliserait un stockage objet.
- **Quotas** : un envoi concurrent peut dépasser légèrement le quota des enregistrements. La durée des vidéos est déclarée par le navigateur et seulement bornée.
- **Recherche d'utilisateurs** : tout utilisateur connecté peut trouver n'importe quel autre par son nom, et lire sa photo de profil (`GET /users/:id/avatar`). Il n'y a pas de réglage de confidentialité. L'email n'est jamais exposé.
- **Dépendances** : `npm audit` signalait à l'étape 1 des vulnérabilités dans des paquets déjà présents (body-parser, mongoose, multer, proxy-addr). Elles n'ont pas été traitées.
- **Suppression de compte absente** : pas de nettoyage des relations, notifications ou fichiers d'un utilisateur.
- **Droits d'auteur** : les cases « droits » (paroles) sont déclaratives.

### Récapitulatif des routes (42, toutes sous `/api`)
Règles communes : JWT obligatoire sauf `health`, `register` et `login`. Tout accès refusé à une ressource répond **404**, comme une ressource inconnue. Jamais d'email sauf le sien.

| Méthode | Route | Accès | Rôle |
|---|---|---|---|
| GET | `/health` | public | État de l'API |
| POST | `/auth/register` | public | Inscription |
| POST | `/auth/login` | public | Connexion |
| GET | `/users/me` | connecté | Mon profil (dont `hasAvatar`) |
| PUT | `/users/me` | connecté | Changer mon nom |
| GET | `/users/me/usage` | connecté | Espace utilisé par mes fichiers |
| PUT | `/users/me/avatar` | connecté | Envoyer ma photo |
| DELETE | `/users/me/avatar` | connecté | Supprimer ma photo |
| GET | `/users/:id/avatar` | connecté | Photo d'un utilisateur (404 si absente) |
| GET | `/users/search` | connecté | Rechercher des utilisateurs par nom |
| GET | `/friends` | connecté | Amis, invitations reçues et envoyées |
| POST | `/friends/requests` | connecté | Inviter (ou accepter une invitation croisée) |
| POST | `/friends/requests/:id/accept` | destinataire | Accepter une invitation |
| DELETE | `/friends/requests/:id` | expéditeur ou destinataire | Annuler ou refuser |
| DELETE | `/friends/:userId` | l'un des deux amis | Retirer un ami (annule les partages) |
| GET | `/tracks` | connecté (règle d'accès) | Liste paginée par onglet, recherche, filtre |
| GET | `/tracks/recent` | connecté (règle d'accès) | Derniers ajouts accessibles |
| POST | `/tracks` | connecté | Envoyer une piste |
| PATCH | `/tracks/:id` | propriétaire | Titre, visibilité |
| DELETE | `/tracks/:id` | propriétaire | Supprimer la piste (et ses enregistrements, likes, commentaires, notifications) |
| GET | `/tracks/:id/audio` | lecture de la piste | Fichier audio |
| GET | `/tracks/:id/shares` | propriétaire | Destinataires du partage |
| PUT | `/tracks/:id/shares` | propriétaire | Remplacer les destinataires (amis seulement) |
| DELETE | `/tracks/:id/shares/:userId` | propriétaire | Révoquer un partage |
| GET | `/tracks/:id/lyrics` | lecture de la piste | Paroles *(API seulement)* |
| PUT | `/tracks/:id/lyrics` | propriétaire | Enregistrer des paroles *(API seulement)* |
| DELETE | `/tracks/:id/lyrics` | propriétaire | Supprimer les paroles *(API seulement)* |
| GET | `/tracks/:id/lyrics/search` | propriétaire | Recherche LRCLIB *(API seulement)* |
| PUT | `/tracks/:id/like` | lecture de la piste | J'aime |
| DELETE | `/tracks/:id/like` | lecture de la piste | Je n'aime plus |
| GET | `/tracks/:id/likes` | propriétaire | Qui a aimé |
| GET | `/tracks/:id/comments` | lecture de la piste | Commentaires |
| POST | `/tracks/:id/comments` | lecture de la piste | Commenter |
| DELETE | `/tracks/:id/comments/:commentId` | auteur ou propriétaire de la piste | Supprimer un commentaire |
| POST | `/performances` | lecture de la piste | Envoyer une vidéo play-back |
| GET | `/performances` | connecté | Mes enregistrements |
| GET | `/performances/:id` | piste lisible et (auteur ou publique) | Métadonnées |
| PATCH | `/performances/:id` | auteur, piste lisible | Titre, visibilité |
| DELETE | `/performances/:id` | auteur | Supprimer la vidéo |
| GET | `/performances/:id/media` | piste lisible et (auteur ou publique) | Fichier vidéo |
| GET | `/notifications` | connecté (les siennes) | 30 dernières et nombre de non lues |
| POST | `/notifications/read` | connecté | Tout marquer comme lu |

Le détail de chaque route (corps, réponses, erreurs) est dans `API_CONTRACT.md`. La liste a été vérifiée automatiquement contre le code : 42 routes dans le code, 42 dans le contrat.

### Résultats finaux des tests
- `backend` → `npm test` : **232 tests, 232 réussis, 0 échec** (15 fichiers, base MongoDB en mémoire).
- `frontend-starter` → `npm test` : **287 tests réussis sur 287** (31 fichiers).
- `frontend-starter` → `npm run build` : **réussi, sans avertissement** (bundle initial 494 Ko, 120 Ko transférés).

### Dépôt
- **`.gitignore` complété** :
  - à la racine (nouveau) : tous les `.env` et leurs variantes dans tout dossier, sauf `.env.example` ; `.claude/settings.local.json` ; `node_modules/`, `dist/`, `.angular/`, `coverage/`, journaux, fichiers système ;
  - dans `backend` : `data/avatars/` et `data/uploads/performances/` en plus de `data/uploads/` ;
  - dans `frontend-starter` : `.env`, `coverage/`.
- **Aucun secret suivi** : seul `backend/.env.example` (valeurs d'exemple) est suivi ; aucun `.env` ne l'est.
- **Fichiers volumineux suivis** : les deux MP3 de test (6,3 Mo et 3,5 Mo) et les captures du dossier `screenshots/` (environ 0,5 Mo chacune), fournis pour les TP. Les trois images de bannière (0,8 à 1,7 Mo, PNG) ne sont pas encore suivies : les convertir en WebP ou JPEG avant de les ajouter les rendrait 5 à 10 fois plus légères.
- **README** : lancement du backend et du frontend, tableau des **variables d'environnement** (`MONGODB_URI`, `JWT_SECRET`, `PORT`), dossiers de données, commandes de test.

