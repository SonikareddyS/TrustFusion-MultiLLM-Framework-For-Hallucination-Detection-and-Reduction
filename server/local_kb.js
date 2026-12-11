import fs from 'node:fs'
import crypto from 'node:crypto'

const CUSTOM_KB_FILE = '/tmp/trustfusion-custom-kb.json'

export const BUILTIN_KNOWLEDGE_BASE = [
  {
    id: 'kb-relativity-speed-of-light',
    title: 'Speed of Light & Special Relativity (NIST / Wikipedia Reference)',
    source_tag: 'Physics Reference',
    url: 'https://en.wikipedia.org/wiki/Speed_of_light',
    provider: 'local_faiss',
    is_custom: false,
    created_at: '2026-01-01T00:00:00.000Z',
    text: (
      'The speed of light in vacuum, commonly denoted c, is a universal physical constant that is exact by definition at 299,792,458 metres per second (approximately 300,000 kilometres per second). ' +
      "In Albert Einstein's 1905 theory of special relativity, the speed of light in vacuum is invariant for all inertial observers regardless of the motion of the light source or observer. " +
      'Special relativity also establishes mass-energy equivalence via E = mc^2 and implies that no information or massive particle can travel faster than c in a vacuum. ' +
      'As an object with nonzero rest mass accelerates toward the speed of light, its relativistic energy increases without bound, requiring infinite energy to reach c. ' +
      'Time dilation and length contraction are direct consequences of the constancy of c and the Lorentz transformations.'
    ),
  },
  {
    id: 'kb-chandrayaan-3',
    title: 'Chandrayaan-3 Lunar Mission (ISRO / Wikipedia Reference)',
    source_tag: 'Aerospace Reference',
    url: 'https://en.wikipedia.org/wiki/Chandrayaan-3',
    provider: 'local_faiss',
    is_custom: false,
    created_at: '2026-01-01T00:00:00.000Z',
    text: (
      'Chandrayaan-3 is the third lunar exploration mission by the Indian Space Research Organisation (ISRO). ' +
      'It launched on 14 July 2023 aboard an LVM3-M4 rocket from Satish Dhawan Space Centre in Sriharikota, India. ' +
      'The spacecraft consisted of a propulsion module, the Vikram lander, and the Pragyan rover; unlike Chandrayaan-2, it did not carry an orbiter. ' +
      'On 23 August 2023 at 18:02 IST (12:32 UTC), the Vikram lander made a soft touchdown near the lunar south pole at Shiv Shakti Point (around 69.37 degrees south latitude). ' +
      'With this landing, India became the fourth country to achieve a soft landing on the Moon and the first country to land near the lunar south polar region.'
    ),
  },
  {
    id: 'kb-einstein-nobel',
    title: 'Albert Einstein 1921 Nobel Prize in Physics (Nobel Prize / Wikipedia Reference)',
    source_tag: 'History of Science',
    url: 'https://en.wikipedia.org/wiki/Albert_Einstein',
    provider: 'local_faiss',
    is_custom: false,
    created_at: '2026-01-01T00:00:00.000Z',
    text: (
      'Albert Einstein was awarded the 1921 Nobel Prize in Physics, announced in November 1922, for his services to theoretical physics and especially for his discovery of the law of the photoelectric effect. ' +
      'Contrary to popular misconception, Einstein did not receive the Nobel Prize for his theory of special or general relativity, because the Nobel Committee considered relativity insufficiently verified experimentally at the time. ' +
      'Einstein published his explanation of the photoelectric effect in 1905 during his Annus Mirabilis, proposing that light consists of discrete energy quanta (later called photons) with energy E = hf. ' +
      "In addition to the photoelectric effect paper, Einstein's 1905 papers covered Brownian motion, special relativity, and mass-energy equivalence."
    ),
  },
]

function loadCustomDocs() {
  try {
    if (fs.existsSync(CUSTOM_KB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CUSTOM_KB_FILE, 'utf-8'))
      return Array.isArray(parsed) ? parsed : []
    }
  } catch {
    // ignore corrupt cache
  }
  return []
}

let customDocs = loadCustomDocs()

function persistCustomDocs() {
  try {
    fs.writeFileSync(CUSTOM_KB_FILE, JSON.stringify(customDocs))
  } catch {
    // ignore write failures in ephemeral FS
  }
}

export function getAllKnowledgeDocs() {
  return [...customDocs, ...BUILTIN_KNOWLEDGE_BASE]
}

export function ingestCustomDocument({ title, text, source_tag = 'Custom Note', url = '' }) {
  const cleanTitle = String(title || '').trim()
  const cleanText = String(text || '').trim()
  if (!cleanTitle || !cleanText) {
    throw new Error('Title and article/fact text are required.')
  }
  const id = `custom-${crypto.randomUUID().slice(0, 8)}`
  const doc = {
    id,
    title: cleanTitle,
    source_tag: String(source_tag || 'Custom Note').trim() || 'Custom Note',
    url: String(url || '').trim() || `local://faiss/custom/${id}`,
    provider: 'local_faiss',
    is_custom: true,
    created_at: new Date().toISOString(),
    text: cleanText.slice(0, 100000),
  }
  customDocs = [doc, ...customDocs]
  persistCustomDocs()
  return doc
}

export function deleteCustomDocument(id) {
  const before = customDocs.length
  customDocs = customDocs.filter((doc) => doc.id !== id)
  if (customDocs.length !== before) {
    persistCustomDocs()
    return true
  }
  return false
}
