import { describe, expect, test } from 'vitest'
import { arrondir, formaterMontant, formaterQuantite, lireMontant, lireQuantite, partPourcent, totalLigne } from '../src/commun/argent'
import { ajouterJours, estDate, formaterDate, joursEntre, lundiDe, semaineIso } from '../src/commun/dates'
import { lireDuree } from '../src/commun/duree'
import { erreurIban } from '../src/commun/iban'
import { calculerTotaux } from '../src/commun/pieces'
import { IBAN_EXEMPLE } from './aide'

describe('argent', () => {
  test('lit ce qui se tape à la main', () => {
    expect(lireMontant('1234.5')).toBe(123450)
    expect(lireMontant('1’234,50 CHF')).toBe(123450)
    expect(lireMontant("3'870.–")).toBe(387000)
    expect(lireMontant('1\u00a0410,50')).toBe(141050)
    expect(lireMontant('-90')).toBe(-9000)
    expect(lireMontant('0,05')).toBe(5)
    expect(lireMontant('.5')).toBe(50)
  })
  test('refuse ce qui est ambigu plutôt que de deviner', () => {
    for (const t of ['', 'abc', '1.234', '1,2,3', '12.345,6', '-', '.', '1e5']) expect(lireMontant(t), t).toBeNull()
    expect(lireQuantite('1.2345')).toBeNull()
  })
  test('relit exactement ce qui est affiché', () => {
    for (const c of [0, 5, 99, 100, 123456789, -141050]) expect(lireMontant(formaterMontant(c))).toBe(c)
    for (const q of [0, 250, 1750, 12000, -500, 1234567]) expect(lireQuantite(formaterQuantite(q))).toBe(q)
  })
  test('calcule sans erreur de virgule', () => {
    expect(totalLigne(2750, 9000)).toBe(24750)
    expect(totalLigne(1005, 100)).toBe(101)
    expect(totalLigne(-1005, 100)).toBe(-101)
    expect(partPourcent(1308500, 500)).toBe(65425)
  })
  test('arrondit au plus proche, dans les deux sens', () => {
    expect(arrondir(12342, '5ct')).toBe(12340)
    expect(arrondir(12343, '5ct')).toBe(12345)
    expect(arrondir(12350, '1fr')).toBe(12400)
    expect(arrondir(-12343, '5ct')).toBe(-12345)
    expect(arrondir(12343, 'aucun')).toBe(12343)
    expect(Object.is(arrondir(-1, '1fr'), 0)).toBe(true)
  })
})

describe('durées', () => {
  test.each([
    ['', 0], ['3', 3000], ['3,5', 3500], ['3.25', 3250], ['.5', 500], ['3h30', 3500], ['3:15', 3250], ['2h', 2000],
    ['6-7/930-12', 3500], ['7-12 / 13-17h30', 9500], ['6h30-7h', 500], ['0930–1200', 2500], ['8.15-9.00', 750], ['7-12+13-17', 9000],
  ])('« %s » = %i millièmes', (texte, attendu) => expect(lireDuree(texte)).toBe(attendu))
  test.each(['abc', '12-7', '6-7-8', '7-', '-3', '6-25', '9h75', '930-975', '1,2,3', '7-7'])('refuse « %s »', (t) => expect(lireDuree(t)).toBeNull())
})

describe('dates', () => {
  test('semaines ISO, y compris au changement d’année', () => {
    expect(semaineIso('2026-12-23')).toEqual({ annee: 2026, semaine: 52 })
    expect(semaineIso('2027-01-01')).toEqual({ annee: 2026, semaine: 53 })
    expect(semaineIso('2027-01-04')).toEqual({ annee: 2027, semaine: 1 })
    expect(semaineIso('2024-12-30')).toEqual({ annee: 2025, semaine: 1 })
  })
  test('calculs de jours', () => {
    expect(lundiDe('2026-12-27')).toBe('2026-12-21')
    expect(ajouterJours('2026-12-23', 30)).toBe('2027-01-22')
    expect(ajouterJours('2028-02-28', 1)).toBe('2028-02-29')
    expect(joursEntre('2026-03-28', '2026-03-30')).toBe(2)
    expect(formaterDate('2026-02-01')).toBe('01.02.2026')
    expect(estDate('2026-02-30')).toBe(false)
    expect(estDate('26-02-03')).toBe(false)
    expect(['0026-12-01', '1999-12-31', '2200-01-01', '2000-01-01', '2199-12-31'].map(estDate)).toEqual([false, false, false, true, true])
  })
})

describe('IBAN', () => {
  test('accepte un IBAN ordinaire et explique les refus', () => {
    expect(erreurIban(IBAN_EXEMPLE)).toBeNull()
    expect(erreurIban('')).toMatch(/manque/)
    expect(erreurIban('CH93 0076 2011 6238 5295 8')).toMatch(/faute/)
    expect(erreurIban('DE89 3704 0044 0532 0130 00')).toMatch(/CH ou LI/)
    expect(erreurIban('CH44 3199 9123 0008 8901 2')).toMatch(/QR-IBAN/)
  })
})

test('le total est la somme de ce qui est affiché', () => {
  const t = calculerTotaux({
    lignes: [
      { type: 'titre', origine: 'etape', quantite: 5000, prix: 99999 },
      { type: 'ligne', origine: 'heures', quantite: 10250, prix: 9000 },
      { type: 'ligne', origine: 'libre', quantite: 1000, prix: -5000 },
      { type: 'ligne', origine: 'acompte', quantite: 1000, prix: -30000 },
    ],
    rabaisType: 'pourcent', rabaisValeur: 333, arrondi: '1fr',
  })
  expect(t.sousTotal).toBe(87250)
  expect(t.rabais).toBe(-2905)
  expect(t.sousTotal + t.rabais + t.acomptes + t.arrondi).toBe(t.total)
  expect(t.total).toBe(54300)
})
