import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';

type Schema = Record<string, unknown> & { $defs?: object; definitions?: object };

export const official = <T = Record<string, unknown>>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../official/${name}`, import.meta.url), 'utf8')) as T;

/** Tells whether a value fits a definition in the official schema of a revision. */
export function fits(version: string, definition: string): (value: unknown) => boolean {
  const schema = official<Schema>(`schema-${version}.json`);
  const draft2020 = schema.$defs !== undefined;
  const ajv = new (draft2020 ? Ajv2020 : Ajv)({
    strict: false,
    logger: false,
    validateFormats: false,
  });
  ajv.addSchema(schema, 'mcp');
  const validate = ajv.compile({
    $ref: `mcp#/${draft2020 ? '$defs' : 'definitions'}/${definition}`,
  });
  return (value) => validate(value) === true;
}
