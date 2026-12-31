const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const STATUS_CLASS_MAP = Object.freeze({
  Active: 'status-active',
  Amalgamated: 'status-amalgamated',
  'Strike Off': 'status-strike-off',
  'Under Liquidation': 'status-liquidation',
});

export function formatInrExact(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return 'Not available';
  }
  return inrFormatter.format(amount);
}

export function formatCompactInr(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return '';
  }
  if (amount >= 10000000) {
    return `INR ${(amount / 10000000).toFixed(2)} Cr`;
  }
  if (amount >= 100000) {
    return `INR ${(amount / 100000).toFixed(2)} L`;
  }
  return formatInrExact(amount);
}

export function formatDateReadable(isoDate) {
  if (typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate || 'Not available';
  }
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return dateFormatter.format(parsed);
}

export function getStatusClassName(status) {
  return STATUS_CLASS_MAP[status] || 'status-neutral';
}
