import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { suivreMisesAJour } from '../src/bureau/misesAJour'

function monter(plus: { lancer?: () => Promise<boolean>; preparer?: () => Promise<void> } = {}) {
  const chercheur = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(async () => {}),
    quitAndInstall: vi.fn(),
  })
  const ordre: string[] = []
  const suivi = suivreMisesAJour({
    chercheur,
    preparer: async () => { ordre.push('preparer'); await plus.preparer?.() },
    lancer: async (fichier) => { ordre.push(`lancer ${fichier}`); return plus.lancer ? plus.lancer() : true },
    quitter: () => { ordre.push('quitter') },
    signaler: () => {},
  })
  const prete = () => chercheur.emit('update-downloaded', { version: '1.1.0', downloadedFile: 'installateur.exe' })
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
    expect(ordre).toEqual(['preparer', 'lancer installateur.exe', 'quitter'])
  })

  it('reste ouvert quand Windows reçoit « Non », et repropose', async () => {
    const { suivi, ordre, prete } = monter({ lancer: async () => false })
    prete()
    expect(await suivi.installer()).toBe(false)
    expect(ordre).not.toContain('quitter')
    expect(suivi.etat().phase).toBe('prete')
  })

  it('n’installe pas si la sauvegarde échoue', async () => {
    const { suivi, ordre, prete } = monter({ preparer: async () => { throw new Error('disque plein') } })
    prete()
    await expect(suivi.installer()).rejects.toThrow('disque plein')
    expect(ordre).toEqual(['preparer'])
    expect(suivi.etat().phase).toBe('prete')
  })
})
