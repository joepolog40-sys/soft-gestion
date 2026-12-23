import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api, Pont } from '../bureau/pont'

declare global {
  interface Window { pont: Pont }
}

type Distante<F> = F extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never
type Groupe<G> = { [K in keyof G]: Distante<G[K]> }

const auditeurs = new Set<() => void>()

function groupe<K extends keyof Api>(nom: K): Groupe<Api[K]> {
  return new Proxy({} as Groupe<Api[K]>, {
    get: (_, fonction: string) => async (...args: unknown[]) => {
      const r = await window.pont.appeler(nom, fonction, args)
      if (!r.ok) throw new Error(r.message)
      if (nom === 'ecriture') for (const a of auditeurs) a()
      return r.valeur
    },
  })
}

export const lecture = groupe('lecture')
export const ecriture = groupe('ecriture')
export const bureau = groupe('bureau')

export const messageErreur = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Lit des données et les relit après chaque changement, d'où qu'il vienne. */
export function useDonnees<T>(lire: () => Promise<T>, cles: unknown[]): { donnees: T | undefined; erreur: string | null } {
  const [etat, setEtat] = useState<{ donnees: T | undefined; erreur: string | null; cle: string }>({ donnees: undefined, erreur: null, cle: '' })
  const cle = JSON.stringify(cles)
  const action = useRef(lire)
  action.current = lire
  const charger = useCallback(() => {
    let actif = true
    action.current().then(
      (donnees) => actif && setEtat({ donnees, erreur: null, cle }),
      (e: unknown) => actif && setEtat({ donnees: undefined, erreur: messageErreur(e), cle }),
    )
    return () => { actif = false }
  }, [cle])
  useEffect(() => {
    let annuler = charger()
    const relire = () => { annuler(); annuler = charger() }
    auditeurs.add(relire)
    return () => { auditeurs.delete(relire); annuler() }
  }, [charger])
  // Pendant un changement de fiche, l'ancienne ne reste pas affichée sous le nouveau titre.
  return etat.cle === cle ? etat : { donnees: undefined, erreur: null }
}
