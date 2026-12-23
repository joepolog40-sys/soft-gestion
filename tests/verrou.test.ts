import { spawn } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { refaireCopies } from '../src/noyau/copies'
import { ecrireExcelSecours } from '../src/noyau/excel'
import { noterAttente } from '../src/noyau/fichiers'
import { creerPiece } from '../src/noyau/pieces'
import { enregistrerReglages } from '../src/noyau/reglages'
import { supprimerEmise } from '../src/noyau/retrait'
import { sauvegarderJour } from '../src/noyau/sauvegarde'
import { REGLAGES_TEST, client, contexte, dossierTemporaire, emettre, projet } from './aide'

// Un fichier ouvert dans Excel ou en cours d'envoi par kDrive. Seul Windows refuse alors d'y toucher.
const surWindows = test.skipIf(process.platform !== 'win32')

/** Ouvre le fichier sans le partager, comme Excel. Rend de quoi le refermer. */
async function verrouiller(chemin: string): Promise<() => Promise<void>> {
  const p = spawn('powershell.exe', ['-NoProfile', '-Command',
    '$f = [IO.File]::Open($env:FICHIER, "Open", "Read", "None"); [Console]::Out.WriteLine("ouvert"); [void][Console]::In.ReadLine(); $f.Close()'],
  { env: { ...process.env, FICHIER: chemin }, stdio: ['pipe', 'pipe', 'inherit'] })
  const fini = new Promise<void>((fin) => p.once('exit', () => fin()))
  onTestFinished(() => { p.kill() })
  await new Promise<void>((pret, echec) => {
    p.stdout.once('data', () => pret())
    p.once('exit', () => echec(new Error("le fichier n'a pas pu être verrouillé")))
  })
  return () => { p.stdin.end('\n'); return fini }
}

surWindows('Excel de secours ouvert : rien n’est abîmé, et il se met à jour à la fermeture', async () => {
  const ctx = contexte()
  const dossier = dossierTemporaire()
  const chemin = await ecrireExcelSecours(ctx, dossier)
  const avant = readFileSync(chemin)
  client(ctx)
  const liberer = await verrouiller(chemin)
  await expect(ecrireExcelSecours(ctx, dossier)).rejects.toMatchObject({ code: expect.stringMatching(/EBUSY|EPERM|EACCES/) })
  await liberer()
  expect(readFileSync(chemin).equals(avant)).toBe(true)
  await ecrireExcelSecours(ctx, dossier)
  expect(readFileSync(chemin).equals(avant)).toBe(false)
  expect(readdirSync(dossier)).toHaveLength(1)
}, 30_000)

surWindows('sauvegarde du jour en cours d’envoi : l’échec est dit, l’ancienne reste, la suivante réussit', async () => {
  const ctx = contexte()
  const dossier = dossierTemporaire()
  enregistrerReglages(ctx, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, sauvegarde: dossier } })
  expect(sauvegarderJour(ctx)).toEqual([])
  const sien = join(dossier, 'Sauvegarde Soft Gestion')
  const [nom] = readdirSync(sien).filter((n) => n.endsWith('.sqlite'))
  const avant = readFileSync(join(sien, nom!))
  client(ctx)
  const liberer = await verrouiller(join(sien, nom!))
  expect(sauvegarderJour(ctx)).toHaveLength(1)
  await liberer()
  expect(readFileSync(join(sien, nom!)).equals(avant)).toBe(true)
  expect(sauvegarderJour(ctx)).toEqual([])
  expect(readdirSync(sien).filter((n) => n.includes('.sqlite'))).toEqual([nom])
}, 30_000)

surWindows('PDF ouvert dans un autre programme : la copie attend, sans doublon ensuite', async () => {
  const ctx = contexte()
  const dossier = dossierTemporaire()
  const p = projet(ctx, client(ctx).id, { dossier })
  const f = await emettre(ctx, creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'montant', montant: 10000, description: 'Acompte' } }).id)
  const liberer = await verrouiller(join(dossier, 'F40', 'DA1_F40.pdf'))
  noterAttente(ctx, 'piece', f.id, ['projet'])
  expect(refaireCopies(ctx)).toHaveLength(1)
  await liberer()
  expect(refaireCopies(ctx)).toEqual([])
  expect(readdirSync(join(dossier, 'F40'))).toEqual(['DA1_F40.pdf'])
}, 30_000)

surWindows('facture supprimée pendant que son PDF est ouvert : c’est dit, et la copie est retirée ensuite', async () => {
  const ctx = contexte()
  const comptabilite = dossierTemporaire()
  enregistrerReglages(ctx, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, comptabilite } })
  const p = projet(ctx, client(ctx).id)
  const f = await emettre(ctx, creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'montant', montant: 10000, description: 'Acompte' } }).id)
  const [nom] = readdirSync(join(comptabilite, '2026'))
  const liberer = await verrouiller(join(comptabilite, '2026', nom!))
  expect(supprimerEmise(ctx, f.id).join()).toMatch(/F40 DA1 n'a pas pu être retiré.*S'il est ouvert, fermez-le/)
  await liberer()
  expect(refaireCopies(ctx)).toEqual([])
  expect(readdirSync(join(comptabilite, '2026'))).toEqual([])
}, 30_000)
