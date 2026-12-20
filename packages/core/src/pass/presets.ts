import type { PassValidity } from './types.js';

export interface PassPreset {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly travelDays: number;
  readonly validity: PassValidity;
  readonly continuous: boolean;
}

export const PASS_PRESETS: readonly PassPreset[] = [
  {
    id: 'flexi-4-1m',
    label: '4 days in 1 month',
    shortLabel: '4d / 1m',
    travelDays: 4,
    validity: 'P1M',
    continuous: false,
  },
  {
    id: 'flexi-5-1m',
    label: '5 days in 1 month',
    shortLabel: '5d / 1m',
    travelDays: 5,
    validity: 'P1M',
    continuous: false,
  },
  {
    id: 'flexi-7-1m',
    label: '7 days in 1 month',
    shortLabel: '7d / 1m',
    travelDays: 7,
    validity: 'P1M',
    continuous: false,
  },
  {
    id: 'flexi-10-2m',
    label: '10 days in 2 months',
    shortLabel: '10d / 2m',
    travelDays: 10,
    validity: 'P2M',
    continuous: false,
  },
  {
    id: 'flexi-15-2m',
    label: '15 days in 2 months',
    shortLabel: '15d / 2m',
    travelDays: 15,
    validity: 'P2M',
    continuous: false,
  },
  {
    id: 'cont-15d',
    label: '15 days continuous',
    shortLabel: '15d cont.',
    travelDays: 15,
    validity: 'P15D',
    continuous: true,
  },
  {
    id: 'cont-22d',
    label: '22 days continuous',
    shortLabel: '22d cont.',
    travelDays: 22,
    validity: 'P22D',
    continuous: true,
  },
  {
    id: 'cont-1m',
    label: '1 month continuous',
    shortLabel: '1m cont.',
    travelDays: 31,
    validity: 'P1M',
    continuous: true,
  },
  {
    id: 'cont-2m',
    label: '2 months continuous',
    shortLabel: '2m cont.',
    travelDays: 62,
    validity: 'P2M',
    continuous: true,
  },
  {
    id: 'cont-3m',
    label: '3 months continuous',
    shortLabel: '3m cont.',
    travelDays: 92,
    validity: 'P3M',
    continuous: true,
  },
];

export const VALIDITY_LABELS: Readonly<Record<PassValidity, string>> = {
  P15D: '15 days',
  P22D: '22 days',
  P1M: '1 month',
  P2M: '2 months',
  P3M: '3 months',
};

export function findPassPreset(pass: {
  travelDays: number;
  validity: PassValidity;
  continuous?: boolean | undefined;
}): PassPreset | undefined {
  const isContinuous = pass.continuous ?? false;
  return PASS_PRESETS.find((preset) => {
    if (preset.continuous !== isContinuous || preset.validity !== pass.validity) {
      return false;
    }
    return isContinuous ? true : preset.travelDays === pass.travelDays;
  });
}

export function formatPassSummary(pass: {
  travelDays: number;
  validity: PassValidity;
  continuous?: boolean | undefined;
  class?: number | undefined;
}): string {
  const isContinuous = pass.continuous ?? false;
  const validityLabel = VALIDITY_LABELS[pass.validity];
  const detail = isContinuous
    ? `${validityLabel} continuous`
    : `${String(pass.travelDays)} days in ${validityLabel}`;
  const classLabel = pass.class === undefined ? '' : ` · ${pass.class === 1 ? '1st' : '2nd'} class`;
  return `Global Pass · ${detail}${classLabel}`;
}
