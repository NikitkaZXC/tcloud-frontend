import { expect, it } from 'vitest'
import template from '../docker/nginx.conf.template?raw'

it('resolves the backend again at runtime, so a recreated container is found', () => {
  expect(template).toMatch(/^ {4}resolver 127\.0\.0\.11 valid=10s ipv6=off;$/m)
  expect(template).toMatch(/^ {4}set \$api \$\{API_UPSTREAM\};$/m)
  const targets = [...template.matchAll(/proxy_pass\s+([^;]+);/g)].map((match) => match[1])
  expect(new Set(targets)).toEqual(new Set(['$api']))
})
