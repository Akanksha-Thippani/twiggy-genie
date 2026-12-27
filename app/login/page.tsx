"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [name, setName] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await fetch(`/api/auth/${mode}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, name }) });
    const j = await r.json(); setBusy(false);
    if (!r.ok) return setErr(j.error ?? "Something went wrong");
    router.push(mode === "signup" ? "/profile" : "/");
  }
  const input = "w-full rounded-xl border border-orange-200 bg-white/90 px-4 py-3 text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-orange-500 focus:ring-4 focus:ring-orange-100";
  return (
    <main className="mx-auto grid min-h-screen max-w-5xl items-center gap-10 px-5 py-10 md:grid-cols-2">
      <section className="pop space-y-5">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-sm font-medium text-orange-700 shadow-sm ring-1 ring-orange-100">🛵 Food delivery, by conversation</div>
        <h1 className="text-5xl font-extrabold tracking-tight text-gray-900">Twiggy <span className="text-orange-600">Genie</span></h1>
        <p className="max-w-md text-lg text-gray-600">Looking for love? <em>“ How about a love-at-first-bite?”</em> Standards high, allergens low. Thats is how we date food.</p>
      </section>
      <section className="pop rounded-3xl bg-white/90 p-7 shadow-xl ring-1 ring-orange-100 backdrop-blur">
        <h2 className="text-2xl font-bold">{mode === "login" ? "Welcome back" : "Create your account"}</h2>
        <p className="mt-1 text-sm text-gray-500">{mode === "login" ? "Log in to keep ordering." : "It takes under a minute."}</p>
        <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
          {mode === "signup" && <input className={input} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />}
          <input className={input} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input className={input} type="password" placeholder="Password (8+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
          <button disabled={busy} className="rounded-xl bg-gradient-to-r from-orange-500 to-red-500 py-3 font-semibold text-white shadow-lg shadow-orange-200 transition hover:brightness-105 disabled:opacity-60">
            {busy ? "Please wait…" : mode === "login" ? "Log in" : "Sign up"}
          </button>
        </form>
        <button className="mt-4 text-sm font-medium text-orange-700 hover:underline" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setErr(""); }}>
          {mode === "login" ? "New here? Create an account" : "Already have an account? Log in"}
        </button>
      </section>
    </main>
  );
}
