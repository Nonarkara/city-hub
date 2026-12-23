import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

/** hub.nonarkara.org went blank after a deploy on 23 December 2026: a script
 *  that had not spread yet was answered with index.html, status 200, "keep for
 *  one year". Each of these three alone would have stopped it. */
test('a missing file is a 404, not the home page', () => {
  expect(existsSync('public/404.html')).toBe(true)
})

test('no answer for a code file is kept longer than an hour', () => {
  const rule = /^\/assets\/\*\n\s+Cache-Control: (.+)$/m.exec(readFileSync('public/_headers', 'utf8'))![1]
  expect(rule).not.toContain('immutable')
  expect(Number(/max-age=(\d+)/.exec(rule)![1])).toBeLessThanOrEqual(3600)
})

test('the service worker refuses a web page in place of a script', () => {
  const isAsset = new Function(`${/const isAsset = .+/.exec(readFileSync('public/sw.js', 'utf8'))![0]}; return isAsset`)() as (r: Response) => boolean
  const answer = (type: string, status = 200) => isAsset(new Response('x', { status, headers: { 'content-type': type } }))
  expect(answer('text/html; charset=utf-8')).toBe(false)
  expect(answer('application/javascript')).toBe(true)
  expect(answer('application/javascript', 404)).toBe(false)
})
