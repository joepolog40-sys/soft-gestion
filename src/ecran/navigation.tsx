import { createContext, useContext } from 'react'

export type Page =
  | { ecran: 'accueil' }
  | { ecran: 'heures' }
  | { ecran: 'projets' }
  | { ecran: 'projet'; id: number }
  | { ecran: 'listeDevis' }
  | { ecran: 'devis'; id: number }
  | { ecran: 'factures' }
  | { ecran: 'piece'; id: number }
  | { ecran: 'clients' }
  | { ecran: 'client'; id: number }
  | { ecran: 'depenses' }
  | { ecran: 'bilan' }
  | { ecran: 'reglages' }

export interface Navigation {
  /** `annonce` : message à montrer sur le nouvel écran, les précédents étant effacés. */
  aller: (page: Page, annonce?: { texte: string; erreur?: boolean } | undefined) => void
  retour: () => void
  /** Après une suppression : revient au dernier écran d'une autre sorte, car les fiches voisines ont pu disparaître aussi. */
  quitterSupprime: (texte: string, erreur?: boolean) => void
  /** Message bref en bas de l'écran. */
  annoncer: (texte: string, erreur?: boolean) => void
  /** Attendre qu'un brouillon soit enregistré avant de quitter l'écran. */
  avantDePartir: (action: (() => Promise<void>) | null) => void
}

export const ContexteNavigation = createContext<Navigation | null>(null)

export function useNavigation(): Navigation {
  const n = useContext(ContexteNavigation)
  if (!n) throw new Error('Navigation absente')
  return n
}
