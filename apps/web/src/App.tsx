import { useCallback, useEffect, useState, type ReactNode } from "react";

interface Proof { action: string; hash: string; chainId: string; at: string }
interface Status { chainId: string; keg: string; buyer: string; inflow: string; outflow: string; locked: string; proofs: Proof[] }
type Tab = "Home" | "Verify / App" | "Demo";

async function api<T = any>(action: string, body: object = {}): Promise<T> {
  const res = await fetch(`/api/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => { throw new Error("demo service offline: run pnpm dev"); });
  if (!res.ok) throw new Error(json.error);
  return json;
}

const card = "rounded-2xl border-2 border-ink bg-white p-4 shadow-hard";
const btn = "rounded-full border-2 border-ink px-5 py-2 font-bold shadow-hard disabled:opacity-40";
const micro = "font-mono text-[11px] uppercase tracking-[0.08em]";
const network = (id?: string) => (id === "11155111" ? "Ethereum Sepolia" : id === "31337" ? "Local Anvil" : "Offline");
const usdc = (v?: string) => (v === undefined ? "—" : (Number(v) / 1e6).toFixed(2));

function TxList({ items }: { items: Proof[] }) {
  if (!items.length) return <p className="text-sm">No transactions recorded yet.</p>;
  return (
    <ul className="space-y-2">
      {items.slice().reverse().map((p) => (
        <li key={p.hash} className="rounded-xl border-2 border-ink bg-cream p-2">
          <div className={micro}>{p.action} · {p.at.slice(0, 19)}Z</div>
          {p.chainId === "11155111"
            ? <a className="break-all font-mono text-xs underline" href={`https://sepolia.etherscan.io/tx/${p.hash}`} target="_blank" rel="noreferrer">{p.hash}</a>
            : <span className="break-all font-mono text-xs">{p.hash}</span>}
        </li>
      ))}
    </ul>
  );
}

function Diagram() {
  const box = (y: number, fill: string, title: string, sub: string) => (
    <g key={title}>
      <rect x="34" y={y + 4} width="300" height="62" rx="14" fill="#14181F" />
      <rect x="30" y={y} width="300" height="62" rx="14" fill={fill} stroke="#14181F" strokeWidth="2" />
      <text x="180" y={y + 27} textAnchor="middle" fontWeight="800" fontSize="15" fill="#14181F">{title}</text>
      <text x="180" y={y + 46} textAnchor="middle" fontSize="11" fontFamily="monospace" fill="#14181F">{sub}</text>
    </g>
  );
  return (
    <svg viewBox="0 0 364 320" className="w-full" role="img" aria-label="USDC is locked, a deterministic check runs, then the miner is paid or the buyer is refunded">
      {box(10, "#F7F3EB", "1. USDC locked", "buyer-signed terms")}
      <path d="M180 78 V112 M172 104 L180 114 L188 104" stroke="#14181F" strokeWidth="2.5" fill="none" />
      {box(118, "#FFFFFF", "2. Plain-code verifier", "signed receipt")}
      <path d="M140 186 L90 232 M220 186 L270 232" stroke="#14181F" strokeWidth="2.5" fill="none" />
      <g transform="translate(0 236)">
        <rect x="10" width="160" height="66" rx="14" fill="#1D9A78" stroke="#14181F" strokeWidth="2" />
        <rect x="194" width="160" height="66" rx="14" fill="#EAB308" stroke="#14181F" strokeWidth="2" />
        <g textAnchor="middle" fill="#14181F" fontWeight="800" fontSize="14">
          <text x="90" y="30">3a. Miner paid</text><text x="274" y="30">3b. Buyer refunded</text>
        </g>
        <g textAnchor="middle" fill="#14181F" fontSize="10" fontFamily="monospace">
          <text x="90" y="49">valid + on time</text><text x="274" y="49">after timeout</text>
        </g>
      </g>
    </svg>
  );
}

function Field({ label, help, value, onChange }: { label: string; help: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className={micro}>{label}</span>
      <input className="mt-1 w-full rounded-xl border-2 border-ink bg-white p-2 font-mono" value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="text-xs">{help}</span>
    </label>
  );
}

function Demo({ status, refresh }: { status: Status | null; refresh: () => void }) {
  const [form, setForm] = useState({ account: "0000014579", institution: "011", usdc: "1", ttlSec: "600" });
  const [log, setLog] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm({ ...form, [k]: v });
  const act = async (action: string, body: object = {}) => {
    setBusy(true);
    try {
      const r = await api(action, body);
      setLog(action === "attack"
        ? { ok: r.blocked, text: r.blocked ? `Blocked: revert ${r.error}()` : r.error }
        : { ok: true, text: JSON.stringify(r, null, 2) });
    } catch (e) {
      setLog({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
    refresh();
  };
  const off = busy || !status;
  return (
    <section className="space-y-4">
      <ol className="grid grid-cols-4 gap-2">
        {["1 Lock", "2 Verify + Settle", "3 Refund", "4 Proofs"].map((s) => <li key={s} className={`${micro} rounded-full border-2 border-ink bg-cream py-1 text-center`}>{s}</li>)}
      </ol>
      {!status && <p className={card}>The demo service is offline, so nothing is shown. Run <code className="font-mono">pnpm dev</code>.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <div className={`${card} space-y-3`}>
          <Field label="Account number" help="10-digit NUBAN. The default is the CBN standard's worked example." value={form.account} onChange={set("account")} />
          <Field label="Institution code" help="3 digits for a commercial bank, 5 for other institutions." value={form.institution} onChange={set("institution")} />
          <Field label="Amount (USDC)" help="Held in escrow until a receipt arrives. Daily limit is 10." value={form.usdc} onChange={set("usdc")} />
          <Field label="Timeout (seconds)" help="After this, the money can be returned to the buyer." value={form.ttlSec} onChange={set("ttlSec")} />
          <div className="flex flex-wrap gap-3">
            <button className={`${btn} bg-coral text-white`} disabled={off} onClick={() => act("open", form)}>1 · Lock USDC</button>
            <button className={`${btn} bg-ink text-white`} disabled={off} onClick={() => act("settle")}>2 · Verify and pay</button>
            <button className={`${btn} bg-white`} disabled={off} onClick={() => act("reclaim")}>3 · Refund</button>
          </div>
        </div>
        <div className={`${card} space-y-3`}>
          <div className={micro}>Try a blocked attack</div>
          <div className="flex flex-wrap gap-2">
            {[["cap", "Overspend"], ["premature", "Early refund"], ["expired", "Late receipt"], ["badsig", "Forged receipt"]].map(([kind, label]) => (
              <button key={kind} className={`${btn} bg-white text-sm`} disabled={off} onClick={() => act("attack", { kind })}>{label}</button>
            ))}
          </div>
          {log && <pre className={`whitespace-pre-wrap break-all rounded-xl border-2 border-ink p-3 font-mono text-xs ${log.ok ? "bg-sage/20" : "bg-coral/20"}`}>{log.text}</pre>}
          <div className={micro}>Locked {usdc(status?.locked)} · In {usdc(status?.inflow)} · Out {usdc(status?.outflow)}</div>
        </div>
      </div>
    </section>
  );
}

export default function App() {
  const [tab, setTab] = useState<Tab>("Home");
  const [drawer, setDrawer] = useState(false);
  const [replay, setReplay] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const refresh = useCallback(() => { api<Status>("status").then(setStatus).catch(() => setStatus(null)); }, []);
  useEffect(refresh, [refresh]);
  const [recorded, setRecorded] = useState<Proof[]>([]);
  useEffect(() => {
    fetch("/sepolia-proofs.json").then((r) => r.json()).then(setRecorded).catch(() => setRecorded([]));
  }, []);
  const feature = (t: string, d: ReactNode) => <div key={t} className={card}><h3 className="font-extrabold">{t}</h3><p className="text-sm">{d}</p></div>;

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-ink px-6 py-3">
        <div className="flex items-center gap-2 text-xl font-extrabold">
          <svg width="26" height="26" viewBox="0 0 26 26"><rect x="4" y="2" width="18" height="22" rx="6" fill="#E84C3D" stroke="#14181F" strokeWidth="2" /><path d="M4 9H22M4 17H22" stroke="#14181F" strokeWidth="2" /></svg>
          Keg
        </div>
        <nav className="flex gap-2">
          {(["Home", "Verify / App", "Demo"] as Tab[]).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-full border-2 border-ink px-4 py-1 text-sm font-bold ${tab === t ? "bg-ink text-white" : "bg-white"}`}>{t}</button>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <span className={`${micro} rounded-full border-2 border-ink px-3 py-1 ${status ? "bg-sage text-white" : "bg-cream"}`}>{network(status?.chainId)}</span>
          {status && <span className={`${micro} rounded-full border-2 border-ink bg-white px-3 py-1`}>{status.buyer.slice(0, 6)}…{status.buyer.slice(-4)}</span>}
          <button className={`${btn} bg-white text-sm`} onClick={() => setDrawer(true)}>Proofs</button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl p-6">
        {tab === "Home" && (
          <div className="grid items-center gap-8 lg:grid-cols-2">
            <div className="space-y-5">
              <h1 className="text-5xl font-extrabold tracking-[-0.03em]">Pay only for checked answers.</h1>
              <p className="text-lg">Plain code checks bank numbers, payment links and settlement terms.<br />USDC moves on a signed receipt, or comes back after a timeout.</p>
              <div className="flex gap-3">
                <button className={`${btn} bg-coral text-white`} onClick={() => setTab("Verify / App")}>Verify something</button>
                <button className={`${btn} bg-white`} onClick={() => setTab("Demo")}>Run 60s Demo →</button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {feature("No LLM", "Same input, same answer.")}
                {feature("Escrowed", "Neither side can pull funds early.")}
                {feature("Honest", "No list loaded means no all-clear.")}
              </div>
              <p className="text-xs">Testnet only. Unaudited. One trusted attestor signs receipts.</p>
            </div>
            <div className={card}><Diagram /></div>
          </div>
        )}
        {tab === "Verify / App" && <Verify />}
        {tab === "Demo" && <Demo status={status} refresh={refresh} />}
      </main>

      {drawer && (
        <aside className="fixed inset-y-0 right-0 z-10 w-full max-w-md space-y-3 overflow-y-auto border-l-2 border-ink bg-canvas p-5">
          <div className="flex justify-between">
            <h2 className="text-2xl font-extrabold">Proofs</h2>
            <button className={`${btn} bg-white text-sm`} onClick={() => setDrawer(false)}>Close</button>
          </div>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={replay} onChange={(e) => setReplay(e.target.checked)} /> Verified Replay (recorded Sepolia transactions)
          </label>
          <TxList items={replay ? recorded : status?.proofs ?? []} />
        </aside>
      )}
    </div>
  );
}

function Verify() {
  const [url, setUrl] = useState("");
  const [out, setOut] = useState("");
  const run = async () => {
    try {
      const res = await fetch("/miners/phishing", { method: "POST", body: JSON.stringify({ url }) });
      setOut(JSON.stringify(await res.json(), null, 2));
    } catch {
      setOut("Miner service offline: run pnpm dev");
    }
  };
  return (
    <div className={`${card} mx-auto max-w-xl space-y-3`}>
      <h2 className="text-2xl font-extrabold">Check a payment link</h2>
      <Field label="Domain or URL" help="Compared against official African payment and crypto domains." value={url} onChange={setUrl} />
      <button className={`${btn} bg-coral text-white`} onClick={run} disabled={!url}>Check</button>
      {out && <pre className="whitespace-pre-wrap break-all rounded-xl border-2 border-ink bg-cream p-3 font-mono text-xs">{out}</pre>}
    </div>
  );
}
