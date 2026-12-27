import { expect, test } from '@playwright/test'
import { PLAIN, WORDS, embedLang, say } from '../src/lib/embed-words'

test('the embed speaks another language only when asked', () => {
  expect([embedLang('?lang=th'), embedLang('?lang=zh-Hans'), embedLang('?lang=fr'), embedLang('')]).toEqual(['th', 'zh', 'en', 'en'])
  expect(say('en', 'In {n} min', { n: 4 })).toBe('In 4 min')
  expect(say('zh', 'In {n} min', { n: 4 })).toBe('4 分钟内')
  expect(say('th', 'Heights for {a} of {b} buildings ({c} estimated), the rest flat.', { a: 2, b: 9, c: 0 })).toContain('2 จาก 9')
  // Nothing missing turns into a blank.
  expect(say('th', '73')).toBe('73')
})

test('every word has all five languages, with the same blanks to fill', () => {
  const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join()
  for (const lang of ['th', 'zh', 'ja', 'ko', 'vi'] as const) {
    expect(embedLang(`?lang=${lang}`)).toBe(lang)
    for (const name of Object.values(PLAIN)) expect(WORDS[name], name).toBeTruthy()
    for (const key of Object.keys(WORDS)) {
      const word = say(lang, key)
      expect(word, `${lang} ${key}`).toBeTruthy()
      // Only a unit, a brand or '2 × 2 km' may read the same as the English.
      if (/[a-z]{3}/i.test(key.replace(/\{\w+\}|km/g, ''))) expect(word, `${lang} ${key}`).not.toBe(key)
      expect(blanks(word), `${lang} ${key}`).toBe(blanks(key))
    }
  }
})
