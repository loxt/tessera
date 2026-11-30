import { literal, quoteIdent } from '@shared/dml'
import type { CellValue, Engine, TableInfo } from '@shared/model'

export interface FkTarget {
  title: string
  schema: string
  table: string
  /** filter that selects the referenced row */
  where: string
}

/** Where a cell of `column` leads when the column is a single-column foreign key of `info` and has a value. */
export function fkTarget(info: TableInfo | null, column: string, value: CellValue | undefined, engine: Engine): FkTarget | undefined {
  const fk = info?.foreignKeys.find((f) => f.columns.length === 1 && f.columns[0] === column)
  if (!fk || value === null || value === undefined) return undefined
  return {
    title: `Go to ${fk.refTable} (${fk.refColumns[0]} = ${typeof value === 'object' ? '…' : String(value)})`,
    schema: fk.refSchema,
    table: fk.refTable,
    where: `${quoteIdent(fk.refColumns[0], engine)} = ${literal(value, engine)}`
  }
}
