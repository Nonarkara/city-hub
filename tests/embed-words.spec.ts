import { expect, test } from '@playwright/test'
import { PLAIN, embedLang, say } from '../src/lib/embed-words'

test('the embed speaks Thai or Chinese only when asked', () => {
  expect([embedLang('?lang=th'), embedLang('?lang=zh-Hans'), embedLang('?lang=fr'), embedLang('')]).toEqual(['th', 'zh', 'en', 'en'])
  expect(say('en', 'In {n} min', { n: 4 })).toBe('In 4 min')
  expect(say('zh', 'In {n} min', { n: 4 })).toBe('4 分钟内')
  expect(say('th', 'Heights for {a} of {b} buildings ({c} estimated), the rest flat.', { a: 2, b: 9, c: 0 })).toContain('2 จาก 9')
  // Nothing missing turns into a blank.
  expect(say('th', '73')).toBe('73')
})

test('every plain figure name has Thai and Chinese', () => {
  for (const name of Object.values(PLAIN)) for (const lang of ['th', 'zh'] as const) expect(say(lang, name), name).not.toBe(name)
})
