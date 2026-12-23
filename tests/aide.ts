import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'
import type { BrouillonSaisi, ClientSaisi, HeureSaisie, PieceDetail, ProjetSaisi, Reglages } from '../src/commun/types'
import type { Contexte } from '../src/noyau/base'
import { enregistrerClient } from '../src/noyau/clients'
import { ouvrir } from '../src/noyau/index'
import { enregistrerHeure } from '../src/noyau/heures'
import { emettrePiece } from '../src/noyau/pieces'
import { enregistrerProjet } from '../src/noyau/projets'
import { enregistrerReglages, REGLAGES_DEPART } from '../src/noyau/reglages'

// Données inventées. L'IBAN est l'exemple public de la norme, il n'appartient à personne.
export const IBAN_EXEMPLE = 'CH93 0076 2011 6238 5295 7'

export const REGLAGES_TEST: Reglages = {
  ...REGLAGES_DEPART,
  entreprise: { nom: 'Alex Exemple', rue: 'Rue du Rabot', numeroRue: '7', npa: '1000', localite: 'Lausanne', pays: 'CH', telephone: '021 000 00 00', email: 'alex@exemple.ch', ide: '' },
  banque: { nom: 'Alex Exemple et Sam Modèle', rue: 'Rue du Rabot', numeroRue: '7', npa: '1000', localite: 'Lausanne', pays: 'CH', iban: IBAN_EXEMPLE },
  facturation: { ...REGLAGES_DEPART.facturation, premierNumero: 40, tarifHoraire: 10000, tarifDeplacement: 4000 },
}

export const AUJOURDHUI = '2026-12-23'

export function dossierTemporaire(): string {
  const dossier = mkdtempSync(join(tmpdir(), 'gestion-'))
  onTestFinished(() => rmSync(dossier, { recursive: true, force: true }))
  return dossier
}

export function contexte(): Contexte {
  const ctx = ouvrir(join(dossierTemporaire(), 'donnees'), () => AUJOURDHUI)
  // Une restauration ferme la base elle-même.
  onTestFinished(() => { if (ctx.base.db.isOpen) ctx.base.fermer() })
  enregistrerReglages(ctx, REGLAGES_TEST)
  return ctx
}

export function client(ctx: Contexte, plus: Partial<ClientSaisi> = {}) {
  return enregistrerClient(ctx, {
    nom: 'Menuiserie Inventée SA', code: 'INV', rue: 'Chemin des Copeaux', numeroRue: '12b', npa: '1700', localite: 'Fribourg', pays: 'CH',
    email: '', telephone: '', notes: '', delaiJours: null, archive: false, ...plus,
  })
}

export function projet(ctx: Contexte, clientId: number, plus: Partial<ProjetSaisi> = {}) {
  return enregistrerProjet(ctx, {
    clientId, numero: '12345', clientFinal: 'Famille Dupont-Test', lieu: 'Bulle', objet: 'Cuisine', reference: 'INV - A - 12345 - AC',
    type: 'technique', mode: 'heures', tarifHoraire: 10000, tarifDeplacement: 4000, montantPrevu: null, dossier: '', notes: '', archive: false,
    etapes: REGLAGES_DEPART.etapes.map((nom) => ({ nom })), ...plus,
  })
}

export function heure(ctx: Contexte, plus: Partial<HeureSaisie>) {
  return enregistrerHeure(ctx, {
    date: '2026-11-02', projetId: null, etapeId: null, description: 'Travail', plages: '', heuresC: 0, heuresNc: 0, trajet: '', deplacement: 0, ...plus,
  })
}

export async function emettre(ctx: Contexte, id: number): Promise<PieceDetail> {
  return (await emettrePiece(ctx, id)).piece
}

export const saisie = (p: PieceDetail, plus: Partial<BrouillonSaisi> = {}): BrouillonSaisi => ({ ...p, ...plus })

// Les PDF se lisent avec poppler, présent sous Linux. Git pour Windows a un autre « pdftotext », qui rend un texte différent.
export const POPPLER = spawnSync('pdftoppm', ['-v']).error === undefined
if (!POPPLER && process.env.CI && process.platform === 'linux') throw new Error('poppler-utils manque : les PDF ne seraient pas vérifiés')

/** Texte de chaque page. */
export function texte(pdf: Uint8Array): string[] {
  const f = join(dossierTemporaire(), 'x.pdf')
  writeFileSync(f, pdf)
  return execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }).split('\f').slice(0, -1)
}
