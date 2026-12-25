import { passwordHash, randomToken } from '../worker/http.js'

const password = randomToken()
const salt = randomToken()
console.log('Owner password — save in your password manager\n' + password)
console.log('\nLICENSIFY_OWNER_PASSWORD_HASH\n' + salt + ':' + await passwordHash(password, salt))
console.log('\nCONSOLE_VAULT_KEY — save once for this deployment\n' + randomToken())
