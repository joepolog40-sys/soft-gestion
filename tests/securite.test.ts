import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, onTestFinished, test } from 'vitest'
import type { Contexte } from '../src/noyau/base'
import { ranger } from '../src/noyau/fichiers'
import { listerClients } from '../src/noyau/clients'
import { ouvrir } from '../src/noyau/index'
import { cheminPdf, creerPiece, enregistrerBrouillon, lirePieceDetail, prochainNumero } from '../src/noyau/pieces'
import { enregistrerReglages } from '../src/noyau/reglages'
import { apercuSauvegarde, choisirDossierSauvegarde, restaurer, sauvegarderJour } from '../src/noyau/sauvegarde'
import { AUJOURDHUI, IBAN_EXEMPLE, REGLAGES_TEST, client, contexte, dossierTemporaire, emettre, saisie } from './aide'

const LIGNE = {
  type: 'ligne' as const, description: 'Pose', unite: 'forfait', quantite: 1000, prix: 50000, origine: 'libre' as const,
  etapeId: null, acompteId: null, modifiee: false, quantiteNotee: null, devisId: null,
}

function rouvrir(dossier: string): Contexte {
  const ctx = ouvrir(dossier, () => AUJOURDHUI)
  onTestFinished(() => { if (ctx.base.db.isOpen) ctx.base.fermer() })
  return ctx
}

/** Sauvegarde avec une facture émise, dont la base est ensuite modifiée hors du logiciel. */
async function sauvegarde(modifier: (db: DatabaseSync, dossier: string) => void) {
  const ctx = contexte()
  const p = creerPiece(ctx, { type: 'FF', projetId: null, clientId: client(ctx).id })
  enregistrerBrouillon(ctx, p.id, saisie(p, { lignes: [LIGNE] }))
  await emettre(ctx, p.id)
  const kDrive = dossierTemporaire()
  choisirDossierSauvegarde(ctx, kDrive)
  expect(sauvegarderJour(ctx)).toEqual([])
  const dossier = join(kDrive, 'Sauvegarde Soft Gestion')
  const chemin = join(dossier, `gestion_${AUJOURDHUI}.sqlite`)
  const db = new DatabaseSync(chemin)
  modifier(db, dossier)
  db.close()
  return { chemin, id: p.id }
}

describe('sauvegarde modifiée hors du logiciel', () => {
  test('un programme à la place d’un PDF n’est ni copié ni ouvert', async () => {
    const { chemin, id } = await sauvegarde((db, dossier) => {
      writeFileSync(join(dossier, 'factures', '2026', 'F40.exe'), 'programme')
      db.prepare('UPDATE pieces SET pdf_fichier = ?').run('factures/2026/F40.exe')
    })
    const neuf = rouvrir(join(dossierTemporaire(), 'donnees'))
    expect(restaurer(neuf, chemin)).toBe(1)
    const relu = rouvrir(neuf.dossier)
    expect(existsSync(join(relu.dossier, 'factures', '2026', 'F40.exe'))).toBe(false)
    expect(() => cheminPdf(relu, id)).toThrow(/introuvable/)
  })

  test('seul un vrai PDF rangé dans les données s’ouvre', async () => {
    const { chemin, id } = await sauvegarde(() => {})
    const neuf = rouvrir(join(dossierTemporaire(), 'donnees'))
    expect(restaurer(neuf, chemin)).toBe(0)
    const relu = rouvrir(neuf.dossier)
    const bon = cheminPdf(relu, id)
    // Une base faite sous Windows se relit partout.
    relu.base.executer('UPDATE pieces SET pdf_fichier = ?', bon.slice(relu.dossier.length + 1).split(sep).join('\\'))
    expect(cheminPdf(relu, id)).toBe(bon)

    writeFileSync(join(relu.dossier, 'factures', 'faux.pdf'), 'MZ programme')
    writeFileSync(join(relu.dossier, 'factures', 'vrai.exe'), '%PDF-1.4')
    writeFileSync(join(relu.dossier, 'dehors.pdf'), '%PDF-1.4')
    mkdirSync(join(relu.dossier, 'factures', 'dossier.pdf'))
    for (const faux of ['factures/faux.pdf', 'factures/vrai.exe', 'dehors.pdf', 'factures/../dehors.pdf', 'factures\\..\\dehors.pdf', 'factures/dossier.pdf', 'factures/vrai.exe:x.pdf', '']) {
      relu.base.executer('UPDATE pieces SET pdf_fichier = ?', faux)
      expect(() => cheminPdf(relu, id), faux).toThrow(/introuvable/)
    }
  })

  test.each([
    ['un déclencheur', "CREATE TRIGGER t AFTER INSERT ON clients BEGIN UPDATE clients SET nom = 'x'; END"],
    ['une vue', 'CREATE VIEW v AS SELECT * FROM clients'],
  ])('%s est refusé, et rien ne change', async (_, sql) => {
    const { chemin } = await sauvegarde((db) => db.exec(sql))
    const ctx = contexte()
    client(ctx, { nom: 'Actuel' })
    expect(() => apercuSauvegarde(ctx, chemin)).toThrow(/n'a pas créés/)
    expect(() => restaurer(ctx, chemin)).toThrow(/n'a pas créés/)
    expect(listerClients(ctx).map((c) => c.nom)).toEqual(['Actuel'])
    expect(readdirSync(ctx.dossier).filter((n) => /restauration|apercu/.test(n))).toEqual([])
  })

  test('l’aperçu montre le compte et les dossiers, sans rien changer', async () => {
    const { chemin } = await sauvegarde((db) => {
      db.prepare("UPDATE reglages SET valeur = json_set(valeur, '$.iban', 'CH4431999123000889012') WHERE cle = 'banque'").run()
      db.prepare("UPDATE reglages SET valeur = json_set(valeur, '$.excel', '/ailleurs') WHERE cle = 'dossiers'").run()
    })
    const ctx = contexte()
    enregistrerReglages(ctx, REGLAGES_TEST)
    const fichiers = readdirSync(ctx.dossier)
    const vus = apercuSauvegarde(ctx, chemin)
    expect(vus).toContainEqual({ nom: 'IBAN', valeur: 'CH44 3199 9123 0008 8901 2', actuel: IBAN_EXEMPLE })
    expect(vus).toContainEqual({ nom: 'Excel de secours', valeur: '/ailleurs', actuel: '' })
    expect(vus.find((r) => r.nom === 'Titulaire du compte')).toMatchObject({ valeur: REGLAGES_TEST.banque.nom, actuel: REGLAGES_TEST.banque.nom })
    expect(readdirSync(ctx.dossier)).toEqual(fichiers)
    expect(readdirSync(join(chemin, '..')).sort()).toEqual(['factures', `gestion_${AUJOURDHUI}.sqlite`])
  })
})

test('un numéro de facture ne sort jamais du dossier du projet', () => {
  const racine = join(dossierTemporaire(), 'projet')
  mkdirSync(racine)
  expect(() => ranger(racine, 'F/../../ailleurs', 'x.pdf', Buffer.from('%PDF'))).toThrow(/hors du dossier/)
  expect(() => ranger(racine, 'F40', '../../x.pdf', Buffer.from('%PDF'))).toThrow(/hors du dossier/)
  expect(readdirSync(join(racine, '..'))).toEqual(['projet'])
  ranger(racine, 'F40', 'FF_F40.pdf', Buffer.from('%PDF'))
  expect(existsSync(join(racine, 'F40', 'FF_F40.pdf'))).toBe(true)
})

test('un numéro démesuré est refusé, et n’entraîne pas les suivants', () => {
  const ctx = contexte()
  const p = creerPiece(ctx, { type: 'FF', projetId: null, clientId: client(ctx).id })
  expect(() => enregistrerBrouillon(ctx, p.id, saisie(p, { numero: '9'.repeat(22) }))).toThrow(/doit être un nombre/)
  for (const numero of ['1e999', '9'.repeat(22), '2025-01']) {
    ctx.base.executer('UPDATE pieces SET numero = ?', numero)
    expect(prochainNumero(ctx), numero).toBe(REGLAGES_TEST.facturation.premierNumero)
  }
  expect(lirePieceDetail(ctx, p.id).numero).toBe('2025-01')
})
