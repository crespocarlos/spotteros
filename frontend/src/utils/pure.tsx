import { Component, type ComponentType, h, type JSX } from 'preact'

const same = (a: object, b: object): boolean => {
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => Object.is(x[k], y[k]))
}

/**
 * A component that re-renders only when a prop changed (shallow compare): `memo` without
 * `preact/compat`. Hand it stable props (callbacks created once), or it never skips.
 */
export const pure = <P extends object>(Inner: ComponentType<P>): ((props: P) => JSX.Element) => {
  class Pure extends Component<P> {
    override shouldComponentUpdate(next: P): boolean {
      return !same(this.props, next)
    }
    override render(): JSX.Element {
      return h(Inner as ComponentType<object>, this.props)
    }
  }
  return Pure as unknown as (props: P) => JSX.Element
}
