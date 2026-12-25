import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const workspaces = sqliteTable('workspaces', {
  id: text().primaryKey(),
  revision: integer().notNull(),
  data: text().notNull(),
})
