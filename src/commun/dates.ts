// Les dates sont des textes « AAAA-MM-JJ » en heure locale, sans fuseau.

const JOUR_MS = 86_400_000
const deux = (n: number) => String(n).padStart(2, '0')

export function dateLocale(d: Date): string {
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`
}

const enUtc = (date: string) => new Date(`${date}T00:00:00Z`)
const depuisUtc = (d: Date) => d.toISOString().slice(0, 10)

/** Une vraie date, de 2000 à 2199 : « 0026 » est une année à moitié tapée. */
export function estDate(texte: unknown): texte is string {
  if (typeof texte !== 'string' || !/^2[01]\d{2}-\d{2}-\d{2}$/.test(texte)) return false
  const d = enUtc(texte)
  return !Number.isNaN(d.getTime()) && depuisUtc(d) === texte
}

export function ajouterJours(date: string, jours: number): string {
  return depuisUtc(new Date(enUtc(date).getTime() + jours * JOUR_MS))
}

export function joursEntre(debut: string, fin: string): number {
  return Math.round((enUtc(fin).getTime() - enUtc(debut).getTime()) / JOUR_MS)
}

/** 0 = lundi … 6 = dimanche */
export function jourSemaine(date: string): number {
  return (enUtc(date).getUTCDay() + 6) % 7
}

export const lundiDe = (date: string) => ajouterJours(date, -jourSemaine(date))

/** Numéro de semaine ISO, celui des agendas suisses. */
export function semaineIso(date: string): { annee: number; semaine: number } {
  const jeudi = ajouterJours(lundiDe(date), 3)
  const annee = Number(jeudi.slice(0, 4))
  return { annee, semaine: Math.floor(joursEntre(`${annee}-01-01`, jeudi) / 7) + 1 }
}

export function formaterDate(date: string | null | undefined): string {
  return date ? `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}` : ''
}

export const formaterDateCourte = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(2, 4)}`

export const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'] as const
