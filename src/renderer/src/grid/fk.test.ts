import { describe, expect, it } from 'vitest'
import type { TableInfo } from '@shared/model'
import { fkTarget } from './fk'

const info: TableInfo = {
  schema: 'supplier',
  name: 'sku_supplier',
  kind: 'table',
  columns: [],
  primaryKey: ['id'],
  foreignKeys: [
    { name: 'fk_sku', columns: ['sku_id'], refSchema: 'public', refTable: 'sku', refColumns: ['id'] },
    { name: 'fk_pair', columns: ['a', 'b'], refSchema: 'public', refTable: 'pair', refColumns: ['a', 'b'] }
  ],
  indexes: []
}

describe('fkTarget', () => {
  it('points a foreign key value at the referenced row', () => {
    expect(fkTarget(info, 'sku_id', 287844, 'postgres')).toEqual({
      title: 'Go to sku (id = 287844)',
      schema: 'public',
      table: 'sku',
      where: '"id" = 287844'
    })
  })

  it('quotes text values for the engine', () => {
    expect(fkTarget(info, 'sku_id', "o'neil", 'mysql')?.where).toBe("`id` = 'o''neil'")
  })

  it('has nothing to follow for NULL, a missing value or a column without a foreign key', () => {
    expect(fkTarget(info, 'sku_id', null, 'postgres')).toBeUndefined()
    expect(fkTarget(info, 'sku_id', undefined, 'postgres')).toBeUndefined()
    expect(fkTarget(info, 'cost_price', 10, 'postgres')).toBeUndefined()
  })

  it('skips composite foreign keys: one cell does not identify the referenced row', () => {
    expect(fkTarget(info, 'a', 1, 'postgres')).toBeUndefined()
  })

  it('has nothing to follow before the table is known', () => {
    expect(fkTarget(null, 'sku_id', 1, 'postgres')).toBeUndefined()
  })
})
