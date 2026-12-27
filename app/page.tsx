"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Md from "@/components/Md";
import DishImage from "@/components/DishImage";

type Tool = { id: string; name: string; input: unknown; output?: unknown };
type Msg = { role: "user" | "assistant"; text: string; tools: Tool[] };
type Cart = { restaurant_name: string | null; items: { dish_id: string; name: string; qty: number; price: number; line_total: number }[]; total: number; eta_min: number | null };
type Order = { order_id: string; status: string; restaurant_name: string; total: number; eta_min: number; step: number; steps: number };
type User = { name: string; diet: string; allergens: string[]; budget: number; city: string };

const SUGGESTIONS = [
  { icon: "🌶️", text: "Order something spicy under ₹300 that arrives in 30 minutes" },
  { icon: "🥗", text: "Show me the best rated veg options near me" },
  { icon: "🧾", text: "Where is my order?" },
];
const TOOL_LABEL: Record<string, string> = {
  search_restaurants: "Searching restaurants", get_menu: "Reading the menu", add_to_cart: "Updating your cart", view_cart: "Checking your cart",
  preview_order: "Preparing your order preview", place_order: "Placing your order", track_order: "Checking your order", cancel_order: "Cancelling your order",
};
const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const STEP_LABEL: Record<string, string> = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled" };
const pill: Record<string, string> = {
  DELIVERED: "bg-green-100 text-green-700", CANCELLED: "bg-red-100 text-red-700", OUT_FOR_DELIVERY: "bg-blue-100 text-blue-700",
  PREPARING: "bg-amber-100 text-amber-700", ACCEPTED: "bg-amber-100 text-amber-700", PLACED: "bg-gray-100 text-gray-700",
};

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [history, setHistory] = useState<unknown[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [input, setInput] = useState(""); const [busy, setBusy] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const loadCart = useCallback(async () => { const r = await fetch("/api/cart"); if (r.ok) setCart(await r.json()); }, []);
  const loadOrders = useCallback(async () => { const r = await fetch("/api/orders"); if (r.ok) setOrders((await r.json()).orders); }, []);

  useEffect(() => {
    fetch("/api/auth/me").then(async (r) => { if (!r.ok) router.push("/login"); else { setUser((await r.json()).user); loadCart(); loadOrders(); } });
  }, [router, loadCart, loadOrders]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs]);
  // live tracking: poll while any order is still moving (the server simulator computes the status on each read)
  useEffect(() => {
    if (!orders.some((o) => !["DELIVERED", "CANCELLED"].includes(o.status))) return;
    const t = setInterval(loadOrders, 3000); return () => clearInterval(t);
  }, [orders, loadOrders]);

  async function send(text: string) {
    text = text.trim(); if (!text || busy) return;
    setBusy(true); setInput(""); setPreviewReady(false);
    setMsgs((m) => [...m, { role: "user", text, tools: [] }, { role: "assistant", text: "", tools: [] }]);
    const patch = (fn: (a: Msg) => Msg) => setMsgs((m) => [...m.slice(0, -1), fn(m[m.length - 1])]);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: text, history }) });
      if (!res.ok || !res.body) { const e = errText(await res.json().catch(() => ({}))); patch((a) => ({ ...a, text: e })); return; }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n"); buf = lines.pop() ?? "";
        for (const line of lines.filter(Boolean)) {
          const ev = JSON.parse(line);
          if (ev.t === "text") patch((a) => ({ ...a, text: a.text + ev.text }));
          else if (ev.t === "tool") patch((a) => ({ ...a, tools: [...a.tools, { id: ev.id, name: ev.name, input: ev.input }] }));
          else if (ev.t === "result") {
            patch((a) => ({ ...a, tools: a.tools.map((t) => (t.id === ev.id ? { ...t, output: ev.output } : t)) }));
            if (ev.name === "preview_order" && ev.output?.ok) setPreviewReady(true);
            if (["add_to_cart", "place_order", "cancel_order", "preview_order"].includes(ev.name)) { loadCart(); loadOrders(); }
          }
          else if (ev.t === "error") patch((a) => ({ ...a, text: a.text + `\n⚠️ ${ev.message}` }));
          else if (ev.t === "done") setHistory((h) => [...h, { role: "user", content: text }, ...ev.messages]);
        }
      }
    } finally { setBusy(false); loadCart(); loadOrders(); }
  }
  const errText = (j: { error?: string }) => `⚠️ ${j.error ?? "Request failed"}`;

  async function setQty(dish_id: string, qty: number) {
    await fetch("/api/cart", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dish_id, qty, mode: "set" }) });
    setPreviewReady(false); loadCart();
  }
  async function logout() { await fetch("/api/auth/logout", { method: "POST" }); router.push("/login"); }
  if (!user) return <main className="grid min-h-screen place-items-center text-gray-500">Loading…</main>;

  const card = "rounded-2xl bg-white p-4 shadow-md ring-1 ring-stone-200 backdrop-blur";
  const chip = "rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-gray-700 ring-1 ring-stone-200";

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-3 p-3 lg:h-screen">
      <header className="flex flex-wrap items-center justify-between gap-2 px-1">
        <h1 className="text-2xl font-extrabold tracking-tight">🛵 Twiggy <span className="text-orange-600">Genie</span></h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className={chip}>{user.diet}</span>
          <span className={chip}>{user.allergens.length ? `no ${user.allergens.join(", ")}` : "no allergens"}</span>
          <span className={chip}>₹{user.budget}</span>
          <span className={chip}>📍 {user.city || "set a city"}</span>
          <Link href="/profile" className="rounded-full bg-orange-600 px-3 py-1 text-xs font-semibold text-white hover:bg-orange-700">Profile</Link>
          <button onClick={logout} className="text-xs text-gray-500 hover:underline">Log out</button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[1fr_340px]">
        <section className="flex min-h-[70vh] min-w-0 flex-col overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-stone-200 lg:min-h-0">
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {!msgs.length && (
              <div className="pop mx-auto mt-6 max-w-lg space-y-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-900 text-lg font-bold text-white" aria-hidden="true">T</div>
                <h2 className="text-2xl font-bold">Hi {user.name || "there"}, what are you craving?</h2>
                <p className="text-sm text-gray-600">Tell me in your own words. I&apos;ll respect your diet and allergens, and I&apos;ll always show you the order before placing it.</p>
                <div className="flex flex-col gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button key={s.text} onClick={() => send(s.text)} className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-left text-sm transition hover:border-stone-900">
                      {s.text}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`pop flex gap-2 ${m.role === "user" ? "justify-end" : ""}`}>
                {m.role === "assistant" && <div className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange-100 text-lg">🧞</div>}
                <div className={`min-w-0 max-w-[88%] space-y-1.5 ${m.role === "user" ? "items-end" : ""}`}>
                  {m.tools.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {m.tools.map((t) => {
                        const failed = (t.output as { ok?: boolean })?.ok === false, pending = t.output === undefined;
                        return (
                          <details key={t.id} className="group max-w-full rounded-lg bg-gray-50 text-xs text-gray-600 ring-1 ring-gray-200">
                            <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-1">
                              <span>{pending ? "⏳" : failed ? "⚠️" : "✅"}</span>
                              <span>{TOOL_LABEL[t.name] ?? t.name}</span>
                              <code className="text-[10px] text-gray-400">{t.name}</code>
                            </summary>
                            <pre className="max-h-56 overflow-auto border-t border-gray-200 p-2 text-[11px] whitespace-pre-wrap">{JSON.stringify({ input: t.input, output: t.output }, null, 1)}</pre>
                          </details>
                        );
                      })}
                    </div>
                  )}
                  {m.role === "user" ? (
                    <div className="ml-auto w-fit rounded-2xl rounded-br-md bg-gradient-to-r from-orange-500 to-red-500 px-4 py-2.5 text-white shadow">{m.text}</div>
                  ) : m.text ? (
                    <div className="rounded-2xl rounded-bl-md bg-orange-50 px-4 py-2.5 text-gray-800 ring-1 ring-stone-200"><Md text={m.text} /></div>
                  ) : busy && i === msgs.length - 1 ? (
                    <div className="w-fit rounded-2xl rounded-bl-md bg-orange-50 px-4 py-3 ring-1 ring-stone-200"><span className="dot" /><span className="dot" /><span className="dot" /></div>
                  ) : null}
                </div>
              </div>
            ))}
            <div ref={bottom} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="flex gap-2 border-t border-orange-100 bg-white p-3">
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. something spicy under ₹300, no peanuts"
              className="min-w-0 flex-1 rounded-xl border border-orange-200 px-4 py-3 outline-none focus:border-orange-500 focus:ring-4 focus:ring-stone-200" />
            <button disabled={busy || !input.trim()} className="rounded-xl bg-gradient-to-r from-orange-500 to-red-500 px-5 font-semibold text-white shadow shadow-orange-200 transition hover:brightness-105 disabled:opacity-50">Send</button>
          </form>
        </section>

        <aside className="min-h-0 space-y-3 overflow-y-auto">
          <div className={card}>
            <h2 className="mb-2 flex items-center justify-between font-bold">🛒 Your cart {cart?.eta_min ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">~{cart.eta_min} min</span> : null}</h2>
            {!cart?.items.length ? <p className="py-3 text-center text-sm text-gray-500">Your cart is empty. Ask Genie for something tasty.</p> : (
              <>
                <p className="mb-2 text-xs text-gray-500">From <b className="text-gray-700">{cart.restaurant_name}</b></p>
                <ul className="divide-y divide-orange-50">
                  {cart.items.map((i) => (
                    <li key={i.dish_id} className="flex items-center gap-2 py-2 text-sm">
                      <DishImage name={i.name} />
<span className="min-w-0 flex-1 truncate" title={i.name}>{i.name}</span>
                      <span className="flex items-center gap-1.5">
                        <button onClick={() => setQty(i.dish_id, i.qty - 1)} className="h-6 w-6 rounded-full bg-orange-100 font-bold text-orange-700 hover:bg-orange-200">−</button>
                        <span className="w-4 text-center">{i.qty}</span>
                        <button onClick={() => setQty(i.dish_id, i.qty + 1)} className="h-6 w-6 rounded-full bg-orange-100 font-bold text-orange-700 hover:bg-orange-200">+</button>
                      </span>
                      <span className="w-14 text-right font-medium">₹{i.line_total}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 flex justify-between border-t border-orange-100 pt-2 text-base font-bold"><span>Total</span><span>₹{cart.total}</span></p>
                <div className="mt-3 flex gap-2">
                  <button disabled={busy} onClick={() => send("Show me a preview of my order")} className="flex-1 rounded-xl border border-orange-500 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-50 disabled:opacity-50">Preview order</button>
                  {previewReady && <button disabled={busy} onClick={() => send("yes")} className="pop flex-1 rounded-xl bg-green-600 py-2 text-sm font-semibold text-white shadow hover:bg-green-700 disabled:opacity-50">Yes, place it</button>}
                </div>
              </>
            )}
          </div>

          <div className={card}>
            <h2 className="mb-2 font-bold">📦 Orders</h2>
            {!orders.length && <p className="py-3 text-center text-sm text-gray-500">No orders yet</p>}
            <div className="space-y-3">
              {orders.map((o) => {
                const idx = STEPS.indexOf(o.status);
                return (
                  <div key={o.order_id} className="rounded-xl bg-orange-50/60 p-3 text-sm ring-1 ring-stone-200">
                    <div className="flex items-center justify-between"><b>{o.order_id}</b><span className="font-medium">₹{o.total}</span></div>
                    <div className="mt-0.5 flex items-center justify-between text-xs text-gray-500">
                      <span className="truncate">{o.restaurant_name}</span>
                      <span className={`rounded-full px-2 py-0.5 font-medium ${pill[o.status] ?? "bg-gray-100"}`}>{STEP_LABEL[o.status] ?? o.status}</span>
                    </div>
                    {o.status !== "CANCELLED" && (
                      <div className="mt-2.5 flex items-center">
                        {STEPS.map((s, k) => (
                          <div key={s} className="flex flex-1 items-center last:flex-none">
                            <div title={STEP_LABEL[s]} className={`h-3 w-3 shrink-0 rounded-full ${k <= idx ? "bg-green-500" : "bg-gray-300"} ${k === idx && idx < 4 ? "ring-4 ring-green-200" : ""}`} />
                            {k < STEPS.length - 1 && <div className={`h-0.5 flex-1 ${k < idx ? "bg-green-500" : "bg-gray-200"}`} />}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
