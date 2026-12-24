import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { MIGRATIONS } from './migrations'

/** Erreur destinée à l'utilisateur : son message est affiché tel quel. */
export class ErreurMetier extends Error {}

const BOOLEENS = new Set([
  'archive', 'joindreHeures', 'montrerNc', 'baseHeures', 'modifiee', 'facturee', 'verrouillee', 'pdfPresent', 'retenu', 'signature',
])

const enCamel = (nom: string) => nom.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
const enSnake = (nom: string) => nom.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

type Valeur = string | number | boolean | null | undefined

function versSql(v: Valeur): SQLInputValue {
  return typeof v === 'boolean' ? Number(v) : (v ?? null)
}

/** Accès à SQLite : colonnes en snake_case dans la base, objets en camelCase dans le code. */
export class Base {
  readonly db: DatabaseSync
  private profondeur = 0

  constructor(fichier: string) {
    this.db = new DatabaseSync(fichier)
    try {
      this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;')
    } catch (e) {
      // Fichier illisible : sans cela, Windows le garderait verrouillé.
      this.db.close()
      throw e
    }
  }

  get version(): number {
    return (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  }

  /**
   * Fait une à une toutes les étapes qui manquent, quel que soit le nombre de versions sautées. Une étape et son
   * numéro sont enregistrés ensemble : après une coupure, la suite reprend à la bonne. `jusqua` ne sert qu'aux tests.
   */
  migrer(jusqua = MIGRATIONS.length): void {
    if (this.version > MIGRATIONS.length)
      throw new ErreurMetier('Ces données viennent d’une version plus récente du logiciel. Installez la dernière version.')
    for (let v = this.version; v < jusqua; v++) {
      this.transaction(() => {
        this.db.exec(MIGRATIONS[v]!)
        this.db.exec(`PRAGMA user_version = ${v + 1}`)
      })
    }
  }

  toutes<T>(sql: string, ...params: Valeur[]): T[] {
    return this.db.prepare(sql).all(...params.map(versSql)).map((ligne) => {
      const objet: Record<string, unknown> = {}
      for (const [cle, valeur] of Object.entries(ligne)) {
        const nom = enCamel(cle)
        objet[nom] = BOOLEENS.has(nom) ? Boolean(valeur) : valeur
      }
      return objet as T
    })
  }

  une<T>(sql: string, ...params: Valeur[]): T | undefined {
    return this.toutes<T>(sql, ...params)[0]
  }

  executer(sql: string, ...params: Valeur[]): number {
    return Number(this.db.prepare(sql).run(...params.map(versSql)).changes)
  }

  inserer(table: string, valeurs: Record<string, Valeur>): number {
    const cles = Object.keys(valeurs)
    const sql = `INSERT INTO ${table} (${cles.map(enSnake).join(', ')}) VALUES (${cles.map(() => '?').join(', ')})`
    return Number(this.db.prepare(sql).run(...Object.values(valeurs).map(versSql)).lastInsertRowid)
  }

  modifier(table: string, id: number, valeurs: Record<string, Valeur>): void {
    const cles = Object.keys(valeurs)
    const n = this.executer(
      `UPDATE ${table} SET ${cles.map((c) => `${enSnake(c)} = ?`).join(', ')} WHERE id = ?`,
      ...Object.values(valeurs), id,
    )
    if (n === 0) throw new ErreurMetier("Cet élément n'existe plus.")
  }

  /** Tout passe, ou rien. Les appels imbriqués rejoignent la transaction en cours. */
  transaction<T>(action: () => T): T {
    if (this.profondeur > 0) return action()
    this.db.exec('BEGIN IMMEDIATE')
    this.profondeur++
    try {
      const resultat = action()
      this.db.exec('COMMIT')
      return resultat
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    } finally {
      this.profondeur--
    }
  }

  fermer(): void {
    this.db.close()
  }
}

export interface Contexte {
  base: Base
  /** Dossier des données du logiciel. */
  dossier: string
  /** Pendant un essai : le dossier hors duquel rien n'est écrit. */
  essai?: string
  /** Date du jour, remplaçable dans les tests. */
  aujourdhui: () => string
}

/** Historique : ce qui a été émis, corrigé, payé ou supprimé, et quand. */
export function noter(ctx: Contexte, objet: string, objetId: number, action: string, detail: unknown = {}): void {
  ctx.base.inserer('journal', {
    quand: new Date().toISOString(), objet, objetId, action, detail: JSON.stringify(detail),
  })
}
