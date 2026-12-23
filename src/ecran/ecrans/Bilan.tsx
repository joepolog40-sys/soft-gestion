import { FileDown } from 'lucide-react'
import { useState } from 'react'
import { formaterCHF, formaterMontant } from '../../commun/argent'
import { formaterDate } from '../../commun/dates'
import { NOMS_CATEGORIES } from '../../commun/depenses'
import type { Bilan as Chiffres, BilanSaisi } from '../../commun/types'
import { bureau, ecriture, lecture, useDonnees } from '../api'
import { Bouton, Champ, ChampMontant, Entete, useAction } from '../composants'
import { useNavigation } from '../navigation'

/** Ce qui ne peut pas se calculer : stock, travaux en cours corrigés, part privée, remarques. */
function AMain({ b }: { b: Chiffres }) {
  const nav = useNavigation()
  const [saisi, setSaisi] = useState<BilanSaisi>(b.saisi)
  const [invalides, setInvalides] = useState<Record<string, boolean>>({})
  const { enCours, lancer } = useAction()
  const mettre = (plus: Partial<BilanSaisi>) => setSaisi((s) => ({ ...s, ...plus }))
  const invalide = (cle: string) => (v: boolean) => setInvalides((x) => ({ ...x, [cle]: v }))
  return (
    <section className="carte">
      <h2>À compléter à la main</h2>
      <div className="grille">
        <Champ libelle="Stock au 31 décembre (CHF)"><ChampMontant valeur={saisi.stockCents} vide={null} onChange={(stockCents) => mettre({ stockCents })} onInvalide={invalide('stock')} /></Champ>
        <Champ libelle="Travaux en cours, montant corrigé (CHF)" aide="Vide : l'estimation d'après les heures"><ChampMontant valeur={saisi.travauxCents} vide={null} onChange={(travauxCents) => mettre({ travauxCents })} onInvalide={invalide('travaux')} /></Champ>
        <Champ libelle="Part privée du véhicule (%)"><ChampMontant valeur={saisi.partPrivee} vide={null} onChange={(partPrivee) => mettre({ partPrivee })} onInvalide={invalide('part')} /></Champ>
        <Champ libelle="Remarques pour la déclaration" large><textarea rows={2} value={saisi.remarques} onChange={(e) => mettre({ remarques: e.target.value })} spellCheck /></Champ>
      </div>
      <div className="boutons gauche">
        <Bouton principal disabled={enCours || Object.values(invalides).some(Boolean)}
          onClick={() => void lancer(async () => { await ecriture.enregistrerBilan(b.annee, saisi); nav.annoncer('Enregistré.') })}>Enregistrer</Bouton>
      </div>
    </section>
  )
}

export function Bilan() {
  const nav = useNavigation()
  // Au début d'une année, c'est la précédente qu'on prépare.
  const [annee, setAnnee] = useState(() => new Date().getFullYear() - (new Date().getMonth() < 6 ? 1 : 0))
  const { donnees: annees } = useDonnees(lecture.anneesBilan, [])
  const { donnees: b } = useDonnees(() => lecture.bilan(annee), [annee])
  const { enCours, lancer } = useAction()
  const somme = <T,>(l: T[], v: (x: T) => number) => l.reduce((s, x) => s + v(x), 0)
  return (
    <>
      <Entete titre="Fin d'année" sous="Chiffres pour la déclaration d'impôts, sur les montants facturés. À valider avec la personne qui la remplit.">
        <select aria-label="Année" className="annee" value={annee} onChange={(e) => setAnnee(Number(e.target.value))}>
          {[...new Set([annee, ...(annees ?? [])])].sort((x, y) => y - x).map((a) => <option key={a}>{a}</option>)}
        </select>
        <Bouton principal icone={<FileDown size={16} />} disabled={enCours || !b}
          onClick={() => void lancer(async () => { const dossier = await bureau.exporterBilan(annee); nav.annoncer(`Récapitulatif PDF et Excel enregistré dans ${dossier}.`) })}>
          Créer le PDF et l'Excel
        </Bouton>
      </Entete>
      {b && <>
        {b.provisoire && <p className="bandeau">L'année n'est pas finie : ces chiffres sont provisoires.</p>}
        {b.alertes.map((a) => <p key={a} className="bandeau attention">{a}</p>)}
        <div className="chiffres">
          <div><span>Facturé en {b.annee}</span><strong data-testid="facture">{formaterCHF(b.factureCents)}</strong><small>acomptes compris, avoirs déduits</small></div>
          <div><span>Dépenses</span><strong data-testid="depenses">{formaterCHF(b.depensesCents)}</strong><small>{b.immobilisationsCents ? `dont ${formaterCHF(b.immobilisationsCents)} d'immobilisations` : 'toutes catégories'}</small></div>
          <div><span>Résultat</span><strong data-testid="resultat">{formaterCHF(b.resultatCents)}</strong><small>sans les immobilisations, avant inventaires</small></div>
          <div><span>Encaissé en {b.annee}</span><strong>{formaterCHF(b.encaisseCents)}</strong><small>paiements reçus</small></div>
        </div>
        <div className="deux">
          <section className="carte">
            <h2>Dépenses par catégorie</h2>
            <table className="liste">
              <tbody>{b.categories.map((c) => (
                <tr key={c.categorie} className={c.nombre ? '' : 'attenue'}><td>{NOMS_CATEGORIES[c.categorie]}</td><td className="nombre">{formaterMontant(c.montantCents)}</td></tr>))}
              </tbody>
              <tfoot><tr><td>Total</td><td className="nombre">{formaterMontant(b.depensesCents)}</td></tr></tfoot>
            </table>
          </section>
          <section className="carte">
            <h2>État au 31 décembre {b.annee}</h2>
            <dl className="faits large">
              <dt>Factures pas encore payées</dt><dd>{formaterCHF(somme(b.ouvertes, (p) => p.resteCents))}</dd>
              <dt>Travaux en cours, pas facturés</dt><dd>{formaterCHF(b.travauxCents)}{b.saisi.travauxCents === null && ' (estimation)'}</dd>
              <dt>Acomptes pas encore déduits</dt><dd>{formaterCHF(b.acomptesOuvertsCents)}</dd>
              <dt>Stock</dt><dd>{b.saisi.stockCents === null ? 'à saisir' : formaterCHF(b.saisi.stockCents)}</dd>
              <dt>Dettes envers les fournisseurs</dt><dd>{formaterCHF(somme(b.dettes, (d) => d.montant))}</dd>
            </dl>
          </section>
        </div>
        <AMain key={b.annee} b={b} />
        {b.ouvertes.length > 0 && <section className="carte">
          <h2>Factures pas encore payées au 31 décembre</h2>
          <table className="liste cliquable">
            <thead><tr><th>Facture</th><th>Date</th><th>Client</th><th className="nombre">Reste</th></tr></thead>
            <tbody>{b.ouvertes.map((p) => (
              <tr key={p.id} tabIndex={0} onClick={() => nav.aller({ ecran: 'piece', id: p.id })} onKeyDown={(e) => e.key === 'Enter' && nav.aller({ ecran: 'piece', id: p.id })}>
                <td className="fort">{p.nom}</td><td>{formaterDate(p.date)}</td><td>{p.clientNom}</td><td className="nombre">{formaterMontant(p.resteCents)}</td>
              </tr>))}
            </tbody>
          </table>
        </section>}
        {b.travaux.length > 0 && <section className="carte">
          <h2>Travaux en cours, estimés d'après les heures</h2>
          <table className="liste cliquable">
            <thead><tr><th>Projet</th><th>Client</th><th className="nombre">Estimation</th></tr></thead>
            <tbody>{b.travaux.map((t) => (
              <tr key={t.id} tabIndex={0} onClick={() => nav.aller({ ecran: 'projet', id: t.id })} onKeyDown={(e) => e.key === 'Enter' && nav.aller({ ecran: 'projet', id: t.id })}>
                <td className="fort coupe">{t.nom}</td><td>{t.clientNom}</td><td className="nombre">{formaterMontant(t.montantCents)}</td>
              </tr>))}
            </tbody>
          </table>
        </section>}
        {b.dettes.length > 0 && <section className="carte">
          <h2>Dettes envers les fournisseurs</h2>
          <table className="liste">
            <thead><tr><th>Date</th><th>Fournisseur</th><th>Description</th><th className="nombre">Montant</th></tr></thead>
            <tbody>{b.dettes.map((d) => <tr key={d.id}><td>{formaterDate(d.date)}</td><td>{d.fournisseur}</td><td>{d.description}</td><td className="nombre">{formaterMontant(d.montant)}</td></tr>)}</tbody>
          </table>
        </section>}
      </>}
    </>
  )
}
