export const evidenceLabels = {
  none: '신청 안 함',
  personal: '현금영수증 · 개인 소득공제',
  business: '현금영수증 · 사업자 지출증빙',
  invoice: '세금계산서',
};
export type Kind = keyof typeof evidenceLabels;
export const fieldLabels = {
  depositor: '입금자명',
  phone: '휴대폰 번호',
  registration: '사업자등록번호',
  company: '상호',
  owner: '대표자',
  contact: '담당자 이름',
  contactPhone: '담당자 연락처',
  email: '발급받을 이메일',
};
export type Field = keyof typeof fieldLabels;
export const fields: Record<Kind, Field[]> = {
  none: [],
  personal: ['phone'],
  business: ['registration'],
  invoice: ['registration', 'company', 'owner', 'contact', 'contactPhone', 'email'],
};
export type BankDetails = {
  order_id: string;
  depositor: string;
  kind: Kind;
  evidence: Partial<Record<Field, string>>;
  due_at: string;
  confirmed_at: string | null;
  issued_at: string | null;
};
export function bankTime(iso: string) {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}
function validRegistration(s: string) {
  if (!/^\d{10}$/.test(s) || /^0+$/.test(s)) return false;
  const sum = [1, 3, 7, 1, 3, 7, 1, 3, 5, 1].reduce((n, w, i) => n + w * Number(s[i]), 0);
  return (sum + Math.floor((Number(s[8]) * 5) / 10)) % 10 === 0;
}
// Project only the fields for the selected document. Never retain a hidden draft.
export function validateBank(value: unknown) {
  const input = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const errors: Partial<Record<Field, string>> = {};
  const kind = input.kind as Kind;
  if (typeof kind !== 'string' || !Object.hasOwn(fields, kind)) return { errors, bank: null };
  const data = (input.evidence && typeof input.evidence === 'object' ? input.evidence : {}) as Record<
    Field,
    unknown
  >;
  const depositor = typeof input.depositor === 'string' ? input.depositor.trim() : '';
  const evidence: Partial<Record<Field, string>> = {};
  if (!depositor || depositor.length > 60) errors.depositor = '입금자명을 60자 이내로 입력해 주세요.';
  for (const key of fields[kind]) {
    const raw = data[key];
    const text = typeof raw === 'string' ? raw.trim() : '';
    const normalized = ['phone', 'registration', 'contactPhone'].includes(key) ? text.replace(/[ -]/g, '') : text;
    if (!normalized) errors[key] = fieldLabels[key] + ' 항목을 입력해 주세요.';
    else if (key === 'registration' && !validRegistration(normalized))
      errors[key] = '사업자등록번호 10자리를 확인해 주세요.';
    else if (key === 'phone' && !/^01[016789]\d{7,8}$/.test(normalized))
      errors[key] = '휴대폰 번호를 확인해 주세요.';
    else if (key === 'contactPhone' && !/^0\d{8,10}$/.test(normalized))
      errors[key] = '담당자 연락처를 확인해 주세요.';
    else if (key === 'email' && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || text.length > 254))
      errors[key] = '이메일 주소를 확인해 주세요.';
    else if (key !== 'email' && text.length > 80) errors[key] = '80자 이내로 입력해 주세요.';
    evidence[key] = normalized;
  }
  return { errors, bank: Object.keys(errors).length ? null : { depositor, kind, evidence } };
}
