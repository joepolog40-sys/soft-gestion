import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { creerApi } from '../src/noyau/api'
import type { Contexte } from '../src/noyau/base'
import { MIGRATIONS } from '../src/noyau/migrations'
import { creerPiece, corrigerPiece, creerAvoir, enregistrerPaiement } from '../src/noyau/pieces'
import { client, emettre, heure, projet } from './aide'

// Une vraie base de chaque structure passée, figée avec ce que le logiciel en montrait alors.
// Voir « Anciennes sauvegardes » dans docs/technique.md.

export const DOSSIER = join(import.meta.dirname, 'structures')

/** Données inventées qui passent par toutes les tables de la structure actuelle. */
export async function remplir(ctx: Contexte): Promise<void> {
  const version = MIGRATIONS.length
  const c = client(ctx, { email: 'atelier@exemple.ch', telephone: '026 000 00 00', notes: 'Livrer « derrière »', delaiJours: 10 })
  const autre = client(ctx, { nom: "Jeanne Fictive & l'Atelier", code: '', archive: true })
  const p = projet(ctx, c.id)
  const forfait = projet(ctx, autre.id, { numero: '', clientFinal: '', objet: 'Bibliothèque', type: 'menuiserie', mode: 'forfait', montantPrevu: 480050, notes: 'Chêne' })
  const etapes = ctx.base.toutes<{ id: number }>('SELECT id FROM etapes WHERE projet_id = ? ORDER BY position', p.id)
  heure(ctx, { projetId: p.id, etapeId: etapes[0]!.id, heuresC: 3500, heuresNc: 500, plages: '6-7/930-12', trajet: 'Atelier - Bulle', deplacement: 500 })
  heure(ctx, { projetId: p.id, etapeId: etapes[1]!.id, heuresC: 8000, date: '2026-11-03' })
  heure(ctx, { heuresNc: 1250, description: 'Comptabilité' })

  // Acompte payé en deux fois, puis facture finale corrigée, et un avoir.
  const da = await emettre(ctx, creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes: [etapes[0]!.id] } }).id)
  enregistrerPaiement(ctx, { pieceId: da.id, date: '2026-12-01', montant: 10000, note: 'Virement' })
  heure(ctx, { projetId: p.id, etapeId: etapes[2]!.id, heuresC: 2250, date: '2026-11-10' })
  const ff = await emettre(ctx, creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true }).id)
  const v2 = await emettre(ctx, corrigerPiece(ctx, ff.id).id)
  await emettre(ctx, creerAvoir(ctx, v2.id).id)
  heure(ctx, { projetId: p.id, heuresC: 1000, date: '2026-12-15', description: 'Retouche après facture' })
  // Un brouillon reste un brouillon.
  creerPiece(ctx, { type: 'DA', projetId: forfait.id, base: { sorte: 'montant', montant: 150000, description: 'Acompte' } })

  // Données reprises : sans date de paiement, avec leur fichier d'origine.
  const repris = ctx.base.inserer('clients', { nom: 'Ancien Client Fictif', source: 'Exemple.xlsx', cleImport: 'c1' })
  const ancienne = ctx.base.inserer('pieces', {
    numero: '40', type: 'FF', clientId: repris, statut: 'emise', date: '2025-03-01', delaiJours: 30, echeance: '2025-03-31', arrondi: 'aucun', totalCents: 12345,
    source: 'Exemple.xlsx', cleImport: 'f1',
  })
  ctx.base.inserer('lignes', { pieceId: ancienne, position: 0, type: 'ligne', description: 'Pose', quantite: 1000, prix: 12345, origine: 'libre' })
  ctx.base.inserer('paiements', { pieceId: ancienne, date: null, montant: 12345, note: 'Date inconnue', source: 'Exemple.xlsx', cleImport: 'v1' })

  if (version >= 2) {
    const { accepterDevis, corrigerDevis, creerDevis, emettreDevis, enregistrerDevis } = await import('../src/noyau/devis')
    const d = creerDevis(ctx, { projetId: null, clientId: c.id })
    const ligne = (type: 'titre' | 'ligne', description: string, prix: number, choix: 'compris' | 'option' = 'compris') =>
      ({ type, description, unite: 'pc', quantite: type === 'ligne' ? 2000 : 0, prix, choix, retenu: false })
    enregistrerDevis(ctx, d.id, { ...d, clientFinal: 'Famille Test', objet: 'Armoire', lignes: [ligne('ligne', 'Caissons', 75000), ligne('titre', 'Éclairage', 0, 'option'), ligne('ligne', 'Lampes', 9900)] })
    await emettreDevis(ctx, d.id)
    const suivant = corrigerDevis(ctx, d.id)
    await emettreDevis(ctx, suivant.id)
    accepterDevis(ctx, suivant.id, { date: '2026-12-20', retenues: [], facturation: 'forfait', projetId: null, preparerAcompte: false })
    creerDevis(ctx, { projetId: p.id })
  }
  if (version >= 3) {
    const { enregistrerDepense } = await import('../src/noyau/depenses')
    const { enregistrerBilan } = await import('../src/noyau/bilan')
    enregistrerDepense(ctx, { date: '2026-05-04', numero: '12', montant: 45990, categorie: 'marchandises', fournisseur: 'Bois Fictif SA', description: 'Panneaux', justificatif: 'facture', payeLe: '2026-05-20' })
    enregistrerDepense(ctx, { date: '2026-12-22', numero: '', montant: -1500, categorie: 'marchandises', fournisseur: '', description: 'Retour', justificatif: '', payeLe: null })
    enregistrerBilan(ctx, 2026, { stockCents: 120000, travauxCents: null, partPrivee: 2500, remarques: 'Stock compté le 31' })
  }
  if (version >= 4) await remplirTarifs(ctx)
}

/** Un projet dont le tarif augmente après un acompte : l'acompte et l'année passée gardent l'ancien. */
async function remplirTarifs(ctx: Contexte): Promise<void> {
  const { enregistrerProjet, lireProjetDetail } = await import('../src/noyau/projets')
  const p = projet(ctx, client(ctx, { nom: 'Client au Tarif Changé' }).id, { numero: '54321', tarifHoraire: 9000 })
  heure(ctx, { projetId: p.id, heuresC: 4000 })
  await emettre(ctx, creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes: [null] } }).id)
  heure(ctx, { projetId: p.id, heuresC: 2000 })
  enregistrerProjet(ctx, { ...lireProjetDetail(ctx, p.id), tarifHoraire: 10000 })
}

/**
 * Tout ce que contiennent les données, tel que le logiciel le montre. Si la structure change, seule cette lecture
 * s'adapte. Les fichiers `attendu` ne changent jamais.
 */
export function relever(ctx: Contexte): Record<string, unknown> {
  const l = creerApi(ctx).lecture
  const sql = (requete: string) => ctx.base.toutes<Record<string, unknown>>(requete)
  const ids = (table: string) => ctx.base.toutes<{ id: number }>(`SELECT id FROM ${table} ORDER BY id`).map((x) => x.id)
  // Messages d'aide, sans donnée.
  const sans = ({ aActualiser: _, ...reste }: Record<string, unknown> & { aActualiser?: unknown }) => reste
  const releve: Record<string, unknown> = {
    clients: ids('clients').map((id) => l.client(id)),
    ouverts: l.clients().map((c) => ({ id: c.id, ouvertCents: c.ouvertCents })).sort((a, b) => a.id - b.id),
    projets: ids('projets').map((id) => l.projet(id)),
    heures: l.heures({}),
    pieces: ids('pieces').map((id) => sans({ ...l.piece(id) })),
    heuresFacturees: sql('SELECT * FROM piece_heures ORDER BY id'),
    figes: sql('SELECT id, contenu, emise_le FROM pieces ORDER BY id'),
    accueil: l.accueil(),
    reglages: l.reglages(),
    prochainNumero: l.prochainNumero(),
    journal: sql('SELECT * FROM journal ORDER BY id'),
    origines: ['clients', 'projets', 'heures', 'pieces', 'paiements'].flatMap((t) => sql(`SELECT '${t}' AS quoi, id, source, cle_import FROM ${t} WHERE cle_import IS NOT NULL ORDER BY id`)),
  }
  if (ctx.base.version >= 2) {
    releve.devis = ids('devis').map((id) => l.devis(id))
    releve.devisFiges = sql('SELECT id, contenu, emis_le FROM devis ORDER BY id')
  }
  if (ctx.base.version >= 3) {
    releve.depenses = l.depenses()
    releve.bilans = l.anneesBilan().map((annee) => l.bilan(annee))
  }
  if (ctx.base.version >= 4) releve.conditions = sql('SELECT * FROM conditions ORDER BY projet_id, depuis')
  return JSON.parse(JSON.stringify(releve)) as Record<string, unknown>
}

/** La base en texte : lisible dans GitHub, et aucun fichier de données n'y est accepté. */
function exporter(ctx: Contexte): string {
  const objets = ctx.base.db.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type = 'index', rowid").all() as { type: string; name: string; sql: string }[]
  const lignes = objets.map((o) => {
    if (o.type !== 'table') return `${o.sql};`
    const colonnes = (ctx.base.db.prepare(`SELECT name FROM pragma_table_info('${o.name}')`).all() as { name: string }[]).map((c) => c.name)
    const valeurs = ctx.base.db.prepare(`SELECT ${colonnes.map((c) => `quote(${c})`).join(" || ', ' || ")} AS v FROM ${o.name} ORDER BY rowid`).all() as { v: string }[]
    return [`${o.sql};`, ...valeurs.map(({ v }) => `INSERT INTO ${o.name} (${colonnes.join(', ')}) VALUES (${v});`)].join('\n')
  })
  return `${lignes.join('\n\n')}\n\nPRAGMA user_version = ${ctx.base.version};\n`
}

export function importer(sql: string, fichier: string): void {
  const db = new DatabaseSync(fichier, { enableForeignKeyConstraints: false })
  try { db.exec(sql) } finally { db.close() }
}

export const lire = (version: number) => ({
  sql: readFileSync(join(DOSSIER, `v${version}.sql`), 'utf8'),
  attendu: JSON.parse(readFileSync(join(DOSSIER, `v${version}.attendu.json`), 'utf8')) as Record<string, unknown>,
})

export async function figer(ctx: Contexte): Promise<void> {
  const chemin = join(DOSSIER, `v${MIGRATIONS.length}`)
  if (existsSync(`${chemin}.sql`)) throw new Error(`La structure ${MIGRATIONS.length} est déjà figée. Elle ne se refait pas.`)
  await remplir(ctx)
  mkdirSync(DOSSIER, { recursive: true })
  writeFileSync(`${chemin}.sql`, exporter(ctx))
  writeFileSync(`${chemin}.attendu.json`, `${JSON.stringify(relever(ctx), null, 1)}\n`)
}
