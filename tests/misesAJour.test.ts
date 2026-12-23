import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { installateurIntact } from '../src/bureau/elevation'
import { suivreMisesAJour } from '../src/bureau/misesAJour'
import { dossierTemporaire } from './aide'

function monter(plus: { lancer?: () => Promise<boolean>; preparer?: () => Promise<void>; intact?: boolean } = {}) {
  const chercheur = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(async () => {}),
    quitAndInstall: vi.fn(),
  })
  const ordre: string[] = []
  const suivi = suivreMisesAJour({
    chercheur,
    preparer: async () => { ordre.push('preparer'); await plus.preparer?.() },
    intact: async (fichier, sha512) => { ordre.push(`contrôler ${fichier} ${sha512}`); return plus.intact ?? true },
    lancer: async (fichier) => { ordre.push(`lancer ${fichier}`); return plus.lancer ? plus.lancer() : true },
    quitter: () => { ordre.push('quitter') },
    signaler: () => {},
  })
  const prete = () => chercheur.emit('update-downloaded', { version: '1.1.0', downloadedFile: 'installateur.exe', files: [{ url: 'installateur.exe', sha512: 'abc' }] })
  return { chercheur, suivi, ordre, prete }
}

describe('mises à jour', () => {
  it('annonce le téléchargement puis la version prête', () => {
    const { chercheur, suivi, prete } = monter()
    chercheur.emit('update-available', { version: '1.1.0' })
    expect(suivi.etat()).toEqual({ phase: 'telechargement', version: '1.1.0' })
    prete()
    expect(suivi.etat()).toEqual({ phase: 'prete', version: '1.1.0' })
  })

  it('garde la version prête quand une recherche échoue ensuite', async () => {
    const { chercheur, suivi, prete } = monter()
    prete()
    chercheur.emit('error', new Error('pas de réseau'))
    await suivi.chercher()
    expect(suivi.etat()).toEqual({ phase: 'prete', version: '1.1.0' })
    expect(chercheur.checkForUpdates).not.toHaveBeenCalled()
  })

  it('signale une recherche sans résultat possible', async () => {
    const { chercheur, suivi } = monter()
    chercheur.checkForUpdates.mockRejectedValueOnce(new Error('404'))
    expect(await suivi.chercher()).toEqual({ phase: 'echec', version: null })
  })

  it('n’installe rien tant que rien n’est prêt', async () => {
    const { suivi, ordre } = monter()
    expect(await suivi.installer()).toBe(false)
    expect(ordre).toEqual([])
  })

  it('sauvegarde, lance l’installateur, puis ferme', async () => {
    const { suivi, ordre, prete } = monter()
    prete()
    expect(await suivi.installer()).toBe(true)
    expect(ordre).toEqual(['preparer', 'contrôler installateur.exe abc', 'lancer installateur.exe', 'quitter'])
  })

  it('reste ouvert quand Windows reçoit « Non », et repropose', async () => {
    const { suivi, ordre, prete } = monter({ lancer: async () => false })
    prete()
    expect(await suivi.installer()).toBe(false)
    expect(ordre).not.toContain('quitter')
    expect(suivi.etat().phase).toBe('prete')
  })

  it('n’installe pas un fichier changé depuis son téléchargement', async () => {
    const { suivi, ordre, prete } = monter({ intact: false })
    prete()
    await expect(suivi.installer()).rejects.toThrow('a changé depuis son téléchargement')
    expect(ordre).toEqual(['preparer', 'contrôler installateur.exe abc'])
    expect(suivi.etat()).toEqual({ phase: 'echec', version: null })
    // Le bon fichier, téléchargé de nouveau, s'installe.
    await suivi.chercher()
    prete()
    expect(suivi.etat().phase).toBe('prete')
  })

  it('reconnaît l’installateur à son empreinte', async () => {
    const fichier = join(dossierTemporaire(), 'installateur.exe')
    writeFileSync(fichier, 'version publiée')
    const sha512 = createHash('sha512').update('version publiée').digest('base64')
    expect(await installateurIntact(fichier, sha512)).toBe(true)
    expect(await installateurIntact(fichier, '')).toBe(false)
    writeFileSync(fichier, 'autre programme')
    expect(await installateurIntact(fichier, sha512)).toBe(false)
    expect(await installateurIntact(`${fichier}.absent`, sha512)).toBe(false)
  })

  it('n’installe pas si la sauvegarde échoue', async () => {
    const { suivi, ordre, prete } = monter({ preparer: async () => { throw new Error('disque plein') } })
    prete()
    await expect(suivi.installer()).rejects.toThrow('disque plein')
    expect(ordre).toEqual(['preparer'])
    expect(suivi.etat().phase).toBe('prete')
  })
})
