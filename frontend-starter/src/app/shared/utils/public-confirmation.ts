/** Texte de confirmation avant de rendre une piste visible par tous. */
export function publicConfirmation(title: string): string {
  return `Rendre « ${title} » publique ? Tous les utilisateurs connectés pourront la voir et l'écouter.`;
}
