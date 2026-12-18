import { ColumnOptions } from 'typeorm';

/** Atajos de columnas compartidas por las entidades. */
export const jsonbObject: ColumnOptions = { type: 'jsonb', default: () => "'{}'" };
export const jsonbArray: ColumnOptions = { type: 'jsonb', default: () => "'[]'" };
export const timestamptz = (nullable = false): ColumnOptions => ({ type: 'timestamptz', nullable });
export const money: ColumnOptions = { type: 'numeric', precision: 10, scale: 2 };

/** bigint de Postgres llega como string: importes en unidades menores caben en number (< 2^53). */
export const bigintNumber = {
  to: (v: number | null | undefined) => v,
  from: (v: string | null) => (v === null || v === undefined ? v : Number(v)),
};
export const minor = (nullable = false, def: number | null = 0): ColumnOptions => ({
  type: 'bigint',
  nullable,
  ...(def === null ? {} : { default: def }),
  transformer: bigintNumber,
});
