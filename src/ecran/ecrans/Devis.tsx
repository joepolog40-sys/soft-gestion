import { ArrowDown, ArrowUp, Check, Copy, FolderSearch, Mail, Plus, Printer, Send, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { formaterCHF, formaterMontant, formaterQuantite, partPourcent } from '../../commun/argent'
import { dateLocale, formaterDate } from '../../commun/dates'
import { chiffrerDevis, choixRetenus, sectionsDevis, totauxRetenus } from '../../commun/devis'
import { montantLigne, nomProjet } from '../../commun/pieces'
import type { ChoixDevis, Controle, DevisDetail, DevisResume, DevisSaisi, LigneDevis, ModeFacturation, SorteRetrait, TypeProjet } from '../../commun/types'
import { bureau, ecriture, lecture, useDonnees } from '../api'
import { Apercu, LigneArrondi, LigneRabais, Partage, useBrouillon } from '../brouillon'
import { Bouton, Champ, ChampEntier, ChampMontant, ChampQuantite, Choix, Confirmer, Entete, EtatDevis, Modale, TableauDevis, Texte, TYPES_PROJET, useAction } from '../composants'
import { useNavigation } from '../navigation'
import { Retrait } from '../retrait'
import { FormulaireClient, NOUVEAU_CLIENT } from './Clients'

const FILTRES = {
  tous: { nom: 'Tous', garde: () => true },
  brouillons: { nom: 'Brouillons', garde: (d) => d.statut === 'brouillon' },
  attente: { nom: 'En attente', garde: (d) => d.statut === 'emis' },
  acceptes: { nom: 'Acceptés', garde: (d) => d.statut === 'accepte' },
  refuses: { nom: 'Refusés', garde: (d) => d.statut === 'refuse' },
} satisfies Record<string, { nom: string; garde: (d: DevisResume) => boolean }>

export function ListeDevis() {
  const { donnees: devis } = useDonnees(() => lecture.listeDevis(), [])
  const [filtre, setFiltre] = useState<keyof typeof FILTRES>('tous')
  const [recherche, setRecherche] = useState('')
  const [creation, setCreation] = useState(false)
  if (!devis) return null
  const garde: (d: DevisResume) => boolean = FILTRES[filtre].garde
  const visibles = devis.filter((d) => garde(d) && `${d.nom} ${d.clientNom} ${d.descriptif}`.toLowerCase().includes(recherche.toLowerCase()))
  const attente = devis.filter((d) => d.statut === 'emis').reduce((s, d) => s + d.totalCents, 0)
  return (
    <>
      <Entete titre="Devis"><Bouton principal icone={<Plus size={16} />} onClick={() => setCreation(true)}>Nouveau devis</Bouton></Entete>
      <div className="filtres">
        <div className="onglets" role="radiogroup" aria-label="État">
          {(Object.keys(FILTRES) as (keyof typeof FILTRES)[]).map((f) => <button key={f} type="button" role="radio" aria-checked={filtre === f} onClick={() => setFiltre(f)}>{FILTRES[f].nom}</button>)}
        </div>
        <input type="search" placeholder="Numéro, client, objet…" aria-label="Chercher un devis" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        {attente > 0 && <p className="total">En attente de réponse <strong>{formaterCHF(attente)}</strong></p>}
      </div>
      <section className="carte"><TableauDevis devis={visibles} aujourdhui={dateLocale(new Date())} vide={devis.length ? 'Aucun devis ne correspond.' : 'Aucun devis pour l’instant.'} /></section>
      {creation && <NouveauDevis onFermer={() => setCreation(false)} />}
    </>
  )
}

function NouveauDevis({ onFermer }: { onFermer: () => void }) {
  const nav = useNavigation()
  const { donnees: clients } = useDonnees(lecture.clients, [])
  const { donnees: projets } = useDonnees(lecture.projets, [])
  const [nouveauClient, setNouveauClient] = useState(false)
  const { lancer } = useAction()
  if (!clients || !projets) return null
  const creer = (n: Parameters<typeof ecriture.creerDevis>[0]) => void lancer(async () => { const d = await ecriture.creerDevis(n); nav.aller({ ecran: 'devis', id: d.id }) })
  return (
    <Modale titre="Nouveau devis" onFermer={onFermer}>
      <Champ libelle="Pour un client" aide={<button type="button" className="lien" onClick={() => setNouveauClient(true)}>Nouveau client</button>}>
        <Choix options={clients.filter((c) => !c.archive).map((c) => ({ valeur: c.id, nom: c.nom, detail: c.localite }))} valeur={undefined} placeholder="Choisir un client"
          onChange={(clientId) => creer({ projetId: null, clientId })} />
      </Champ>
      <p className="ou">ou</p>
      <Champ libelle="Complément à un projet en cours" aide="Accepté, il s'ajoute à ce qui est à facturer sur le projet">
        <Choix options={projets.filter((p) => !p.archive).map((p) => ({ valeur: p.id, nom: nomProjet(p), detail: p.clientNom }))} valeur={undefined} placeholder="Choisir un projet"
          onChange={(projetId) => creer({ projetId })} />
      </Champ>
      {nouveauClient && <FormulaireClient avecDossier depart={NOUVEAU_CLIENT} onFermer={() => setNouveauClient(false)} onFait={(c) => { setNouveauClient(false); creer({ projetId: null, clientId: c.id }) }} />}
    </Modale>
  )
}

export function Devis({ id }: { id: number }) {
  const { donnees: d, erreur } = useDonnees(() => lecture.devis(id), [id])
  if (erreur) return <p className="vide">{erreur}</p>
  if (!d) return null
  return d.statut === 'brouillon' ? <Brouillon d={d} /> : <Emis d={d} />
}

function SousTitre({ d }: { d: DevisDetail }) {
  const nav = useNavigation()
  return (
    <>
      <button type="button" className="lien" onClick={() => nav.aller({ ecran: 'client', id: d.clientId })}>{d.clientNom}</button>
      {d.projetId !== null && <>{'  ·  '}<button type="button" className="lien" onClick={() => nav.aller({ ecran: 'projet', id: d.projetId! })}>{d.projetNom}</button></>}
    </>
  )
}

// ---------------------------------------------------------------- Brouillon

const CHOIX: Record<ChoixDevis, string> = { compris: 'Compris', option: 'En option', variante: 'Variante' }

type LigneCle = LigneDevis & { cle: number }
let prochaineCle = 1
const avecCle = (l: LigneDevis): LigneCle => ({ ...l, cle: prochaineCle++ })
const sansCle = (lignes: LigneCle[]): LigneDevis[] => lignes.map(({ cle: _, ...l }) => l)
const nouvelle = (type: LigneDevis['type'], choix: ChoixDevis = 'compris'): LigneCle =>
  avecCle({ type, description: '', unite: '', quantite: type === 'titre' ? 0 : 1000, prix: 0, choix, retenu: false })

const enSaisie = (d: DevisDetail): DevisSaisi => ({
  numero: d.numero, date: d.date, validiteJours: d.validiteJours, clientFinal: d.clientFinal, lieu: d.lieu, objet: d.objet, reference: d.reference, type: d.type,
  texte: d.texte, conditions: d.conditions, phraseFin: d.phraseFin, acomptePourcent: d.acomptePourcent, signature: d.signature,
  rabaisType: d.rabaisType, rabaisValeur: d.rabaisValeur, rabaisLibelle: d.rabaisLibelle, arrondi: d.arrondi, lignes: d.lignes,
})

/** Position qui suit la dernière ligne comprise dans le total : avant les options et variantes de la fin. */
function finDuCompris(lignes: LigneDevis[]): number {
  let fin = lignes.length
  for (let i = lignes.length - 1; i >= 0; i--) if (lignes[i]!.type === 'titre') { if (lignes[i]!.choix === 'compris') break; fin = i }
  return fin
}

function Brouillon({ d }: { d: DevisDetail }) {
  const nav = useNavigation()
  const [b, setB] = useState(() => enSaisie(d))
  const [lignes, setLignes] = useState(() => d.lignes.map(avecCle))
  const [controle, setControle] = useState<Controle | null>(null)
  const [suppression, setSuppression] = useState(false)
  const { enCours, lancer } = useAction()
  const brouillon = useBrouillon<DevisSaisi>((saisi) => ecriture.enregistrerDevis(d.id, saisi))
  const { illisible, probleme, enregistrer, programmer, invalide } = brouillon
  const mettre = (plus: Partial<DevisSaisi>) => { const n = { ...b, ...plus }; setB(n); programmer({ ...n, lignes: sansCle(lignes) }) }
  const changerLignes = (n: LigneCle[]) => { setLignes(n); programmer({ ...b, lignes: sansCle(n) }) }
  const inserer = (position: number, ...ajouts: LigneCle[]) => changerLignes([...lignes.slice(0, position), ...ajouts, ...lignes.slice(position)])
  const retirer = (cle: number) => { brouillon.oublier(`q${cle}`, `p${cle}`); changerLignes(lignes.filter((l) => l.cle !== cle)) }
  const verifier = () => lancer(async () => { await enregistrer(); setControle(await lecture.controleDevis(d.id)) })
  const emettre = async () => {
    const r = await ecriture.emettreDevis(d.id)
    nav.annoncer(r.avertissements.length ? r.avertissements.join(' ') : `${r.devis.nom} est émis. Le PDF est prêt à envoyer.`, r.avertissements.length > 0)
  }

  const { totaux: t, variantes, options } = chiffrerDevis({ ...b, lignes })
  const sections = new Map(sectionsDevis(lignes).map((s) => [s.index, s]))
  return (
    <Partage droite={<Apercu titre="Aperçu du devis" lire={() => lecture.pdfDevis(d.id)} version={String(brouillon.version)} />} gauche={<>
      <Entete retour="Retour" titre={d.nom} sous={<SousTitre d={d} />}>
        <Bouton discret icone={<Trash2 size={16} />} onClick={() => setSuppression(true)}>Supprimer</Bouton>
        <Bouton principal icone={<Send size={16} />} disabled={enCours || illisible} onClick={() => void verifier()}>Émettre…</Bouton>
      </Entete>
      {d.corrige && <p className="bandeau">{d.corrige.statut === 'remplace' ? `${d.corrige.nom} n'est plus valable.` : `Cette version remplacera ${d.corrige.nom} dès qu'elle sera émise.`}</p>}
      {probleme && <p className="bandeau erreur" role="alert">Pas encore enregistré : {probleme}</p>}

      <section className="carte">
        <div className="grille">
          <Champ libelle="Objet"><Texte valeur={b.objet} onChange={(objet) => mettre({ objet })} placeholder="Cuisine, portes, escalier…" /></Champ>
          <Champ libelle="Lieu"><Texte valeur={b.lieu} onChange={(lieu) => mettre({ lieu })} /></Champ>
          <Champ libelle="Client final" aide="Le chantier, s'il diffère du client"><Texte valeur={b.clientFinal} onChange={(clientFinal) => mettre({ clientFinal })} /></Champ>
          <Champ libelle="Type de travail"><select value={b.type} onChange={(e) => mettre({ type: e.target.value as TypeProjet })}>{Object.entries(TYPES_PROJET).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Champ>
        </div>
        <p className="aide apres">{d.projetId === null ? 'Ces informations créeront le projet si le devis est accepté.' : 'Ce devis complète un projet existant.'}</p>
      </section>

      <section className="carte">
        <table className="lignes">
          <thead><tr><th>Description</th><th>Unité</th><th className="nombre">Quantité</th><th className="nombre">Prix</th><th className="nombre">Total</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {lignes.map((l, i) => {
              const maj = (plus: Partial<LigneDevis>) => changerLignes(lignes.map((x) => (x.cle === l.cle ? { ...x, ...plus } : x)))
              const bouger = (sens: -1 | 1) => { const n = [...lignes]; n.splice(i, 1); n.splice(i + sens, 0, l); changerLignes(n) }
              const outils = (
                <td className="outils">
                  <Bouton discret aria-label="Monter" disabled={i === 0} icone={<ArrowUp size={14} />} onClick={() => bouger(-1)} />
                  <Bouton discret aria-label="Descendre" disabled={i === lignes.length - 1} icone={<ArrowDown size={14} />} onClick={() => bouger(1)} />
                  <Bouton discret aria-label="Retirer la ligne" icone={<Trash2 size={14} />} onClick={() => retirer(l.cle)} />
                </td>
              )
              const description = <textarea aria-label={l.type === 'titre' ? 'Titre' : 'Description'} rows={Math.max(1, l.description.split('\n').length)} value={l.description}
                placeholder={l.type === 'titre' ? (l.choix === 'variante' ? 'Nom de la variante' : l.choix === 'option' ? "Nom de l'option" : 'Titre') : ''} onChange={(e) => maj({ description: e.target.value })} />
              if (l.type === 'titre') return (
                <tr key={l.cle} className={`titre ${l.choix}`}>
                  <td colSpan={5}><div className="titre-devis">
                    {description}
                    <select aria-label="Ce titre est" value={l.choix} onChange={(e) => maj({ choix: e.target.value as ChoixDevis })}>{Object.entries(CHOIX).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
                    <Bouton discret aria-label="Ajouter une ligne sous ce titre" title="Ajouter une ligne sous ce titre" icone={<Plus size={15} />} onClick={() => inserer(i + 1 + sections.get(i)!.lignes.length, nouvelle('ligne'))} />
                  </div></td>{outils}
                </tr>
              )
              return (
                <tr key={l.cle}>
                  <td>{description}</td>
                  <td><Texte aria-label="Unité" valeur={l.unite} onChange={(unite) => maj({ unite })} /></td>
                  <td><ChampQuantite aria-label="Quantité" valeur={l.quantite} vide={0} onChange={(quantite) => maj({ quantite })} onInvalide={invalide(`q${l.cle}`)} /></td>
                  <td><ChampMontant aria-label="Prix" valeur={l.prix} vide={0} onChange={(prix) => maj({ prix })} onInvalide={invalide(`p${l.cle}`)} /></td>
                  <td className="nombre">{formaterMontant(montantLigne(l))}</td>
                  {outils}
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="boutons gauche">
          <Bouton onClick={() => inserer(finDuCompris(lignes), nouvelle('ligne'))}>Ajouter une ligne</Bouton>
          <Bouton onClick={() => inserer(finDuCompris(lignes), nouvelle('titre'))}>Ajouter un titre</Bouton>
          <Bouton title="Plusieurs solutions au choix : le client en retient une" onClick={() => inserer(lignes.length, nouvelle('titre', 'variante'), nouvelle('ligne'))}>Ajouter une variante</Bouton>
          <Bouton title="Proposée en plus, hors du total" onClick={() => inserer(lignes.length, nouvelle('titre', 'option'), nouvelle('ligne'))}>Ajouter une option</Bouton>
        </div>

        <div className="sommes">
          <dl>
            {!variantes.length && <><dt>Prestations</dt><dd>{formaterMontant(t.sousTotal)}</dd></>}
            <LigneRabais r={b} montant={variantes.length ? 0 : t.rabais} mettre={mettre} brouillon={brouillon} />
            <LigneArrondi arrondi={b.arrondi} montant={variantes.length ? 0 : t.arrondi} mettre={mettre} />
            {variantes.length ? variantes.map((v) => <Somme key={v.section.index} nom={`Total avec ${v.section.nom}`} montant={v.totaux.total} />) : <Somme nom="Total du devis" montant={t.total} />}
            {options.map((o) => <div key={o.index} className="contenu"><dt>En option : {o.nom}</dt><dd>{formaterMontant(o.montant)}</dd></div>)}
          </dl>
        </div>
      </section>

      <section className="carte">
        <h2>Informations et conditions</h2>
        <div className="grille">
          <Champ libelle="Numéro">{d.corrigeId !== null ? <input type="text" disabled value={b.numero} /> : <Texte valeur={b.numero} onChange={(numero) => mettre({ numero })} />}</Champ>
          <Champ libelle="Date" aide={b.date ? undefined : "Vide : le jour de l'émission"}><input type="date" value={b.date ?? ''} onChange={(e) => mettre({ date: e.target.value || null })} /></Champ>
          <Champ libelle="Validité (jours)" aide="Vide : aucune durée indiquée"><ChampEntier valeur={b.validiteJours} vide={null} onChange={(validiteJours) => mettre({ validiteJours })} onInvalide={invalide('validite')} /></Champ>
          <Champ libelle="Acompte à la commande (%)" aide={b.acomptePourcent && !variantes.length ? `Soit ${formaterCHF(partPourcent(t.total, b.acomptePourcent))}` : '0 : aucun acompte indiqué'}>
            <ChampMontant valeur={b.acomptePourcent} vide={0} onChange={(acomptePourcent) => mettre({ acomptePourcent })} onInvalide={invalide('acompte')} /></Champ>
          <Champ libelle="Référence" large><Texte valeur={b.reference} onChange={(reference) => mettre({ reference })} /></Champ>
          <Champ libelle="Texte avant le tableau" large><textarea rows={2} value={b.texte} onChange={(e) => mettre({ texte: e.target.value })} /></Champ>
          <Champ libelle="Conditions" aide="Délai de réalisation, ce qui n'est pas compris…" large><textarea rows={3} value={b.conditions} onChange={(e) => mettre({ conditions: e.target.value })} /></Champ>
          <Champ libelle="Texte de fin" large><textarea rows={3} value={b.phraseFin} onChange={(e) => mettre({ phraseFin: e.target.value })} /></Champ>
        </div>
        <div className="cases"><label className="case"><input type="checkbox" checked={b.signature} onChange={(e) => mettre({ signature: e.target.checked })} />Place pour « Bon pour accord », date et signature</label></div>
      </section>

      {controle && <DialogueEmission d={d} date={b.date} total={t.total} aPartirDe={variantes.length > 1} controle={controle} emettre={emettre} onFermer={() => setControle(null)} />}
      {suppression && <Confirmer titre="Supprimer ce brouillon ?" danger bouton="Supprimer" onNon={() => setSuppression(false)}
        texte={<p>{d.nom} n'est pas émis{d.corrigeId === null && ' et son numéro redevient libre'}.{d.corrige?.statut === 'remplace' && ` L'ancienne version, ${d.corrige.nom}, est supprimée aussi.`}</p>}
        onOui={async () => { brouillon.abandonner(); const a = await ecriture.supprimerDevis(d.id); nav.quitterSupprime(['Brouillon supprimé.', ...a].join(' '), a.length > 0) }} />}
    </>} />
  )
}

const Somme = ({ nom, montant }: { nom: string; montant: number }) => <div className="contenu"><dt className="final">{nom}</dt><dd className="final">{formaterCHF(montant)}</dd></div>

function DialogueEmission({ d, total, aPartirDe, date, controle, emettre, onFermer }: {
  d: DevisDetail; total: number; aPartirDe: boolean; date: string | null; controle: Controle; emettre: () => Promise<void>; onFermer: () => void
}) {
  const { enCours, lancer } = useAction()
  const bloque = controle.bloquants.length > 0
  return (
    <Modale titre={bloque ? 'Il manque encore quelque chose' : `Émettre ${d.nom} ?`} onFermer={onFermer} actions={<>
      <Bouton onClick={onFermer}>{bloque ? 'Fermer' : 'Annuler'}</Bouton>
      {!bloque && <Bouton principal disabled={enCours} onClick={() => void lancer(emettre)}>{enCours ? 'Création du PDF…' : 'Émettre le devis'}</Bouton>}
    </>}>
      {bloque ? <ul className="points erreur">{controle.bloquants.map((m) => <li key={m}>{m}</li>)}</ul> : (
        <>
          <p className="resume">{d.clientNom}<br />{aPartirDe && 'Dès '}<strong>{formaterCHF(total)}</strong>, daté du {formaterDate(date ?? dateLocale(new Date()))}</p>
          {controle.avertissements.length > 0 && <><p>À vérifier avant de continuer :</p><ul className="points attention">{controle.avertissements.map((m) => <li key={m}>{m}</li>)}</ul></>}
          <p className="aide">Le devis sera figé. Pour le changer ensuite, vous créerez une nouvelle version.</p>
        </>
      )}
    </Modale>
  )
}

// ---------------------------------------------------------------- Devis émis

function Emis({ d }: { d: DevisDetail }) {
  const nav = useNavigation()
  const jour = dateLocale(new Date())
  const { enCours, lancer } = useAction()
  const [ouvert, setOuvert] = useState<'accepter' | 'refuser' | 'rouvrir' | 'corriger' | 'dupliquer' | null>(null)
  const [retrait, setRetrait] = useState<SorteRetrait | null>(null)
  const aller = (action: () => Promise<DevisDetail>) => async () => { const n = await action(); setOuvert(null); nav.aller({ ecran: 'devis', id: n.id }) }
  const retenus = choixRetenus(d.lignes)
  const choisis = sectionsDevis(d.lignes).filter((s) => s.index !== null && retenus.has(s.index)).map((s) => s.nom)
  const enPreparation = d.remplacePar?.statut === 'brouillon'
  return (
    <Partage droite={<Apercu titre="Aperçu du devis" lire={() => lecture.pdfDevis(d.id)} version="emis" />} gauche={<>
      <Entete retour="Retour" titre={<>{d.nom} <EtatDevis devis={d} aujourdhui={jour} /></>} sous={<SousTitre d={d} />} />
      {d.remplacePar && <p className="bandeau">{enPreparation ? 'Une nouvelle version est en préparation' : 'Remplacé'} : <button type="button" className="lien" onClick={() => nav.aller({ ecran: 'devis', id: d.remplacePar!.id })}>{d.remplacePar.nom}</button></p>}
      {d.corrige && <p className="bandeau">Remplace <button type="button" className="lien" onClick={() => nav.aller({ ecran: 'devis', id: d.corrige!.id })}>{d.corrige.nom}</button></p>}

      <section className="carte">
        <div className="boutons gauche">
          {d.statut !== 'remplace' && <Bouton principal={d.statut === 'emis'} icone={<Mail size={16} />} disabled={enCours} title="Ouvre un message et montre le PDF à y glisser" onClick={() => void lancer(async () => { await bureau.preparerEmailDevis(d.id); nav.annoncer('Glissez le PDF affiché dans le message, puis envoyez-le.') })}>Envoyer par e-mail</Bouton>}
          <Bouton icone={<Printer size={16} />} onClick={() => void lancer(() => bureau.ouvrirDevis(d.id))}>Ouvrir ou imprimer</Bouton>
          <Bouton icone={<FolderSearch size={16} />} onClick={() => void lancer(() => bureau.montrerDevis(d.id))}>Montrer le fichier</Bouton>
        </div>
        <dl className="faits">
          {d.descriptif && <><dt>Objet</dt><dd>{d.descriptif}</dd></>}
          <dt>Date</dt><dd>{formaterDate(d.date)}</dd>
          {d.valableJusqu && <><dt>Valable jusqu'au</dt><dd>{formaterDate(d.valableJusqu)}</dd></>}
          <dt>{d.statut === 'accepte' ? 'Montant accepté' : 'Total'}</dt><dd className="fort">{d.aPartirDe && 'dès '}{formaterCHF(d.totalCents)}</dd>
          {choisis.length > 0 && <><dt>Choix du client</dt><dd>{choisis.join(', ')}</dd></>}
        </dl>
      </section>

      {d.statut === 'emis' && (
        <section className="carte">
          <h2>Réponse du client</h2>
          {enPreparation ? <p className="vide">La réponse se note sur la nouvelle version, une fois émise. Pour accepter celle-ci, supprimez d'abord le brouillon.</p> : (
            <div className="boutons gauche">
              <Bouton principal icone={<Check size={16} />} onClick={() => setOuvert('accepter')}>Accepté…</Bouton>
              <Bouton icone={<X size={16} />} onClick={() => setOuvert('refuser')}>Refusé</Bouton>
            </div>
          )}
        </section>
      )}
      {(d.statut === 'accepte' || d.statut === 'refuse') && (
        <section className="carte">
          <h2>{d.statut === 'accepte' ? 'Accepté' : 'Refusé'} le {formaterDate(d.decideLe)}</h2>
          {d.statut === 'accepte' && <p>{d.factureSur ? <>Repris sur <button type="button" className="lien" onClick={() => nav.aller({ ecran: 'piece', id: d.factureSur!.id })}>{d.factureSur.nom}</button>.</>
            : d.facturation === 'forfait' ? 'Ses lignes seront reprises sur la facture finale du projet.' : 'Devis indicatif : les heures réelles du projet sont facturées.'}</p>}
          <div className="boutons gauche">
            {d.projetId !== null && d.statut === 'accepte' && <Bouton principal onClick={() => nav.aller({ ecran: 'projet', id: d.projetId! })}>Voir le projet</Bouton>}
            {!d.factureSur && <Bouton onClick={() => setOuvert('rouvrir')}>Annuler cette réponse</Bouton>}
          </div>
        </section>
      )}
      <section className="carte">
        <h2>Repartir de ce devis</h2>
        <div className="boutons gauche">
          {(d.statut === 'emis' || d.statut === 'refuse') && !enPreparation && <Bouton onClick={() => setOuvert('corriger')}>Créer une nouvelle version</Bouton>}
          <Bouton icone={<Copy size={16} />} onClick={() => setOuvert('dupliquer')}>Copier vers un nouveau devis</Bouton>
        </div>
      </section>
      {d.statut !== 'remplace' && (
        <section className="carte">
          <h2>Une erreur ?</h2>
          <div className="boutons gauche">
            <Bouton onClick={() => setRetrait('brouillon')}>Remettre en brouillon</Bouton>
            <Bouton icone={<Trash2 size={16} />} onClick={() => setRetrait('suppression')}>Supprimer</Bouton>
          </div>
        </section>
      )}
      {retrait && <Retrait objet="devis" id={d.id} nom={d.nom} sorte={retrait} onFermer={() => setRetrait(null)} />}

      {ouvert === 'accepter' && <Acceptation d={d} onFermer={() => setOuvert(null)} />}
      {ouvert === 'refuser' && <Confirmer titre={`${d.nom} est refusé ?`} bouton="Noter le refus" onNon={() => setOuvert(null)} onOui={async () => { await ecriture.refuserDevis(d.id, jour); setOuvert(null) }}
        texte={<p>Il reste dans la liste. Vous pourrez annuler cette réponse ou préparer une nouvelle version.</p>} />}
      {ouvert === 'rouvrir' && <Confirmer titre="Annuler la réponse du client ?" bouton="Remettre en attente" onNon={() => setOuvert(null)} onOui={async () => { await ecriture.rouvrirDevis(d.id); setOuvert(null) }}
        texte={<p>{d.nom} redevient en attente.{d.statut === 'accepte' && ' Le projet, ses heures et ses acomptes restent en place, mais ce devis ne sera plus à facturer.'}</p>} />}
      {ouvert === 'corriger' && <Confirmer titre={`Nouvelle version de ${d.nom} ?`} bouton="Préparer la version" onNon={() => setOuvert(null)} onOui={aller(() => ecriture.corrigerDevis(d.id))}
        texte={<p>Une copie modifiable est préparée. {d.nom} reste valable jusqu'à l'émission de la nouvelle version, puis il est conservé comme remplacé.</p>} />}
      {ouvert === 'dupliquer' && <Duplication d={d} onFermer={() => setOuvert(null)} />}
    </>} />
  )
}

function Duplication({ d, onFermer }: { d: DevisDetail; onFermer: () => void }) {
  const nav = useNavigation()
  const { donnees: clients } = useDonnees(lecture.clients, [])
  const [clientId, setClientId] = useState(d.clientId)
  const { enCours, lancer } = useAction()
  if (!clients) return null
  return (
    <Modale titre={`Copier ${d.nom}`} onFermer={onFermer} actions={<>
      <Bouton onClick={onFermer}>Annuler</Bouton>
      <Bouton principal disabled={enCours} onClick={() => void lancer(async () => { const n = await ecriture.dupliquerDevis(d.id, clientId); nav.aller({ ecran: 'devis', id: n.id }) })}>Créer la copie</Bouton>
    </>}>
      <Champ libelle="Client du nouveau devis" aide={clientId === d.clientId ? undefined : 'Le lieu, le client final et la référence seront à remplir'}>
        <Choix options={clients.filter((c) => !c.archive || c.id === d.clientId).map((c) => ({ valeur: c.id, nom: c.nom, detail: c.localite }))} valeur={clientId} onChange={setClientId} />
      </Champ>
    </Modale>
  )
}

function Acceptation({ d, onFermer }: { d: DevisDetail; onFermer: () => void }) {
  const nav = useNavigation()
  const { donnees: projets } = useDonnees(lecture.projets, [])
  const sections = sectionsDevis(d.lignes)
  const variantes = sections.filter((s) => s.choix === 'variante')
  const options = sections.filter((s) => s.choix === 'option')
  const [date, setDate] = useState(dateLocale(new Date()))
  const [variante, setVariante] = useState<number | null>(variantes.length === 1 ? variantes[0]!.index : null)
  const [choisies, setChoisies] = useState<ReadonlySet<number>>(new Set())
  const [facturation, setFacturation] = useState<ModeFacturation>('forfait')
  const [projetId, setProjetId] = useState<number | null>(d.projetId)
  const [acompte, setAcompte] = useState(d.acomptePourcent > 0)
  const { enCours, lancer } = useAction()
  if (!projets) return null
  const retenues = new Set([...(variante === null ? [] : [variante]), ...choisies])
  const complet = variantes.length === 0 || variante !== null
  const total = totauxRetenus(d, retenues).total
  const siens = projets.filter((p) => p.clientId === d.clientId && !p.archive)
  const accepter = () => lancer(async () => {
    const r = await ecriture.accepterDevis(d.id, { date, retenues: [...retenues], facturation, projetId, preparerAcompte: acompte && d.acomptePourcent > 0 })
    nav.aller(r.acompteId === null ? { ecran: 'projet', id: r.projetId } : { ecran: 'piece', id: r.acompteId }, r.avertissements.length
      ? { texte: r.avertissements.join(' '), erreur: true }
      : { texte: `${d.nom} est accepté. ${r.acompteId === null ? 'Voici son projet.' : "La demande d'acompte est prête à vérifier."}` })
  })
  return (
    <Modale titre={`${d.nom} est accepté`} onFermer={onFermer} actions={<>
      <Bouton onClick={onFermer}>Annuler</Bouton><Bouton principal disabled={enCours || !complet || !date} onClick={() => void accepter()}>Enregistrer l'accord</Bouton>
    </>}>
      {variantes.length > 0 && (
        <fieldset className="champ bloc"><legend className="libelle">Variante retenue</legend>
          <ul className="coches">{variantes.map((v) => (
            <li key={v.index}><label className="case"><input type="radio" name="variante" checked={variante === v.index} onChange={() => setVariante(v.index)} /><span>{v.nom}</span><span /><span className="nombre">{formaterMontant(v.montant)}</span></label></li>))}
          </ul></fieldset>
      )}
      {options.length > 0 && (
        <fieldset className="champ bloc"><legend className="libelle">Options retenues</legend>
          <ul className="coches">{options.map((o) => (
            <li key={o.index}><label className="case"><input type="checkbox" checked={choisies.has(o.index!)} onChange={(e) => setChoisies((s) => { const n = new Set(s); if (e.target.checked) n.add(o.index!); else n.delete(o.index!); return n })} /><span>{o.nom}</span><span /><span className="nombre">{formaterMontant(o.montant)}</span></label></li>))}
          </ul></fieldset>
      )}
      <div className="grille">
        <Champ libelle="Accord reçu le"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
        <Champ libelle="Facturation"><select value={facturation} onChange={(e) => setFacturation(e.target.value as ModeFacturation)}><option value="forfait">Au prix du devis</option><option value="heures">Selon les heures réelles</option></select></Champ>
        <Champ libelle="Projet" large>
          {d.projetId !== null ? <input type="text" disabled value={d.projetNom ?? ''} /> : (
            <select value={projetId ?? ''} onChange={(e) => setProjetId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Créer le projet « {d.descriptif || d.nom} »</option>{siens.map((p) => <option key={p.id} value={p.id}>Ajouter à : {nomProjet(p)}</option>)}
            </select>)}
        </Champ>
      </div>
      {d.acomptePourcent > 0 && <div className="cases"><label className="case"><input type="checkbox" checked={acompte} onChange={(e) => setAcompte(e.target.checked)} />
        Préparer la demande d'acompte de {formaterQuantite(d.acomptePourcent * 10)} %{complet && `, soit ${formaterCHF(partPourcent(total, d.acomptePourcent))}`}</label></div>}
      <p className="total-modale">{complet ? <>Montant accepté : <strong>{formaterCHF(total)}</strong></> : 'Choisissez la variante retenue.'}</p>
    </Modale>
  )
}
