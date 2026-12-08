import { createHash, randomUUID } from 'node:crypto'
import { CreateOfflineAccountSchema, type Account } from '@shared/accounts'
import { UserFacingError } from '../app/errors'
import { log } from '../app/logger'
import { transaction, type Database } from '../persistence/database'

interface Row {
  id: string
  type: Account['type']
  username: string
  uuid: string
  active: number
  created_at: number
}

const toAccount = (r: Row): Account => ({ id: r.id, type: r.type, username: r.username, uuid: r.uuid, active: r.active === 1, createdAt: r.created_at })

/**
 * The UUID Minecraft servers in offline mode derive for a name: name-based (v3) UUID of
 * "OfflinePlayer:<name>". It is a LOCAL identity only and says nothing about account ownership.
 */
export function offlineUuid(username: string): string {
  const bytes = createHash('md5').update(`OfflinePlayer:${username}`).digest()
  bytes[6] = (bytes[6]! & 0x0f) | 0x30
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export class AccountRepository {
  constructor(private readonly db: Database) {}

  list(): Account[] {
    return (this.db.prepare('SELECT * FROM accounts ORDER BY created_at').all() as unknown as Row[]).map(toAccount)
  }

  getActive(): Account | null {
    const row = this.db.prepare('SELECT * FROM accounts WHERE active = 1').get() as Row | undefined
    return row ? toAccount(row) : null
  }

  createOffline(input: unknown): Account {
    const { username } = CreateOfflineAccountSchema.parse(input)
    const id = randomUUID()
    const first = this.list().length === 0
    try {
      this.db
        .prepare('INSERT INTO accounts (id, type, username, uuid, active, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, 'offline', username, offlineUuid(username), first ? 1 : 0, Date.now())
    } catch (error) {
      if (String(error).includes('UNIQUE')) throw new UserFacingError(`An offline profile named "${username}" already exists`)
      throw error
    }
    log.info('account.offline_created', { id })
    return this.get(id)
  }

  setActive(id: string): void {
    this.get(id)
    transaction(this.db, () => {
      this.db.prepare('UPDATE accounts SET active = 0 WHERE active = 1').run()
      this.db.prepare('UPDATE accounts SET active = 1 WHERE id = ?').run(id)
    })
  }

  /** Removes the account; if it was active, the oldest remaining account becomes active. */
  remove(id: string): void {
    const account = this.get(id)
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id)
      if (account.active) {
        const next = this.db.prepare('SELECT id FROM accounts ORDER BY created_at LIMIT 1').get() as { id: string } | undefined
        if (next) this.db.prepare('UPDATE accounts SET active = 1 WHERE id = ?').run(next.id)
      }
    })
  }

  get(id: string): Account {
    const row = this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new UserFacingError('Account not found')
    return toAccount(row)
  }
}
