"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const ALLERGENS = ["peanut", "tree nut", "milk", "egg", "soy", "gluten", "shellfish", "fish", "sesame", "mustard"];
const DIETS = [
  { v: "veg", label: "Vegetarian", icon: "🥗" }, { v: "jain", label: "Jain", icon: "🌿" },
  { v: "eggetarian", label: "Eggetarian", icon: "🥚" }, { v: "nonveg", label: "Non-veg", icon: "🍗" },
];
type P = { name: string; diet: string; allergens: string[]; budget: number; address: string; city: string };

export default function Profile() {
  const router = useRouter();
  const [p, setP] = useState<P | null>(null);
  const [cities, setCities] = useState<string[]>([]);
  const [msg, setMsg] = useState(""); const [token, setToken] = useState(""); const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me").then(async (r) => (r.ok ? setP((await r.json()).user) : router.push("/login")));
    fetch("/api/cities").then((r) => r.json()).then((j) => setCities(j.cities));
  }, [router]);
  if (!p) return <main className="grid min-h-screen place-items-center text-gray-500">Loading…</main>;

  const toggle = (a: string) => setP({ ...p, allergens: p.allergens.includes(a) ? p.allergens.filter((x) => x !== a) : [...p.allergens, a] });
  async function save() {
    const r = await fetch("/api/auth/me", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
    const j = await r.json();
    setMsg(r.ok ? "Saved ✓" : j.error);
    if (r.ok) setTimeout(() => router.push("/"), 600);
  }
  async function makeToken() { setToken((await (await fetch("/api/auth/mcp-token", { method: "POST" })).json()).token); setCopied(false); }
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const snippet = `URL:    ${origin}/mcp\nHeader: Authorization: Bearer ${token}`;
  const field = "mt-1 w-full rounded-xl border border-orange-200 bg-white px-4 py-2.5 outline-none focus:border-orange-500 focus:ring-4 focus:ring-orange-100";
  const card = "rounded-3xl bg-white/90 p-6 shadow-lg ring-1 ring-orange-100";

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-5 py-8">
      <header className="flex items-center justify-between">
        <h1 className="text-3xl font-extrabold">Your <span className="text-orange-600">profile</span></h1>
        <Link href="/" className="text-sm font-medium text-orange-700 hover:underline">← Back to chat</Link>
      </header>
      <p className="text-gray-600">Genie and the server use this to keep every order safe for you.</p>

      <section className={`${card} space-y-5`}>
        <label className="block text-sm font-semibold">Name<input className={field} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
        <div>
          <p className="text-sm font-semibold">Diet</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {DIETS.map((d) => (
              <button type="button" key={d.v} onClick={() => setP({ ...p, diet: d.v })}
                className={`rounded-xl border px-3 py-3 text-sm font-medium transition ${p.diet === d.v ? "border-orange-500 bg-orange-50 text-orange-800 ring-2 ring-orange-200" : "border-orange-100 bg-white hover:bg-orange-50"}`}>
                <span className="block text-xl">{d.icon}</span>{d.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="text-sm font-semibold">Allergens <span className="font-normal text-gray-500">(these dishes are never shown or added)</span></p>
          <div className="mt-2 flex flex-wrap gap-2">
            {ALLERGENS.map((a) => (
              <button type="button" key={a} onClick={() => toggle(a)}
                className={`rounded-full border px-3 py-1.5 text-sm transition ${p.allergens.includes(a) ? "border-red-400 bg-red-50 font-medium text-red-700" : "border-orange-100 bg-white hover:bg-orange-50"}`}>
                {p.allergens.includes(a) ? "🚫 " : ""}{a}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold">Default budget (₹)<input className={field} type="number" min={0} value={p.budget} onChange={(e) => setP({ ...p, budget: Number(e.target.value) })} /></label>
          <label className="block text-sm font-semibold">City
            <select className={field} value={p.city} onChange={(e) => setP({ ...p, city: e.target.value })}>
              <option value="">Choose a city</option>{cities.map((c) => <option key={c}>{c}</option>)}
            </select></label>
        </div>
        <label className="block text-sm font-semibold">Delivery address<input className={field} value={p.address} onChange={(e) => setP({ ...p, address: e.target.value })} /></label>
        <div className="flex items-center gap-3">
          <button onClick={save} className="rounded-xl bg-gradient-to-r from-orange-500 to-red-500 px-6 py-2.5 font-semibold text-white shadow-lg shadow-orange-200 hover:brightness-105">Save and start ordering</button>
          <span className="text-sm text-gray-600">{msg}</span>
        </div>
      </section>

      <section className={`${card} space-y-3`}>
        <h2 className="text-lg font-bold">🔌 Use Twiggy from Claude, Cursor or MCP Inspector</h2>
        <p className="text-sm text-gray-600">Create a bearer token (valid 30 days) and add it to your MCP client.</p>
        <button onClick={makeToken} className="rounded-xl border border-orange-500 px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-50">Create MCP token</button>
        {token && (
          <div className="space-y-2">
            <pre className="overflow-x-auto rounded-xl bg-gray-900 p-4 text-xs leading-relaxed text-green-200">{snippet}</pre>
            <button onClick={() => { navigator.clipboard.writeText(snippet); setCopied(true); }} className="text-sm font-medium text-orange-700 hover:underline">{copied ? "Copied ✓" : "Copy"}</button>
          </div>
        )}
      </section>
    </main>
  );
}
