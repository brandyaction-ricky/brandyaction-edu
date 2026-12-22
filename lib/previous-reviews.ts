export const FREE_SOURCE = "liveklass:240417";
export const PAID_SOURCE = "liveklass:239500";

export type PreviousReview = {
  source: string;
  source_id: number;
  author: string;
  source_title: string;
  rating: number;
  body: string;
  written_at: string | null;
  featured_slot: number | null;
  hidden?: boolean;
};

// Keep Korean particles after the domain and punctuation around the contact intact.
const email = /(?<![\w.%+-])[\w.%+-]+@(?:[\w가-힣-]+\.)+(?:[a-z]{2,}|한국)/gi;
// Include 050 virtual numbers, parenthesized area/exchange codes and mobile keyboard dashes.
const area = /(?:1[016789]|2|50\d|[3-6]\d|70)/.source;
const separator = /[\s.\u2010-\u2015\u2212-]/.source;
const country = String.raw`\+82${separator}?(?:\(0\)|0)?${separator}?`;
const prefix = String.raw`(?:\(0${area}\)|(?:0|${country})${area}\)?)`;
const phone = new RegExp(
  String.raw`(?<!\d)${prefix}${separator}{0,3}(?:\(\d{3,4}\)|\d{3,4})${separator}{0,3}\d{4}(?!\d)`,
  'g',
);

export function maskReviewContacts(text: string) {
  return text
    .replace(email, '[이메일 비공개]')
    .replace(phone, '[전화번호 비공개]');
}
