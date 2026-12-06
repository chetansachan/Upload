import { SegmentedControl } from '../../design-system/components/overlays';

export interface ExpiryOption {
  value: string;
  label: string;
  seconds: number;
}

export const EXPIRY_OPTIONS: ExpiryOption[] = [
  { value: '300', label: '5 min', seconds: 300 },
  { value: '3600', label: '1 hour', seconds: 3600 },
  { value: '86400', label: '24 hours', seconds: 86400 },
];

export function ExpiryPicker({
  value,
  onChange,
  maxSeconds,
}: {
  value: string;
  onChange: (value: string) => void;
  maxSeconds: number;
}) {
  const options = EXPIRY_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
    disabled: option.seconds > maxSeconds,
    disabledReason:
      option.seconds > maxSeconds
        ? `The server caps links at ${Math.round(maxSeconds / 60)} minutes.`
        : undefined,
  }));
  return <SegmentedControl label="Link expiry" value={value} options={options} onChange={onChange} />;
}

export function expirySeconds(value: string): number {
  return EXPIRY_OPTIONS.find((option) => option.value === value)?.seconds ?? 300;
}
