import mongoose from "mongoose";
import { createApp } from "./app.js";
import { User } from "./models/User.js";
import { Track } from "./models/Track.js";

// Le port et l'URI viennent de l'environnement du backend, jamais d'Angular.
const port = process.env.PORT || 3000;
const uri = process.env.MONGODB_URI;

if (!uri) {
  const error = new Error("MONGODB_URI manque dans backend/.env");
  console.error("[startup] Configuration MongoDB absente", error);
  throw error;
}

try {
  // `await` suspend le démarrage jusqu'à la connexion effective à MongoDB.
  // Le `then` rend le succès visible dans les logs.
  await mongoose.connect(uri).then(() => {
    console.log("[startup] Connecté à MongoDB Atlas");
    console.log(
      "[startup] La base guitar-practice-cloud est prête à recevoir des données",
    );
    console.log(`[startup] Vérification : http://localhost:${port}/api/health`);
  });
} catch (error) {
  // Ne pas démarrer une API qui ne peut pas accéder à sa base de données.
  console.error("[startup] Échec de connexion à MongoDB", error);
  throw error;
}

try {
  // Le compte de démonstration facilite les premiers tests des étudiants.
  const demoEmail = "demo@example.com";
  const demoExists = await User.exists({ email: demoEmail });

  if (!demoExists) {
    const demoUser = await User.create({
      name: "Demo",
      email: demoEmail,
      password: "Demo1234!",
    });
    console.log(`[startup] Compte de démonstration créé : ${demoUser.id}`);
  } else {
    console.log("[startup] Compte de démonstration déjà présent");
  }
} catch (error) {
  console.error("[startup] Impossible de préparer le compte de démonstration", error);
  throw error;
}

try {
  // Les pistes créées avant l'étape 2 n'ont pas de champs de recherche :
  // on les complète une fois au démarrage pour qu'elles soient trouvées.
  const filled = await Track.backfillSearchFields();
  console.log(`[startup] Champs de recherche complétés pour ${filled} piste(s)`);
} catch (error) {
  // Non bloquant : l'API reste utilisable, seules ces pistes manqueraient à la recherche.
  console.error("[startup] Remplissage des champs de recherche impossible", error);
}

try {
  // Les comptes créés avant l'étape 3 n'ont pas de nom normalisé : on le
  // complète une fois pour qu'ils soient trouvés par la recherche d'amis.
  const filledUsers = await User.backfillSearchNames();
  console.log(`[startup] Noms de recherche complétés pour ${filledUsers} compte(s)`);
} catch (error) {
  // Non bloquant : seuls ces comptes manqueraient à la recherche d'amis.
  console.error("[startup] Remplissage des noms de recherche impossible", error);
}

const server = createApp().listen(port, () => {
  console.log(`Guitar Practice Cloud API: http://localhost:${port}/api/health`);
});

// Le callback `error` couvre notamment un port déjà utilisé.
server.on("error", (error) => {
  console.error(`[startup] Impossible d'écouter sur le port ${port}`, error);
});

try {
  // Bloc B : fichiers vidéo sans document en base (envoi interrompu, plantage).
  const { cleanupOrphanPerformanceFiles } = await import("./performance-storage.js");
  const removed = await cleanupOrphanPerformanceFiles();
  console.log(`[startup] Fichiers de performances orphelins supprimés : ${removed}`);
} catch (error) {
  // Non bloquant : l'API reste utilisable.
  console.error("[startup] Nettoyage des performances orphelines impossible", error);
}
