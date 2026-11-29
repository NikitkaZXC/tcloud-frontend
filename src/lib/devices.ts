const BROWSERS: [RegExp, string][] = [
  [/YaBrowser\//, 'Yandex Browser'],
  [/Edg(A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]

const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/CrOS/, 'ChromeOS'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/Linux/, 'Linux'],
]

const pick = (ua: string, list: [RegExp, string][]) => list.find(([pattern]) => pattern.test(ua))?.[1]

export function deviceName(ua: string | null): string | null {
  if (!ua) return null
  const browser = pick(ua, BROWSERS)
  const system = pick(ua, SYSTEMS)
  if (browser || system) return [browser, system].filter(Boolean).join(' · ')
  return ua.split(/[\s/]/)[0] || ua
}
