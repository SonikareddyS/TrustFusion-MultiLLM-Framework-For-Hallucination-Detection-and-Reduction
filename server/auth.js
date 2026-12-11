import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'

const SECRET_KEY = process.env.JWT_SECRET || 'trust_llm_secret_key_2025_fyp'
const ACCESS_TOKEN_EXPIRE_SECONDS = 60 * 60 * 24

function sha256Hex(password) {
  return crypto.createHash('sha256').update(String(password)).digest('hex')
}

export async function hashPassword(password) {
  const prehashed = sha256Hex(password)
  return bcrypt.hash(prehashed, 10)
}

export async function verifyPassword(plainPassword, hashedPassword) {
  try {
    const prehashed = sha256Hex(plainPassword)
    return await bcrypt.compare(prehashed, hashedPassword)
  } catch {
    return false
  }
}

export function createAccessToken(data) {
  return jwt.sign({ ...data }, SECRET_KEY, {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_EXPIRE_SECONDS,
  })
}

export function decodeToken(token) {
  try {
    return jwt.verify(token, SECRET_KEY, { algorithms: ['HS256'] })
  } catch {
    return {}
  }
}

export function getUserIdFromRequest(req) {
  const auth = req.headers.authorization || ''
  if (auth.startsWith('Bearer ')) {
    const payload = decodeToken(auth.slice(7))
    return payload.sub || null
  }
  return null
}
