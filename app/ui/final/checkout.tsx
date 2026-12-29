"use client";
import { installmentMinimum, installmentHeading, installmentTerms, installmentCheck } from "@/lib/edu-card-installment";
import { money, number as num, text as t, type User } from "@/lib/platform";
import { cohortPeriod } from "@/lib/qa-rules";
import { ArrowLeft, ArrowRight, Check, CreditCard, Landmark } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { type Data, type WorkflowSend } from "../learning-workflows";
import { Badge, Empty, Heading, courseType } from "./primitives";
import { parseEntrySource, withEntrySource } from '@/lib/entry-source';
import { CheckoutCouponRegistration, useCheckoutCouponRegistration } from "@/features/commerce/ui";
import { DepositForm, readDeposit } from "../bank-deposit";
import type { Field } from "@/lib/bank-deposit";
import "./checkout.css";
import { useTossCheckoutWidget } from "./toss-checkout-widget";

type PaymentMethod = "CARD" | "TRANSFER";

export function Checkout({
  data,
  user,
  pending,
  send,
}: {
  data: Data;
  user: User | null;
  pending: boolean;
  send: WorkflowSend;
}) {
  const searchParams = useSearchParams();
  const cohortId = searchParams.get("cohort") || "",
    router = useRouter();
  const entrySource = parseEntrySource(searchParams.get('src'));
  const [processing, setProcessing] = useState(false),
    [error, setError] = useState(""),
    [agreed, setAgreed] = useState(false);
  // This is a display gate, not a Toss contract switch. Enable only after
  // confirming quick transfer on the EDU production MID's actual payment window.
  const quickTransferEnabled = process.env.NEXT_PUBLIC_TOSS_QUICK_TRANSFER_ENABLED === "true";
  const paymentMethods = [
    { value: "CARD", label: "카드·간편결제", description: "신용·체크카드, 카카오페이, 토스페이, 네이버페이" },
    { value: "TRANSFER", label: quickTransferEnabled ? "퀵 계좌이체" : "실시간 계좌이체", description: "토스페이먼츠 결제창에서 은행 계좌를 인증하고 결제" },
  ] as const;
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CARD");
  const lock = useRef(false),
    cohort = (data.cohorts || []).find((c) => c.id === cohortId),
    course = (data.courses || []).find((c) => c.id === cohort?.course_id),
    free = !!cohort && num(cohort, "price") === 0;
  const scope = `${user?.id || ''}:${cohortId}`;
  const couponRegistration = useCheckoutCouponRegistration(cohortId, scope, Boolean(user && !free));
  const coupon = couponRegistration.appliedCode;
  const quote = couponRegistration.quote;
  const couponLoading = couponRegistration.loading;
  const [manual,setManual] = useState(false);
  const [bankErrors,setBankErrors] = useState<Partial<Record<Field,string>>>({});
  const [typedName,setApplicantName] = useState<string>();
  const applicantName=typedName??user?.full_name??'';
  const [typedPhone,setApplicantPhone] = useState<string>();
  const applicantPhone=typedPhone??user?.phone??'';
  const existing = data.pending_deposit?.find(row=>row.cohort_id===cohortId);
  useEffect(()=>{
    if(existing?.id && !lock.current) router.replace("/order-complete?order="+existing.id);
  },[existing?.id,router]);
  const widgetEnabled = !existing && process.env.NEXT_PUBLIC_TOSS_WIDGET_ENABLED === "true" && !!user && !!cohort && !free;
  const widgetAmount = quote?.totalAmount ?? num(cohort, "price");
  const bankMode = manual && !free && widgetAmount>0;
  const installmentNotice = widgetAmount >= installmentMinimum && (
    <div className="notice mt8">
      <strong>{installmentHeading}</strong>
      <p>{installmentTerms} {installmentCheck}</p>
    </div>
  );
  const latestWidgetAmount = useRef(widgetAmount);
  useEffect(() => { latestWidgetAmount.current = widgetAmount; }, [widgetAmount]);
  const tossWidget = useTossCheckoutWidget(widgetEnabled, user?.id || "", Math.max(1, widgetAmount));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (coupon.trim() && !quote) { setError('쿠폰 등록을 완료해 주세요.'); return; }
    if (!agreed) {
      setError("필수 약관에 동의해 주세요.");
      return;
    }
    if (!bankMode && widgetEnabled && widgetAmount > 0 && !tossWidget.ready) {
      setError("결제 수단을 확인한 후 다시 시도해 주세요.");
      return;
    }
    const f = new FormData(e.currentTarget);
    const validation = bankMode ? readDeposit(f) : null;
    if (validation && !validation.bank) {
      setBankErrors(validation.errors);
      const key = Object.keys(validation.errors)[0];
      const input = e.currentTarget.elements.namedItem(key==='depositor'?key:'proof-'+key);
      if(input instanceof HTMLInputElement) input.focus();
      return;
    }
    if (lock.current) return;
    lock.current = true;
    setProcessing(true);
    setError("");
    try {
      const result = await send(
        {
          action: "order",
          ...(validation?.bank ? { bank: validation.bank, amount: widgetAmount } : {}),
          cohortId,
          entrySource,
          name: f.get("name"),
          phone: f.get("phone"),
          coupon: f.get("coupon"),
          agreed: f.get("agreement") === "on",
        },
        "신청 정보를 확인했습니다.",
      );
      if (result.bank) {
        router.replace("/order-complete?order="+encodeURIComponent(String(result.orderId)));
        return;
      }
      if (bankMode) throw new Error("무통장입금 신청 내역을 확인해 주세요.");
      if (result.free) {
        router.push("/applied?order=" + result.orderId);
        return;
      }
      if (widgetEnabled) {
        if (Number(result.totalAmount) !== widgetAmount || latestWidgetAmount.current !== widgetAmount) throw new Error("결제 금액이 변경됐습니다. 새로고침 후 다시 확인해 주세요.");
        if (!tossWidget.widget.current || !tossWidget.ready) throw new Error("결제 수단을 확인한 후 다시 시도해 주세요.");
        await tossWidget.widget.current.requestPayment({
          orderId: String(result.orderNumber), orderName: String(result.orderName || t(course, "title")),
          customerName: String(f.get("name")), customerEmail: user!.contact_email || user!.email,
          successUrl: location.origin + "/payment/success?integration=widget",
          failUrl: location.origin + "/payment/fail",
        });
        return;
      }
      const key = process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY;
      if (!key) throw new Error("결제 서비스를 준비하고 있습니다.");
      const { loadTossPayments } = await import(
        "@tosspayments/tosspayments-sdk"
      );
      const toss = await loadTossPayments(key);
      const payment = toss.payment({ customerKey: user!.id });
      const paymentRequest = {
        amount: { currency: "KRW", value: Number(result.totalAmount) },
        orderId: String(result.orderNumber),
        orderName: String(result.orderName || t(course, "title")),
        customerName: String(f.get("name")),
        customerEmail: user!.contact_email || user!.email,
        successUrl: location.origin + "/payment/success",
        failUrl: location.origin + "/payment/fail",
      } as const;
      // Toss determines the available transfer options in its payment window.
      if (paymentMethod !== "CARD") {
        await payment.requestPayment({ ...paymentRequest, method: "TRANSFER" });
      } else {
        await payment.requestPayment({ ...paymentRequest, method: "CARD" });
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      lock.current = false;
      setProcessing(false);
    }
  }
  const summary = (
    <div className="summary-product">
      <div className="summary-thumb">{free ? "FREE" : "CLASS"}</div>
      <div>
        <h3>{t(course, "title")}</h3>
        <p className="meta mt8">
          {[
            t(cohort, "name"),
            t(course, "duration_label") || cohortPeriod(cohort),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
    </div>
  );
  const applicant = (
    <>
      <div className={free ? "" : "grid2"}>
        <label className="field">
          신청자 이름
          <input
            name="name"
            autoComplete="name"
            value={applicantName} onChange={e=>setApplicantName(e.target.value)}
            required
          />
        </label>
        <label className="field">
          휴대폰 번호
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            pattern="0[0-9 ()-]{8,15}"
            title="예: 010-1234-5678"
            value={applicantPhone} onChange={e=>setApplicantPhone(e.target.value)}
            placeholder="010-1234-5678"
            required
          />
        </label>
      </div>
      <label className="field">
        안내받을 이메일
        <input
          type="email"
          autoComplete="email"
          value={user?.contact_email || user?.email || ""}
          readOnly
        />
        <small>클래스 참여 안내를 받을 이메일입니다. <Link href="/my/profile">마이페이지에서 변경</Link></small>
      </label>
    </>
  );
  const agreement = (
    <div className="check-group">
      <label className="checkline">
        <input id="checkout-agreement" type="checkbox" name="agreement" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} required />
        <span>
          [필수] 상품 정보와{" "}
          <Link href="/policies/terms" target="_blank">
            이용약관
          </Link>
          ·
          <Link href="/policies/refund" target="_blank">
            이용 및 환불 안내
          </Link>
          를 확인하고 {free ? "신청" : "결제 진행"}에 동의합니다.
        </span>
      </label>
      <p className="meta"><Link href="/policies/privacy" target="_blank">개인정보 처리방침 보기</Link></p>
    </div>
  );
  const paymentHelp = !agreed || pending || processing ? '' : couponLoading
    ? '할인 금액을 확인하고 있습니다.'
    : coupon.trim() && !quote ? '쿠폰 등록을 완료해 주세요.'
    : !bankMode && widgetEnabled && widgetAmount > 0 && !tossWidget.ready
      ? tossWidget.error ? '결제 수단의 오류 안내를 확인해 주세요.' : '결제 수단을 준비하고 있습니다.'
      : '';
  const submitButton = (
    <div className={free ? undefined : "checkout-submit"}>
      {!free && <div className="checkout-submit-amount">
        <span>최종 결제 금액</span>
        <strong>{money(widgetAmount)}</strong>
        {!agreed && <a href="#checkout-agreement">필수 약관 확인</a>}
      </div>}
      <div className="checkout-submit-main">
        <button
          className={`btn ${agreed ? "primary" : "btn-outline"} full large`}
          type={agreed ? "submit" : "button"}
          onClick={agreed ? undefined : (event) => {
            // The button becomes a submit control before this click's default action.
            event.preventDefault();
            setAgreed(true);
            setError("");
          }}
          disabled={pending || processing || (agreed && (couponLoading || (!!coupon.trim() && !quote) || (!bankMode && widgetEnabled && widgetAmount > 0 && !tossWidget.ready)))}
          aria-describedby={!agreed ? "checkout-agreement-help" : paymentHelp ? "checkout-payment-help" : undefined}
        >
          {pending || processing
            ? "처리 중..."
            : !agreed
              ? "필수 항목 한 번에 선택"
              : free || quote?.totalAmount === 0
                ? "동의하고 무료 신청하기"
                : bankMode ? "동의하고 입금 신청하기" : "동의하고 결제창 열기"}
          <ArrowRight aria-hidden="true" />
        </button>
        {paymentHelp && <p role="status" className="meta mt8" id="checkout-payment-help">{paymentHelp}</p>}
        {!agreed && <p className="meta mt8" id="checkout-agreement-help">필수 항목을 먼저 선택하고 다음 버튼으로 진행해 주세요.</p>}
      </div>
      {error && (
        <p className="form-error mt16" role="alert">
          {error}
        </p>
      )}
    </div>
  );
  if (!user)
    return (
      <div className="wrap">
        <Heading title="클래스 신청" />
        <Empty title="로그인 후 신청할 수 있습니다.">
          <Link
            className="btn primary"
            href={
              "/login?next=" +
              encodeURIComponent(withEntrySource("/checkout?cohort=" + cohortId, entrySource))
            }
          >
            로그인하기
          </Link>
        </Empty>
      </div>
    );
  if (!cohort)
    return (
      <div className="wrap">
        <Heading title="클래스 신청" />
        <Empty title="모집 정보를 확인할 수 없습니다.">
          <Link href="/classes">클래스 목록에서 다시 선택해 주세요.</Link>
        </Empty>
      </div>
    );
  if (existing) return <div className="wrap ba-deposit-page">
    <Heading title="입금 대기 중인 신청이 있습니다" description="이미 접수된 주문의 계좌와 입금 기한을 확인해 주세요."/>
    <Link className="btn primary" href={"/order-complete?order="+existing.id}>입금 대기 화면 보기</Link>
  </div>;
  if (free)
    return (
      <div className="form-page">
        <section className="form-card">
          <Link className="link muted" href={"/classes/" + t(course, "slug")}>
            <ArrowLeft />
            클래스 상세
          </Link>
          <h1 className="mt24">무료 클래스 신청</h1>
          <p className="lead">참여 정보를 확인하면 신청이 완료됩니다.</p>
          {summary}
          <form onSubmit={submit}>
            {applicant}
            {agreement}
            {submitButton}
          </form>
          <p className="meta mt16 text-center">
            참가비 0원 · 결제 정보 입력 없음
          </p>
        </section>
      </div>
    );
  return (
    <div className="wrap checkout-page">
      <Heading
        title="주문·결제"
        description="신청 정보를 확인하고 배움을 시작하세요."
      />
      <form onSubmit={submit}>
        <div className="checkout-layout">
          <div className="stack">
            <section className="panel">
              <div className="panel-head">
                <h2>신청 상품</h2>
                {course && <Badge>{courseType({ ...course, list_price: cohort.price })}</Badge>}
              </div>
              <div className="panel-body">
                {summary}
                <dl className="info-lines">
                  <div>
                    <dt>신청 수량</dt>
                    <dd>1</dd>
                  </div>
                  <div>
                    <dt>상품 금액</dt>
                    <dd>{money(num(cohort, "price"))}</dd>
                  </div>
                </dl>
              </div>
            </section>
            <section className="panel">
              <div className="panel-head">
                <h2>신청자 정보</h2>
              </div>
              <div className="panel-body">{applicant}</div>
            </section>
            <section className="panel">
              <div className="panel-head">
                <h2>쿠폰 할인</h2>
                <Link className="link" href="/my/coupons">
                  내 쿠폰
                </Link>
              </div>
              <div className="panel-body">
                <CheckoutCouponRegistration controller={couponRegistration} />
              </div>
            </section>
            <section className="panel" hidden={widgetAmount===0}>
              <div className="panel-head"><h2>결제 수단</h2></div>
              <div className="panel-body">
                <fieldset className="ba-deposit-choice ba-deposit-switch" aria-label="결제 방법" disabled={pending||processing}>
                  <div>{['카드·간편결제·실시간 계좌이체','무통장입금'].map((label,index)=>
                    <label key={label}><input type="radio" name="channel" value={index?'bank':'toss'} checked={manual===Boolean(index)}
                      onChange={()=>{setManual(Boolean(index));setBankErrors({});setError('');}}/>{label}</label>)}</div>
                </fieldset>
                <div hidden={bankMode}>
                {widgetEnabled ? <>
                <div id="toss-payment-methods" />
                {installmentNotice}
                <p className="meta">실시간 계좌이체에서 개인계좌를 선택하면 퀵계좌이체를 이용할 수 있어요.</p>
                <div id="toss-payment-agreement" />
                {tossWidget.error && <p role="alert" className="form-error">{tossWidget.error}</p>}
                </> : <>
                <p className="meta checkout-payment-intro">원하는 결제 방법을 선택해 주세요.</p>
                <div className="checkout-payment-options" role="radiogroup" aria-label="결제 수단">
                  {paymentMethods.map((method) => (
                    <label className="checkout-payment-option" key={method.value} data-method={method.value}>
                      <input
                        type="radio"
                        name="payment"
                        value={method.value}
                        aria-label={method.label}
                        checked={paymentMethod === method.value}
                        onChange={() => setPaymentMethod(method.value)}
                        disabled={pending || processing}
                      />
                      {method.value === "CARD" && <span className="checkout-payment-recommended">추천</span>}
                      <span className="checkout-payment-mark" aria-hidden="true">
                        {method.value === "CARD" ? <CreditCard /> : <Landmark />}
                      </span>
                      <span className="checkout-payment-copy">
                        <span className="checkout-payment-name">{method.label}</span>
                        <span className="checkout-payment-description">{method.description}</span>
                      </span>
                      <Check className="checkout-payment-check" aria-hidden="true" />
                    </label>
                  ))}
                </div>
                {paymentMethod === "CARD" && installmentNotice}
                <div className="notice checkout-payment-next" aria-live="polite">
                  <h3>결제 수단은 결제창에서 최종 선택합니다</h3>
                  <p>필수 항목을 선택한 뒤 ‘동의하고 결제창 열기’를 눌러 주세요. {paymentMethod === "CARD" ? "결제창에서 카드나 간편결제를 선택해 주세요." : "이용 가능한 계좌이체 방식과 인증 절차는 결제창에서 확인해 주세요. 현금영수증도 결제창에서 신청할 수 있어요."}</p>
                </div>
                </>}
                </div>
              </div>
            </section>
            {widgetAmount===0 && <section className="panel"><div className="panel-body">최종 금액 0원 · 결제창 없이 신청을 완료합니다.</div></section>}
            {bankMode && <DepositForm amount={widgetAmount} errors={bankErrors}
              clear={key=>setBankErrors(prev=>key ? {...prev,[key]:undefined} : {})}
              defaults={{depositor:applicantName,contact:applicantName,contactPhone:applicantPhone,email:user.contact_email||user.email}}/>}
          </div>
          <aside className="product-aside">
            <div className="purchase-card checkout-payment-summary">
              <h2>결제 금액</h2>
              <div className="checkout-price-breakdown" aria-live="polite" aria-atomic="true">
              <div className="cost-row">
                <span className="muted">상품 금액</span>
                <span>{money(quote?.originalAmount ?? num(cohort, "price"))}</span>
              </div>
              <div className="cost-row">
                <span className="muted">쿠폰 할인</span>
                <span className={quote ? 'checkout-discount-amount' : 'muted'}>{quote ? `−${money(quote.couponDiscount)}` : coupon ? "적용 확인 필요" : "0원"}</span>
              </div>
              </div>
              <div className="cost-row cost-total" aria-live="polite" aria-atomic="true">
                <span>최종 결제 금액</span>
                <strong>{money(quote?.totalAmount ?? num(cohort, "price"))}</strong>
              </div>
              {agreement}
              {submitButton}
              <p className="meta">{bankMode?"입금 확인 후 내 클래스에서 수강할 수 있습니다.":"결제 완료 후 내 클래스에서 확인하세요."}</p>
            </div>
          </aside>
        </div>
      </form>
    </div>
  );
}
