"use client";

import { useCallback, useEffect, useState } from "react";
import type { Access, PlanKey } from "@/lib/subscription";
import { dateLabel, euro } from "./ui";

type StarsPlan = { key: PlanKey; stars: number; days: number; recurring: boolean; title: string };
type PaddleInfo = { token: string; environment: "sandbox" | "production"; priceMonth: string; priceYear: string; discountId: string | null;
  prices: { month: number; year: number; firstMonthDiscountPercent: number } };
export type SubscriptionState = {
  paywall: boolean; access: Access | null; telegram: boolean; signedIn: boolean;
  stars: StarsPlan[]; paddle: PaddleInfo | null; error: string; loading: boolean;
};

type PaddleGlobal = {
  Environment: { set: (environment: string) => void };
  Initialize: (options: { token: string; eventCallback?: (event: { name?: string; data?: { transaction_id?: string } }) => void }) => void;
  Checkout: { open: (options: { items: Array<{ priceId: string; quantity: number }>; discountId?: string; settings?: Record<string, unknown> }) => void };
};
declare global { interface Window { Paddle?: PaddleGlobal } }

const initData = () => (typeof window !== "undefined" ? window.Telegram?.WebApp?.initData : "") || "";
const post = (url: string, body: unknown = {}) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
const daysLeft = (until: string | null) => until ? Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 86_400_000)) : 0;
const cents = (value: number) => euro(value / 100, true);

/** Access of the current viewer: Telegram user, this device's Paddle purchase, or both. */
export function useSubscription() {
  const [state, setState] = useState<SubscriptionState>({ paywall: false, access: null, telegram: false, signedIn: false, stars: [], paddle: null, error: "", loading: true });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => {
    let cancelled = false;
    post("/api/subscription", { initData: initData() })
      .then(async (response) => {
        const data = await response.json();
        if (!cancelled) setState({ paywall: Boolean(data.paywall), access: data.access || null, telegram: Boolean(data.telegram), signedIn: Boolean(data.signedIn),
          stars: data.stars || [], paddle: data.paddle || null, error: response.ok ? "" : data.error || "", loading: false });
      })
      .catch(() => { if (!cancelled) setState((current) => ({ ...current, loading: false, error: "Нет связи. Проверьте интернет." })); });
    return () => { cancelled = true; };
  }, [version]);
  const locked = state.paywall && state.access?.mode === "locked";
  return { ...state, locked, refresh };
}
type Sub = ReturnType<typeof useSubscription>;

let paddleReady: Promise<PaddleGlobal> | null = null;
/** Loads Paddle.js from Paddle's CDN once and initialises it with the public client token. */
function loadPaddle(info: PaddleInfo, onCompleted: (transactionId: string) => void): Promise<PaddleGlobal> {
  paddleReady ??= new Promise<PaddleGlobal>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.async = true;
    script.onload = () => {
      const paddle = window.Paddle;
      if (!paddle) { reject(new Error("Paddle не загрузился")); return; }
      if (info.environment === "sandbox") paddle.Environment.set("sandbox");
      paddle.Initialize({ token: info.token, eventCallback: (event) => { if (event.name === "checkout.completed" && event.data?.transaction_id) onCompleted(event.data.transaction_id); } });
      resolve(paddle);
    };
    script.onerror = () => { paddleReady = null; reject(new Error("Не удалось загрузить оплату. Проверьте интернет.")); };
    document.head.appendChild(script);
  });
  return paddleReady;
}

/** Plans and payment: Stars inside Telegram, Paddle everywhere else; sign-in with a receipt on another device. */
export function Paywall({ subscription, title, onPaid }: { subscription: Sub; title?: string; onPaid: () => void }) {
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [restore, setRestore] = useState(false);
  const [email, setEmail] = useState("");
  const [receipt, setReceipt] = useState("");
  const useStars = subscription.telegram && subscription.stars.length > 0;
  const paddle = subscription.paddle;

  async function claim(transactionId: string) {
    setMessage("Оплата прошла — открываю доступ…");
    // Paddle marks the transaction paid a moment after checkout closes: retry for about half a minute.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await post("/api/paddle/claim", { transactionId });
      if (response.ok) { setMessage("Подписка активна. Спасибо!"); setBusy(""); onPaid(); return; }
      await new Promise((resolve) => setTimeout(resolve, 4000));
    }
    setBusy("");
    setMessage("Оплата получена, но доступ ещё не открылся. Обновите страницу через минуту или войдите по номеру из письма-квитанции.");
  }

  async function buyPaddle(plan: "month" | "year") {
    if (!paddle) return;
    setBusy(plan); setMessage("");
    try {
      const instance = await loadPaddle(paddle, (transactionId) => void claim(transactionId));
      instance.Checkout.open({
        items: [{ priceId: plan === "year" ? paddle.priceYear : paddle.priceMonth, quantity: 1 }],
        ...(plan === "month" && paddle.discountId ? { discountId: paddle.discountId } : {}),
        settings: { displayMode: "overlay", locale: "ru", theme: document.documentElement.dataset.theme === "light" ? "light" : "dark" },
      });
      setBusy("");
    } catch (error) {
      setBusy("");
      setMessage(error instanceof Error ? error.message : "Ошибка оплаты.");
    }
  }

  async function buyStars(plan: PlanKey) {
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.openInvoice || !initData()) { setMessage("Оплата в Stars работает только внутри Telegram."); return; }
    setBusy(plan); setMessage("");
    try {
      const response = await post("/api/subscription/invoice", { initData: initData(), plan });
      const data = await response.json();
      if (!response.ok || !data.link) throw new Error(data.error || "Не удалось создать счёт.");
      webApp.openInvoice(data.link, (status) => {
        setBusy("");
        if (status === "paid") {
          setMessage("Оплата прошла — открываю доступ…");
          webApp.HapticFeedback?.notificationOccurred("success");
          window.setTimeout(onPaid, 1500);
          window.setTimeout(onPaid, 6000);
        } else if (status === "failed") setMessage("Оплата не прошла. Попробуйте ещё раз или напишите /paysupport боту.");
        else if (status === "pending") setMessage("Платёж обрабатывается — доступ откроется автоматически.");
      });
    } catch (error) {
      setBusy("");
      setMessage(error instanceof Error ? error.message : "Ошибка оплаты.");
    }
  }

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setBusy("restore"); setMessage("");
    const response = await post("/api/paddle/restore", { email, receipt });
    const data = await response.json().catch(() => ({}));
    setBusy("");
    if (response.ok) { setMessage("Готово — подписка подключена к этому устройству."); onPaid(); }
    else setMessage(data.error || "Не удалось войти.");
  }

  const firstMonth = paddle ? paddle.prices.month * (100 - paddle.prices.firstMonthDiscountPercent) / 100 : 0;
  const plans = useStars
    ? subscription.stars.map((plan) => ({
        key: plan.key, best: plan.key === "year", name: plan.key === "year" ? "Год" : plan.key === "intro" ? "Первый месяц" : "Месяц",
        price: plan.stars.toLocaleString("ru-RU") + " ⭐", tag: plan.key === "intro" ? "−50%" : plan.key === "year" ? "2 месяца в подарок" : "",
        note: plan.key === "intro" ? "30 дней, дальше — месяц или год" : plan.key === "year" ? "365 дней одним платежом" : "автопродление, отмена в любой момент",
        buy: () => void buyStars(plan.key) }))
    : paddle ? [
        { key: "month", best: false, name: "Месяц", price: paddle.discountId ? cents(firstMonth) : cents(paddle.prices.month), tag: paddle.discountId ? "−50% первый месяц" : "",
          note: paddle.discountId ? "первый месяц, затем " + cents(paddle.prices.month) + " в месяц · отмена в любой момент" : "в месяц · автопродление, отмена в любой момент",
          buy: () => void buyPaddle("month") },
        { key: "year", best: true, name: "Год", price: cents(paddle.prices.year), tag: "2 месяца в подарок",
          note: "≈ " + cents(paddle.prices.year / 12) + " в месяц · продлевается раз в год", buy: () => void buyPaddle("year") },
      ] : [];

  return (
    <section className="paywall" aria-label="Подписка Deal Radar">
      <div className="paywall-head">
        <span className="paywall-badge">⭐ Deal Radar Pro</span>
        <h2>{title || "Откройте все сделки"}</h2>
        <p>Выгодные объявления сразу после появления, оценка рынка, разбор прибыли и торга, поиск модели, AI-советник и уведомления в Telegram.</p>
      </div>
      {plans.length ? (
        <>
          <label className="paywall-consent">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>Согласен с <a href="#terms" onClick={(event) => { event.preventDefault(); (document.getElementById("paywall-terms") as HTMLDetailsElement | null)?.setAttribute("open", ""); }}>условиями</a> и с тем, что доступ начинается сразу после оплаты (право на отказ в течение 14 дней при этом не действует).</span>
          </label>
          <div className="plan-grid">
            {plans.map((plan) => (
              <button type="button" key={plan.key} className={"plan-card" + (plan.best ? " best" : "")} onClick={plan.buy} disabled={busy !== "" || !consent}>
                {plan.tag ? <span className="plan-tag">{plan.tag}</span> : null}
                <strong>{plan.name}</strong>
                <span className="plan-price">{plan.price}</span>
                <small>{plan.note}</small>
                <span className="plan-cta">{busy === plan.key ? "Открываю оплату…" : "Оформить"}</span>
              </button>
            ))}
          </div>
          {!consent ? <p className="paywall-note">Отметьте согласие, чтобы выбрать тариф.</p> : null}
        </>
      ) : <p className="paywall-note">Оплата скоро появится. Если вы уже оплатили — войдите ниже.</p>}
      {message ? <p className="tool-notice" role="status">{message}</p> : null}

      {paddle ? (
        restore ? (
          <form className="restore-form" onSubmit={signIn}>
            <b>Уже оплатили на сайте или в другом приложении?</b>
            <label>E-mail, указанный при оплате<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></label>
            <label>Номер счёта из письма Paddle<input required value={receipt} onChange={(event) => setReceipt(event.target.value)} placeholder="например 123-45678" /></label>
            <button type="submit" className="secondary-button" disabled={busy !== ""}>{busy === "restore" ? "Проверяю…" : "Войти"}</button>
          </form>
        ) : <button type="button" className="link-button" onClick={() => setRestore(true)}>У меня уже есть подписка</button>
      ) : null}

      <details className="paywall-terms" id="paywall-terms"><summary>Условия подписки</summary><ul>
        {useStars ? <>
          <li>Оплата в Telegram Stars. Первый месяц за полцены — один раз, 30 дней без автопродления.</li>
          <li>Месяц продлевается каждые 30 дней; отмена в профиле Deal Radar или в настройках Telegram, доступ остаётся до конца оплаченного периода. Год — один платёж за 365 дней.</li>
        </> : <>
          <li>Оплата через Paddle — он продавец и сам начисляет НДС. Карта, iDEAL, PayPal и другие способы.</li>
          <li>Месяц и год продлеваются автоматически. Отмена в любой момент в кабинете Paddle (профиль → «Управлять подпиской»), доступ остаётся до конца оплаченного периода. Скидка 50% — только на первый месяц нового покупателя.</li>
        </>}
        <li>Deal Radar показывает объявления и оценку рынка — это информация, а не гарантия прибыли.</li>
        <li>Проблемы с оплатой: команда /paysupport в боте или e-mail из раздела «Контакты».</li>
      </ul></details>
    </section>
  );
}

/** Thin strip while a cancelled subscription or a one-time period runs out. */
export function StatusBanner({ subscription, onUpgrade }: { subscription: Sub; onUpgrade: () => void }) {
  const access = subscription.access;
  if (!subscription.paywall || access?.mode !== "subscribed" || access.recurring) return null;
  const left = daysLeft(access.until);
  if (left > 5) return null;
  return (
    <button type="button" className="trial-banner" onClick={onUpgrade}>
      <span>Подписка заканчивается {left > 1 ? "через " + left + " дн." : "сегодня"}</span><b>Продлить ›</b>
    </button>
  );
}

/** Subscription block in the profile: status, management, plan purchase. */
export function SubscriptionCard({ subscription, onOpenPaywall }: { subscription: Sub; onOpenPaywall: () => void }) {
  const [notice, setNotice] = useState("");
  const access = subscription.access;
  if (!subscription.paywall) return null;

  async function cancelStars() {
    const response = await post("/api/subscription/cancel", { initData: initData() });
    const data = await response.json().catch(() => ({}));
    setNotice(response.ok ? "Автопродление выключено. Доступ сохранится до " + dateLabel(data.until) + "." : data.error || "Не удалось изменить подписку.");
    if (response.ok) subscription.refresh();
  }
  async function manage() {
    const response = await post("/api/paddle/portal");
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.url) window.open(data.url, "_blank", "noopener");
    else setNotice(data.error || "Не удалось открыть кабинет.");
  }
  async function signOut() {
    await post("/api/account/logout");
    setNotice("Это устройство отключено от подписки.");
    subscription.refresh();
  }

  const planName = access?.plan === "year" ? "Годовая" : access?.plan === "intro" ? "Первый месяц" : "Ежемесячная";
  const status = access?.mode === "subscribed"
    ? planName + " подписка до " + dateLabel(access.until) + (access.canceling ? " · отмена запланирована" : access.recurring ? " · продлевается автоматически" : "")
    : "Подписка не оформлена";
  return (
    <div className="v2-card">
      <div className="v2-card-head"><h3>Подписка</h3></div>
      <p className="v2-hint"><b>{status}</b>{access?.source ? " · оплата " + (access.source === "paddle" ? "на сайте (Paddle)" : "в Telegram Stars") : ""}</p>
      <div className="detail-tools">
        <button type="button" className="tool-button" onClick={onOpenPaywall}>{access?.mode === "subscribed" ? "Продлить или сменить тариф" : "Оформить подписку"}</button>
        {access?.source === "paddle" ? <button type="button" className="tool-button" onClick={() => void manage()}>Управлять подпиской</button> : null}
        {access?.source === "stars" && access.recurring ? <button type="button" className="tool-button" onClick={() => void cancelStars()}>Отменить автопродление</button> : null}
        {subscription.signedIn ? <button type="button" className="tool-button" onClick={() => void signOut()}>Выйти на этом устройстве</button> : null}
      </div>
      {notice ? <p className="tool-notice" role="status">{notice}</p> : null}
    </div>
  );
}
