// Lecture des heures tapées à la main, y compris la notation habituelle : « 6-7/930-12 ».

/** Heure de la journée en minutes : « 6 », « 930 », « 9h30 », « 9:30 », « 9.30 ». */
function lireHeure(texte: string): number | null {
  const m = /^(\d{1,2})(?:[h:.]?(\d{2})|h)?$/.exec(texte)
  if (!m) return null
  const heures = Number(m[1])
  const minutes = Number(m[2] ?? 0)
  if (minutes > 59 || heures > 24 || (heures === 24 && minutes > 0)) return null
  return heures * 60 + minutes
}

function lirePlages(texte: string): number | null {
  let minutes = 0
  for (const plage of texte.split(/[/,;+]/)) {
    const bornes = plage.split('-')
    if (bornes.length !== 2) return null
    const debut = lireHeure(bornes[0]!)
    const fin = lireHeure(bornes[1]!)
    if (debut === null || fin === null || fin <= debut) return null
    minutes += fin - debut
  }
  return minutes
}

const enMilli = (minutes: number) => Math.round((minutes * 1000) / 60)

export const estPlage = (texte: string) => texte.trim().slice(1).includes('-')

/** Durée en millièmes d'heure. Vide = 0. `null` si illisible. */
export function lireDuree(texte: string): number | null {
  const net = texte.trim().toLowerCase().replace(/\s+/g, '').replace(/[–—]/g, '-')
  if (!net) return 0
  if (net.includes('-')) {
    const minutes = lirePlages(net)
    return minutes === null ? null : enMilli(minutes)
  }
  let m = /^(\d{1,2})[h:](\d{2})?$/.exec(net)
  if (m) {
    const minutes = Number(m[2] ?? 0)
    return minutes > 59 ? null : enMilli(Number(m[1]) * 60 + minutes)
  }
  m = /^(\d{0,3})(?:[.,](\d{1,3}))?$/.exec(net)
  if (!m || (!m[1] && !m[2])) return null
  return Number(m[1] || 0) * 1000 + Number((m[2] ?? '').padEnd(3, '0'))
}
