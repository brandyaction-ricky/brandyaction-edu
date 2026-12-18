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

export function maskReviewContacts(text: string) {
  return text
    .replace(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi, '[이메일 비공개]')
    .replace(/(?<!\d)(?:0|\+82[ .-]?(?:\(0\)|0)?[ .-]?)(?:1[016789]|2|[3-6]\d|70)[\s.)-]{0,3}\d{3,4}[\s.-]{0,3}\d{4}(?!\d)/g, '[전화번호 비공개]');
}
