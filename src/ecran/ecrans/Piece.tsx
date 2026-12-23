import { ArrowDown, ArrowUp, FolderSearch, Mail, Printer, RefreshCw, Send, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formaterCHF, formaterMontant, formaterQuantite } from '../../commun/argent'
import { dateLocale, formaterDate } from '../../commun/dates'
import { calculerTotaux, montantLigne } from '../../commun/pieces'
import type { BrouillonSaisi, Controle, Ligne, PieceDetail, SorteRetrait } from '../../commun/types'
import { bureau, ecriture, lecture, useDonnees } from '../api'
import { Apercu, LigneArrondi, LigneRabais, Partage, useBrouillon } from '../brouillon'
import { Bouton, Champ, ChampEntier, ChampMontant, ChampQuantite, Confirmer, Entete, Etat, Modale, Texte, useAction } from '../composants'
import { useNavigation } from '../navigation'
import { Retrait } from '../retrait'

export function Piece({ id }: { id: number }) {
  const { donnees: p, erreur } = useDonnees(() => lecture.piece(id), [id])
  if (erreur) return <p className="vide">{erreur}</p>
  if (!p) return null
  return p.statut === 'brouillon' ? <Brouillon p={p} /> : <Emise p={p} />
}

const LIGNE: Ligne = { type: 'ligne', description: '', unite: '', quantite: 1000, prix: 0, origine: 'libre', etapeId: null, acompteId: null, modifiee: false, quantiteNotee: null, devisId: null }

const enSaisie = (p: PieceDetail): BrouillonSaisi => ({
  numero: p.numero, date: p.date, delaiJours: p.delaiJours, reference: p.reference, objet: p.objet, texte: p.texte, phraseFin: p.phraseFin,
  rabaisType: p.rabaisType, rabaisValeur: p.rabaisValeur, rabaisLibelle: p.rabaisLibelle, arrondi: p.arrondi,
  joindreHeures: p.joindreHeures, montrerNc: p.montrerNc, lignes: p.lignes,
})

type LigneCle = Ligne & { cle: number }
let prochaineCle = 1
const avecCles = (lignes: Ligne[]): LigneCle[] => lignes.map((l) => ({ ...l, cle: prochaineCle++ }))

function Brouillon({ p }: { p: PieceDetail }) {
  const nav = useNavigation()
  const [b, setB] = useState(() => enSaisie(p))
  const [lignes, setLignes] = useState(() => avecCles(p.lignes))
  const [controle, setControle] = useState<Controle | null>(null)
  const [suppression, setSuppression] = useState(false)
  const { enCours, lancer } = useAction()
  const brouillon = useBrouillon<BrouillonSaisi>((saisi) => ecriture.enregistrerBrouillon(p.id, saisi))
  const { illisible, probleme, enregistrer, programmer, invalide } = brouillon
  const mettre = (plus: Partial<BrouillonSaisi>) => { const n = { ...b, ...plus }; setB(n); programmer({ ...n, lignes: sansCle(lignes) }) }
  const changerLignes = (n: LigneCle[]) => { setLignes(n); programmer({ ...b, lignes: sansCle(n) }) }
  const retirer = (cle: number) => {
    brouillon.oublier(`q${cle}`, `p${cle}`)
    changerLignes(lignes.filter((l) => l.cle !== cle))
  }

  const actualiser = () => lancer(async () => {
    await enregistrer()
    const n = await ecriture.actualiserBrouillon(p.id)
    setB(enSaisie(n)); setLignes(avecCles(n.lignes)); brouillon.oublier(); brouillon.redessiner()
    nav.annoncer('Heures, devis et acomptes repris.')
  })
  const verifier = () => lancer(async () => { await enregistrer(); setControle(await lecture.controle(p.id)) })
  const emettre = async () => {
    const r = await ecriture.emettrePiece(p.id)
    nav.annoncer(r.avertissements.length ? r.avertissements.join(' ') : `${r.piece.nom} est émise. Le PDF est prêt à envoyer.`, r.avertissements.length > 0)
  }

  const t = calculerTotaux({ ...b, lignes })
  const estAvoir = p.type === 'AV'
  return (
    <Partage droite={<Apercu titre="Aperçu de la facture" lire={() => lecture.pdf(p.id)} version={String(brouillon.version)} />} gauche={<>
      <Entete retour="Retour" titre={p.nom} sous={<>{p.clientNom}{p.projetNom && p.projetId !== null && <>{'  ·  '}<button type="button" className="lien" onClick={() => nav.aller({ ecran: 'projet', id: p.projetId! })}>{p.projetNom}</button></>}</>}>
        <Bouton discret icone={<Trash2 size={16} />} onClick={() => setSuppression(true)}>Supprimer</Bouton>
        <Bouton principal icone={<Send size={16} />} disabled={enCours || illisible} onClick={() => void verifier()}>Émettre…</Bouton>
      </Entete>
      {p.corrige && !estAvoir && <p className="bandeau">{p.corrige.statut === 'emise' ? `Cette version remplacera ${p.corrige.nom} dès qu'elle sera émise.` : `${p.corrige.nom} n'est plus valable : rien ne compte jusqu'à l'émission de cette version.`}</p>}
      {probleme && <p className="bandeau erreur" role="alert">Pas encore enregistré : {probleme}</p>}
      {p.aActualiser.length > 0 && (
        <div className="bandeau attention">
          <div>{p.aActualiser.map((m) => <p key={m}>{m}</p>)}</div>
          <Bouton icone={<RefreshCw size={15} />} disabled={enCours || illisible} onClick={() => void actualiser()}>Reprendre</Bouton>
        </div>
      )}

      <section className="carte">
        <table className="lignes">
          <thead><tr><th>Description</th><th>Unité</th><th className="nombre">Quantité</th><th className="nombre">Prix</th><th className="nombre">Total</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {lignes.map((l, i) => {
              const maj = (plus: Partial<Ligne>) => changerLignes(lignes.map((x) => (x.cle === l.cle ? { ...x, ...plus } : x)))
              const bouger = (sens: -1 | 1) => { const n = [...lignes]; n.splice(i, 1); n.splice(i + sens, 0, l); changerLignes(n) }
              const outils = (
                <td className="outils">
                  {l.origine !== 'acompte' && <>
                    <Bouton discret aria-label="Monter" disabled={i === 0} icone={<ArrowUp size={14} />} onClick={() => bouger(-1)} />
                    <Bouton discret aria-label="Descendre" disabled={i === lignes.length - 1 || lignes[i + 1]?.origine === 'acompte'} icone={<ArrowDown size={14} />} onClick={() => bouger(1)} />
                  </>}
                  <Bouton discret aria-label="Retirer la ligne" icone={<Trash2 size={14} />} onClick={() => retirer(l.cle)} />
                </td>
              )
              if (l.origine === 'acompte') return <tr key={l.cle} className="acompte"><td colSpan={4}>{l.description}</td><td className="nombre">{formaterMontant(montantLigne(l))}</td>{outils}</tr>
              const description = <textarea aria-label="Description" rows={Math.max(1, l.description.split('\n').length)} value={l.description} onChange={(e) => maj({ description: e.target.value })} />
              if (l.type === 'titre') return <tr key={l.cle} className="titre"><td colSpan={5}>{description}</td>{outils}</tr>
              const ecart = l.quantiteNotee !== null && l.quantiteNotee !== l.quantite
              return (
                <tr key={l.cle}>
                  <td>{description}</td>
                  <td><Texte aria-label="Unité" valeur={l.unite} onChange={(unite) => maj({ unite })} /></td>
                  <td><ChampQuantite aria-label="Quantité" valeur={l.quantite} vide={0} onChange={(quantite) => maj({ quantite })} onInvalide={invalide(`q${l.cle}`)} />
                    {ecart && <button type="button" className="lien ecart" title="Reprendre la quantité notée" onClick={() => maj({ quantite: l.quantiteNotee! })}>noté : {formaterQuantite(l.quantiteNotee!)}</button>}</td>
                  <td><ChampMontant aria-label="Prix" valeur={l.prix} vide={0} onChange={(prix) => maj({ prix })} onInvalide={invalide(`p${l.cle}`)} /></td>
                  <td className="nombre">{formaterMontant(montantLigne(l))}</td>
                  {outils}
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="boutons gauche">
          {(['ligne', 'titre'] as const).map((type) => (
            <Bouton key={type} onClick={() => {
              const premier = lignes.findIndex((l) => l.origine === 'acompte')
              const n = [...lignes]
              n.splice(premier < 0 ? n.length : premier, 0, { ...LIGNE, type, quantite: type === 'titre' ? 0 : 1000, cle: prochaineCle++ })
              changerLignes(n)
            }}>{type === 'ligne' ? 'Ajouter une ligne' : 'Ajouter un titre'}</Bouton>
          ))}
        </div>

        <div className="sommes">
          <dl>
            <dt>Prestations</dt><dd>{formaterMontant(t.sousTotal)}</dd>
            <LigneRabais r={b} montant={t.rabais} mettre={mettre} brouillon={brouillon} />
            {t.acomptes !== 0 && <><dt>Acomptes déduits</dt><dd>{formaterMontant(t.acomptes)}</dd></>}
            <LigneArrondi arrondi={b.arrondi} montant={t.arrondi} mettre={mettre} />
            <dt className="final">{estAvoir ? "Montant de l'avoir" : 'Total à payer'}</dt><dd className="final">{formaterCHF(t.total)}</dd>
          </dl>
        </div>
      </section>

      <section className="carte">
        <h2>Informations</h2>
        <div className="grille">
          <Champ libelle="Numéro">{p.corrigeId !== null ? <input type="text" disabled value={b.numero} /> : <Texte valeur={b.numero} onChange={(numero) => mettre({ numero })} />}</Champ>
          <Champ libelle="Date" aide={b.date ? undefined : "Vide : le jour de l'émission"}><input type="date" value={b.date ?? ''} onChange={(e) => mettre({ date: e.target.value || null })} /></Champ>
          {!estAvoir && <Champ libelle="Délai de paiement (jours)"><ChampEntier valeur={b.delaiJours} vide={0} onChange={(delaiJours) => mettre({ delaiJours })} onInvalide={invalide('delai')} /></Champ>}
          <Champ libelle="Référence"><Texte valeur={b.reference} onChange={(reference) => mettre({ reference })} /></Champ>
          <Champ libelle="Objet" large><Texte valeur={b.objet} onChange={(objet) => mettre({ objet })} /></Champ>
          <Champ libelle="Texte avant le tableau" large><textarea rows={2} value={b.texte} onChange={(e) => mettre({ texte: e.target.value })} /></Champ>
          <Champ libelle="Phrase de fin" large><Texte valeur={b.phraseFin} onChange={(phraseFin) => mettre({ phraseFin })} /></Champ>
        </div>
        {p.projetId !== null && !estAvoir && (
          <div className="cases">
            <label className="case"><input type="checkbox" checked={b.joindreHeures} onChange={(e) => mettre({ joindreHeures: e.target.checked })} />Joindre le décompte d'heures</label>
            <label className="case"><input type="checkbox" disabled={!b.joindreHeures} checked={b.montrerNc} onChange={(e) => mettre({ montrerNc: e.target.checked })} />Y montrer les heures non comptées</label>
          </div>
        )}
      </section>

      {controle && <DialogueEmission p={p} total={t.total} date={b.date} controle={controle} emettre={emettre} onFermer={() => setControle(null)} />}
      {suppression && <Confirmer titre="Supprimer ce brouillon ?" danger bouton="Supprimer" onNon={() => setSuppression(false)}
        texte={<p>{p.nom} n'est pas émise. Les heures du projet restent en place{p.corrigeId === null && ' et le numéro redevient libre'}.{p.corrige?.statut === 'remplacee' && ` L'ancienne version, ${p.corrige.nom}, est supprimée aussi.`}</p>}
        onOui={async () => { brouillon.abandonner(); const a = await ecriture.supprimerBrouillon(p.id); nav.quitterSupprime(['Brouillon supprimé.', ...a].join(' '), a.length > 0) }} />}
    </>} />
  )
}

const sansCle = (lignes: LigneCle[]): Ligne[] => lignes.map(({ cle: _, ...l }) => l)

function DialogueEmission({ p, total, date, controle, emettre, onFermer }: { p: PieceDetail; total: number; date: string | null; controle: Controle; emettre: () => Promise<void>; onFermer: () => void }) {
  const { enCours, lancer } = useAction()
  const bloque = controle.bloquants.length > 0
  return (
    <Modale titre={bloque ? 'Il manque encore quelque chose' : `Émettre ${p.nom} ?`} onFermer={onFermer} actions={<>
      <Bouton onClick={onFermer}>{bloque ? 'Fermer' : 'Annuler'}</Bouton>
      {!bloque && <Bouton principal disabled={enCours} onClick={() => void lancer(emettre)}>{enCours ? 'Création du PDF…' : 'Émettre la facture'}</Bouton>}
    </>}>
      {bloque ? <ul className="points erreur">{controle.bloquants.map((m) => <li key={m}>{m}</li>)}</ul> : (
        <>
          <p className="resume">{p.clientNom}<br /><strong>{formaterCHF(total)}</strong>, datée du {formaterDate(date ?? dateLocale(new Date()))}</p>
          {controle.avertissements.length > 0 && <><p>À vérifier avant de continuer :</p><ul className="points attention">{controle.avertissements.map((m) => <li key={m}>{m}</li>)}</ul></>}
          <p className="aide">Le montant, la date et le décompte d'heures seront figés. En cas d'erreur, vous pourrez la remettre en brouillon, la corriger ou la supprimer.</p>
        </>
      )}
    </Modale>
  )
}

function Emise({ p }: { p: PieceDetail }) {
  const nav = useNavigation()
  const jour = dateLocale(new Date())
  const { enCours, lancer } = useAction()
  const [ouvert, setOuvert] = useState<'corriger' | 'annuler' | 'encaisser' | number | null>(null)
  const [retrait, setRetrait] = useState<SorteRetrait | null>(null)
  const [date, setDate] = useState(jour)
  const [montant, setMontant] = useState(p.soldeCents)
  const [invalide, setInvalide] = useState(false)
  const [note, setNote] = useState('')
  useEffect(() => setMontant(p.soldeCents), [p.soldeCents])
  const aller = (action: () => Promise<PieceDetail>) => async () => { const n = await action(); setOuvert(null); nav.aller({ ecran: 'piece', id: n.id }) }
  const valable = p.statut === 'emise'
  return (
    <Partage droite={<Apercu titre="Aperçu de la facture" lire={() => lecture.pdf(p.id)} version="emise" />} gauche={<>
      <Entete retour="Retour" titre={<>{p.nom} <Etat piece={p} aujourdhui={jour} /></>} sous={<>{p.clientNom}{p.projetNom && p.projetId !== null && <>{'  ·  '}<button type="button" className="lien" onClick={() => nav.aller({ ecran: 'projet', id: p.projetId! })}>{p.projetNom}</button></>}</>} />
      {p.remplaceePar && <p className="bandeau">{valable ? 'Une correction est en préparation' : 'Remplacée'} : <button type="button" className="lien" onClick={() => nav.aller({ ecran: 'piece', id: p.remplaceePar!.id })}>{p.remplaceePar.nom}</button></p>}
      {p.corrige && <p className="bandeau">{p.type === 'AV' ? 'Avoir sur' : 'Remplace'} <button type="button" className="lien" onClick={() => nav.aller({ ecran: 'piece', id: p.corrige!.id })}>{p.corrige.nom}</button></p>}

      <section className="carte">
        <div className="boutons gauche">
          {valable && <Bouton principal icone={<Mail size={16} />} disabled={enCours} title="Ouvre un message et montre le PDF à y glisser" onClick={() => void lancer(async () => { await bureau.preparerEmail(p.id); nav.annoncer('Glissez le PDF affiché dans le message, puis envoyez-le.') })}>Envoyer par e-mail</Bouton>}
          <Bouton icone={<Printer size={16} />} onClick={() => void lancer(() => bureau.ouvrirPdf(p.id))}>Ouvrir ou imprimer</Bouton>
          <Bouton icone={<FolderSearch size={16} />} onClick={() => void lancer(() => bureau.montrerPdf(p.id))}>Montrer le fichier</Bouton>
        </div>
        <dl className="faits">
          <dt>Date</dt><dd>{formaterDate(p.date)}</dd>
          {p.type !== 'AV' && <><dt>Échéance</dt><dd>{formaterDate(p.echeance)}</dd></>}
          <dt>Total</dt><dd>{formaterCHF(p.totalCents)}</dd>
          {p.avoirCents > 0 && <><dt>Avoirs</dt><dd>-{formaterCHF(p.avoirCents)}</dd></>}
          {valable && p.type !== 'AV' && <><dt>Reste à recevoir</dt><dd className="fort">{formaterCHF(p.soldeCents)}</dd></>}
        </dl>
      </section>

      {valable && p.type !== 'AV' && (
        <section className="carte">
          <h2>Paiements reçus</h2>
          {p.paiements.length > 0 && (
            <table className="liste"><tbody>{p.paiements.map((v) => (
              <tr key={v.id}><td>{v.date ? formaterDate(v.date) : 'sans date'}</td><td>{v.note}</td><td className="nombre">{formaterCHF(v.montant)}</td>
                <td className="outils"><Bouton discret aria-label="Supprimer le paiement" icone={<Trash2 size={15} />} onClick={() => setOuvert(v.id)} /></td></tr>))}
            </tbody></table>
          )}
          {p.soldeCents <= 0 && p.paiements.length > 0 && <div className="boutons gauche"><Bouton onClick={() => setOuvert('encaisser')}>Remettre à encaisser</Bouton></div>}
          {p.soldeCents > 0 ? (
            <form className="saisie" onSubmit={(e) => { e.preventDefault(); if (!invalide && montant) void lancer(async () => { await ecriture.enregistrerPaiement({ pieceId: p.id, date, montant, note }); setNote(''); nav.annoncer('Paiement enregistré.') }) }}>
              <Champ libelle="Reçu le"><input type="date" required max={jour} value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
              <Champ libelle="Montant (CHF)" erreur={!invalide && montant > p.soldeCents ? 'Plus que le reste dû' : null}><ChampMontant valeur={montant} onChange={setMontant} onInvalide={setInvalide} /></Champ>
              <Champ libelle="Note"><Texte valeur={note} onChange={setNote} /></Champ>
              <div className="valider"><Bouton type="submit" principal disabled={enCours || invalide || !montant}>{montant === p.soldeCents ? 'Marquer payée' : 'Ajouter le paiement'}</Bouton></div>
            </form>
          ) : <p className="vide">{p.soldeCents < 0 ? `Reçu en trop : ${formaterCHF(-p.soldeCents)}.` : 'Rien à recevoir.'}</p>}
        </section>
      )}

      {p.avoirs.length > 0 && <section className="carte"><h2>Avoirs</h2><ul className="simple">{p.avoirs.map((a) => <li key={a.id}><button type="button" className="lien" onClick={() => nav.aller({ ecran: 'piece', id: a.id })}>{a.nom}</button> {formaterCHF(a.totalCents)}{a.statut === 'brouillon' ? ' (brouillon)' : a.statut === 'remplacee' ? ' (annulé)' : ''}</li>)}</ul></section>}

      {(valable || p.type === 'AV') && (
        <section className="carte">
          <h2>Une erreur ?</h2>
          {p.type !== 'AV' && <p className="aide">Pas encore envoyée au client : remettez-la en brouillon ou supprimez-la. Déjà envoyée : une version corrigée ou un avoir en garde la trace.</p>}
          <div className="boutons gauche">
            {valable && <Bouton onClick={() => setRetrait('brouillon')}>Remettre en brouillon</Bouton>}
            {valable && (p.type === 'AV' ? <Bouton onClick={() => setOuvert('annuler')}>Annuler cet avoir</Bouton> : <>
              <Bouton onClick={() => setOuvert('corriger')}>Créer une version corrigée</Bouton>
              <Bouton disabled={enCours} onClick={() => void lancer(aller(() => ecriture.creerAvoir(p.id)))}>Faire un avoir</Bouton>
            </>)}
            <Bouton icone={<Trash2 size={16} />} onClick={() => setRetrait('suppression')}>Supprimer</Bouton>
          </div>
        </section>
      )}
      {retrait && <Retrait objet="piece" id={p.id} nom={p.nom} sorte={retrait} onFermer={() => setRetrait(null)} />}
      {ouvert === 'encaisser' && <Confirmer titre={`Remettre ${p.nom} à encaisser ?`} bouton="Remettre à encaisser" onNon={() => setOuvert(null)} onOui={async () => { await ecriture.annulerPaiements(p.id); setOuvert(null) }}
        texte={<p>{p.paiements.length > 1 ? `Les ${p.paiements.length} paiements notés sont retirés` : `Le paiement de ${formaterCHF(p.paiements[0]!.montant)} est retiré`}. La facture reste émise et redevient due.</p>} />}
      {ouvert === 'corriger' && <Confirmer titre={`Corriger ${p.nom} ?`} bouton="Préparer la correction" onNon={() => setOuvert(null)} onOui={aller(() => ecriture.corrigerPiece(p.id))}
        texte={<p>Une copie modifiable est préparée. {p.nom} reste valable jusqu'à l'émission de la nouvelle version, puis elle est conservée comme remplacée.</p>} />}
      {ouvert === 'annuler' && <Confirmer titre="Annuler cet avoir ?" bouton="Annuler l'avoir" danger onNon={() => setOuvert(null)} onOui={async () => { await ecriture.annulerAvoir(p.id); setOuvert(null) }} texte={<p>La facture d'origine redevient due en entier.</p>} />}
      {typeof ouvert === 'number' && <Confirmer titre="Supprimer ce paiement ?" bouton="Supprimer" danger onNon={() => setOuvert(null)} onOui={async () => { await ecriture.supprimerPaiement(ouvert); setOuvert(null) }} texte={<p>Le montant redevient à encaisser.</p>} />}
    </>} />
  )
}
