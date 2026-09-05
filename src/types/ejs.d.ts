/**
 * Only the slice of ejs the tests touch. Declared locally rather than adding
 * @types/ejs, so the dependency list stays exactly what the spec asked for.
 * Express loads ejs through its own view engine and never needs these types.
 */
declare module 'ejs' {
  export interface Options {
    filename?: string;
    cache?: boolean;
    [key: string]: unknown;
  }

  export type TemplateFunction = (data?: Record<string, unknown>) => string;

  export function compile(template: string, options?: Options): TemplateFunction;
  export function render(template: string, data?: Record<string, unknown>, options?: Options): string;

  const ejs: {
    compile: typeof compile;
    render: typeof render;
  };
  export default ejs;
}
