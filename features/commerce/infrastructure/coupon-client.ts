import { isCouponQuote, type CouponQuote } from "../domain/coupon";

export async function requestCouponQuote(cohortId: string, code: string): Promise<CouponQuote> {
  const response = await fetch("/api/coupons", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cohortId, code }),
  });
  const body = (await response.json()) as unknown;
  if (!response.ok) {
    const message = body && typeof body === "object" && typeof (body as Record<string, unknown>).error === "string"
      ? String((body as Record<string, unknown>).error)
      : "쿠폰을 확인하지 못했습니다. 다시 시도해 주세요.";
    throw new Error(message);
  }
  if (!isCouponQuote(body)) throw new Error("쿠폰 할인 정보를 확인하지 못했습니다.");
  return body;
}

export async function cancelZeroOrder(orderId: string) {
  const response = await fetch("/api/coupons", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "cancel-zero", orderId }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.ok !== true) {
    throw new Error(body?.error || "수강 취소 결과를 확인하지 못했습니다. 주문 상태를 다시 확인해 주세요.");
  }
}
