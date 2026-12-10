// Layout assertions for small screens. Each one reads the real, rendered page (computed styles and boxes), so a
// control that wraps, clips, truncates or is too small to tap fails the test with the element named.
import { expect, type Locator, type Page, test } from '@playwright/test'

/** The first words of an element, for a failure message. */
const labelScript = `(el) => {
  const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40)
  const cls = typeof el.className === 'string' ? el.className.split(/\\s+/).slice(0, 3).join('.') : ''
  return el.tagName.toLowerCase() + (cls ? '.' + cls : '') + (text ? ' "' + text + '"' : '')
}`

/** Wait for fonts, sheet and tab transitions to settle before measuring. */
export const settle = async (page: Page): Promise<void> => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(150)
}

/** The page never scrolls sideways: the document is no wider than the window. */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  await settle(page)
  const m = await page.evaluate(() => ({
    scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    inner: window.innerWidth,
  }))
  expect(m.scroll, `document is ${m.scroll}px wide in a ${m.inner}px window`).toBeLessThanOrEqual(
    m.inner,
  )
}

/**
 * Nothing under `locator` is cut off: no text container scrolls (`scrollWidth > clientWidth` where the overflow is
 * hidden or clipped), and no child sticks out of its parent's box or the window sideways. Absolutely positioned and
 * screen-reader-only elements are not layout and are skipped.
 */
export async function expectNoClipping(locator: Locator): Promise<void> {
  const problems = await locator.evaluateAll((roots, labelSrc) => {
    const label = new Function(`return ${labelSrc}`)() as (el: Element) => string
    const out: string[] = []
    const win = window.innerWidth
    const visible = (el: Element): boolean => {
      const r = el.getBoundingClientRect()
      const s = getComputedStyle(el)
      return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'
    }
    for (const root of roots) {
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (!visible(el) || el.closest('[inert], .sr-only')) continue
        // Inside a box that scrolls sideways (a wide chart) is wide on purpose; the box itself is still checked.
        let scrolled = false
        for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX
          if (o === 'auto' || o === 'scroll') scrolled = true
        }
        if (scrolled) continue
        const s = getComputedStyle(el)
        const clips =
          s.overflowX !== 'visible' && s.overflowX !== 'auto' && s.overflowX !== 'scroll'
        // A text container: it has words of its own, so a wider scrollWidth means cut-off text.
        const hasText = [...el.childNodes].some(
          (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '',
        )
        if (hasText && clips && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
          out.push(
            `${label(el)} is clipped: scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`,
          )
        }
        // Absolute and fixed elements are not in the flow; a negative margin is a deliberate full-bleed bar.
        const bleeds = Number.parseFloat(s.marginLeft) < 0 || Number.parseFloat(s.marginRight) < 0
        if (el === root || bleeds || s.position === 'absolute' || s.position === 'fixed') continue
        const r = el.getBoundingClientRect()
        const parent = el.parentElement
        if (r.right > win + 1 || r.left < -1) {
          out.push(
            `${label(el)} sticks out of the window (${Math.round(r.left)} to ${Math.round(r.right)} of ${win})`,
          )
          continue
        }
        if (!parent) continue
        const p = parent.getBoundingClientRect()
        const ps = getComputedStyle(parent)
        if (ps.overflowX === 'auto' || ps.overflowX === 'scroll') continue
        if (r.right > p.right + 1 || r.left < p.left - 1) {
          out.push(
            `${label(el)} sticks out of ${label(parent)} (${Math.round(r.left)} to ${Math.round(r.right)} vs ${Math.round(p.left)} to ${Math.round(p.right)})`,
          )
        }
      }
    }
    return out
  }, labelScript)
  expect(problems, problems.join('\n')).toEqual([])
}

/** Controls that may be narrower than 44 px, with the reason. Height is still 44. */
const WIDTH_EXCEPTIONS = [
  // Seven equal cells in one row on a 320 px screen are about 38 px wide: WCAG 2.5.8 asks 24 px, Apple 44 px high.
  '[role="radiogroup"] > [role="radio"]',
]

/**
 * Every visible button, link, input and select is at least 44 x 44 CSS px (Apple's target size). A checkbox or radio
 * hidden inside its label counts as the label. Exceptions: inline links inside a sentence, and `WIDTH_EXCEPTIONS`
 * (height still 44, width at least 36).
 */
export async function expectTapTargets(page: Page, within?: Locator): Promise<void> {
  await settle(page)
  const scope = within ?? page.locator('body')
  const problems = await scope.evaluateAll(
    (roots, args) => {
      const label = new Function(`return ${args.labelSrc}`)() as (el: Element) => string
      const out: string[] = []
      const selector =
        'button, a[href], input, select, textarea, summary, [role="button"], [role="tab"], [role="radio"], [role="switch"]'
      for (const root of roots) {
        for (const el of root.querySelectorAll<HTMLElement>(selector)) {
          if (el.closest('[inert]') || el.closest('[aria-hidden="true"]')) continue
          const s = getComputedStyle(el)
          if (s.visibility === 'hidden' || s.display === 'none') continue
          let box = el.getBoundingClientRect()
          if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
            const label = el.closest('label')
            if (label) box = label.getBoundingClientRect()
          }
          if (box.width === 0 || box.height === 0) continue
          // An inline link inside a sentence is not a tap target of its own.
          if (el instanceof HTMLAnchorElement && s.display === 'inline') continue
          const exempt = args.widthExceptions.some((sel) => el.matches(sel))
          const minWidth = exempt ? 36 : 43.5
          if (box.height < 43.5 || box.width < minWidth) {
            out.push(`${label(el)} is ${Math.round(box.width)} x ${Math.round(box.height)} px`)
          }
        }
      }
      return out
    },
    { labelSrc: labelScript, widthExceptions: WIDTH_EXCEPTIONS },
  )
  expect(problems, `tap targets under 44 px:\n${problems.join('\n')}`).toEqual([])
}

/** No text is shown with an ellipsis or a line clamp that actually cut something off. */
export async function expectNoTruncation(page: Page, within?: Locator): Promise<void> {
  await settle(page)
  const scope = within ?? page.locator('body')
  const problems = await scope.evaluateAll((roots, labelSrc) => {
    const label = new Function(`return ${labelSrc}`)() as (el: Element) => string
    const out: string[] = []
    for (const root of roots) {
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el.closest('[inert]')) continue
        const s = getComputedStyle(el)
        if (s.display === 'none' || s.visibility === 'hidden') continue
        const ellipsis = s.textOverflow === 'ellipsis' && s.overflowX !== 'visible'
        const lineClamp = s.getPropertyValue('-webkit-line-clamp')
        const clamp = lineClamp !== '' && lineClamp !== 'none'
        if (ellipsis && el.scrollWidth > el.clientWidth + 1) {
          out.push(
            `${label(el)} is truncated with an ellipsis (${el.scrollWidth} > ${el.clientWidth})`,
          )
        } else if (clamp && el.scrollHeight > el.clientHeight + 1) {
          out.push(`${label(el)} is cut by a line clamp (${el.scrollHeight} > ${el.clientHeight})`)
        }
      }
    }
    return out
  }, labelScript)
  expect(problems, problems.join('\n')).toEqual([])
}

/** Every visible text is at least `min` px (the design's smallest text is 12 px). */
export async function expectTextMin(page: Page, min = 12, within?: Locator): Promise<void> {
  await settle(page)
  const scope = within ?? page.locator('body')
  const problems = await scope.evaluateAll(
    (roots, args) => {
      const label = new Function(`return ${args.labelSrc}`)() as (el: Element) => string
      const out: string[] = []
      for (const root of roots) {
        for (const el of root.querySelectorAll<Element>('*')) {
          if (el.closest('[inert]')) continue
          const own = [...el.childNodes].some(
            (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '',
          )
          if (!own) continue
          const s = getComputedStyle(el)
          const r = el.getBoundingClientRect()
          if (s.display === 'none' || s.visibility === 'hidden' || r.width <= 1 || r.height <= 1)
            continue
          const size = Number.parseFloat(s.fontSize)
          if (size < args.min - 0.01) out.push(`${label(el)} is ${size}px`)
        }
      }
      return out
    },
    { labelSrc: labelScript, min },
  )
  expect(problems, `text under ${min}px:\n${problems.join('\n')}`).toEqual([])
}

/** The three checks every screen gets. */
export async function expectSmallScreenReady(page: Page): Promise<void> {
  await expectNoHorizontalOverflow(page)
  await expectTapTargets(page)
  await expectNoTruncation(page)
}

/** Save `e2e/screenshots/<project>/<name>.png` (git-ignored: a review artefact, not a baseline). */
export async function screenshot(
  page: Page,
  name: string,
  options: { fullPage?: boolean } = {},
): Promise<void> {
  await settle(page)
  const project = test.info().project.name
  await page.screenshot({
    path: `e2e/screenshots/${project}/${name}.png`,
    fullPage: options.fullPage ?? false,
  })
}
