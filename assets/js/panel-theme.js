// Light or dark like the CMS the panel is embedded in, else like the system.
// Panels keep their own colours: the names of Sveltia's change between versions.
export function adoptTheme () {
  const root = document.documentElement
  root.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  try {
    if (window.parent === window || window.parent.location.origin !== location.origin) return
    const parentRoot = window.parent.document.documentElement
    const theme = [parentRoot.dataset.theme, window.parent.getComputedStyle(parentRoot).colorScheme].find(value => value === 'dark' || value === 'light')
    if (theme) root.dataset.theme = theme
  } catch {
    return
  }
  root.dataset.embedded = 'true'
}
