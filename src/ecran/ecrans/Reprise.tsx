import { bureau, ecriture } from '../api'
import { Bouton, useAction } from '../composants'
import { useNavigation } from '../navigation'

const pluriel = (n: number, un: string, plusieurs: string) => (n ? [`${n} ${n > 1 ? plusieurs : un}`] : [])

/** Charge un fichier préparé avec les clients, projets, heures, devis, factures et paiements d'avant le logiciel. */
export function Reprise() {
  const nav = useNavigation()
  const { enCours, lancer } = useAction()
  const charger = () => lancer(async () => {
    const contenu = await bureau.choisirReprise()
    if (contenu === null) return
    const { ajoutes: a, presents } = await ecriture.reprendre(contenu)
    const ajouts = [
      ...pluriel(a.clients, 'client', 'clients'), ...pluriel(a.projets, 'projet', 'projets'), ...pluriel(a.heures, "ligne d'heures", "lignes d'heures"),
      ...pluriel(a.devis, 'devis', 'devis'), ...pluriel(a.pieces, 'facture', 'factures'), ...pluriel(a.paiements, 'paiement', 'paiements'),
    ]
    const texte = ajouts.length ? `Données chargées : ${ajouts.join(', ')}.` : `Rien de nouveau : les ${presents} éléments sont déjà là.`
    nav.aller({ ecran: 'accueil' }, { texte })
  })
  return (
    <section className="carte"><h2>Données existantes</h2>
      <p>Charge un fichier préparé avec les clients, projets, heures, devis et factures d'avant le logiciel. Le charger deux fois ne crée pas de doublon.</p>
      <div className="boutons gauche"><Bouton disabled={enCours} onClick={() => void charger()}>Charger des données existantes…</Bouton></div>
    </section>
  )
}
