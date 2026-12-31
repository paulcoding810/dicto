// The popup lives inside other sites' pages, where rem follows their root font size
// (often 62.5%), so its CSS is converted to pixels; the app pages keep rem.
const popupInPixels = () => ({
  postcssPlugin: 'popup-in-pixels',
  Declaration(declaration) {
    if (!/popup\.css(\?|$)/.test(declaration.source?.input.file ?? '')) return
    if (!declaration.value.includes('rem')) return
    declaration.value = declaration.value.replace(
      /(-?\d*\.?\d+)rem\b/g,
      (match, number) => `${Number((Number(number) * 16).toFixed(3))}px`,
    )
  },
})
popupInPixels.postcss = true

export default {
  plugins: [
    (await import('tailwindcss')).default,
    (await import('autoprefixer')).default,
    popupInPixels,
  ],
}
