import { ChartColumn, ClipboardList, Clock, Download, FileText, FolderOpen, House, Receipt, Settings, TriangleAlert, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { EtatMiseAJour } from '../bureau/pont'
import { bureau, messageErreur } from './api'
import { ContexteNavigation, type Navigation, type Page } from './navigation'
import { Accueil } from './ecrans/Accueil'
import { Clients, FicheClient } from './ecrans/Clients'
import { Bilan } from './ecrans/Bilan'
import { Depenses } from './ecrans/Depenses'
import { Devis, ListeDevis } from './ecrans/Devis'
import { Factures } from './ecrans/Factures'
import { Heures } from './ecrans/Heures'
import { Piece } from './ecrans/Piece'
import { FicheProjet, Projets } from './ecrans/Projets'
import { Reglages } from './ecrans/Reglages'

const MENU: { page: Page; nom: string; icone: ReactNode; aussi?: Page['ecran'] }[] = [
  { page: { ecran: 'accueil' }, nom: 'Accueil', icone: <House /> },
  { page: { ecran: 'heures' }, nom: 'Heures', icone: <Clock /> },
  { page: { ecran: 'projets' }, nom: 'Projets', icone: <FolderOpen />, aussi: 'projet' },
  { page: { ecran: 'listeDevis' }, nom: 'Devis', icone: <ClipboardList />, aussi: 'devis' },
  { page: { ecran: 'factures' }, nom: 'Factures', icone: <FileText />, aussi: 'piece' },
  { page: { ecran: 'clients' }, nom: 'Clients', icone: <Users />, aussi: 'client' },
  { page: { ecran: 'depenses' }, nom: 'Dépenses', icone: <Receipt /> },
  { page: { ecran: 'bilan' }, nom: "Fin d'année", icone: <ChartColumn /> },
]

function Ecran({ page }: { page: Page }) {
  switch (page.ecran) {
    case 'accueil': return <Accueil />
    case 'heures': return <Heures />
    case 'projets': return <Projets />
    case 'projet': return <FicheProjet key={page.id} id={page.id} />
    case 'listeDevis': return <ListeDevis />
    case 'devis': return <Devis key={page.id} id={page.id} />
    case 'factures': return <Factures />
    case 'piece': return <Piece key={page.id} id={page.id} />
    case 'clients': return <Clients />
    case 'client': return <FicheClient key={page.id} id={page.id} />
    case 'depenses': return <Depenses />
    case 'bilan': return <Bilan />
    case 'reglages': return <Reglages />
  }
}

export function App() {
  const [pile, setPile] = useState<Page[]>([{ ecran: 'accueil' }])
  const [annonce, setAnnonce] = useState<{ texte: string; erreur: boolean; n: number } | null>(null)
  const [secours, setSecours] = useState<string | null>(null)
  const [essai, setEssai] = useState<string | null>(null)
  const [maj, setMaj] = useState<EtatMiseAJour | null>(null)
  const garde = useRef<(() => Promise<void>) | null>(null)
  const page = pile[pile.length - 1]!

  const annoncer = useCallback((texte: string, erreur = false) => setAnnonce((a) => ({ texte, erreur, n: (a?.n ?? 0) + 1 })), [])
  useEffect(() => {
    if (!annonce) return
    const t = setTimeout(() => setAnnonce(null), annonce.erreur ? 9000 : 4000)
    return () => clearTimeout(t)
  }, [annonce])
  useEffect(() => {
    void bureau.etatSecours().then((e) => setSecours(e.message))
    void bureau.essai().then(setEssai)
    return window.pont.surEtatSecours((e) => setSecours(e.message))
  }, [])
  useEffect(() => {
    void bureau.etatMiseAJour().then(setMaj)
    return window.pont.surEtatMiseAJour(setMaj)
  }, [])
  useEffect(() => window.pont.surFermeture(async () => { await garde.current?.() }), [])

  const navigation = useMemo<Navigation>(() => {
    const partir = async (action: () => void) => {
      try { await garde.current?.() } catch (e) { annoncer(messageErreur(e), true); return }
      setAnnonce(null)
      action()
    }
    return {
      aller: (p, suite) => void partir(() => { setPile((x) => [...x.slice(-20), p]); if (suite) annoncer(suite.texte, suite.erreur) }),
      retour: () => void partir(() => setPile((x) => (x.length > 1 ? x.slice(0, -1) : [{ ecran: 'accueil' }]))),
      quitterSupprime: (texte, erreur) => void partir(() => {
        setPile((x) => {
          const fin = x.findLastIndex((p) => p.ecran !== x.at(-1)!.ecran)
          return fin >= 0 ? x.slice(0, fin + 1) : [{ ecran: 'accueil' }]
        })
        annoncer(texte, erreur)
      }),
      annoncer,
      avantDePartir: (action) => { garde.current = action },
    }
  }, [annoncer])

  const installer = async () => {
    try {
      // Ce qui est en cours de frappe est enregistré avant.
      await garde.current?.()
      if (!(await bureau.installerMiseAJour())) annoncer('Mise à jour remise à plus tard. Le bouton reste là.')
    } catch (e) {
      annoncer(messageErreur(e), true)
    }
  }

  const bouton = (m: (typeof MENU)[number]) => (
    <button key={m.nom} type="button" aria-current={page.ecran === m.page.ecran || page.ecran === m.aussi ? 'page' : undefined} onClick={() => navigation.aller(m.page)}>
      {m.icone}<span>{m.nom}</span>
    </button>
  )
  return (
    <ContexteNavigation.Provider value={navigation}>
      <nav className="menu" aria-label="Menu principal">
        <div className="marque">Soft Gestion</div>
        {essai && <p className="essai"><b>Mode essai</b>Tout ce que vous créez va dans le dossier « test » du Bureau. Pour le vrai travail : Réglages, « Terminer l'essai ».</p>}
        {MENU.map(bouton)}
        <div className="espace" />
        {(maj?.phase === 'prete' || maj?.phase === 'installation') && (
          <div className="mise-a-jour" role="status">
            <p>La version {maj.version} est prête.</p>
            <button type="button" disabled={maj.phase === 'installation'} onClick={() => void installer()}>
              <Download size={15} /><span>{maj.phase === 'installation' ? 'Installation…' : 'Installer et redémarrer'}</span>
            </button>
          </div>
        )}
        {secours && <p className="secours"><TriangleAlert size={15} />{secours}</p>}
        {bouton({ page: { ecran: 'reglages' }, nom: 'Réglages', icone: <Settings /> })}
      </nav>
      <main className={page.ecran === 'piece' || page.ecran === 'devis' ? 'plein' : ''}><Ecran page={page} /></main>
      {annonce && <div key={annonce.n} popover="manual" ref={(e) => { if (e?.isConnected && !e.matches(':popover-open')) e.showPopover() }}
        className={`annonce ${annonce.erreur ? 'erreur' : ''}`} role={annonce.erreur ? 'alert' : 'status'} onClick={() => setAnnonce(null)}>{annonce.texte}</div>}
    </ContexteNavigation.Provider>
  )
}
