import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { formaterMontant, type ModeArrondi } from '../commun/argent'
import type { TypeRabais } from '../commun/types'
import { messageErreur } from './api'
import { ChampMontant, Texte } from './composants'
import { useNavigation } from './navigation'

// Ce que partagent les écrans de facture et de devis.

/** Aperçu du PDF. `version` change quand il faut le redessiner. */
export function Apercu({ titre, lire, version }: { titre: string; lire: () => Promise<Uint8Array>; version: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const action = useRef(lire)
  action.current = lire
  useEffect(() => {
    let actif = true
    let creee: string | null = null
    action.current().then((octets) => {
      if (!actif) return
      creee = URL.createObjectURL(new Blob([octets as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }))
      setUrl(creee)
      setErreur(null)
    }, (e: unknown) => actif && setErreur(messageErreur(e)))
    return () => { actif = false; if (creee) { const u = creee; setTimeout(() => URL.revokeObjectURL(u), 2000) } }
  }, [version])
  if (erreur) return <p className="vide">{erreur}</p>
  return <div className="apercu">{url && <iframe title={titre} src={`${url}#toolbar=0&navpanes=0&view=FitH`} />}</div>
}

export function Partage({ gauche, droite }: { gauche: ReactNode; droite: ReactNode }) {
  return <div className="partage"><div className="editeur">{gauche}</div>{droite}</div>
}

/** Enregistrement automatique : une demi-seconde après la dernière frappe, et toujours avant de quitter. */
export function useBrouillon<T>(ecrire: (saisi: T) => Promise<unknown>) {
  const nav = useNavigation()
  const [invalides, setInvalides] = useState<Record<string, boolean>>({})
  const [probleme, setProbleme] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const illisible = Object.values(invalides).some(Boolean)
  const action = useRef(ecrire)
  action.current = ecrire
  const attente = useRef<T | null>(null)
  const minuterie = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const file = useRef<Promise<void>>(Promise.resolve())
  const bloque = useRef(false)
  bloque.current = illisible

  const enregistrer = useCallback((): Promise<void> => {
    clearTimeout(minuterie.current)
    const suite = file.current.then(async () => {
      if (bloque.current) throw new Error('Un nombre est illisible. Corrigez-le ou effacez-le.')
      const aEcrire = attente.current
      if (aEcrire === null) return
      attente.current = null
      try {
        await action.current(aEcrire)
        setProbleme(null)
        setVersion((v) => v + 1)
      } catch (e) {
        attente.current ??= aEcrire
        setProbleme(messageErreur(e))
        throw e
      }
    })
    file.current = suite.catch(() => undefined)
    return suite
  }, [])
  useEffect(() => {
    nav.avantDePartir(enregistrer)
    return () => { nav.avantDePartir(null); clearTimeout(minuterie.current) }
  }, [nav, enregistrer])

  return {
    illisible, probleme, version, enregistrer,
    programmer: (saisi: T) => {
      attente.current = saisi
      clearTimeout(minuterie.current)
      minuterie.current = setTimeout(() => { if (!bloque.current) enregistrer().catch(() => undefined) }, 500)
    },
    invalide: (cle: string) => (v: boolean) => {
      // Lu tout de suite par l'enregistrement, avant même le prochain affichage.
      if (v) bloque.current = true
      setInvalides((x) => ({ ...x, [cle]: v }))
    },
    /** Ces champs n'existent plus : leur erreur éventuelle non plus. Sans clé, tous les champs. */
    oublier: (...cles: string[]) => setInvalides((x) => (cles.length ? { ...x, ...Object.fromEntries(cles.map((c) => [c, false])) } : {})),
    /** Le contenu a changé ailleurs que dans la saisie. */
    redessiner: () => setVersion((v) => v + 1),
    /** Avant une suppression : plus rien à enregistrer. */
    abandonner: () => { attente.current = null; clearTimeout(minuterie.current); nav.avantDePartir(null) },
  }
}

interface Rabais { rabaisType: TypeRabais; rabaisValeur: number; rabaisLibelle: string }

export function LigneRabais({ r, montant, mettre, brouillon }: {
  r: Rabais; montant: number; mettre: (plus: Partial<Rabais>) => void; brouillon: { invalide: (cle: string) => (v: boolean) => void; oublier: (...cles: string[]) => void }
}) {
  return (
    <>
      <dt className="reglage">
        <select aria-label="Rabais" value={r.rabaisType} onChange={(e) => { brouillon.oublier('rabais'); mettre({ rabaisType: e.target.value as TypeRabais, rabaisValeur: 0 }) }}>
          <option value="aucun">Sans rabais</option><option value="pourcent">Rabais en %</option><option value="montant">Rabais en CHF</option>
        </select>
        {r.rabaisType === 'pourcent' && <ChampMontant key="p" aria-label="Pourcentage de rabais" valeur={r.rabaisValeur} vide={0} onChange={(rabaisValeur) => mettre({ rabaisValeur })} onInvalide={brouillon.invalide('rabais')} />}
        {r.rabaisType === 'montant' && <ChampMontant key="m" aria-label="Montant du rabais" valeur={r.rabaisValeur} vide={0} onChange={(rabaisValeur) => mettre({ rabaisValeur })} onInvalide={brouillon.invalide('rabais')} />}
        {r.rabaisType !== 'aucun' && <Texte aria-label="Libellé du rabais" valeur={r.rabaisLibelle} onChange={(rabaisLibelle) => mettre({ rabaisLibelle })} />}
      </dt><dd>{montant ? formaterMontant(montant) : ''}</dd>
    </>
  )
}

export function LigneArrondi({ arrondi, montant, mettre }: { arrondi: ModeArrondi; montant: number; mettre: (plus: { arrondi: ModeArrondi }) => void }) {
  return (
    <>
      <dt className="reglage"><select aria-label="Arrondi" value={arrondi} onChange={(e) => mettre({ arrondi: e.target.value as ModeArrondi })}>
        <option value="aucun">Sans arrondi</option><option value="5ct">Arrondi à 5 centimes</option><option value="1fr">Arrondi au franc</option></select></dt>
      <dd>{montant ? formaterMontant(montant) : ''}</dd>
    </>
  )
}
