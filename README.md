# Guitar Practice Cloud — package étudiant

Ce dépôt contient uniquement les ressources nécessaires aux trois TP :
`backend/` et `frontend-starter/`, ainsi que les sujets et documents utiles.

## Prérequis

- Node.js 22 ou plus récent ;
- un compte MongoDB Atlas par binôme ;
- Git et un navigateur récent.
- Un IDE de qualité
- Recommandé : un abonnement à un 

Consulter [ATLAS_SETUP.md](ATLAS_SETUP.md) pour créer la base de données.

## Démarrer le backend

```bash
cd backend
cp .env.example .env
```

Renseigner dans `.env` l’URI MongoDB Atlas et le secret JWT. Ne jamais publier
ce fichier ni copier un secret dans le code Angular.

| Variable | Obligatoire | Rôle | Exemple |
|---|---|---|---|
| `MONGODB_URI` | **oui** (le serveur refuse de démarrer sans elle) | Connexion à la base MongoDB (Atlas) | `mongodb+srv://UTILISATEUR:MOT_DE_PASSE@cluster.mongodb.net/guitar-practice-cloud` |
| `JWT_SECRET` | **oui en pratique** | Signature des jetons de connexion. Sans elle, un secret de développement écrit dans le code est utilisé : **à ne jamais faire hors de son poste** | une longue chaîne aléatoire, par ex. `openssl rand -hex 32` |
| `PORT` | non | Port HTTP du backend | `3000` (par défaut) |

```bash
npm install
npm start          # lit backend/.env (node --env-file=.env)
```

Le backend écoute normalement sur `http://localhost:3000` (vérification :
`http://localhost:3000/api/health`). Les fichiers des utilisateurs sont écrits
sur le disque dans `backend/data/` : `uploads/` (pistes), `uploads/performances/`
(vidéos play-back) et `avatars/` (photos de profil). Ces dossiers sont exclus de
Git.

## Démarrer le frontend

Dans un autre terminal :

```bash
cd frontend-starter
npm install
npm start
```

Ouvrir `http://localhost:4200`. Le compte de démonstration est
`demo@example.com` / `Demo1234!`. Le serveur de développement Angular redirige
`/api` vers `http://localhost:3000` (`proxy.conf.json`) : le frontend n'a besoin
d'aucune variable d'environnement.

La caméra (play-back) ne fonctionne que sur `localhost` ou en HTTPS ; Chrome ou
Firefox récents sont recommandés.

## Lancer les tests

```bash
cd backend && npm test                              # node:test + base MongoDB en mémoire (aucune donnée Atlas touchée)
cd frontend-starter && npm test && npm run build    # Vitest (jsdom) puis build de production
```

Le premier lancement des tests backend télécharge un binaire MongoDB
(`mongodb-memory-server`).

## Documents de travail

- [SUJET_ETUDIANT_TP1.md](SUJET_ETUDIANT_TP1.md), [SUJET_ETUDIANT_TP2.md](SUJET_ETUDIANT_TP2.md) et [SUJET_ETUDIANT_TP3.md](SUJET_ETUDIANT_TP3.md) : missions des trois séances ;
- [API_CONTRACT.md](API_CONTRACT.md) : endpoints, authentification et formats échangés ;
- [REPORT.md](REPORT.md) : rapport d'évolution (plan, étapes, choix, tests, limites et bilan final) ;
- [RAPPORT_IA_MODELE.md](RAPPORT_IA_MODELE.md) : modèle de compte rendu.
- [CONSEILS_POUR_UTIISER_ASSISTANT_AI.md](CONSEILS_POUR_UTIISER_ASSISTANT_AI.md) : utiliser correctement un assistant IA, quel que soit l’outil choisi.

Le backend contient également ses propres consignes pour les assistants :
[`backend/AGENTS.md`](backend/AGENTS.md), [`backend/CLAUDE.md`](backend/CLAUDE.md),
[`backend/GEMINI.md`](backend/GEMINI.md) et
[`backend/best-practices.md`](backend/best-practices.md). Elles couvrent
Node.js, Express, Mongoose, MongoDB, l’authentification, Multer, les uploads,
les logs et les tests.

Les fichiers audio présents dans `frontend-starter/fichiers-audio-de-test/` sont
des fixtures fournies pour les essais. Aucun fichier uploadé, dossier de
dépendances (`node_modules`), fichier `.env` ou identifiant local n’est inclus.
