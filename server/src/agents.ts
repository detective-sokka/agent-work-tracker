// Manage agent tokens: node src/agents.ts add <name> | list | remove <name>
import { dbPath } from './config.ts'
import { openStore } from './store.ts'

const [command, ...rest] = process.argv.slice(2)
const name = rest.join(' ').trim()
const store = openStore(dbPath)

const fail = (message: string) => {
  console.error(message)
  process.exitCode = 1
}

if (command === 'add' && name) {
  if (name.length > 50) fail('Use a name of 50 characters or fewer.')
  else {
    const token = store.addAgent(name)
    if (token) console.log(`Token for ${name} (shown only once, keep it secret):\n${token}`)
    else fail(`There is already an agent called ${name}. Remove it first to get a new token.`)
  }
} else if (command === 'list') {
  const agents = store.listAgents()
  for (const a of agents) console.log(`${a.name}  (added ${new Date(a.createdAt).toISOString()})`)
  if (agents.length === 0) console.log('No agents yet.')
} else if (command === 'remove' && name) {
  if (store.removeAgent(name)) console.log(`Removed ${name}. Its token no longer works.`)
  else fail(`There is no agent called ${name}.`)
} else {
  fail('Usage: agents add <name> | list | remove <name>')
}

store.close()
