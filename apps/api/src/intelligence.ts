export type SegmentKey = 'new' | 'regular' | 'loyal' | 'vip' | 'at_risk' | 'inactive' | 'lost';

export type SegmentInput = {
  tenureDays: number;
  recencyDays: number | null;
  frequency: number;
  monetaryCents: number;
  rScore: number;
  fScore: number;
  mScore: number;
  method: 'threshold' | 'quintile';
};

export function recencyScore(recencyDays: number | null): number {
  if (recencyDays == null) return 1;
  if (recencyDays <= 7) return 5;
  if (recencyDays <= 14) return 4;
  if (recencyDays <= 30) return 3;
  if (recencyDays <= 60) return 2;
  return 1;
}

export function quintileScores(values: number[]): number[] {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const low = sorted[0];
  const high = sorted[sorted.length - 1];
  if (low === undefined || high === undefined || low === high) return values.map(() => 3);
  return values.map((value) => {
    const below = sorted.filter((item) => item < value).length;
    const pct = below / (sorted.length - 1);
    return Math.min(5, Math.max(1, Math.ceil(pct * 5)));
  });
}

export function assignSegment(row: SegmentInput): { segment: SegmentKey; reasons: string[] } {
  const never = row.frequency === 0 || row.recencyDays == null;
  if (never && row.tenureDays <= 14) {
    return { segment: 'new', reasons: ['Joined in the last 14 days and has no purchases yet.'] };
  }
  if (never && row.tenureDays <= 45) {
    return { segment: 'inactive', reasons: ['Joined more than 14 days ago and has no purchases.'] };
  }
  if (never) {
    return { segment: 'lost', reasons: ['Joined more than 45 days ago and has no purchases.'] };
  }
  const recency = row.recencyDays ?? 0;
  if (recency > 90) {
    return { segment: 'lost', reasons: [`Last purchase was ${recency} days ago.`] };
  }
  if (recency > 45) {
    return { segment: 'inactive', reasons: [`Last purchase was ${recency} days ago.`] };
  }
  if (recency > 21 && row.frequency >= 3) {
    return {
      segment: 'at_risk',
      reasons: [`Last purchase was ${recency} days ago after ${row.frequency} visits.`],
    };
  }
  if (row.tenureDays <= 14 && row.frequency <= 2) {
    return { segment: 'new', reasons: ['Joined in the last 14 days.'] };
  }
  if (row.method === 'quintile' && row.rScore >= 4 && row.fScore >= 4 && row.mScore >= 4) {
    return {
      segment: 'vip',
      reasons: [`RFM scores are R${row.rScore}, F${row.fScore}, and M${row.mScore} within this business.`],
    };
  }
  if (row.method === 'threshold' && row.frequency >= 8 && row.monetaryCents >= 20_000 && recency <= 21) {
    return {
      segment: 'vip',
      reasons: [
        'At least 8 visits, 200.00 in completed purchases, and a visit in the last 21 days. Quintiles need at least 5 purchasing customers, so this uses fixed thresholds.',
      ],
    };
  }
  if (row.frequency >= 4 && recency <= 30) {
    return { segment: 'loyal', reasons: [`${row.frequency} purchases and a visit within the last 30 days.`] };
  }
  return { segment: 'regular', reasons: ['Has purchase history and does not match a more specific segment.'] };
}

export type ChurnInput = {
  recencyDays: number | null;
  tenureDays: number;
  frequency: number;
  monetaryCents: number;
  medianIntervalDays: number | null;
};

export type ChurnEstimate = {
  probability: number;
  risk: 'low' | 'medium' | 'high';
  isHeuristic: true;
  modelVersion: 'heuristic-v1';
  factors: Array<{ name: string; value: string; direction: 'increases' | 'decreases' }>;
  recommendedAction: string;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** A transparent weighted estimate. This is not a validated predictive model. */
export function churnHeuristic(input: ChurnInput): ChurnEstimate {
  const recency = input.recencyDays ?? Math.max(input.tenureDays, 30);
  const recencyNorm = clamp(recency / 90, 0, 1);
  const frequencyNorm = clamp(input.frequency / 8, 0, 1);
  const monetaryNorm = clamp(input.monetaryCents / 20_000, 0, 1);
  let irregularity = 0.3;
  if (input.medianIntervalDays != null && input.medianIntervalDays > 0 && input.recencyDays != null) {
    irregularity = clamp((input.recencyDays / input.medianIntervalDays - 1) / 3, 0, 1);
  }
  const probability = Number(
    clamp(0.4 * recencyNorm + 0.25 * (1 - frequencyNorm) + 0.15 * (1 - monetaryNorm) + 0.2 * irregularity, 0, 0.99).toFixed(4),
  );
  const risk = probability < 0.33 ? 'low' : probability < 0.66 ? 'medium' : 'high';
  const action =
    risk === 'high'
      ? 'Review an approved win-back message for opted-in customers. This estimate does not create a discount.'
      : risk === 'medium'
        ? 'A reminder of their real reward progress is appropriate if they opted in.'
        : 'No retention campaign is indicated by this estimate.';
  return {
    probability,
    risk,
    isHeuristic: true,
    modelVersion: 'heuristic-v1',
    recommendedAction: action,
    factors: [
      { name: 'Days since last visit', value: String(recency), direction: recencyNorm >= 0.5 ? 'increases' : 'decreases' },
      { name: 'Purchase count', value: String(input.frequency), direction: frequencyNorm >= 0.5 ? 'decreases' : 'increases' },
      { name: 'Total spend in cents', value: String(input.monetaryCents), direction: monetaryNorm >= 0.5 ? 'decreases' : 'increases' },
      { name: 'Interval irregularity', value: irregularity.toFixed(2), direction: irregularity >= 0.5 ? 'increases' : 'decreases' },
    ],
  };
}

export function renderTemplate(body: string, vars: Record<string, string | number | null | undefined>): string {
  return body.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_match, key: string) => {
    const value = vars[key.toLowerCase()];
    if (value == null) return '';
    return String(value);
  });
}

export function numbersIn(text: string): string[] {
  return text.match(/\d+(?:\.\d+)?/g) ?? [];
}

export function usesOnlyKnownNumbers(text: string, facts: Record<string, string | number | null | undefined>): boolean {
  const allowed = new Set<string>();
  for (const value of Object.values(facts)) {
    if (typeof value === 'number') {
      allowed.add(String(value));
      if (Number.isInteger(value)) allowed.add(value.toFixed(2));
    } else if (typeof value === 'string') {
      for (const number of numbersIn(value)) allowed.add(number);
    }
  }
  return numbersIn(text).every((number) => allowed.has(number));
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char] ?? char;
  });
}

export function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}
