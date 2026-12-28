// TR01 手書き版。受け取った値を変換せずに識別子を比較する。
function validId(value) {
  return typeof value === 'string' && value !== '' && value === value.trim()
}

function submit(x, revision) {
  if (x.status !== 'draft' || typeof x.name !== 'string' || typeof x.alt !== 'string') {
    return { code: 'INVALID' }
  }
  const name = x.name.trim()
  const alt = x.alt.trim()
  if (!name || name.length > (revision === 2 ? 32 : 50) || (alt && !/^[^\s@]+@[^\s@]+$/u.test(alt))) {
    return { code: 'INVALID' }
  }
  return { code: 'SUBMIT', body: { name, alt: alt || null } }
}

function retry(x, revision) {
  if (x.status !== 'draft' || !validId(x.attempt) || !validId(x.operation) ||
      !Array.isArray(x.evidence) || x.evidence.length !== 1) {
    return { code: 'HOLD' }
  }
  const event = x.evidence[0]
  if (!event || typeof event !== 'object' || Array.isArray(event) ||
      event.kind !== 'submit' || event.target !== x.target || event.version !== x.version ||
      event.actor !== x.actor || event.attempt !== x.attempt || event.operation !== x.operation) {
    return { code: 'HOLD' }
  }
  if (event.outcome === 'done') return { code: 'DONE' }
  if (event.outcome !== 'failed' || x.confirmed !== true) return { code: 'HOLD' }
  if (revision === 2 && (!validId(x.reviewedBy) || x.reviewedBy === x.actor)) {
    return { code: 'HOLD' }
  }
  return { code: 'RETRY' }
}

export function decide(x, revision = 2) {
  if ((revision !== 1 && revision !== 2) || !x || typeof x !== 'object' || Array.isArray(x)) {
    return { code: 'INVALID' }
  }
  if (x.authorized !== true) return { code: 'DENY' }
  if (![x.actor, x.target, x.version, x.expected].every(validId)) return { code: 'INVALID' }
  if (x.expected !== x.version) return { code: 'CONFLICT' }
  switch (x.op) {
    case 'submit': return submit(x, revision)
    case 'retry': return retry(x, revision)
    case 'approve':
      if (x.status === 'pending' && validId(x.applicant) &&
          x.applicant !== x.actor && x.diffChecked === true) return { code: 'APPROVE' }
      return { code: 'DENY' }
    default: return { code: 'INVALID' }
  }
}
