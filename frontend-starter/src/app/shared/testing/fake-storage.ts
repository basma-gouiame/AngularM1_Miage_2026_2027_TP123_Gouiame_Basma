/**
 * Faux localStorage en mémoire, utilisé uniquement par les tests.
 * Node 25 expose son propre `localStorage` expérimental, incomplet quand il n'a
 * pas de fichier de stockage : on le remplace pour que les tests ne dépendent
 * ni de la version de Node ni du navigateur simulé (jsdom).
 */
export function createFakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
  };
}
