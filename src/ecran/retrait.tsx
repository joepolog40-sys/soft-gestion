import { useEffect, useState } from 'react'
import type { Retrait as Prevu, SorteRetrait } from '../commun/types'
import { ecriture, lecture, messageErreur } from './api'
import { Bouton, Confirmer, Modale } from './composants'
import { useNavigation } from './navigation'

/** Dit ce que le retour en brouillon ou la suppression change, ou pourquoi ce n'est pas possible, puis le fait. */
export function Retrait({ objet, id, nom, sorte, onFermer }: { objet: 'piece' | 'devis'; id: number; nom: string; sorte: SorteRetrait; onFermer: () => void }) {
  const nav = useNavigation()
  // Lu une seule fois : une fois le retrait fait, la question ne change plus sous les yeux.
  const [r, setR] = useState<Prevu | null>(null)
  useEffect(() => {
    void (objet === 'piece' ? lecture.retrait(id, sorte) : lecture.retraitDevis(id, sorte))
      .catch((e: unknown) => ({ empeche: messageErreur(e), consequences: [], attention: [] })).then(setR)
  }, [objet, id, sorte])
  if (!r) return null
  const suppression = sorte === 'suppression'
  if (r.empeche) return <Impossible titre={`Pas possible pour l'instant : ${nom}`} raison={r.empeche} onFermer={onFermer} />
  const faire = async () => {
    const fait = suppression ? `${nom} : supprimé.` : `${nom} est de nouveau en brouillon.`
    const avertissements = suppression
      ? await (objet === 'piece' ? ecriture.supprimerEmise(id) : ecriture.supprimerDevisEmis(id))
      : (await (objet === 'piece' ? ecriture.remettreEnBrouillon(id) : ecriture.remettreDevisEnBrouillon(id))).avertissements
    onFermer()
    const annoncer = suppression ? nav.quitterSupprime : nav.annoncer
    annoncer([fait, ...avertissements].join(' '), avertissements.length > 0)
  }
  return (
    <Confirmer titre={suppression ? `Supprimer ${nom} ?` : `Remettre ${nom} en brouillon ?`} bouton={suppression ? 'Supprimer' : 'Remettre en brouillon'} danger={suppression} onNon={onFermer} onOui={faire}
      texte={<><ul className="points">{r.consequences.map((m) => <li key={m}>{m}</li>)}</ul>
        {r.attention.length > 0 && <ul className="points attention">{r.attention.map((m) => <li key={m}>{m}</li>)}</ul>}</>} />
  )
}

export function Impossible({ titre, raison, onFermer }: { titre: string; raison: string; onFermer: () => void }) {
  return <Modale titre={titre} onFermer={onFermer} actions={<Bouton principal onClick={onFermer}>Fermer</Bouton>}><p>{raison}</p></Modale>
}

/** « 2 projets et 1 facture », ou vide s'il n'y a rien. */
export function enumerer(quantites: [nombre: number, un: string, plusieurs: string][]): string {
  const morceaux = quantites.filter(([n]) => n > 0).map(([n, un, plusieurs]) => `${n} ${n > 1 ? plusieurs : un}`)
  return morceaux.length > 1 ? `${morceaux.slice(0, -1).join(', ')} et ${morceaux.at(-1)}` : (morceaux[0] ?? '')
}
