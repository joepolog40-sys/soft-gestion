import { join } from 'node:path'
import type { Reglages } from '../commun/types'
import { ErreurMetier, type Base, type Contexte } from './base'
import { nomDossier } from './noms'

const ADRESSE_VIDE = { nom: '', rue: '', numeroRue: '', npa: '', localite: '', pays: 'CH' }

export const REGLAGES_DEPART: Reglages = {
  entreprise: { ...ADRESSE_VIDE, telephone: '', email: '', ide: '' },
  banque: { ...ADRESSE_VIDE, iban: '' },
  logo: '',
  facturation: {
    premierNumero: 1,
    delaiJours: 30,
    tarifHoraire: 0,
    tarifDeplacement: 0,
    uniteHeures: 'hr',
    uniteDeplacement: 'bloc',
    libelleHeures: 'Prestation technique',
    libelleDeplacement: 'Déplacement',
    arrondi: '5ct',
    mentionTva: 'montant non soumis à la TVA',
    phraseFin: 'En vous remerciant pour votre confiance',
    joindreHeures: true,
    montrerNc: true,
  },
  devis: {
    validiteJours: 30,
    acomptePourcent: 0,
    texte: 'En vous remerciant pour votre demande, nous avons le plaisir de vous transmettre notre offre suivante :',
    conditions: '',
    phraseFin: "En nous tenant bien évidemment à disposition pour tout complément d'information.\n\nMeilleures salutations",
    signature: true,
  },
  etapes: ['Validation plans', 'Production', 'Fin de pose', 'Facturation'],
  sousDossiers: [
    '01_Offres', '02_Commandes mat', '02-01_Factures', "03_Plans d'architecte", '04_Prise de mesures', '05_Plans de validations',
    '05-01_Plans de productions', '06_Communications', '07_Logistiques', '08_Documentations', '09_Calculations',
    '10_Demandes initiales', '11_Photos', '12_Compléments',
  ],
  dossiers: { racine: '', comptabilite: '', excel: '', sauvegarde: '' },
}

/** Pendant un essai, tout va dans son dossier. */
export const dossiersEssai = (essai: string): Reglages['dossiers'] => ({
  racine: join(essai, 'Dossiers'), comptabilite: join(essai, 'Comptabilité'), excel: join(essai, 'Excel de secours'), sauvegarde: '',
})

const SAUVEGARDE_ESSAI = 'sauvegardeEssai'

/** Les réglages ajoutés par une version plus récente prennent leur valeur de départ. */
export function lireReglages(ctx: Contexte): Reglages {
  const lus = new Map(
    ctx.base.toutes<{ cle: string; valeur: string }>('SELECT cle, valeur FROM reglages')
      .map((r) => [r.cle, JSON.parse(r.valeur) as unknown]),
  )
  const r = structuredClone(REGLAGES_DEPART) as unknown as Record<string, unknown>
  for (const [cle, depart] of Object.entries(r)) {
    if (!lus.has(cle)) continue
    const lu = lus.get(cle)
    r[cle] = typeof depart === 'object' && !Array.isArray(depart) ? { ...depart, ...(lu as object) } : lu
  }
  // Pendant un essai, les dossiers réglés pour le vrai travail sont ignorés.
  // Seul un dossier de sauvegarde choisi pendant l'essai compte.
  if (ctx.essai) r.dossiers = { ...dossiersEssai(ctx.essai), sauvegarde: (lus.get(SAUVEGARDE_ESSAI) as string | undefined) ?? '' }
  return r as unknown as Reglages
}

export function enregistrerReglages(ctx: Contexte, r: Reglages): Reglages {
  const f = r.facturation
  if (!Number.isInteger(f.premierNumero) || f.premierNumero < 1) throw new ErreurMetier('Le premier numéro doit être un nombre entier.')
  if (!Number.isInteger(f.delaiJours) || f.delaiJours < 0) throw new ErreurMetier('Le délai de paiement doit être un nombre de jours.')
  if (f.tarifHoraire < 0 || f.tarifDeplacement < 0) throw new ErreurMetier('Un tarif ne peut pas être négatif.')
  const { validiteJours, acomptePourcent } = r.devis
  if (validiteJours !== null && (!Number.isInteger(validiteJours) || validiteJours < 0)) throw new ErreurMetier('La validité des devis doit être un nombre de jours.')
  if (!Number.isInteger(acomptePourcent) || acomptePourcent < 0 || acomptePourcent > 10000) throw new ErreurMetier("L'acompte à la commande doit être entre 0 et 100 %.")
  if (r.logo && !/^data:image\/(png|jpeg);base64,/.test(r.logo)) throw new ErreurMetier('Le logo doit être une image PNG ou JPEG.')
  const etapes = r.etapes.map((e) => e.trim()).filter(Boolean)
  const sousDossiers = [...new Set(r.sousDossiers.map((d) => nomDossier(d)).filter(Boolean))]
  const propres: Reglages = { ...r, etapes, sousDossiers }
  ctx.base.transaction(() => {
    for (const cle of Object.keys(REGLAGES_DEPART) as (keyof Reglages)[]) {
      if (ctx.essai && cle === 'dossiers') continue
      ctx.base.executer(
        'INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur',
        cle, JSON.stringify(propres[cle]),
      )
    }
  })
  return lireReglages(ctx)
}

/** Dossier où les sauvegardes sont aussi copiées. Celui de l'essai et celui du vrai travail sont séparés. */
export function reglerSauvegarde(base: Base, sauvegarde: string, essai: boolean): void {
  const lue = base.une<{ valeur: string }>("SELECT valeur FROM reglages WHERE cle = 'dossiers'")
  const [cle, valeur] = essai
    ? [SAUVEGARDE_ESSAI, sauvegarde]
    : ['dossiers', { ...REGLAGES_DEPART.dossiers, ...(lue ? (JSON.parse(lue.valeur) as object) : {}), sauvegarde }]
  base.executer('INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur', cle as string, JSON.stringify(valeur))
}
