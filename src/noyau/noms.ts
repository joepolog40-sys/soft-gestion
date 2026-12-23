/** Retire ce que Windows refuse dans un nom de fichier. */
export function nomPropre(texte: string, longueur = 60): string {
  return texte.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().slice(0, longueur).replace(/[. ]+$/, '')
}

/** Nom de dossier : Windows réserve aussi quelques noms, comme « CON » ou « AUX ». */
export function nomDossier(texte: string): string {
  const nom = nomPropre(texte, 80)
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(nom) ? `_${nom}` : nom
}
