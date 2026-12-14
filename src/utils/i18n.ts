export type LocaleCode = 'zh' | 'en'

/**
 * Create a typed dictionary translator supporting `{key}` placeholder interpolation.
 */
export function createTranslator<Key extends string>(
  dictionaries: Record<LocaleCode, Record<Key, string>>,
  locale: LocaleCode,
): (key: Key, params?: Record<string, string | number>) => string {
  const dict = dictionaries[locale]
  return (key, params) => {
    const template = dict[key] ?? String(key)
    if (!params) return template
    return template.replace(/\{(\w+)\}/g, (_match, token: string) => {
      const value = params[token]
      return value === undefined ? `{${token}}` : String(value)
    })
  }
}
