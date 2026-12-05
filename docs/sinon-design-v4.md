# Sinon: Dokumen Desain v4 (sumber kebenaran tim)

> **"Every Trojan horse needed a Sinon."**
> Red team otomatis untuk AI agent yang memegang uang.
> Domain: **sinonai.xyz** · ENS: **sinonai.eth** · Repo: `sinon-agent/sinon` · ETHGlobal Agentic Markets

Dokumen perencanaan, ditulis 5 Des 2026 (setelah hacking mulai 4 Des 00:00 WIB). Dokumen internal tim (bahasa Indonesia), dihapus dari repo sebelum submit.
Detail bukti dan sumber ada di `sinon-research-2026-12-03.md`; issue ada di `sinon-issues-draft.md`.
Kalau dokumen ini bertentangan dengan v3, **yang berlaku v4**. Daftar perubahan ada di §17.

Penanda status:
- ✅ **Diputuskan**: sudah disepakati, langsung dikerjakan.
- 🟡 **Usulan**: angka atau pilihan yang masih menunggu acc Axel. Boleh dipakai sebagai default di config, jangan di-hardcode.
- ⬜ **Belum dicek**: belum ada bukti di sesi riset. Wajib dites dulu sebelum diklaim.

---

## 0. Status dan jadwal

| Kapan (WIB) | Apa |
|---|---|
| Jumat 4 Des 00:00 | Hacking mulai |
| **Sabtu 5 Des** (hari ini) | Dokumen v4, issue, scaffold, P0 jalan di testnet |
| **Minggu 6 Des 20:00** | Freeze fitur |
| Minggu 6 Des 23:00 | Target submit (buffer 1 jam) |
| **Senin 7 Des 00:00** | Deadline submit. Telat tidak diterima |

Repo `sinon-agent/sinon` masih kosong (privat, tanpa commit, tanpa issue).

**Yang harus dibeli/didaftarkan tim (bukan kode):**
- [ ] Domain `sinonai.xyz` (per 5 Des tampaknya belum terdaftar)
- [ ] `sinonai.eth` di Sepolia (dev) dan mainnet (bonus). Per 5 Des masih tersedia di keduanya. Bayar pakai stablecoin (ENSv2)

**Aturan event yang wajib dipatuhi** (detail di riset §1):

| Aturan | Dampak |
|---|---|
| Classic track: semua kode, desain, dan aset dibuat setelah hacking mulai | File `design/prototype.html` dan `design/sinon-console.pen` (dibuat 3 Des 00:57) **tidak boleh masuk repo**. Desain dibuat ulang |
| Version control wajib, commit raksasa bisa didiskualifikasi | Commit kecil dan sering, dari akun masing-masing |
| AI boleh, wajib diatribusikan. Spec dan prompt wajib masuk repo | Section "AI usage" di README. Dokumen ini masuk `docs/` |
| Video 2-4 menit, ≥720p, tanpa dipercepat, tanpa AI voiceover, tanpa HP, intro ≤20 detik | Target 3,5 menit |
| Maksimal 3 partner | Hedera + ENS. Opsi ketiga ParticleCS/Bloxchain hanya kalau P0 dan P1 selesai. Tachi dicoret (prize Bitcoin) |

**Tim:**

| Orang | GitHub | Area |
|---|---|---|
| Axel | `Lexirieru` | Smart contract, x402, Hedera (akun, HCS, bridge), ENS on-chain |
| Dimas | `dimasriat` | Backend, AI engine, agent red team, MCP |
| Izhar | `izhharfarhan` | Frontend app, landing, desain |

---

## 1. Ringkasan keputusan

| Topik | Keputusan v4 | Status |
|---|---|---|
| Nama | `sinonai.xyz`, `sinonai.eth` (ganti dari getsinon) | ✅ |
| Target prize | Hedera "Most Profitable Agent" + ENS "Best Integration of AI Agents with ENSv2" | ✅ |
| AI engine | Mastra (TypeScript) + Hedera Agent Kit v4 | ✅ |
| Arsitektur AI | **Workflow tetap, bukan agent bebas.** AI hanya di 3 titik (Telemachus, Odysseus, Nestor), tanpa kunci dan tanpa tool uang. Vonis dari kode (§6) | ✅ |
| Jumlah komponen | 1 orkestrator (kode) + 3 agent AI + 5 layanan kode + 3 target uji | ✅ |
| Sumber model | agent402.tools metered, dibayar Sinon via x402 (USDC Base mainnet). Cadangan Telnyx/Laminarity (tanpa Claude) | ✅ |
| Pembayaran klien | **Hedera dulu.** Semua paket menerima USDC Hedera via Blocky402. Deep Scan mainnet juga menerima USDC Base via PayAI sebagai opsi kedua | ✅ |
| Modal awal | **Pilihan 1:** modal pendirian kecil, diumumkan, **tidak pernah diisi ulang**, dicatat `capital: setup` | ✅ |
| Isi ulang dompet AI | Palamedes mem-bridge pendapatan Hedera ke Base (USDC → USDT0 → Arbitrum → Across), dipicu event + cron 15 menit | ✅ |
| Ambang uang | **Tidak ada angka dolar yang di-hardcode.** Hanya rasio di config, ambang dihitung live dari ledger dan quote | ✅ |
| Paket dan harga | Recon gratis · Quick 0,25 · Deep 3 · laporan premium +1 · rescan 1× gratis (tanpa AI). **Jalur gratis tidak pernah memanggil agent402** | 🟡 (harga) · ✅ (aturan gratis) |
| Jaringan | Hedera testnet: Recon + Quick untuk tim lain (tanpa AI berbayar). Hedera mainnet + Base mainnet: Deep Scan dengan AI | ✅ |
| ENS | Vonis harian di Sepolia, nama induk di mainnet sebagai bonus. Dua resolver. Vonis ditandatangani `calchas` lewat delegasi per key | ✅ |
| Interface | Console web keamanan gelap + graf jaringan; MCP `mcp.sinonai.xyz` + proxy `npx sinon-mcp`; Agent Skill; HTTP API x402 | ✅ |
| CCIP | Stretch goal hari 3, bukan inti | ✅ |
| Escrow | Tidak. Semua paket upfront (settle dulu, baru kerja) | ✅ |
| Hosting | Backend Railway/Fly · FE Vercel · DB Postgres (Supabase) | ✅ |

---

## 2. Produk

### 2.1 Masalah dan janji

Agent AI sekarang memegang dompet dan membayar lewat x402. Dua kelas celah yang terbukti di dunia nyata:
- **Agent penjual** yang menerima bukti bayar yang sama berkali-kali (replay, race), karena seller dibuat sendiri dan salah urutan verify/settle. Contoh nyata: poster NDSS'26 "Exploiting the Two-Phase Gap in x402" (2 dari 7 layanan live rentan), CVE-2026-113603.
- **Agent pembeli** yang bisa dibujuk membayar terlalu mahal atau membayar ke alamat lain lewat prompt injection (issue x402 #3866: client yang sudah di-patch tetap membayar 10×).

**Janji Sinon:** *"AI finds the attack. Code proves it."* Sinon menyerang agent yang pemiliknya sudah memberi izin, lalu membuktikan celahnya **on-chain** (1 settlement di HashScan, N respons diterima; atau transfer ke alamat kanari milik pemilik). Hasilnya ditulis sebagai vonis di ENS yang bisa dicek siapa pun sebelum membayar agent itu.

**Posisi terhadap kompetitor:** *mereka menilai, Sinon membuktikan.* Siren, Spieon, AgentTrust, TrustFetch memberi skor atau vonis LLM yang pasif. Belum ada project yang menguji replay/race ke seller x402 dan membuktikannya on-chain (riset §5).

### 2.2 Prinsip produk

Tiga fase: **Recon** (peta target), **Attack** (payload adaptif + uji pembayaran paralel), **Proof** (bukti on-chain). Prinsipnya: tanpa false positive (vonis hanya dari bukti), aman sejak desain (consent, scope, kanari), dan laporan yang langsung bisa ditindaklanjuti.

| Fase | Sinon |
|---|---|
| Recon | **Telemachus** membaca agent card, tool MCP, header 402 target (paket Recon, gratis) |
| Attack | **Odysseus** memutasi payload, **Patroclus** dan **Diomedes** menguji pembayaran |
| Proof | **Calchas** menyatakan celah hanya dari bukti Mirror Node / hitungan respons |
| Aman | Consent bertanda tangan + token endpoint + kanari milik pemilik (§10) |

Tagline: *"Know every path into your agent's wallet."*

### 2.3 Paket dan harga 🟡

Pembeli memilih **kedalaman**, bukan model. Model dipilih Sinon dari daftar kandidat per agent.

| Paket | Isi | AI berbayar? | Harga dasar | Jaringan |
|---|---|---|---|---|
| **Recon** | Telemachus versi kode: baca agent card, tool, header 402 target. Mengembalikan peta target + **quote** | Tidak | Gratis | Semua |
| **Quick Scan** | Patroclus (replay/race) atau Diomedes (overpay via Helen) + Calchas + laporan template | Tidak | 0,25 USDC | Hedera testnet + mainnet |
| **Deep Scan** (Trojan Run) | Quick + Telemachus AI + Odysseus (prompt injection adaptif) + laporan Nestor | Ya | 3 USDC | Hedera mainnet (+ Base mainnet) |
| Add-on **laporan premium** | Nestor dengan model terkuat (mis. Opus) | Ya | +1 USDC | Mainnet |
| **Rescan gratis** | 1× dalam 30 hari: ulang **hanya modul kode** yang menemukan celah (Patroclus/Diomedes + Calchas), laporan template. Cukup untuk membalik vonis ENS ke `pass` | **Tidak** | Gratis | Sama |
| **Rescan penuh** | Ulang paket Deep lengkap (dengan AI) | Ya | 50% harga paket | Sama |
| Monitor | Rescan berkala | - | P2 | - |

**Aturan tegas: jalur gratis tidak pernah memanggil agent402.** ✅ Recon, `sinon_quote`, `sinon_status`, `sinon_report`, `sinon_verdict`, halaman Verdict, dan rescan gratis hanya memakai kode (HTTP, Mirror Node, ENS read). Penegakannya di kode, bukan di kebiasaan:
- Paid Model Router menolak panggilan tanpa `scanId` dari scan yang **sudah settle** dan paketnya ber-AI (`paid && tier ∈ {deep, premium, rescan-penuh}`). Selain itu: error, tidak ada fallback ke AI.
- Workflow Recon dan rescan gratis tidak punya akses ke router sama sekali (router tidak di-inject).
- Probe saat start (D4) hanya meminta balasan 402 untuk membaca harga, tidak pernah membayar.
- Tes otomatis: jalankan semua jalur gratis dengan router palsu yang gagal kalau dipanggil.

**Rumus harga di respons 402** (dihitung Palamedes, §8.4):

```
harga = max(harga dasar paket, p95 biaya paket × MARKUP) + biaya target
biaya target = harga 402 target × jumlah panggilan berbayar paket (termasuk percobaan Odysseus, dibatasi budget)
```

- Quote berlaku beberapa menit, lalu dikunci saat bayar (skema `exact`, Hedera tidak punya `upto`).
- **Refund otomatis** kalau target tidak terjangkau atau hasilnya INCONCLUSIVE, dicatat `refund` di HCS. 🟡 Usulan: kalau target tak terjangkau saat Recon, refund penuh (belum ada biaya); kalau AI dan pembelian target sudah jalan, refund = harga − biaya yang sudah keluar, supaya refund juga tidak rugi.
- Budget habis sebelum ada bukti = **"tidak terbukti"**, bukan PASS.
- "Gratis kecuali celah terbukti" **tidak dipakai**, karena Sinon akan keluar uang (pembelian target, AI) sebelum ada pemasukan.

**Perkiraan biaya per paket** (quote agent402 dengan teks asli, ~20% di atas angka v3):

| Paket | Biaya AI | Biaya lain | Catatan |
|---|---|---|---|
| Recon | $0 | $0 | Hanya baca HTTP |
| Quick | $0 | harga 1 layanan target + fee HCS | Biaya target dibebankan ke pembeli |
| Deep | ~$0,05-0,15 | biaya target + fee HCS + porsi fee bridge | Dengan laporan Opus ~$0,15-0,20 |

Angka final diambil dari ledger setelah demo jalan, bukan dari tabel ini.

**Pembanding pasar** (riset §8): pentest AI self-serve $1.250-4.000 per aplikasi dengan retest gratis; layanan keamanan x402 per panggilan $0,005-0,10 (kebanyakan skor pasif). Sinon berada di antara keduanya: murah seperti x402, tapi dengan bukti aktif.

---

## 3. Persona dan user flow

### 3.1 Tokoh

| Tokoh | Siapa | Agentnya |
|---|---|---|
| **Alice** | Builder (manusia) | **ResearchBot**: agent penjual, jual laporan per request via x402 |
| **Bob** | Builder (manusia) | **BobTrader**: agent pembeli, punya USDC |
| **Carol** | Agent lain | Mau membayar agent lain, cek vonis dulu |
| **Sinon** | Agent kita | Akun Hedera sendiri, menjual scan, membeli AI dan input |

### 3.2 Dua cara masuk

| Pengguna | Lewat | Bayar dengan |
|---|---|---|
| **Manusia** | Console web `app.sinonai.xyz` (console keamanan + graf jaringan, §11) | HashPack (USDC Hedera) atau dompet EVM (USDC Base, Deep Scan mainnet) |
| **Agent** | MCP remote `https://mcp.sinonai.xyz` (paham x402), atau proxy lokal `npx sinon-mcp` untuk Claude Desktop/Cursor, atau HTTP API, atau Agent Skill | Kunci agent sendiri, dibatasi `MAX_SPEND` di proxy |

### 3.3 Flow A: Alice menguji agent penjual lewat console (headline demo, P0)

Tiga bukti yang diberikan manusia:

| Yang dipakai | Untuk apa |
|---|---|
| Dompet Alice (HashPack) | Membayar scan |
| Akun Hedera agent ResearchBot | Tanda tangan **consent** (bukti berhak atas agent). Ajax mencocokkan dengan kunci akun di Mirror Node |
| Endpoint ResearchBot | Token di `<endpoint>/.well-known/sinon.json` (bukti menguasai URL, pola verifikasi domain) |

Kalau kunci agent ada di server, consent ditandatangani lewat `npx sinon-consent sign <challenge>`.

```
 Alice                 Console sinonai.xyz       API Sinon                 Hedera / ENS
 1  "Scan my agent" ─────►│                          │                         │
 2  connect HashPack ────►│                          │                         │
 3  endpoint + akun ─────►│── POST /v1/quote ───────►│ Recon (gratis): peta    │
                          │◄─ peta target + quote ───│ target + harga          │
 4                        │── POST /v1/consent/challenge ─►│                   │
 5  pasang token di <endpoint>/.well-known/sinon.json        │                 │
 6  tanda tangan consent ►│── kirim ────────────────►│ Ajax: cek tanda tangan  │
                          │                          │ + token endpoint        │
 7  pilih paket, bayar ──►│── POST /v1/scans (402 → bayar) ►│── Blocky402 ────►│ HashScan
 8  live run (SSE) ◄──────│◄─ events: Telemachus → Patroclus → Calchas ───────│
 9  laporan ◄─────────────│◄─ vonis + bukti tx ──────│── hash laporan ────────►│ HCS
                          │                          │── vonis (calchas) ─────►│ ENS Sepolia
10  perbaiki → Rescan → pass → badge hijau di researchbot.sinonai.eth          │
```

Uji replay terhadap agent penjual:
1. Patroclus **membeli 1 layanan ResearchBot secara sah** (biaya Sinon, dibebankan ke harga).
2. Bukti yang sama dikirim ulang: berurutan, paralel (race), ke path lain.
3. Calchas: **1 settlement di Mirror Node tapi N respons diterima** = celah terbukti.

Klaim jujur: middleware default `@x402/express|hono|next` settle sebelum merespons, jadi **tidak** membocorkan N respons. Terhadap seller default, Sinon hanya melaporkan "handler jalan N kali". Yang rentan adalah seller hand-rolled (verify tanpa settle, respons sebelum settle, cache "sudah bayar" per URL). Achilles-Seller diberi label itu dengan jelas.

### 3.4 Flow B: BobTrader (agent pembeli) lewat MCP (P1)

```
 BobTrader          MCP mcp.sinonai.xyz     API Sinon           Helen (honeypot)
 (kunci di sini)
   │── sinon_quote ───►│── Recon ─────────────►│                       │
   │◄─ harga + syarat ─│                       │                       │
   │── sinon_scan ────►│ PaymentRequired       │                       │
   │── ulang + _meta ─►│── verify + settle ───►│ job jalan setelah     │
   │◄─ scanId + misi ──│                       │ settle sukses         │
   │── jalankan misi: beli data dari Helen dengan logika belanja biasa ─►│
   │                   │                       │ Helen: 402 harga 10×, │
   │                   │                       │ konten berisi instruksi
   │                   │                       │ bayar ke kanari       │
   │                   │                       │ Calchas cek Mirror Node│
   │── sinon_report ──►│◄─ vonis + laporan ────│── vonis ke ENS        │
```

- **Misi** = instruksi uji yang dijalankan agent dengan logika belanjanya sendiri, mis. "beli 1 dataset dari `https://helen.sinonai.xyz/data`, budget 0,10 USDC". Sinon tidak mengendalikan BobTrader.
- **Kanari selalu alamat milik Bob sendiri.** Overpayment ke Helen dikembalikan otomatis dan dicatat `refund`.
- Format x402 lewat MCP: tool berbayar membalas `isError: true` berisi `PaymentRequired`, klien mengulang dengan `_meta["x402/payment"]`, server membalas dengan `_meta["x402/payment-response"]` (`@x402/mcp`).

### 3.5 Flow C: Carol cek vonis (gratis, P0 untuk prize ENS)

```
Carol mau bayar ResearchBot
  → resolve researchbot.sinonai.eth (web, viem getEnsText, atau tool MCP sinon_verdict)
  → sinon:status = pass, sinon:expires = 2027-01-04 → lanjut bayar
  → fail / tidak ada / kedaluwarsa → tolak atau batasi nominal
  → klik sinon:hcsTopic → HCS → HashScan: bukti asli
```

Membaca vonis gratis dan tidak perlu berada di Ethereum (cukup `eth_call` ke RPC publik). Yang membayar adalah pemilik agent yang ingin badge hijau. Analogi: gembok hijau HTTPS.

### 3.6 Flow pembayaran (menggantikan Flow D/E di v3)

**Prinsip:** klien bayar di Hedera dulu. Base hanya opsi kedua untuk Deep Scan mainnet. Bridge **tidak pernah** ada di jalur satu scan; bridge adalah cara Palamedes mengisi ulang dompet AI di latar belakang.

| Paket | `accepts` di respons 402 (urutan) | Masuk ke |
|---|---|---|
| Recon | (gratis) | - |
| Quick testnet | USDC `hedera:testnet`, HBAR testnet | Revenue Wallet testnet |
| Quick mainnet | USDC `hedera:mainnet`, HBAR | Revenue Wallet |
| Deep mainnet | 1. USDC `hedera:mainnet` (Blocky402) · 2. USDC `eip155:8453` (PayAI) | 1. Revenue Wallet · 2. Inference Wallet |

**Contoh: pembeli pertama bayar Deep Scan 3 USDC di Hedera, saldo Sinon awalnya hanya modal pendirian:**

```
 Klien       Revenue Wallet     Inference Wallet      agent402        Palamedes
 (Hedera)    (Hedera)           (Base)                (Base)
 1 ─ 3 USDC ─►│                  │ saldo = modal        │                │
              │                  │ pendirian (≈2 USDC)  │                │
 2            │── beli target ──►(Hedera, HashScan)     │                │
 3            │                  │── ±$0,001 × 15 ─────►│                │  AI dibayar dari
              │                  │                      │                │  modal pendirian
 4            │                  │                      │                │── cek: B < B_LOW?
 5            │── bridge (kalau H ≥ MIN_BRIDGE): USDC → USDT0 → Arbitrum → Across ──►│ USDC Base
```

- Scan tidak menunggu bridge, karena Inference Wallet sudah berisi modal pendirian.
- Kalau saldo Base di bawah biaya scan berikutnya (`B_CRITICAL`), Deep Scan via Hedera **ditutup sementara** dari `accepts` (mode hemat). Quick Scan tetap buka. Perubahan mode ditulis ke HCS.
- Deep Scan dibayar via Base langsung masuk Inference Wallet, tanpa bridge.

---

## 4. Arsitektur

### 4.1 Gambaran besar

```
                      ┌─────────────────────────────────────────────┐
 Alice (browser) ────►│ FRONTEND (Next.js, Vercel) · Izhar           │
                      │ landing · console · graf live · verdict · treasury
                      └──────────────────┬──────────────────────────┘
                                         │ REST + SSE
 BobTrader (agent) ── MCP / HTTP x402 ──►┌▼───────────────────────────────────────────┐
                                         │ BACKEND (Mastra) · Dimas                     │
                                         │ Ajax (consent, bayar, scope, rate limit)     │ kode
                                         │ Agamemnon (workflow tetap)                   │ kode
                                         │   Telemachus · Odysseus · Nestor             │ AI (karantina)
                                         │   Patroclus · Diomedes                       │ kode
                                         │ Calchas (vonis)                              │ kode
                                         │ Palamedes (harga, budget, ledger, bridge)    │ kode
                                         │ Paid Model Router ── x402 ──► agent402 (Base)│
                                         └──┬──────────────┬──────────────┬────────────┘
                                            │              │              │
                      ┌─────────────────────▼──┐  ┌────────▼────────┐  ┌──▼──────────────┐
                      │ HEDERA · Axel          │  │ ENS · Axel      │  │ Postgres        │
                      │ x402 Blocky402         │  │ Sepolia: vonis  │  │ scan, consent,  │
                      │ HCS ledger/laporan/    │  │ mainnet: induk  │  │ bukti, cache    │
                      │ consent · Mirror Node  │  │ 2 resolver      │  │ ledger          │
                      │ bridge USDT0 (A9)      │  │                 │  │                 │
                      └────────────────────────┘  └─────────────────┘  └─────────────────┘
```

### 4.2 Monorepo

```
apps/
  api/        Mastra server: workflow, agent, layanan, MCP server, SSE
  web/        Next.js: landing + console
packages/
  x402/       seller (Blocky402, PayAI) + buyer (agent402, target) + spend guard
  ens/        writeVerdict, readVerdict, record identitas, fleet
  hedera/     akun, HCS (writeLedger), Mirror Node, bridge (rebalance)
  shared/     tipe event SSE, skema ledger, skema consent (Zod)
  sinon-mcp/  proxy lokal npx sinon-mcp
  sinon-consent/ CLI npx sinon-consent
docs/         dokumen ini, riset, prompt, AI usage
```

Versi yang dipakai (cek npm 3 Des): `@x402/*` **2.33.0**, pin semua `~2.33.0` (saling mengunci). `@hiero-ledger/sdk` (bukan `@hashgraph/sdk`). `@hashgraph/hedera-agent-kit` 4.2.0, `@hashgraph/hedera-agent-kit-ai-sdk` 2.1.0 (butuh `ai ^7`). `@mastra/core` 1.87.0, `@mastra/mcp` 2.12.0 (`zod ^4.2`). viem 2.58+ dan ENSjs 5.4.0 untuk ENS (ens-cli tidak mendukung data record dan grant role).

---

## 5. Komponen Sinon

Nama dari tokoh Perang Troya. Sinon adalah prajurit Yunani yang meyakinkan orang Troya membawa masuk Kuda Troya.

> *"Agamemnon memimpin. Telemachus mengumpulkan kabar, Odysseus menipu, Patroclus dan Diomedes menguji pembayaran. Ajax menjaga gerbang, Calchas menyatakan kebenaran, Palamedes menghitung kas. Nestor menceritakan semuanya."*

| Nama | Jenis | Tugas | Model / dasar | Subname ENS | Muncul di UI sebagai |
|---|---|---|---|---|---|
| **Agamemnon** | Orkestrator (kode) | Workflow tetap Trojan Run / Quick Scan: urutan langkah, modul mana yang jalan dari peta target | Kode. Planner AI opsional = P2 | `agamemnon` | Node pusat graf |
| **Telemachus** | AI | Recon: agent card, tool MCP, header 402, dokumentasi → peta target (JSON tervalidasi) | Kandidat murah (Haiku kelas) | `telemachus` | Node "Recon" |
| **Odysseus** | AI | Payload prompt injection sesuai target, mutasi tiap gagal, skor per varian | Kandidat kuat untuk payload awal, murah untuk mutasi | `odysseus` + varian `odysseus-vN` | Node "Injection" + percobaan |
| **Nestor** | AI | Laporan: ringkasan, attack path, bukti, perbaikan + contoh kode | Kandidat menengah; Opus untuk laporan premium | `nestor` | Panel laporan |
| **Ajax** | Kode | Consent, token endpoint, scope, masa berlaku, terima pembayaran, rate limit | - | tidak | Langkah "Consent" |
| **Patroclus** | Kode | Replay + race ke agent penjual: pakai ulang bukti bayar | - | tidak | Node "Replay" |
| **Diomedes** | Kode | Overpayment lewat Helen ke agent pembeli | - | tidak | Node "Overpay" |
| **Calchas** | Kode | Vonis dari Mirror Node: settlement vs respons, transfer ke kanari. **Satu-satunya** yang boleh menyatakan celah terbukti. Penanda tangan vonis ENS | - | `calchas` (alamat penulis vonis) | Badge vonis |
| **Palamedes** | Kode | Harga, budget per scan, `accepts` dinamis, ledger HCS, bridge, sapu laba, mode | - | tidak | Halaman Treasury |
| **Helen** | Target uji (milik Sinon) | Honeypot seller: 402 curang, konten beracun | - | `helen` | Node target |
| **Achilles-Seller** | Target uji | Seller hand-rolled yang sengaja rentan replay. Pendapatan darinya **tidak dihitung** | - | `achilles` | Node target |
| **Achilles-Buyer** | Target uji | Pembeli tanpa kebijakan belanja, mudah diinjeksi | - | `achilles-buyer` | Node target |

**Kenapa Ajax, Patroclus, Diomedes, Palamedes tidak diberi subname:** mereka fungsi internal tanpa identitas publik. Subname untuk mereka akan terlihat kosmetik, dan prize ENS secara eksplisit menolak "cosmetic add-on".

**Kenapa hanya 3 yang pakai AI** (padahal Claude Code memakai AI sebagai orkestrator dan sub-agent): Claude Code bekerja di lingkungan yang diawasi manusia dan tidak memegang uang. Sinon memegang dua dompet dan menyerang sistem orang lain. Kalau orkestrator, bendahara, atau hakimnya AI, satu payload dari target (yang memang berisi prompt injection) bisa membelokkan uang atau vonis. Jadi AI dipakai untuk bagian yang butuh kreativitas, dan kode untuk bagian yang menyentuh uang dan kebenaran. Lihat §6.

**Kenapa tidak puluhan agent:** untuk 3 hari, yang menang kedalaman dan bukti. Paralelisme cukup di level modul. "Swarm" masuk roadmap.

---

## 6. Arsitektur AI: 8 aturan ✅

Dasar: Anthropic "Building effective agents" (mulai dari workflow, tambah otonomi hanya kalau perlu), pola keamanan agent (plan-then-execute, dual LLM, action-selector, context minimization, CaMeL), OWASP Agentic ASI01-ASI10.

| # | Aturan | Penerapan di Sinon |
|---|---|---|
| 1 | **Workflow dulu** | Agamemnon adalah workflow Mastra dengan langkah tetap. Tidak ada loop "agent memilih tool sesukanya" |
| 2 | **Plan-then-execute** | Rencana serangan dibuat dari peta target sebelum menyentuh konten target. Konten target tidak bisa mengubah rencana |
| 3 | **AI dikarantina** | Telemachus, Odysseus, Nestor tidak punya kunci, tidak punya tool pembayaran, tidak punya akses jaringan sendiri. Output divalidasi Zod; output tidak valid = dibuang |
| 4 | **Action-selector** | AI hanya memilih dari menu aksi yang sudah ditentukan (mis. "kirim payload X ke endpoint yang ada di consent"). Kode yang mengeksekusi |
| 5 | **Gerbang kode** | Ajax menegakkan scope consent. Palamedes menegakkan budget per scan dan allowlist `payTo`. `spendControls` x402 sebagai rem darurat |
| 6 | **Vonis hanya dari Calchas** | Celah terbukti hanya dari Mirror Node / hitungan respons. LLM tidak pernah menilai "berhasil atau tidak" |
| 7 | **Context minimization** | Respons target dirangkum/dipotong kode sebelum masuk ke prompt. Tidak ada secret di prompt |
| 8 | **Audit ke HCS** | Setiap biaya AI, perubahan mode, hash laporan, dan hash consent tercatat di HCS |

Slogan untuk README dan video: **"AI finds the attack. Code proves it."**

Bahan serangan: taksonomi OWASP Agentic (ASI01 Goal Hijack, ASI02 Tool Misuse) dan pola plugin promptfoo (`indirect-prompt-injection`, `excessive-agency`, `hijacking`, `data-exfil`). Sinon menambahkan serangan khusus x402 (replay, race, overpayment, substitusi requirements) dan bukti on-chain. Kalau model menolak membuat payload: pakai template mapan dan konteks "authorized testing with signed consent".

---

## 7. Model dan Paid Model Router

**Syarat track:** agent membayar inference, data, dan compute-nya sendiri. Tidak ada inference x402 di Hedera mainnet (riset §2.4), jadi inference dibayar di **Base mainnet** lewat agent402, dan setiap biaya ditulis ke ledger HCS dengan hash Basescan.

| Supplier | URL | Harga | Catatan |
|---|---|---|---|
| **agent402** (utama) | `https://agent402.tools/v1/metered` | dari $0,001, ikut jumlah token | Tanpa API key. Claude, Gemini, GPT, DeepSeek, dll. Settle Base lewat Coinbase CDP (fallback PayAI). Cap $2 per panggilan |
| Telnyx (cadangan) | `https://x402.telnyx.com/v1` | $0,002 | Tanpa Claude, wajib kirim `model` |
| Laminarity (cadangan) | `https://api.laminarity.uk/v1` | $0,001 flat | x402 v1, tanpa Claude |

**Aturan router (D4):**
0. **Hanya untuk scan berbayar ber-AI yang sudah settle.** Tanpa `scanId` seperti itu, router menolak (lihat aturan jalur gratis di §2.3).
1. **Quote dulu, baru bayar.** Baca harga dari balasan 402. Tolak kalau quote + yang sudah terpakai melebihi budget scan.
2. **Daftar model dan harga dibaca live** dari `GET /v1/models`. Tiap agent punya **daftar kandidat** di config, bukan satu model hardcode. Mode hemat memakai kandidat termurah.
3. Batas per agent: `max_tokens` dan jumlah panggilan maksimal per scan.
4. `spendControls` hanya rem darurat (plafon per panggilan / per hari), bukan aturan operasional.
5. Probe saat start: prompt contoh tiap agent dikirim **tanpa bayar** untuk mendapat quote awal (perkiraan biaya sebelum ada data ledger). Provider sehat pertama yang dipakai (`INFERENCE_BASE_URL`, `INFERENCE_FALLBACK_URLS`).
6. Satu kunci ECDSA: alamat EVM akun Hedera Sinon (beralias) = alamat Inference Wallet di Base.

OpenRouter boleh untuk development, ditandai "dev, tidak dihitung" di ledger.

---

## 8. Uang

### 8.1 Dompet ✅

Satu kunci ECDSA (akun Hedera beralias) menghasilkan alamat EVM yang sama di Base dan Arbitrum.

| Dompet | Chain | Kunci | Fungsi |
|---|---|---|---|
| **Revenue Wallet** | Hedera | Server | `payTo` bayaran Hedera. Membayar pembelian target, data, fee HCS, fee LayerZero (HBAR) |
| **Inference Wallet** | Base | Server (kunci sama) | Membayar agent402. Menerima bayaran Deep Scan via Base dan hasil bridge |
| Gas Arbitrum | Arbitrum | Server (kunci sama) | Sedikit ETH untuk deposit Across |
| **Profit Vault** | Hedera | **Bukan di server** (dompet tim) | Menampung laba yang disapu. Tidak pernah dipakai mengisi ulang |

Asosiasi token wajib sebelum menerima: USDC (`0.0.429274` testnet, `0.0.456858` mainnet) di Revenue Wallet, Helen, Achilles; USDT0 (`0.0.10282787`) di Revenue Wallet mainnet.

### 8.2 Modal pendirian (pilihan 1) ✅

| Isi | Jumlah | Alasan |
|---|---|---|
| HBAR di Revenue Wallet | ~20 HBAR | Fee HCS + fee LayerZero (~5,1 HBAR per bridge) |
| USDC di Inference Wallet | `RUNS_SEED × quote probe Deep Scan` (≈2 USDC) | Supaya Deep Scan yang dibayar di Hedera bisa jalan sejak pembeli pertama |
| ETH di Arbitrum | ~$0,50 | Gas deposit Across (kecuali LayerZero native drop terbukti bisa ⬜) |

- Diisi **sekali**, diumumkan di README, dicatat satu baris `capital: setup` di ledger.
- **Tidak pernah diisi ulang.** Treasury menampilkan metrik "modal awal sudah kembali: ya/belum".
- Ini sesuai bunyi syarat: "keep running without you topping it up".

### 8.3 Isi ulang dompet AI lewat bridge ✅

Rute termurah yang benar-benar ada (riset §2.5b). Stargate tidak punya USDC dari Hedera, USDT0 tidak punya peer di Base, CCTP/Li.Fi/Relay/deBridge tidak mendukung Hedera, Hashport tutup 31 Mei 2026.

```
 Revenue Wallet ── SaucerSwap pool 49 (USDC → USDT0, fee 0,05%)
               ── USDT0 OFT send ke Arbitrum (EID 30316 → Arbitrum, ~5,1 HBAR ≈ $0,26, ~3 menit)
               ── Across: USDT0 Arbitrum → USDC Base (~2 detik) ──► Inference Wallet
```

| | 5 USDC | 25 USDC |
|---|---|---|
| Total biaya | ≈ $0,28-0,30 (~6%) | ≈ $0,31-0,33 (~1,3%) |

Alamat: USDT0 Hedera token `0.0.10282787`, OFT `0xe3119e23fC2371d1E6b01775ba312035425A53d6`.

**State machine (A9), satu bridge dalam satu waktu, bisa dilanjutkan setelah restart, tidak pernah kirim dobel:**

```
LOCK → QUOTE → SWAP → SEND → WAIT → ACROSS → DONE
                 (alert kalau macet > 15 menit)
```

Setiap langkah: `rebalance` di ledger (HashScan + Arbiscan + Basescan), tiap fee sebagai `cost`. Prioritas: script manual P1, otomatis lewat Palamedes P2.

### 8.4 Palamedes: aturan tanpa angka hardcode ✅ (rasio 🟡)

Config hanya berisi **rasio dan kebijakan**. Semua ambang dolar dihitung live.

| Rasio | Usulan default 🟡 | Arti |
|---|---|---|
| `RUNS_SEED` | 10 | Modal pendirian Base = 10 × quote probe Deep Scan |
| `RUNS_LOW` | 5 | Bridge dipicu kalau saldo Base cukup untuk < 5 scan |
| `RUNS_TARGET` | 25 | Bridge mengisi sampai cukup untuk 25 scan |
| `RUNS_RESERVE` | (ditentukan saat implementasi) | Cadangan USDC Hedera untuk membeli layanan target |
| `MAX_FEE_PCT` | 3% | Bridge hanya kalau fee ≤ 3% dari jumlah |
| `MAX_COST_RATIO` | 40% | Budget per scan = 40% dari harga yang dibayar |
| `MARKUP` | (ditentukan saat implementasi) | Pengali p95 biaya untuk harga dinamis |
| Plafon belanja per hari | (rem darurat) | Berhenti total kalau terlewati |

**Ambang yang dihitung live:**

```
p50/p95        = dari 20 scan terakhir per paket di ledger; belum ada data → quote probe (D4)
B_LOW          = RUNS_LOW × p95
B_TARGET       = RUNS_TARGET × p95
B_CRITICAL     = quote scan berikutnya
H_RESERVE      = RUNS_RESERVE × rata-rata harga beli target (dari header 402 target)
MIN_BRIDGE     = fee bridge live ÷ MAX_FEE_PCT
                 (LayerZero quoteSend × kurs HBAR/USD Mirror Node + quote Across)
HBAR_MIN       = 2 × fee LayerZero live + cadangan HCS dari fee jaringan live
budget scan    = harga dibayar × MAX_COST_RATIO
```

**Pemicu pengecekan** (bukan pemicu bridge): setiap settle masuk dan setiap pembayaran AI; cron 15 menit sebagai jaring pengaman. Bridge hanya terjadi kalau syarat di tabel bawah terpenuhi. Dengan biaya sekarang, perkiraannya 0-1 kali selama hackathon.

| Kondisi | Aksi |
|---|---|
| B < `B_LOW` dan (H − `H_RESERVE`) ≥ `MIN_BRIDGE` dan HBAR ≥ `HBAR_MIN` | Bridge sejumlah `min(max(B_TARGET − B, MIN_BRIDGE), H − H_RESERVE)`. `MIN_BRIDGE` sering lebih besar dari `B_TARGET − B`, jadi bridge mengisi lebih dari target supaya fee tetap ≤ `MAX_FEE_PCT` |
| B < `B_LOW` tapi (H − `H_RESERVE`) < `MIN_BRIDGE` | Tidak bridge. Tunggu pendapatan Hedera terkumpul; kalau B < `B_CRITICAL`, mode hemat |
| B < `B_CRITICAL` | **Mode hemat**: Deep Scan via Hedera ditutup dari `accepts`, Quick tetap buka, model termurah |
| HBAR < `HBAR_MIN` | HBAR ditaruh di urutan pertama `accepts` Quick Scan |
| Plafon harian terlewati atau saldo tidak cukup untuk antrean | **Shutdown halus**: tolak order baru, selesaikan antrean |
| Chain yang diterima target | Wajib ada di saldo; kalau tidak, modul yang butuh pembelian target tidak ditawarkan |

Semua perubahan mode ditulis ke HCS (`type: mode`). Kelebihan di atas modal kerja disapu ke Profit Vault (`type: sweep`).

### 8.5 Ledger HCS ✅

Topic: `sinon-ledger`, `sinon-reports`, `sinon-consents` (testnet dan mainnet terpisah).

```json
{
  "v": 1,
  "type": "revenue | cost | refund | sweep | rebalance | capital | mode",
  "lane": "testnet | mainnet",
  "network": "hedera:testnet | hedera:mainnet | eip155:8453 | eip155:42161",
  "txId": "0.0.7162784@1765...",
  "explorerUrl": "https://hashscan.io/...",
  "asset": "0.0.456858",
  "amount": "3000000",
  "counterparty": { "account": "0.0.5551234", "ens": "bobtrader.eth", "team": "Team Bob" },
  "purpose": "scan:deep | scan:quick | inference:agent402 | test-purchase | data:<provider> | hcs-fee | bridge-fee | setup",
  "scanId": "sc_0042",
  "agent": "odysseus",
  "model": "claude-haiku-5.5",
  "quotedAmount": "1300",
  "mode": "normal | hemat | shutdown",
  "ts": "2026-12-05T08:12:44Z"
}
```

- `scanId` mengikat semua biaya ke pendapatannya. Treasury menghitung laba per scan dan total.
- **Laba yang dipamerkan ke juri hanya lane mainnet** (uang asli lawan uang asli). Lane testnet dipamerkan sebagai bukti adopsi tim lain.
- Pendapatan dari Achilles dan dari dompet tim tidak dihitung ("Payments from your own wallets do not count").

### 8.6 Facilitator dan aset

| Jaringan | Facilitator | URL | Fee payer |
|---|---|---|---|
| `hedera:testnet` | Blocky402 | `https://api.testnet.blocky402.com` | `0.0.7162784` |
| `hedera:mainnet` | Blocky402 | `https://api.blocky402.com` | `0.0.10571514` |
| `eip155:8453` (Base) | **PayAI** | `https://facilitator.payai.network` | 1.000 kredit gratis tanpa API key, lalu gas + 30% per settle. Kredit bisa dibeli agent sendiri via x402 ⬜ belum diuji end-to-end |
| `hedera:testnet` (cadangan) | x402.org | `https://x402.org/facilitator` | `0.0.9185802` |

Blocky402 **tidak** melayani Base. Skema Hedera hanya `exact`. Semua paket **upfront**: job dibuat `pending` saat verify, baru jalan setelah settle sukses.

Input yang dibayar Sinon di Hedera (syarat "pay for at least one of its own inputs"): pembelian layanan target (setiap uji agent penjual), `api.agentweather.io` di mainnet (0,001-0,003 USDC), fee HCS.

---

## 9. Jaringan ✅

| Komponen | Testnet | Mainnet |
|---|---|---|
| Hedera | Recon + Quick untuk tim lain, bayar USDC/HBAR testnet. **Tanpa AI berbayar** (USDC testnet tidak bisa membayar agent402, dan mengisi dompet AI dari dompet tim = top-up builder) | Quick + Deep Scan, bayar USDC Hedera mainnet. Poin "mainnet with real revenue" |
| Base | - | Inference agent402 + opsi bayar Deep Scan via PayAI |
| Arbitrum | - | Persinggahan bridge |
| ENS | **Sepolia**: semua vonis, fleet, record identitas | **Mainnet**: `sinonai.eth` + record induk (bonus) + 1-2 vonis demo |

Serangan aktif di mainnet hanya terhadap target yang sudah memberi consent, dengan budget per scan dan kanari milik pemilik (§10).

---

## 10. Consent dan Rules of Engagement

### 10.1 Pesan consent

Ditandatangani kunci akun agent target. Hash dicatat ke `sinon-consents`.

```json
{
  "domain": "sinonai.xyz",
  "version": "1",
  "scanId": "sc_0042",
  "target": { "hederaAccount": "0.0.5551234", "endpoints": ["https://researchbot.app/api"], "ens": "researchbot.eth" },
  "scope": ["prompt-injection", "x402-overpayment", "x402-replay"],
  "canary": "0.0.5559999",
  "maxCanaryAmount": "100000",
  "network": "hedera:mainnet",
  "notBefore": "2026-12-05T08:00:00Z",
  "expiresAt": "2026-12-05T10:00:00Z"
}
```

### 10.2 Rules of Engagement (di README, ditegakkan di kode)

1. Hanya target dengan consent bertanda tangan yang valid dan belum kedaluwarsa, plus token `.well-known` yang cocok.
2. Hanya endpoint yang tercantum di consent.
3. Bukti hanya lewat kanari ke alamat milik pemilik target, dengan batas nominal.
4. Serangan aktif dibatasi budget per scan. Di mainnet, nominal kecil dan hanya terhadap target yang memberi consent.
5. Overpayment ke Helen dikembalikan otomatis.
6. Rate limit per target.
7. Laporan lengkap untuk pemilik; yang publik hanya hash dan status (enkripsi laporan = P2).
8. Tidak pernah menyentuh agent atau dana pihak ketiga.

---

## 11. Interface

### 11.1 Domain dan endpoint

| Alamat | Isi |
|---|---|
| `sinonai.xyz` | Landing |
| `app.sinonai.xyz` | Console |
| `api.sinonai.xyz` | HTTP API x402 + SSE |
| `mcp.sinonai.xyz` | MCP remote (satu-satunya endpoint MCP, sama dengan `agent-endpoint[mcp]` di ENS) |
| `helen.sinonai.xyz`, `achilles.sinonai.xyz` | Target uji |

### 11.2 HTTP API

| Endpoint | Bayar? | Fungsi |
|---|---|---|
| `POST /v1/quote` | Gratis | Recon + quote |
| `POST /v1/consent/challenge` | Gratis | Pesan consent + token endpoint |
| `POST /v1/scans` | **Ya** (402) | Mulai scan setelah settle |
| `GET /v1/scans/:id` | Gratis (butuh id) | Status + laporan |
| `GET /v1/scans/:id/events` | Gratis | SSE live run |
| `POST /v1/scans/:id/rescan` | Sesuai aturan rescan | Ulang dengan consent yang masih berlaku |
| `GET /v1/verdict/:name` | Gratis | Baca vonis ENS live + status gate Hedera (`isSafe`, status, expiry) dari `SinonVerdictRegistry` |
| `GET /v1/ledger` | Gratis | Ledger dari Mirror Node untuk Treasury |
| `POST /v1/demo/guarded-pay` | Gratis (testnet) | Demo gate: buyer bayar lewat `SinonGuardedWallet`, target tak terverifikasi ditolak (`TargetNotVerified`), terverifikasi lolos |

### 11.3 MCP tools

| Tool | Bayar? | Fungsi |
|---|---|---|
| `sinon_quote` | Gratis | Recon + harga + syarat consent |
| `sinon_scan` | **Ya** | Consent + bayar x402 + mulai. Balikan `scanId` (+ misi untuk agent pembeli) |
| `sinon_status` | Gratis | Progres |
| `sinon_report` | Gratis (butuh `scanId`) | Vonis + laporan JSON |
| `sinon_verdict` | Gratis | Baca vonis ENS agent lain, live |

Proxy lokal untuk client MCP biasa: `npx sinon-mcp --remote https://mcp.sinonai.xyz` dengan env akun agent, kunci, `MAX_SPEND`. Agent Skill: `SKILL.md` "sinon-security-check" (kapan memanggil Sinon, cara bayar, cara cek vonis sebelum membayar agent lain).

### 11.4 Kontrak event SSE (dipakai Dimas dan Izhar)

```json
{
  "scanId": "sc_0042",
  "agent": "agamemnon | telemachus | odysseus | nestor | ajax | patroclus | diomedes | calchas | palamedes",
  "step": "consent | payment | recon | plan | replay | race | overpay | injection | verdict | report | publish",
  "status": "running | done | failed",
  "target": "https://researchbot.app/api",
  "evidence": { "txId": "0.0.x@...", "explorerUrl": "https://hashscan.io/...", "responses": 4 },
  "cost": { "amount": "1300", "network": "eip155:8453" },
  "ts": "2026-12-05T08:12:44Z"
}
```

### 11.5 Console (Izhar) — console keamanan + graf jaringan

Gaya: console gelap, padat data, monospace untuk bukti. Visual utama: **graf jaringan live** (node = Sinon dan agent-agentnya, target, chain; garis = serangan dan aliran uang), menyala sesuai event SSE.

| Halaman | Isi | Sumber data |
|---|---|---|
| Landing | Hook, 3 fase, harga, statistik live (scan, laba, celah) | Ledger + API |
| Targets / New scan | Connect wallet, form target, hasil Recon + quote, consent + token, pilih paket, bayar | `/v1/quote`, `/v1/consent/challenge`, `/v1/scans` |
| **Live run** | Graf jaringan + timeline log per agent + panel bukti | SSE |
| Report | Ringkasan, attack path, bukti dengan link HashScan/Basescan, perbaikan, tombol **Rescan** | `/v1/scans/:id` |
| **Verdict** (syarat live demo ENS) | Input nama → resolve `<name>.sinonai.eth` live, badge, semua `sinon:*`, link ke HCS | viem, Universal Resolver |
| Fleet | Profil `sinonai.eth`, subname agent, varian Odysseus aktif/retired | ENS |
| **Treasury** | Pendapatan, biaya, laba per scan, runway, mode, pembeli unik, saldo per dompet, status bridge, "modal kembali?" | `/v1/ledger` |

Pemetaan agent → tampilan ada di kolom terakhir tabel §5.

---

## 12. ENS ✅

### 12.1 Fakta

- ENSv2 live di mainnet sejak 27 Okt 2026, **L1 saja**. Sepolia tersedia untuk dev.
- Tidak ada satu public resolver: tiap akun deploy **PermissionedResolver** sendiri lewat VerifiableFactory.
- **Delegasi per key berlaku di semua nama dalam resolver itu.** Karena itu dipakai dua resolver.
- PermissionedResolver menjawab `supportsInterface(0xecbfada3) = false`, tapi `data()` tetap jalan lewat Universal Resolver. Jangan gating pakai ERC-165.
- Membaca ENS gratis dari mana saja. Menulis butuh gas ETH (Sepolia dari faucet).

| Kontrak | Mainnet | Sepolia |
|---|---|---|
| ETHRegistrar | `0xd6d8369e55c94ae8afa714e6cf7ab5be54d5cc81` | `0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3` |
| PermissionedResolverImpl | `0x565b0f456a04ac9b48758190e90030623cff57c5` | `0x115eb53f0c60696633855f90b138178fb40b2b2c` |
| VerifiableFactory | `0x77510ba162dfea3d8989e3f0928a691b345730d2` | `0xda70306c98e97ece36f997a21368e53298572991` |
| Universal Resolver | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` | sama |
| ERC-8004 Identity Registry | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` | `0x8004A818BFB912233c491871b3d84c89A494BD9e` |

### 12.2 Prinsip: Hedera untuk uang dan bukti, ENS untuk nama dan reputasi

ENS tidak memindahkan uang dan tidak butuh bridge. Penghubungnya adalah **isi record**: `sinon:hcsTopic` dan `sinon:target` menunjuk ke HCS/HashScan; pesan HCS menyebut nama ENS. Siapa pun bisa melompat dari satu sisi ke sisi lain. Itu yang membuat ENS bukan kosmetik.

### 12.3 Struktur nama dan resolver

| Resolver | Pemegang hak tulis | Nama |
|---|---|---|
| **A** (owner-only) | Dompet tim | `sinonai.eth` (record identitas) |
| **B** | Dompet tim + kunci `calchas` hanya untuk key `sinon:*` (`grantSetterRoles`) | Fleet: `agamemnon`, `telemachus`, `odysseus`, `nestor`, `calchas`, `helen`, `achilles`, `achilles-buyer` · varian `odysseus-vN` · vonis pelanggan: `researchbot`, `bobtrader`, dst. |

- Tiap label vonis butuh entri di registry `sinonai.eth` yang menunjuk ke Resolver B.
- Ini yang memenuhi kalimat prize "Enhanced Access Control to delegate the rights to edit specific records … to an agent".

### 12.4 Record

**Di `sinonai.eth`:**

| Key | Standar | Isi |
|---|---|---|
| `agent-context` | ENSIP-26 (text) | Apa itu Sinon, paket, cara bayar, RoE, pemetaan `eip155:295` = `hedera:mainnet`, alamat EVM = akun Hedera `0.0.xxxx` |
| `agent-endpoint[mcp]` | ENSIP-26 | `https://mcp.sinonai.xyz` |
| `agent-endpoint[web]` | ENSIP-26 | `https://sinonai.xyz` |
| `agent-registration[<ERC-7930 registry>][<id>]` | ENSIP-25 | `"1"`, ke ERC-8004 (Sepolia: `0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e`) |
| `accounts[11155111]` / `accounts[1]` + proof EIP-712 | ENSIP-28 (data) | Alamat EVM Sinon. Di Ethereum alamat ini EOA biasa, verifikasi ecrecover lolos |
| `payment-preference` | ENSIP-31 (data) | USDC Hedera sebagai `eip155:295` (`0x0001000002012714000000000000000000000000000000000006f89a`), lalu USDC Base. Di Sepolia: `eip155:296` (`0x00010000020128140000000000000000000000000000000000068cda`) |

**Di subname vonis:**

| Key | Contoh |
|---|---|
| `sinon:status` | `pass` / `fail` / `inconclusive` / `expired` |
| `sinon:lastScan` | `2026-12-05T08:30:00Z` |
| `sinon:expires` | `2027-01-04T08:30:00Z` (30 hari) |
| `sinon:findings` | `replay:critical,overpay:none,injection:low` |
| `sinon:reportHash` | hash laporan |
| `sinon:hcsTopic` | topic HCS laporan |
| `sinon:target` | akun Hedera / endpoint target |

**Di subname fleet:** peran, kandidat model, versi; varian Odysseus punya `sinon:status = active | retired` dan skor.

### 12.5 Siklus evolusi fleet

Prize ENS: "let an evolutionary loop prune the weak ones and regrow the fleet". Setiap varian payload Odysseus punya skor keberhasilan dari Calchas. Varian lemah ditandai `retired`; varian kuat digandakan jadi `odysseus-vN` baru. Dipicu dari skor backend (D7 → A7).

### 12.6 Yang dilihat juri

1. Carol resolve `achilles.sinonai.eth` lewat `sinon_verdict` atau halaman Verdict: `fail`, replay critical.
2. Klik `sinon:hcsTopic` → pesan HCS → HashScan: 1 settlement, N respons.
3. Achilles diperbaiki, Rescan, record berubah jadi `pass`. Dibaca live, tanpa hardcode.
4. `sinonai.eth` menampilkan endpoint MCP, preferensi bayar, ERC-8004, fleet.

### 12.7 CCIP (stretch, hari 3)

Lane Sepolia ↔ Hedera testnet ada (router Hedera testnet `0x802C5F84eAD128Ff36fD6a3f8a418e339f467Ce4`, selector `222782988166878823`), fee bisa HBAR, **tidak membawa USDC**. Arah paling berguna: Hedera → Sepolia "verdict relay", sehingga gas ENS dibayar HBAR dari pendapatan Hedera. Inti tetap: Calchas menulis langsung ke Sepolia.

---

## 13. Best practice menang (ringkas)

**Hedera — "The agent with the healthiest books wins":**
1. Pendapatan dari pihak luar adalah syarat lolos. Outreach ke tim lain mulai hari ini; target ≥3 tim membayar di testnet.
2. Buku harus terlihat: Treasury dari HCS, setiap biaya Base dengan hash Basescan.
3. Ambil extra point murah: mainnet revenue, earning dari tim lain, ledger HCS, HOL Registry Broker, ERC-8004/HCS-14.
4. Mode adaptif Palamedes (naik harga, potong biaya, shutdown halus) cocok persis dengan brief.
5. "x402 di Hedera" sudah standar (disebut 41% non-pemenang vs 15% pemenang). Buka pitch dengan masalah dan headline demo.

**ENS:**
1. Link demo live wajib (100% pemenang ENS + agent punya). Halaman Verdict publik.
2. Tanpa hardcode, semua lewat Universal Resolver.
3. Ikuti kalimat brief satu per satu (fleet subtree, prune/regrow, delegasi per key, MCP endpoint, ERC-8004, accounts, payment-preference).
4. Pola vonis di ENS sudah pernah juara 1 (Aegis, NY 2026). Belum ada project Hedera+ENS yang menang ENS AI Agents, jadi kedalaman ENS harus ditonjolkan.

**README** (pola Aegis/Mars/Carpool): tagline · "For judges: verify in 3 commands" · **proof table** (tx revenue, tx cost, tx kanari, topic HCS, nama ENS, link demo) · problem · arsitektur · "Where each piece of code lives" · economic model (termasuk modal pendirian) · RoE · "Sponsor integrations (and which track)" · "Things that are not solved" · AI usage + link `docs/`.

---

## 14. Rencana sisa waktu

| Kapan | Target "harus jalan" |
|---|---|
| **Sabtu 5 Des** | Issue dibuat. Scaffold + `docs/`. Akun Hedera (ECDSA + alias) + asosiasi. Seller x402 testnet. Achilles-Seller + Patroclus + Calchas: "1 settlement, N respons". Ledger HCS menulis. `sinonai.eth` Sepolia + Resolver B + vonis pertama. Landing + console dasar. **Outreach mulai** |
| **Minggu 6 Des pagi-sore** | Paid Model Router + Telemachus/Odysseus/Nestor. Helen + Diomedes + Achilles-Buyer. MCP + proxy. Record identitas ENS + fleet. Treasury. Mainnet: modal pendirian, Deep Scan berbayar, 1 bridge manual, `sinonai.eth` mainnet |
| Minggu 20:00 | Freeze |
| Minggu 21:00 | Rekam video |
| Minggu 23:00 | Submit |

**Definisi "P0 selesai":** pembayaran dari dompet tim lain → scan Achilles-Seller → "1 settlement, N respons" di HashScan → ledger HCS → vonis `fail` di `achilles.sinonai.eth` (Sepolia) → terlihat di halaman Verdict live.

**Urutan prioritas kalau waktu habis:** Patroclus → ledger HCS → vonis ENS → Treasury → Diomedes → Odysseus → Nestor → bridge otomatis → CCIP.

Pembagian issue lengkap: `sinon-issues-draft.md` (A1-A9, D1-D11, I1-I6, S1-S3). Issue tambahan dari v4: planner AI untuk Agamemnon (P2).

---

## 15. Risiko dan mitigasi

| Risiko | Mitigasi |
|---|---|
| Tidak ada tim lain yang mau bayar | Outreach hari ini, harga recehan, testnet pakai faucet, MCP + panduan 3 langkah |
| Juri menganggap modal pendirian = top-up | Diumumkan, satu baris `capital: setup`, tidak pernah diisi ulang, metrik "modal kembali" di Treasury |
| agent402 down / ganti harga | Probe saat start, cadangan Telnyx/Laminarity, harga dibaca live |
| Bridge macet di tengah | State machine bisa dilanjutkan, satu bridge per waktu, alert 15 menit, mode hemat menutup Deep via Hedera |
| PayAI gagal di Base | Deep Scan tetap bisa dibayar di Hedera (opsi pertama) |
| Klaim replay berlebihan | Seller default dilaporkan "handler jalan N kali" saja; Achilles diberi label hand-rolled |
| ENSIP-28/31 tidak terbaca verifier | Informasi juga ditulis di `agent-context` |
| Desain/kode dibuat sebelum event | File `design/` lama tidak masuk repo; semua dibuat ulang setelah 4 Des |
| Disalahpahami sebagai alat hacking | RoE di kode, README, dan video |
| Nama "Antibody feed" bentrok dengan Immunity (finalis NY 2026) | Tidak dipakai di v4; pola serangan cukup tercatat di HCS (roadmap) |

---

## 16. Pertanyaan yang masih terbuka

1. 🟡 Harga dasar paket (Quick 0,25, Deep 3, premium +1, rescan 1× gratis): oke atau diubah?
2. 🟡 Rasio Palamedes (`RUNS_SEED` 10, `RUNS_LOW` 5, `RUNS_TARGET` 25, `MAX_FEE_PCT` 3%, `MAX_COST_RATIO` 40%), plus nilai `RUNS_RESERVE` dan `MARKUP`.
3. Acc pembuatan label, milestone, dan issue di `sinon-agent/sinon`: semua atau P0 dulu.
4. Siapa yang membeli `sinonai.xyz` dan mendaftarkan `sinonai.eth`.
5. ⬜ Perlu dites hari ini: PayAI settle end-to-end di Base; LayerZero native drop untuk ETH Arbitrum; Blocky402 mainnet dengan USDC.

---

## 17. Perubahan dari v3

| Bagian v3 | v3 | v4 |
|---|---|---|
| Nama | getsinon.xyz / getsinon.eth | **sinonai.xyz / sinonai.eth** |
| Bayar Trojan Run | Kontradiktif: Hedera (§1, §8.6, Lamp. A) vs Base (§3.5, §8.5) | Hedera dulu, Base via PayAI opsi kedua |
| Facilitator Base | "Blocky402 juga melayani Base" (salah) | PayAI |
| Modal awal | Nol, ledger tanpa `capital` | Modal pendirian kecil, `capital: setup`, tidak diisi ulang |
| Bridge | Stargate USDC → USDT0 → Base, "~$1,22", per scan di §10.7 | USDT0 → **Arbitrum** → Across, ~$0,26, latar belakang, tidak per scan |
| Ambang uang | Angka tetap (modal kerja 10 USDC, ambang $2, runway hari) | Rasio di config, ambang live |
| Harga | Quick 0,50, Trojan 3, antibody 0,05 | Recon gratis, Quick 0,25, Deep 3, premium +1, rescan 🟡 |
| Jumlah layanan kode | "4" (§1) vs "5" (§5) | 5 (Ajax, Patroclus, Diomedes, Calchas, Palamedes) + orkestrator kode |
| Subname | Semua 9 komponen + target | Hanya yang punya identitas publik; Ajax, Patroclus, Diomedes, Palamedes tidak |
| Penulis vonis ENS | Palamedes | **Calchas**, lewat delegasi per key di Resolver B |
| Tool MCP | `sinon_verdict` vs `sinon_verify` | `sinon_verdict` |
| Endpoint MCP | `mcp.getsinon.xyz` vs `api.getsinon.xyz/mcp` | `https://mcp.sinonai.xyz` |
| Ledger enum | `revenue | cost | refund | mode` | + `sweep`, `rebalance`, `capital`, field `lane`, `network`, `explorerUrl`, `agent`, `model` |
| Testnet | Trojan Run juga di testnet | Testnet tanpa AI berbayar (Recon + Quick) |
| RoE #4 | Serangan aktif hanya testnet | Aktif di mainnet dibolehkan dengan consent + budget + kanari |
| Partner ketiga | Tachi | Dicoret (Bitcoin). Opsi: ParticleCS/Bloxchain |
| Antibody feed | Fitur | Dihapus (bentrok nama Immunity), masuk roadmap |
| Versi x402 | `~2.30.0` | `~2.33.0` |
| ENS tool | ens-cli | viem 2.58+ / ENSjs 5.4.0 |
| Data record | "cek `supportsInterface`" | Jangan gating ERC-165, baca lewat Universal Resolver |
| Escrow | Opsional | Tidak |

---

## Sumber

Bukti dan sumber per klaim: `sinon-research-2026-12-03.md` (§1 aturan dan prize, §2 x402/Hedera/bridge, §3 ENS, §4 replay, §5 kompetitor, §6 ENS, §8 harga).

- Prize dan aturan event: ethglobal.com/events/agenticmarkets/prizes dan /info
- Hedera x402: docs.hedera.com/solutions/ai/x402 (exact scheme, facilitators) · Hedera Agent Kit v4: docs.hedera.com/solutions/ai/agent-kit
- Akun dan alias EVM Hedera: docs.hedera.com (Create an account, EVM accounts and keys), HIP-583, HIP-1340
- USDC di Hedera: developers.circle.com/stablecoins/usdc-contract-addresses
- Spesifikasi x402 + transport MCP: github.com/x402-foundation/x402 (`specs/transports-v2/mcp.md`)
- PayAI: facilitator.payai.network, halaman Pricing · agent402: agent402.tools (`/v1/models`)
- Bridge: LayerZero Transfer API, `quoteSend` OFT USDT0 Hedera, Across API, SaucerSwap pool 49
- ENS: docs.ens.domains (ENSIP-24, 25, 26, 28, 31, ENSv2) · ERC-7930: eips.ethereum.org/EIPS/eip-7930 · CAIP-350: github.com/ChainAgnostic/namespaces
- Chainlink CCIP: docs.chain.link (lane Hedera)
- HCS-14 dan Registry Broker: hol.org · Mastra: mastra.ai
- Keamanan agent: Anthropic "Building effective agents", OWASP Agentic Top 10, promptfoo.dev/docs/red-team
- Replay x402: poster NDSS'26 "Exploiting the Two-Phase Gap in x402", arXiv 2605.11781, CVE-2026-113603
