"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [name, setName] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await fetch(`/api/auth/${mode}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, name }) });
    const j = await r.json(); setBusy(false);
    if (!r.ok) return setErr(j.error ?? "Something went wrong");
    router.push(mode === "signup" ? "/profile" : "/");
  }
  const input = "w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-stone-900 focus:ring-4 focus:ring-stone-200";
  const link = "text-sm font-medium text-stone-700 underline-offset-4 hover:text-stone-900 hover:underline";
  return (
    <main className="mx-auto grid min-h-screen max-w-5xl items-center gap-10 px-5 py-10 md:grid-cols-2">
      <section className="pop space-y-5">
        <div className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-sm font-medium text-orange-700 shadow-sm ring-1 ring-stone-200">🛵 Food delivery, by conversation</div>
        <h1 className="text-5xl font-extrabold tracking-tight text-stone-900">Twiggy <span className="text-orange-600">Genie</span></h1>
        <p className="max-w-md text-lg text-stone-600">Looking for love? <em>“How about a love-at-first-bite?”</em> Standards high, allergens low. That&apos;s how we date food.</p>
      </section>
      <section className="pop rounded-2xl bg-white p-8 shadow-lg ring-1 ring-stone-200">
        {mode === "forgot" ? (
          <div className="space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight">Forgot your password?</h2>
            <p className="text-sm text-stone-600">Password reset by email isn&apos;t set up in this demo, because there is no email service connected. You can create a new account with a different email in under a minute.</p>
            <button className="w-full rounded-lg bg-stone-900 py-3 font-semibold text-white transition hover:bg-stone-800" onClick={() => { setMode("signup"); setErr(""); }}>Create a new account</button>
            <button className={link} onClick={() => { setMode("login"); setErr(""); }}>Back to log in</button>
          </div>
        ) : (
          <>
            <h2 className="text-2xl font-semibold tracking-tight">{mode === "login" ? "Welcome back" : "Create your account"}</h2>
            <p className="mt-1 text-sm text-stone-500">{mode === "login" ? "Log in to keep ordering." : "It takes under a minute."}</p>
            <form onSubmit={submit} className="mt-6 flex flex-col gap-3">
              {mode === "signup" && <input className={input} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />}
              <input className={input} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <input className={input} type="password" placeholder="Password (8+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} required />
              {mode === "login" && <button type="button" className={`${link} self-end`} onClick={() => { setMode("forgot"); setErr(""); }}>Forgot password?</button>}
              {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
              <button disabled={busy} className="rounded-lg bg-stone-900 py-3 font-semibold text-white transition hover:bg-stone-800 disabled:opacity-60">
                {busy ? "Please wait…" : mode === "login" ? "Log in" : "Sign up"}
              </button>
            </form>
            <button className={`${link} mt-5`} onClick={() => { setMode(mode === "login" ? "signup" : "login"); setErr(""); }}>
              {mode === "login" ? "New here? Create an account" : "Already have an account? Log in"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}