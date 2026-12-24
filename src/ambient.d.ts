/**
 * Self-contained ambient type stubs for the plugin's type-only and value
 * imports. The host half is built with a standalone `tsc` that has no view of
 * the DSH desktop's node_modules (the installed desktop packages ship
 * pre-compiled JS without `.d.ts`), so the small surface this plugin actually
 * touches is declared here and erased from the emitted JS.
 *
 * These declarations describe ONLY the graph this plugin relies on:
 *   - `@deepseek-ai/cordis`   : the plugin Context the loader injects.
 *   - `@deepseek-ai/schemastery` : the `Config` schema built host-side (the
 *     desktop's `SettingsForms` reads this schema from the plugin's fiber
 *     runtime) — but only the builders this plugin uses, plus `volatile()`
 *     (the desktop's settings service requires editable fields to be marked
 *     `volatile`, see `@deepseek-ai/dsh-settings` `SettingsForms`).
 *
 * Nothing here reaches the runtime output; the bundled plugin imports the real
 * `@deepseek-ai/cordis` / `@deepseek-ai/schemastery` from the host at runtime.
 */

declare module '@deepseek-ai/schemastery' {
  export namespace Schemastery {
    /** Static constructor and the builder methods this plugin uses. */
    interface Static {
      <O = any, I = any>(options?: Partial<Schema<O, I>>): Schema<O, I>
      new <O = any, I = any>(options?: Partial<Schema<O, I>>): Schema<O, I>
      object<X extends Record<string, any>>(dict: X): Schema<any>
      string(): Schema<string>
      number(): Schema<number>
      natural(): Schema<number>
      boolean(): Schema<boolean>
      array<X>(inner: X): Schema<any[]>
      dict<X>(inner: X): Schema<Record<string, any>>
      union<X>(list: readonly X[]): Schema<any>
      /** Accept exactly one constant (literal) value. */
      const<const T>(value: T): Schema<T>
      any<O = any>(): Schema<O>
      [key: string]: unknown
    }
  }

  /** Callable schema instance: `schema(value)` validates, instance methods build. */
  export interface Schemastery<S = any, T = S> {
    (data?: S | null, options?: unknown): T
    new (data?: S | null, options?: unknown): T
    toJSON(): unknown
    toString(inline?: boolean): string
    '~standard': unknown
    validate(value: unknown): unknown
    required(value?: boolean): Schemastery<S, T>
    hidden(value?: boolean): Schemastery<S, T>
    loose(value?: boolean): Schemastery<S, T>
    role(text: string): Schemastery<S, T>
    link(link: string): Schemastery<S, T>
    default(value: T): Schemastery<S, T>
    comment(text: string): Schemastery<S, T>
    description(text: string): Schemastery<S, T>
    disabled(value?: boolean): Schemastery<S, T>
    collapse(value?: boolean): Schemastery<S, T>
    pattern(regexp: RegExp): Schemastery<S, T>
    max(value: number): Schemastery<S, T>
    min(value: number): Schemastery<S, T>
    step(value: number): Schemastery<S, T>
    /** Desktop settings: mark this field as editable (writable) in the auto-form. */
    volatile(value?: boolean): Schemastery<S, T>
    [key: string]: unknown
  }

  /** The schema type (used as `z<MyType>`). */
  export type Schema<S = any, T = S> = Schemastery<S, T>

  declare const Schema: Schemastery.Static & { prototype: Schema }
  export default Schema
}

declare module '@deepseek-ai/cordis' {
  /** Minimal shape of a Cordis plugin context for this plugin's erased type-import. */
  export interface Context {
    inject<T>(keys: readonly string[], callback: (ctx: any) => T): T | void
    get<T = any>(name: string): T | undefined
    /** Run `callback` as a scoped effect; a returned disposer runs on teardown. */
    effect<T>(callback: () => T, label?: string): T | void
    on?: (...args: any[]) => unknown
    root?: any
    logger?: any
    /** The plugin's own resolved row config. */
    fiber?: {
      config?: any
      [key: string]: unknown
    }
    settings?: any
    tools?: any
    subagents?: any
    /** The skill registry (`@deepseek-ai/dsh-skill`), when the deployment mounts it. */
    skills?: {
      register?: (skill: Record<string, unknown>) => () => void
      [key: string]: unknown
    }
    [key: string]: unknown
  }
}
