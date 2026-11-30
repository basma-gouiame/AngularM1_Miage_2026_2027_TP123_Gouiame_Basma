# Contrat HTTP — Guitar Practice Cloud (état final)

Ce document décrit **toutes les routes réellement exposées** par le backend : 42 routes, vérifiées une à une contre le code. Il est organisé dans l'ordre où les fonctionnalités ont été ajoutées (TP1-3, puis étapes 1 à 5b, blocs A et B, Studio, likes et commentaires, notifications, photo de profil). Le tableau ci-dessous en donne la vue d'ensemble.

> **Paroles** : les routes `/tracks/:id/lyrics`, `/tracks/:id/lyrics/search` et le paramètre `?hasLyrics=` existent toujours et sont testés, mais **l'interface ne les utilise plus** depuis le retrait des paroles de l'interface (simplification). Leur description reste valable pour un client qui les appellerait.
>
> **Play-back et Studio** : l'enregistrement play-back (`/performances`) et le Studio n'ajoutent pas de format audio côté serveur. Le Studio envoie un **WAV** produit dans le navigateur via `POST /tracks`.

Base : `/api`. Sauf inscription et connexion, envoyer `Authorization: Bearer <token>`.

Le contrat HTTP ne dépend pas du choix de persistance : le backend fourni utilise Mongoose et MongoDB. MongoDB conserve les utilisateurs et métadonnées ; les octets des fichiers audio restent sur le disque du serveur.

| Méthode | Route | Requête | Réponse principale |
|---|---|---|---|
| GET | `/health` | - | `{ "status": "ok" }` |
| POST | `/auth/register` | `{name,email,password}` | `201 {token,user}` |
| POST | `/auth/login` | `{email,password}` | `200 {token,user}` |
| GET | `/users/me` | JWT | `200 User` |
| PUT | `/users/me` | `{name}` + JWT | `200 User` |
| GET | `/users/me/usage` | JWT | `200 { usedBytes, tracksBytes, performancesBytes, performancesQuotaBytes }` |
| PUT | `/users/me/avatar` | multipart : `avatar` + JWT | `200 { id, name, hasAvatar }` |
| DELETE | `/users/me/avatar` | JWT | `204` |
| GET | `/users/:id/avatar` | JWT | image (JPEG, PNG ou WebP) |
| GET | `/tracks?page=1&limit=5&scope=mine&q=&hasLyrics=` | JWT | `Page<Track>` |
| GET | `/tracks/recent?limit=8` | JWT | `200 { items: Track[] }` |
| POST | `/tracks` | multipart : `audio`, `title`, `visibility?` | `201 Track` |
| PATCH | `/tracks/:id` | `{title?, visibility?}` + JWT | `200 Track` |
| GET | `/tracks/:id/audio` | JWT | flux audio |
| DELETE | `/tracks/:id` | JWT | `204` (bonus) |
| GET | `/tracks/:id/shares` | JWT (propriétaire) | `200 { items: [{id,name}] }` |
| PUT | `/tracks/:id/shares` | `{userIds}` + JWT (propriétaire) | `200 { items: [{id,name}] }` |
| DELETE | `/tracks/:id/shares/:userId` | JWT (propriétaire) | `204` |
| GET | `/tracks/:id/lyrics` | JWT (mêmes droits que la piste) | `200 { track, lyrics }` |
| PUT | `/tracks/:id/lyrics` | `{text, offsetMs?, source?, rightsConfirmed}` + JWT (propriétaire) | `200 Lyrics` |
| DELETE | `/tracks/:id/lyrics` | JWT (propriétaire) | `204` |
| GET | `/tracks/:id/lyrics/search?artist=` | JWT (propriétaire) | `200 { items, artistIgnored, query }` |
| POST | `/performances` | multipart : `video`, `trackId`, `durationMs`, `title?`, `visibility?` + JWT | `201 Performance` |
| GET | `/performances?page=1&limit=6` | JWT | `Page<Performance>` (les miennes) |
| GET | `/performances/:id` | JWT (règle d'accès des performances) | `200 Performance` |
| PATCH | `/performances/:id` | `{title?, visibility?}` + JWT (propriétaire) | `200 Performance` |
| DELETE | `/performances/:id` | JWT (propriétaire) | `204` |
| GET | `/performances/:id/media` | JWT (règle d'accès des performances) | flux vidéo |
| PUT | `/tracks/:id/like` | JWT (piste lisible) | `200 { likeCount, likedByMe }` |
| DELETE | `/tracks/:id/like` | JWT (piste lisible) | `200 { likeCount, likedByMe }` |
| GET | `/tracks/:id/likes` | JWT (propriétaire de la piste) | `200 { items: [{id, name, createdAt}] }` |
| GET | `/tracks/:id/comments` | JWT (piste lisible) | `200 { items: Comment[] }` |
| POST | `/tracks/:id/comments` | `{text}` + JWT (piste lisible) | `201 Comment` |
| DELETE | `/tracks/:id/comments/:commentId` | JWT (auteur ou propriétaire de la piste) | `204` |
| GET | `/notifications` | JWT | `200 { unreadCount, items: Notification[] }` |
| POST | `/notifications/read` | JWT | `200 { unreadCount: 0 }` |
| GET | `/users/search?q=` | JWT | `200 { items: UserResult[] }` |
| GET | `/friends` | JWT | `200 { friends, received, sent }` |
| POST | `/friends/requests` | `{userId}` + JWT | `201` (invitation) ou `200` (invitation croisée acceptée) |
| POST | `/friends/requests/:id/accept` | JWT | `200` |
| DELETE | `/friends/requests/:id` | JWT | `204` |
| DELETE | `/friends/:userId` | JWT | `204` |

`Page<Track>` contient `items`, `page`, `limit`, `total` et `pages`. Formats acceptés : MP3, WAV, OGG et M4A, 25 Mo maximum.

Erreurs courantes : `400` validation, `401` authentification, `404` ressource, `409` email déjà utilisé, `413` corps JSON de plus de 100 ko, `429` trop de requêtes, `502` / `503` / `504` service de paroles externe en erreur, saturé ou trop lent.

## Objet `Track`

```json
{
  "id": "665f…",
  "ownerId": "665a…",
  "ownerName": "Alice",
  "title": "Blues en Mi",
  "originalName": "blues.mp3",
  "mimeType": "audio/mpeg",
  "size": 2048,
  "createdAt": "2026-11-30T10:00:00.000Z",
  "visibility": "private",
  "sharedCount": 1,
  "hasLyrics": false,
  "likeCount": 3,
  "likedByMe": true
}
```

- `visibility` : `"private"` (défaut) ou `"public"`. Une piste créée avant l'ajout de ce champ est traitée comme privée.
- `ownerName` : présent dans les listes (`GET /tracks` et `GET /tracks/recent`) uniquement. Seul le nom du propriétaire est exposé, jamais son email.
- `sharedCount` : nombre de personnes avec qui la piste est partagée (étape 4). Présent **uniquement pour le propriétaire** (listes, récents, réponses de `POST` et `PATCH`). La liste `sharedWith` elle-même n'est jamais renvoyée : un destinataire ne sait pas avec qui d'autre la piste est partagée.
- `hasLyrics` : vrai si la piste a des paroles (étape 5). Une piste créée avant ce champ vaut `false`. Les paroles elles-mêmes ne figurent **jamais** dans les listes, les récents ni les réponses de `POST` / `PATCH` : on les lit avec `GET /tracks/:id/lyrics`.
- `likeCount` / `likedByMe` : nombre de « j'aime » de la piste, et si l'utilisateur connecté l'aime. Présents dans les listes (`GET /tracks` et `GET /tracks/recent`), pour tous les utilisateurs.
- `storedName` (nom du fichier sur disque) n'est jamais renvoyé, pas plus que les champs internes de recherche `searchTitle` et `searchName`.

## Règle d'accès (vérifiée côté serveur)

- **Lecture** (liste, récents, flux audio) : autorisée si l'utilisateur est **propriétaire** de la piste, **ou** si la piste est **publique**, **ou** si elle est **partagée avec lui** (étape 4).
- **Écriture** (`PATCH`, `DELETE`, gestion des partages) : réservée au **propriétaire**. Un destinataire ne peut ni modifier, ni supprimer, ni repartager.
- Un accès refusé renvoie **`404 Piste inconnue`**, comme une piste inexistante, pour ne pas révéler l'existence d'une piste privée.

## Détail des routes modifiées ou ajoutées (étape 1)

### `GET /tracks`
- **Auth** : JWT obligatoire.
- **Paramètres de requête** :
  - `page` : entier ≥ 1, défaut 1.
  - `limit` : entier de 1 à 20, défaut 5.
  - `scope` : `mine` (défaut) = mes pistes, privées et publiques ; `shared` = les pistes d'autres utilisateurs partagées avec moi (étape 4) ; `public` = toutes les pistes publiques, y compris les miennes.
- **Réponse** : `200 Page<Track>`, triée de la plus récente à la plus ancienne.
- **Erreurs** : `400` si `scope` est inconnu, `401` sans JWT ou avec un JWT invalide.
- Sans `scope`, le comportement est identique à avant l'étape 1.

### `POST /tracks`
- **Auth** : JWT obligatoire.
- **Corps** : multipart avec `audio` (fichier), `title` (texte) et `visibility` facultatif (`private` ou `public`, défaut `private`).
- **Réponse** : `201 Track`.
- **Erreurs** : `400` si le fichier manque, si le format ou la taille ne conviennent pas, ou si `visibility` est invalide (le fichier reçu est alors supprimé du disque). `401` sans JWT.

### `PATCH /tracks/:id`
- **Auth** : JWT obligatoire, **propriétaire uniquement**.
- **Corps JSON** : `{ "title"?: string, "visibility"?: "private" | "public" }`. Au moins un des deux champs est requis. Le titre est nettoyé des espaces autour, ne peut pas être vide et fait 200 caractères au plus. Tout autre champ est refusé.
- **Réponse** : `200 Track` mis à jour.
- **Erreurs** :
  - `400` : corps vide, champ non modifiable (ex. `ownerId`), titre vide ou trop long, visibilité inconnue ;
  - `401` : sans JWT ;
  - `404` : piste inexistante, identifiant mal formé, ou piste d'un autre utilisateur (même publique).

### `GET /tracks/:id/audio`
- **Auth** : JWT obligatoire.
- **Accès** : propriétaire, n'importe quel utilisateur connecté si la piste est publique, ou destinataire d'un partage (étape 4).
- **Réponse** : `200` avec le flux audio et le `Content-Type` de la piste.
- **Erreurs** : `401` sans JWT ; `404` si la piste est inexistante, si l'identifiant est mal formé ou si la piste est privée, appartient à un autre utilisateur et ne m'est pas (ou plus) partagée.

### `DELETE /tracks/:id`
- Inchangé : **propriétaire uniquement**. Un autre utilisateur reçoit `404`, même pour une piste publique.
- **Likes et commentaires** : supprimer une piste supprime aussi ses likes et ses commentaires.
- **Bloc B** : supprimer une piste supprime aussi **toutes les performances liées** (de tous les utilisateurs), métadonnées et fichiers vidéo, car elles contiennent sa musique.

## Recherche et récemment ajoutés (étape 2)

### `GET /tracks?q=…` (paramètre ajouté)
- **Auth** : JWT obligatoire.
- **Paramètre `q`** : texte facultatif, combinable avec `scope`, `page` et `limit`.
  - La recherche porte sur le **titre** et le **nom de fichier d'origine**.
  - Elle ignore la casse et les accents : `ete` trouve « Été ».
  - Chaque mot saisi doit être le **début d'un mot** : `blu mi` trouve « Blues en Mi », `lues` ne le trouve pas. Au plus 5 mots et 100 caractères sont pris en compte.
  - La saisie est prise **littéralement** (caractères spéciaux échappés) : `.*(` ne cherche que ces trois caractères.
  - Si `q` est vide ou ne contient que des espaces, on obtient la liste normale.
- **Accès** : la recherche ne fait que restreindre le résultat de `scope`. La règle d'accès reste appliquée dans la requête, donc une piste privée d'autrui n'est jamais renvoyée.
- **Réponse** : `200 Page<Track>`, paginée et triée comme sans recherche.
- **Erreurs** : `400` si `q` est fourni plusieurs fois (`?q=a&q=b`) ou si `scope` est inconnu ; `401` sans JWT.

### `GET /tracks/recent`
- **Auth** : JWT obligatoire.
- **Paramètre `limit`** : entier, défaut 8, ramené entre 1 et 20. Une valeur non numérique donne le défaut.
- **Contenu** : les dernières pistes **accessibles** (les miennes, privées ou publiques, les publiques des autres et celles qui me sont partagées), de la plus récente à la plus ancienne.
- **Réponse** : `200 { "items": Track[] }`, chaque piste avec `ownerName` et `visibility`.
- **Erreurs** : `401` sans JWT.

## Amis et recherche d'utilisateurs (étape 3)

Règles communes :
- **JWT obligatoire** sur toutes ces routes. Sans JWT, ou avec un JWT illisible, mal signé ou expiré : `401`.
- D'un autre utilisateur, on ne renvoie **que son identifiant et son nom**, jamais son email ni de champ interne (`searchName`, `passwordHash`).
- Une invitation ou une amitié **qui ne me concerne pas** répond `404`, comme si elle n'existait pas.
- Un identifiant mal formé répond `404`.
- Entre deux utilisateurs, il existe **au plus une relation**, quel que soit le sens (index unique sur la paire triée). Refuser, annuler ou retirer supprime la relation.

Formats :
```json
// UserResult (recherche)
{ "id": "665a…", "name": "Bob", "relation": "none" }
// relation : "none" | "friend" | "request-sent" | "request-received"

// FriendRequest (invitation, vue de l'utilisateur connecté : `user` = l'autre personne)
{ "id": "6660…", "user": { "id": "665a…", "name": "Bob" }, "createdAt": "2026-11-30T10:00:00.000Z" }
```

### `GET /users/search`
- **Paramètre `q`** : texte d'au moins **2 caractères** après normalisation.
  - La recherche porte sur le début des mots du nom et ignore la casse et les accents : `elo` trouve « Élodie Martin », `mart` aussi.
  - La saisie est prise littéralement (caractères spéciaux échappés), au plus 100 caractères et 5 mots.
- **Réponse** : `200 { "items": UserResult[] }`, triés par nom, **10 au plus**. L'utilisateur connecté n'en fait jamais partie.
- **Erreurs** : `400` si `q` fait moins de 2 caractères ou est fourni plusieurs fois ; `401`.

### `GET /friends`
- **Réponse** : `200 { "friends": [{ "id", "name" }], "received": FriendRequest[], "sent": FriendRequest[] }`.
  - `friends` est trié par nom.
  - `received` contient les invitations reçues en attente (`user` = l'expéditeur), `sent` les invitations envoyées en attente (`user` = le destinataire).
- **Erreurs** : `401`.

### `POST /friends/requests`
- **Corps** : `{ "userId": "<id de l'utilisateur à inviter>" }`.
- **Réponses** :
  - `201 FriendRequest & { "status": "pending" }` : invitation créée ;
  - `200 FriendRequest & { "status": "accepted" }` : **invitation croisée**. L'autre m'avait déjà invité, son invitation est acceptée et nous devenons amis.
- **Erreurs** :
  - `400` : `userId` absent, ou s'inviter soi-même ;
  - `404` : utilisateur inconnu ou identifiant mal formé ;
  - `409` : déjà amis, ou invitation déjà envoyée ;
  - `401`.

### `POST /friends/requests/:id/accept`
- **Accès** : **destinataire uniquement**.
- **Réponse** : `200 FriendRequest & { "status": "accepted" }` (`user` = l'expéditeur, désormais ami).
- **Erreurs** : `404` si l'invitation est inconnue, déjà acceptée, ou si je suis l'expéditeur ou un tiers ; `401`.

### `DELETE /friends/requests/:id`
- **Accès** : le **destinataire** (refus) ou l'**expéditeur** (annulation), sur une invitation **en attente**.
- **Réponse** : `204`.
- **Erreurs** : `404` si l'invitation est inconnue, ne me concerne pas, ou est déjà acceptée (une amitié se retire par `DELETE /friends/:userId`) ; `401`.

### `DELETE /friends/:userId`
- **Accès** : l'un **ou** l'autre des deux amis.
- **Réponse** : `204`.
- **Erreurs** : `404` si nous ne sommes pas amis (y compris si l'invitation n'est qu'en attente), pour `:userId` = moi, ou pour un identifiant mal formé ; `401`.
- **Effet sur les partages (étape 4)** : le retrait annule automatiquement les partages entre les deux comptes, **dans les deux sens** (mes pistes partagées avec lui et ses pistes partagées avec moi). Les partages avec d'autres amis ne changent pas. L'accès suivant à ces pistes, y compris au fichier audio, répond `404`.

## Partage ciblé et révocation (étape 4)

Règles communes :
- **JWT obligatoire** (`401` sinon).
- **Propriétaire uniquement** : pour tout autre utilisateur, y compris un destinataire du partage, la piste répond `404`, comme si elle n'existait pas. Un identifiant de piste mal formé répond aussi `404`.
- Seuls des **amis acceptés** peuvent recevoir un partage. Une invitation en attente ne suffit pas.
- Un partage donne un accès **en lecture** (liste `scope=shared`, récents, `GET /tracks/:id/audio`). Il ne rend pas la piste publique et reste valable quelle que soit sa visibilité.
- D'un destinataire, on ne renvoie que `{ id, name }`, jamais son email.

### `GET /tracks/:id/shares`
- **Réponse** : `200 { "items": [{ "id": "665a…", "name": "Bob" }] }`, triés par nom. Liste vide si la piste n'est partagée avec personne.
- **Erreurs** : `404` si la piste est inconnue, ne m'appartient pas ou si l'identifiant est mal formé ; `401`.

### `PUT /tracks/:id/shares`
- **Corps JSON** : `{ "userIds": ["665a…", "665b…"] }`. La liste **remplace** les partages existants. Une liste vide retire tous les partages. Les doublons sont ignorés. 50 personnes au plus.
- **Réponse** : `200 { "items": [{ "id", "name" }] }`, la nouvelle liste des destinataires.
- **Erreurs** :
  - `400` : corps invalide (`userIds` absent ou pas une liste, identifiant mal formé, autre champ), plus de 50 personnes, moi-même dans la liste, ou **un identifiant qui n'est pas un ami accepté** (utilisateur inconnu, inconnu de moi, invitation en attente). Dans ce cas **rien n'est modifié** ;
  - `404` : piste inconnue, qui ne m'appartient pas, ou identifiant de piste mal formé ;
  - `401`.

### `DELETE /tracks/:id/shares/:userId`
- **Effet** : révoque le partage avec cette personne. Son accès suivant à la piste (liste, récents, fichier audio) répond `404`.
- **Réponse** : `204`.
- **Erreurs** : `404` si la piste est inconnue ou ne m'appartient pas, si la piste n'est pas partagée avec `:userId` (déjà révoquée par exemple), ou si un identifiant est mal formé ; `401`.

## Paroles LRC (étape 5) — API conservée, non utilisée par l'interface

Règles communes :
- **JWT obligatoire** (`401` sinon).
- **Lecture** : exactement la règle d'accès de la piste (propriétaire, publique ou partagée avec moi). Les paroles ne sont **jamais plus visibles que la piste** : si la piste redevient privée ou si le partage est révoqué, `GET` répond `404`.
- **Écriture** (`PUT`, `DELETE`) : **propriétaire uniquement**. Tout autre utilisateur reçoit `404`, même pour une piste publique ou partagée avec lui, et même si son corps de requête est invalide (l'appartenance est vérifiée avant le corps).
- Un identifiant de piste mal formé répond `404`.
- Le texte est stocké **tel quel** et n'est jamais interprété comme du HTML : le client doit l'afficher comme du texte.

Format LRC accepté :
- Horodatages en début de ligne : `[mm:ss]`, `[mm:ss.x]`, `[mm:ss.xx]` ou `[mm:ss.xxx]` (minutes 00 à 99, secondes 00 à 59).
- Plusieurs horodatages sur une ligne (`[00:12.00][00:40.00]Refrain`) donnent une entrée par horodatage. Les entrées sont **triées par temps** (ordre conservé à temps égal).
- Un horodatage sans texte est conservé (pause instrumentale).
- Métadonnées `[ar:…]`, `[ti:…]`, `[al:…]`… ignorées ; `[offset:±ms]` sert de décalage si `offsetMs` n'est pas fourni.
- **Texte brut** : si aucune ligne n'est horodatée, chaque ligne non vide devient une entrée avec `timeMs: null` (paroles non synchronisées). Dès qu'une ligne est horodatée, toutes les lignes de texte doivent l'être.
- Lignes vides ignorées, BOM initial retiré, fins de ligne `\n`, `\r\n` ou `\r`.

Limites : texte de **20 000 caractères** au plus, **500 entrées** au plus, **200 caractères** par ligne, horodatage de 99:59.999 au plus, décalage entier entre **−10 000 et +10 000 ms**, source de **200 caractères** au plus, caractères de contrôle refusés (la tabulation est acceptée).

Format `Lyrics` :
```json
{
  "lines": [{ "timeMs": 12000, "text": "Refrain" }, { "timeMs": 20500, "text": "Couplet" }],
  "synced": true,
  "offsetMs": 0,
  "source": "Écrites par moi",
  "updatedAt": "2026-11-30T10:00:00.000Z"
}
```
- `timeMs` : temps en millisecondes, ou `null` pour des paroles non synchronisées (`synced: false`).
- `offsetMs` : décalage global à appliquer à la lecture (positif = paroles affichées plus tard).
- La date de confirmation des droits est conservée en base mais n'est pas renvoyée.

### `GET /tracks/:id/lyrics`
- **Réponse** : `200 { "track": { "id", "title", "ownerId", "ownerName" }, "lyrics": Lyrics | null }`. `lyrics` vaut `null` si la piste n'a pas de paroles. Le résumé `track` permet d'afficher l'éditeur sans autre requête.
- **Erreurs** : `404` si la piste est inconnue, illisible pour moi, ou si l'identifiant est mal formé ; `401`.

### `PUT /tracks/:id/lyrics`
- **Corps JSON** :
  ```json
  { "text": "[00:12.00]Refrain\n…", "offsetMs": 0, "source": "Écrites par moi", "rightsConfirmed": true }
  ```
  - `text` (obligatoire) : LRC ou texte brut, **reparsé par le serveur** ;
  - `offsetMs` (facultatif) : prioritaire sur `[offset:]`, sinon 0 ;
  - `source` (facultatif) : provenance des paroles, espaces autour retirés ;
  - `rightsConfirmed` (obligatoire) : doit valoir **`true`** (case « J'ai le droit d'utiliser ces paroles »).
  - Tout autre champ est refusé.
- **Effet** : crée ou **remplace** les paroles ; `hasLyrics` passe à `true`.
- **Réponse** : `200 Lyrics`.
- **Erreurs** :
  - `400` : droits non confirmés, champ inconnu, texte absent ou vide, décalage ou source invalides, limites dépassées, ou **erreurs de format**. Dans ce dernier cas la réponse détaille chaque ligne fautive : `{ "message": "Paroles invalides", "errors": [{ "line": 2, "message": "Horodatage manquant (les autres lignes sont synchronisées)" }] }` (`line: 0` = erreur globale, par ex. trop de lignes). Rien n'est modifié ;
  - `404` : piste inconnue ou qui ne m'appartient pas ; `413` : corps de plus de 100 ko ; `401`.

### `DELETE /tracks/:id/lyrics`
- **Effet** : supprime les paroles ; `hasLyrics` repasse à `false`.
- **Réponse** : `204`.
- **Erreurs** : `404` si la piste est inconnue, ne m'appartient pas, n'a pas de paroles, ou si l'identifiant est mal formé ; `401`.

### `GET /tracks?hasLyrics=true` (paramètre ajouté)
- `hasLyrics=true` : seulement les pistes avec paroles ; `false` ou absent : pas de filtre. Combinable avec `scope`, `q`, `page` et `limit`, toujours à l'intérieur de la règle d'accès.
- **Erreurs** : `400` pour toute autre valeur ou si le paramètre est répété.

## Recherche automatique de paroles (étape 5b) — API conservée, non utilisée par l'interface

Le serveur interroge le service public **LRCLIB** (`https://lrclib.net/api/search`, documentation : `https://lrclib.net/docs.md`). **Seul le serveur** l'appelle, à une adresse fixe. Le client Angular ne contacte jamais LRCLIB.

### `GET /tracks/:id/lyrics/search`
- **Auth** : JWT obligatoire, **propriétaire uniquement**. Un autre utilisateur (destinataire d'un partage, inconnu, ou piste publique d'autrui) reçoit `404`, et **le service externe n'est pas appelé**.
- **Paramètre `artist`** (facultatif) : texte de 100 caractères au plus, espaces autour retirés.
- **Données envoyées à LRCLIB** : uniquement le **titre de la piste** (`track_name`, lu en base) et l'**artiste** saisi (`artist_name`), avec l'en-tête `User-Agent: GuitarPracticeCloud-TP/1.0`. Aucune information sur l'utilisateur.
- **Relance** : si un artiste est fourni et qu'aucun candidat utilisable n'est trouvé, le serveur relance **une seule fois sans l'artiste**. La réponse indique alors `artistIgnored: true`.
- **Traitement** :
  - délai maximal de **5 s** ;
  - réponse du service limitée à **1 Mo** ;
  - pour chaque résultat, le serveur prend les paroles synchronisées, sinon le texte brut ;
  - le texte est limité à **20 000 caractères** et passé dans **le même parseur LRC** que `PUT /lyrics` ;
  - un résultat instrumental, vide ou invalide est ignoré ;
  - les paroles synchronisées passent en premier, **5 candidats** au plus.
- **N'enregistre rien** : le résultat sert à pré-remplir l'éditeur. Le propriétaire coche la case des droits puis enregistre avec `PUT /tracks/:id/lyrics`.
- **Réponse** `200` :
  ```json
  {
    "items": [{
      "id": 123, "trackName": "Blues en Mi", "artistName": "Alice Band", "albumName": "Démo",
      "durationSec": 182, "synced": true, "lineCount": 24,
      "text": "[00:12.00]Refrain\n[00:20.50]Couplet", "offsetMs": 0
    }],
    "artistIgnored": false,
    "query": { "trackName": "Blues en Mi", "artistName": "Alice Band" }
  }
  ```
  `items` est vide si rien n'est trouvé. `text` est la version normalisée par notre parseur (format LRC, ou texte brut si `synced` est faux). `query.artistName` vaut `null` sans artiste.
- **Erreurs** :
  - `400` : `artist` trop long ou fourni plusieurs fois ;
  - `404` : piste inconnue, qui ne m'appartient pas, ou identifiant mal formé ;
  - `429` : plus de **10 recherches par minute** pour cet utilisateur (en-tête `Retry-After: 60`) ;
  - `502` : service injoignable, erreur ou réponse illisible (non JSON, trop volumineuse) ;
  - `503` : le service limite nos requêtes (son propre 429) ;
  - `504` : le service n'a pas répondu en 5 s ;
  - `401`.

## Performances play-back (bloc B)

Une performance est une vidéo **play-back** : image de la caméra + musique de la piste, enregistrée dans le navigateur. Le micro n'est pas utilisé. Le fichier est stocké sur le disque du serveur (`data/uploads/performances`). MongoDB n'en garde que les métadonnées.

Objet `Performance` :
```json
{
  "id": "6670…", "ownerId": "665a…", "trackId": "665f…", "trackTitle": "Blues en Mi",
  "title": "Play-back — Blues en Mi", "mimeType": "video/webm", "size": 3145728,
  "durationMs": 61234, "visibility": "private", "createdAt": "2026-11-30T10:00:00.000Z"
}
```
- `visibility` : `"private"` (défaut) ou `"public"`.
- Le nom du fichier sur disque n'est jamais renvoyé, pas plus que l'email de quiconque.

**Règle d'accès (vérifiée côté serveur)** :
- **Lecture** (`GET /performances/:id` et `/media`) : il faut pouvoir **lire la piste** (propriétaire, piste publique ou partagée avec moi) **et** être propriétaire de la performance **ou** qu'elle soit publique. La vidéo contient la musique de la piste : elle n'est jamais plus visible que la piste. Après la révocation d'un partage, ou si la piste redevient privée, la performance redevient invisible, **même pour son auteur**.
- **Modification** (`PATCH`) : propriétaire de la performance, et piste encore lisible.
- **Suppression** (`DELETE`) : propriétaire de la performance, même s'il n'a plus accès à la piste.
- **Tout refus répond `404`**, comme un identifiant inconnu ou mal formé.

### `POST /performances`
- **Auth** : JWT obligatoire, vérifié **avant** la réception du fichier (sans JWT, rien n'est écrit).
- **Corps** `multipart/form-data` :
  - `video` (fichier) : WebM ou MP4, **50 Mo au plus**. Le type déclaré doit être le type de base (`video/webm` ou `video/mp4`) : un type avec paramètres comme `video/webm;codecs=vp9,opus` n'est pas lu correctement par Multer et il est refusé. Les **premiers octets** du fichier sont aussi vérifiés (WebM : `1A 45 DF A3` ; MP4 : `ftyp` aux octets 4 à 7) ;
  - `trackId` : la piste jouée ; elle doit m'être **lisible** ;
  - `durationMs` : entier de 1 à 302 000 (5 min + 2 s de tolérance), mesuré par le navigateur ;
  - `title` (facultatif) : 120 caractères au plus, « Play-back — *titre de la piste* » par défaut ;
  - `visibility` (facultatif) : `private` (défaut) ou `public`.
- **Quota** : **500 Mo** de vidéos au plus par utilisateur.
- **Réponse** : `201 Performance`.
- **Erreurs** (dans tous les cas, **le fichier déjà reçu est supprimé**) :
  - `400` : fichier absent, format ou contenu non vidéo, durée, titre ou visibilité invalides ;
  - `404` : piste absente, inconnue, mal formée ou illisible pour moi ;
  - `413` : vidéo de plus de 50 Mo, ou quota dépassé ;
  - `401`.

### `GET /performances`
- **Paramètres** : `page` (≥ 1, défaut 1), `limit` (1 à 20, défaut 6).
- **Contenu** : **mes** performances dont la piste m'est encore lisible, de la plus récente à la plus ancienne, avec `trackTitle`.
- **Réponse** : `200 Page<Performance>` (`items`, `page`, `limit`, `total`, `pages`).
- **Erreurs** : `401`.

### `GET /performances/:id`
- **Réponse** : `200 Performance`. **Erreurs** : `404` (refus, inconnue, mal formée), `401`.

### `PATCH /performances/:id`
- **Corps JSON** : `{ "title"?: string, "visibility"?: "private" | "public" }`, au moins un des deux, aucun autre champ.
- **Réponse** : `200 Performance`.
- **Erreurs** : `400` (corps invalide, champ non modifiable) ; `404` (pas propriétaire, piste illisible, inconnue) ; `401`.

### `DELETE /performances/:id`
- **Effet** : supprime le document **et** le fichier vidéo.
- **Réponse** : `204`. **Erreurs** : `404` si je ne suis pas propriétaire, inconnue ou mal formée ; `401`.

### `GET /performances/:id/media`
- **Réponse** : `200` avec la vidéo et son `Content-Type` (`video/webm` ou `video/mp4`).
- **Erreurs** : `404` pour **tout** accès refusé (même règle que `GET /performances/:id`), inconnue ou mal formée ; `401`.

### Fichiers orphelins
- Un envoi refusé supprime immédiatement son fichier.
- Supprimer une performance ou sa piste supprime le fichier.
- Au démarrage, le serveur supprime les fichiers du dossier qui ne correspondent à aucune performance en base. Les fichiers de moins d'une heure sont épargnés, car un envoi peut être en cours.

## Likes et commentaires

Règles communes :
- **JWT obligatoire** (`401` sinon).
- **Il faut pouvoir lire la piste** (règle d'accès des pistes : propriétaire, publique ou partagée avec moi). Sinon **toutes ces routes répondent `404`**, comme pour une piste inconnue ou un identifiant mal formé. C'est le cas notamment après la révocation d'un partage, ou si la piste redevient privée.
- D'un utilisateur, seuls `id` et `name` sont renvoyés, jamais l'email.
- Supprimer une piste supprime ses likes et ses commentaires.

Format `Comment` :
```json
{
  "id": "6680…",
  "text": "Belle piste !",
  "createdAt": "2026-11-30T10:00:00.000Z",
  "author": { "id": "665a…", "name": "Bob" },
  "canDelete": true
}
```
- `text` est renvoyé **tel quel** (après retrait des espaces autour) : le client doit l'afficher comme du texte, jamais comme du HTML.
- `canDelete` : vrai si je suis l'auteur du commentaire ou le propriétaire de la piste. C'est une indication pour l'interface ; le serveur revérifie à la suppression.

### `PUT /tracks/:id/like`
- **Effet** : j'aime la piste. **Idempotent** : aimer deux fois ne compte qu'une fois (index unique sur la paire piste/utilisateur).
- **Réponse** : `200 { "likeCount": 3, "likedByMe": true }`.
- **Erreurs** : `404` (piste illisible, inconnue, mal formée) ; `401`.

### `DELETE /tracks/:id/like`
- **Effet** : je n'aime plus la piste. Idempotent (sans effet si je ne l'aimais pas).
- **Réponse** : `200 { "likeCount": 2, "likedByMe": false }`.
- **Erreurs** : `404` ; `401`.

### `GET /tracks/:id/likes`
- **Accès** : **propriétaire de la piste uniquement**. Tout autre utilisateur reçoit `404`, **même sur une piste publique ou partagée avec lui**, et même s'il a lui-même aimé la piste. Cette règle est plus stricte que celle des autres routes de cette section : la liste de qui aime est réservée au propriétaire.
- **Réponse** : `200 { "items": [{ "id": "665a…", "name": "Bob", "createdAt": "2026-11-30T10:00:00.000Z" }] }` :
  - `createdAt` est la date du « j'aime » ;
  - de la **plus récente à la plus ancienne**, **200 au plus** ;
  - seuls `id` et `name`, jamais l'email ;
  - un « j'aime » retiré n'y figure plus ; un compte supprimé est ignoré.
- **Erreurs** : `404` (pas propriétaire, piste inconnue ou identifiant mal formé) ; `401`.

### `GET /tracks/:id/comments`
- **Réponse** : `200 { "items": Comment[] }`, du plus ancien au plus récent, **100 au plus**.
- **Erreurs** : `404` ; `401`.

### `POST /tracks/:id/comments`
- **Corps JSON** : `{ "text": "…" }`. Le texte est nettoyé des espaces autour et doit faire **de 1 à 500 caractères**.
- **Réponse** : `201 Comment`.
- **Erreurs** : `400` (texte absent, non textuel, vide ou blanc, plus de 500 caractères) ; `404` ; `401`.

### `DELETE /tracks/:id/comments/:commentId`
- **Accès** : l'**auteur** du commentaire, ou le **propriétaire de la piste** (modération), et la piste doit m'être lisible.
- **Réponse** : `204`.
- **Erreurs** : `404` si je n'ai pas le droit, si le commentaire est inconnu, déjà supprimé, appartient à une autre piste, ou si un identifiant est mal formé ; `401`.

## Notifications dans l'application

Créées **par le serveur** au moment de l'action, jamais pour ses propres actions :

| Type | Destinataire | Déclencheur |
|---|---|---|
| `friend-request` | l'utilisateur invité | `POST /friends/requests` (invitation créée) |
| `friend-accepted` | celui qui avait invité | `POST /friends/requests/:id/accept`, ou invitation croisée |
| `track-shared` | chaque **nouveau** destinataire | `PUT /tracks/:id/shares` |
| `track-liked` | le propriétaire de la piste | `PUT /tracks/:id/like`, **premier** like seulement |
| `track-commented` | le propriétaire de la piste | `POST /tracks/:id/comments` |

- Un échec de création d'une notification est **journalisé** et ne fait **jamais** échouer l'action principale.
- Supprimer une piste supprime les notifications qui la concernent.

Format `Notification` :
```json
{
  "id": "6690…",
  "type": "track-liked",
  "read": false,
  "createdAt": "2026-11-30T10:00:00.000Z",
  "actor": { "id": "665a…", "name": "Bob" },
  "track": { "id": "665f…", "title": "Blues en Mi" }
}
```
- `actor` : seulement `id` et `name`, jamais l'email.
- `track` : `null` pour une invitation, **et aussi quand la piste ne m'est plus lisible** (partage révoqué, piste redevenue privée, supprimée). Son titre n'est alors pas exposé.

### `GET /notifications`
- **Auth** : JWT. **Chacun ne voit que les siennes.**
- **Réponse** : `200 { "unreadCount": 3, "items": Notification[] }`. Les **30 dernières**, de la plus récente à la plus ancienne. `unreadCount` compte **toutes** mes non lues (pas seulement ces 30).
- **Erreurs** : `401`.

### `POST /notifications/read`
- **Effet** : marque **toutes mes** notifications comme lues.
- **Réponse** : `200 { "unreadCount": 0 }`. **Erreurs** : `401`.

## Espace utilisé et photo de profil

### `GET /users/me/usage`
- **Auth** : JWT.
- **Réponse** : `200 { "usedBytes": 1750, "tracksBytes": 1500, "performancesBytes": 250, "performancesQuotaBytes": 524288000 }` :
  - les tailles sont **calculées en base** sur **mes** pistes et **mes** enregistrements ;
  - `performancesQuotaBytes` est le **seul quota réel** de l'application (500 Mo d'enregistrements par utilisateur). Il n'existe pas de quota global pour les pistes, seulement 25 Mo par fichier, et aucune limite n'est inventée.
- **Erreurs** : `401`.

### `GET /users/me` (champ ajouté)
- `hasAvatar` : vrai si j'ai une photo de profil. Le nom du fichier sur disque n'est jamais renvoyé.

### `PUT /users/me/avatar`
- **Auth** : JWT, vérifié **avant** la réception du fichier.
- **Corps** : `multipart/form-data`, champ `avatar` : une image **JPEG, PNG ou WebP**, **2 Mo au plus**. Le **contenu réel** est vérifié (premiers octets : JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF….WEBP`), en plus du type déclaré.
- **Effet** :
  - le fichier est stocké dans `data/avatars` sous un **nom aléatoire** ;
  - **une seule photo par utilisateur** : l'ancienne est supprimée du disque.
- **Réponse** : `200 { "id", "name", "hasAvatar": true }`, sans email.
- **Erreurs** :
  - `400` : fichier absent, format refusé, ou contenu qui n'est pas une image du type annoncé. Le fichier reçu est alors supprimé ;
  - `413` : plus de 2 Mo ;
  - `401`.

### `DELETE /users/me/avatar`
- **Réponse** : `204`, et le fichier est supprimé. **Erreurs** : `404` si je n'ai pas de photo ; `401`.

### `GET /users/:id/avatar`
- **Auth** : **JWT obligatoire**. Une balise `<img>` ne peut pas l'envoyer : le client charge l'image en Blob avec son jeton, puis l'affiche par une ObjectURL.
- **Réponse** : `200` avec l'image et son `Content-Type`, plus `Cache-Control: private, max-age=300` et `X-Content-Type-Options: nosniff`.
- **Erreurs** : `404` si l'utilisateur n'a pas de photo, est inconnu, ou si l'identifiant est mal formé ; `401`.
