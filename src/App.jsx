import { useState } from 'react'

// ---------- business constants (source of truth) ----------

const GREEN_THRESHOLD = 4 // gaps of 1-4 units are green
const SLA_HOURS = 48 // red-flag resolution window
const GRN_SLA_HOURS = 24 // window for Suresh to submit a GRN
const AUTO_CLOSE_HOURS = 24 // green-flag auto-close timer

// ---------- simulation state ----------

const DEFAULTS = {
  poQty: 500,
  dcQty: 500,
  gateQty: 500,
  grnQty: 480,
  invoiceQty: 480,
  ocrGateValue: 500,
  ocrStoreValue: 480,
  ocrGateConf: 'high',
  ocrStoreConf: 'high',
  guardEdited: false,
  storeEdited: false,
  hoursSinceGate: 0,
  truckCount: 1,
  currentTruck: 1,
  splitReceived: 0,
  splitComplete: false,
  truckNumber: 'TN-07-AB-1234',
  materialDelivered: 'Fe500 Rebars',
  stats: { total: 0, reconciled: 0, flagged: 0, pending: 0 },
  sitesVariant: 'clean',
  tallyPhoto: false,
  flagPhoto: false,
  ramu: 'idle',
  suresh: 'idle',
  vikram: 'clear',
  scenario: 'None',
}

const plain = (t) => t.replace(/^[^A-Za-z0-9]+/, '')

const flagOf = (gap) => (gap === 0 ? 'none' : gap <= GREEN_THRESHOLD ? 'green' : 'red')

function computeGaps(S) {
  return {
    gateVsDc: Math.abs(S.dcQty - S.gateQty),
    grnVsGate: Math.abs(S.gateQty - S.grnQty),
    grnVsPo: Math.abs(S.poQty - S.grnQty),
    invVsGrn: Math.abs(S.invoiceQty - S.grnQty),
  }
}

// Route suresh/vikram from quantities. Over-delivery gets its own screens.
function routeStates(s) {
  const gap = Math.abs(s.gateQty - s.grnQty)
  const level = flagOf(gap)
  const over = s.grnQty > s.gateQty && level === 'red' // direction: EXCESS
  const edited = s.guardEdited || s.storeEdited
  return {
    ramu: 'confirmed',
    suresh: level === 'none' ? 'match' : level === 'green' ? 'minor' : over ? 'over' : 'red',
    vikram: edited ? 'billing' : level === 'none' ? 'clear' : level === 'green' ? 'green' : over ? 'over' : 'red',
  }
}

// ---------- scenario library (each `set` is a patch over DEFAULTS) ----------

const SCENARIOS = [
  // Category 1 — Happy path
  { cat: '1 · Happy Path', label: '✅ Perfect Match', desc: 'PO=DC=Gate=GRN=500, no edits', affects: 'All screens',
    set: { grnQty: 500, invoiceQty: 500, ocrStoreValue: 500, stats: { total: 1, reconciled: 1, flagged: 0, pending: 0 }, tallyPhoto: true, ramu: 'confirmed', suresh: 'match', vikram: 'clear' } },
  { cat: '1 · Happy Path', label: '✅ Clean Day (12 deliveries)', desc: '12 deliveries, all reconciled', affects: 'Vikram',
    set: { grnQty: 500, invoiceQty: 500, stats: { total: 12, reconciled: 12, flagged: 0, pending: 0 }, vikram: 'clear' } },

  // Category 2 — Minor variance (green)
  { cat: '2 · Minor Variance', label: '🟢 Gap: 1 unit', desc: '499 vs 500 — green flag, auto-closes', affects: 'All screens',
    set: { grnQty: 499, ocrStoreValue: 499, tallyPhoto: true, ramu: 'confirmed', suresh: 'minor', vikram: 'green' } },
  { cat: '2 · Minor Variance', label: '🟢 Gap: 4 units (threshold edge)', desc: 'Last green state before red', affects: 'All screens',
    set: { grnQty: 496, ocrStoreValue: 496, tallyPhoto: true, ramu: 'confirmed', suresh: 'minor', vikram: 'green' } },
  { cat: '2 · Minor Variance', label: '🟢 Green Auto-Closed', desc: '25h later — reconciled, variance noted', affects: 'All screens',
    set: { grnQty: 499, ocrStoreValue: 499, hoursSinceGate: 25, tallyPhoto: true, ramu: 'confirmed', suresh: 'match', vikram: 'green' } },

  // Category 3 — Major discrepancy (red)
  { cat: '3 · Major Discrepancy', label: '🔴 Gap: 20 units', desc: '480 vs 500 — standard red flag', affects: 'All screens',
    set: { grnQty: 480, ocrStoreValue: 480, tallyPhoto: true, ramu: 'confirmed', suresh: 'red', vikram: 'red' } },
  { cat: '3 · Major Discrepancy', label: '🔴 Gap: 50 units (high severity)', desc: 'Possible theft — bolder styling', affects: 'All screens',
    set: { grnQty: 450, ocrStoreValue: 450, tallyPhoto: true, ramu: 'confirmed', suresh: 'red', vikram: 'red' } },
  { cat: '3 · Major Discrepancy', label: '🔴 Over-delivery: +20 units', desc: '520 received — possible billing trap', affects: 'All screens',
    set: { grnQty: 520, ocrStoreValue: 520, tallyPhoto: true, ramu: 'confirmed', suresh: 'over', vikram: 'over' } },
  { cat: '3 · Major Discrepancy', label: '⚠️ DC vs PO Mismatch at Gate', desc: 'Supplier dispatched 480 against PO 500', affects: 'All screens',
    set: { dcQty: 480, gateQty: 480, grnQty: 480, invoiceQty: 480, ocrGateValue: 480, ocrStoreValue: 480, ramu: 'dcMismatch', suresh: 'preflagged', vikram: 'dcMismatch' } },

  // Category 4 — OCR edge cases
  { cat: '4 · OCR Edge Cases', label: '📷 OCR Failed — Gate', desc: 'Manual entry, photo kept as evidence', affects: 'Ramu Bhai',
    set: { ocrGateConf: 'failed', ramu: 'edit' } },
  { cat: '4 · OCR Edge Cases', label: '📷 OCR Low Confidence — Gate', desc: 'Amber verify state, editable', affects: 'Ramu Bhai',
    set: { ocrGateConf: 'low', ramu: 'lowconf' } },
  { cat: '4 · OCR Edge Cases', label: '✏️ Guard Edited Entry', desc: 'OCR 480 → confirmed 500', affects: 'Ramu + Vikram billing',
    set: { ocrGateValue: 480, guardEdited: true, invoiceQty: 480, ramu: 'confirmed', suresh: 'grn', vikram: 'billing' } },
  { cat: '4 · OCR Edge Cases', label: '✏️ Store Manager Edited Entry', desc: 'OCR 480 → GRN 500', affects: 'Suresh + Vikram billing',
    set: { ocrStoreValue: 480, grnQty: 500, invoiceQty: 500, storeEdited: true, tallyPhoto: true, ramu: 'confirmed', suresh: 'match', vikram: 'billing' } },
  { cat: '4 · OCR Edge Cases', label: '✏️✏️ Both Entries Edited', desc: 'Highest suspicion — immediate review', affects: 'All screens',
    set: { ocrGateValue: 480, ocrStoreValue: 500, grnQty: 480, guardEdited: true, storeEdited: true, tallyPhoto: true, ramu: 'confirmed', suresh: 'red', vikram: 'billing' } },

  // Category 5 — SLA and escalation
  { cat: '5 · SLA & Escalation', label: '⏱ Red Flag — 12h open', desc: 'SLA timer: 36h remaining', affects: 'Vikram',
    set: { grnQty: 480, hoursSinceGate: 12, tallyPhoto: true, flagPhoto: true, ramu: 'confirmed', suresh: 'red', vikram: 'red' } },
  { cat: '5 · SLA & Escalation', label: '⏱ SLA Warning — 44h open', desc: '4h remaining — resolve or escalate', affects: 'Vikram',
    set: { grnQty: 480, hoursSinceGate: 44, tallyPhoto: true, flagPhoto: true, ramu: 'confirmed', suresh: 'red', vikram: 'red' } },
  { cat: '5 · SLA & Escalation', label: '🚨 SLA Breached — 52h open', desc: 'Auto-escalated, action required', affects: 'All screens',
    set: { grnQty: 480, hoursSinceGate: 52, tallyPhoto: true, flagPhoto: true, ramu: 'confirmed', suresh: 'red', vikram: 'red' } },

  // Category 6 — Partial and split deliveries
  { cat: '6 · Split Deliveries', label: '🚛 Split Delivery — Truck 1/2', desc: 'PO 1000, first 500 arriving', affects: 'All screens',
    set: { poQty: 1000, truckCount: 2, currentTruck: 1, splitReceived: 500, grnQty: 500, ocrStoreValue: 500, ramu: 'confirmed', suresh: 'grn', vikram: 'split' } },
  { cat: '6 · Split Deliveries', label: '🚛 Split Delivery — Both trucks done', desc: '995/1000 — green flag at PO level', affects: 'All screens',
    set: { poQty: 1000, truckCount: 2, currentTruck: 2, splitReceived: 995, splitComplete: true, grnQty: 495, ocrStoreValue: 495, tallyPhoto: true, ramu: 'confirmed', suresh: 'match', vikram: 'split' } },
  { cat: '6 · Split Deliveries', label: '⚠️ Duplicate Truck Detected', desc: 'Same truck logged twice today', affects: 'Ramu Bhai',
    set: { ramu: 'dupTruck' } },

  // Category 7 — Process failures
  { cat: '7 · Process Failures', label: '⏳ GRN Pending — 6h after gate', desc: 'Suresh has not submitted GRN', affects: 'Suresh + Vikram',
    set: { hoursSinceGate: 6, ramu: 'confirmed', suresh: 'grnPending', vikram: 'pendingGrn' } },
  { cat: '7 · Process Failures', label: '🚨 GRN Overdue — 25h after gate', desc: 'Supervisor notified', affects: 'Suresh + Vikram',
    set: { hoursSinceGate: 25, ramu: 'confirmed', suresh: 'grnPending', vikram: 'pendingGrn' } },
  { cat: '7 · Process Failures', label: '⚠️ GRN Without Gate Entry', desc: 'Possible process bypass', affects: 'Suresh + Vikram',
    set: { gateQty: 0, ocrGateValue: 0, grnQty: 480, suresh: 'noGate', vikram: 'anomaly' } },
  { cat: '7 · Process Failures', label: '⚠️ Wrong Material Delivered', desc: 'TMT Bars against Fe500 PO', affects: 'Suresh + Vikram',
    set: { materialDelivered: 'TMT Bars', ramu: 'confirmed', suresh: 'wrongMaterial', vikram: 'material' } },

  // Category 8 — Billing layer
  { cat: '8 · Billing Layer', label: '💰 Invoice = GRN (Approve)', desc: 'Safe to approve payment', affects: 'Vikram billing',
    set: { invoiceQty: 480, grnQty: 480, ocrStoreValue: 480, tallyPhoto: true, ramu: 'confirmed', suresh: 'match', vikram: 'billing' } },
  { cat: '8 · Billing Layer', label: '💰 Supplier invoicing for DC qty', desc: 'Invoice 500 vs GRN 480 — dispute', affects: 'Vikram billing',
    set: { invoiceQty: 500, grnQty: 480, ocrStoreValue: 480, tallyPhoto: true, flagPhoto: true, ramu: 'confirmed', suresh: 'red', vikram: 'billing' } },
  { cat: '8 · Billing Layer', label: '💰 Invoice > PO (overbilling)', desc: 'Invoice 520 vs PO 500 — do not approve', affects: 'Vikram billing',
    set: { invoiceQty: 520, grnQty: 500, ocrStoreValue: 500, tallyPhoto: true, ramu: 'confirmed', suresh: 'match', vikram: 'billing' } },
  { cat: '8 · Billing Layer', label: '💰 Partial Invoice Received', desc: '500/1000 billed — approve partial?', affects: 'Vikram billing',
    set: { poQty: 1000, dcQty: 1000, gateQty: 1000, ocrGateValue: 1000, grnQty: 1000, ocrStoreValue: 1000, invoiceQty: 500, tallyPhoto: true, ramu: 'confirmed', suresh: 'match', vikram: 'billing' } },

  // Category 9 — Multi-site
  { cat: '9 · Multi-Site View', label: '🏢 All Sites Reconciled', desc: '5 sites, 28 deliveries, all green', affects: 'Vikram',
    set: { vikram: 'sites', sitesVariant: 'clean' } },
  { cat: '9 · Multi-Site View', label: '🏢 1 Site Flagged', desc: 'One active red flag across sites', affects: 'Vikram',
    set: { vikram: 'sites', sitesVariant: 'flagged' } },
  { cat: '9 · Multi-Site View', label: '🏢 Supplier Repeat Offender', desc: 'Consistent gaps — fraud signal', affects: 'Vikram',
    set: { vikram: 'sites', sitesVariant: 'pattern' } },
]

// One button per business-logic case; each maps to a representative scenario preset.
const CASES = [
  { n: 1, label: 'Perfect Match', scenario: '✅ Perfect Match' },
  { n: 2, label: 'Minor Variance', scenario: '🟢 Gap: 1 unit' },
  { n: 3, label: 'Under-Delivery', scenario: '🔴 Gap: 20 units' },
  { n: 4, label: 'Over-Delivery', scenario: '🔴 Over-delivery: +20 units' },
  { n: 5, label: 'DC ≠ PO at Gate', scenario: '⚠️ DC vs PO Mismatch at Gate' },
  { n: 6, label: 'OCR Failed', scenario: '📷 OCR Failed — Gate' },
  { n: 7, label: 'Manual Edits', scenario: '✏️✏️ Both Entries Edited' },
  { n: 8, label: 'SLA Breach', scenario: '🚨 SLA Breached — 52h open' },
  { n: 9, label: 'Split Delivery', scenario: '🚛 Split Delivery — Truck 1/2' },
  { n: 10, label: 'GRN Pending', scenario: '⏳ GRN Pending — 6h after gate' },
  { n: 11, label: 'Billing Dispute', scenario: '💰 Supplier invoicing for DC qty' },
  { n: 12, label: 'Supplier Pattern', scenario: '🏢 Supplier Repeat Offender' },
]

// ---------- shared UI ----------

function PhoneFrame({ children, pulse, pulseKey }) {
  return (
    <div key={pulseKey} className={`relative w-[390px] h-[780px] bg-neutral-900 rounded-[52px] p-[14px] shadow-2xl shrink-0 border-4 border-neutral-800 ${pulse ? 'animate-redpulse' : ''}`}>
      <div className="absolute top-[14px] left-1/2 -translate-x-1/2 w-28 h-5 bg-neutral-900 rounded-b-2xl z-10" />
      <div className="w-full h-full bg-white rounded-[38px] overflow-hidden flex flex-col">{children}</div>
    </div>
  )
}

function DesktopFrame({ children, pulse, pulseKey }) {
  return (
    <div key={pulseKey} className={`w-[860px] max-w-full h-[560px] bg-neutral-800 rounded-xl shadow-2xl shrink-0 overflow-hidden flex flex-col border border-neutral-700 ${pulse ? 'animate-redpulse' : ''}`}>
      <div className="h-8 bg-neutral-700 flex items-center gap-1.5 px-3 shrink-0">
        <div className="w-2.5 h-2.5 rounded-full bg-red-500" />
        <div className="w-2.5 h-2.5 rounded-full bg-yellow-500" />
        <div className="w-2.5 h-2.5 rounded-full bg-green-500" />
      </div>
      <div className="flex-1 bg-white overflow-hidden flex flex-col min-h-0">{children}</div>
    </div>
  )
}

function PersonaLabel({ emoji, title, subtext }) {
  return (
    <div className="text-center mb-3">
      <div className="text-lg font-bold text-neutral-900">{emoji} {title}</div>
      <div className="text-sm text-neutral-500 mt-0.5">{subtext}</div>
    </div>
  )
}

function Keypad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']
  return (
    <div className="grid grid-cols-3 gap-2 w-full">
      {keys.map((k, i) => (
        <div key={i} className="h-12 flex items-center justify-center rounded-lg bg-neutral-100 text-neutral-800 text-xl font-semibold select-none">{k}</div>
      ))}
    </div>
  )
}

function PhotoThumb({ label, available, onView }) {
  return (
    <button
      onClick={available ? onView : undefined}
      disabled={!available}
      className={`w-20 h-14 rounded flex flex-col items-center justify-center text-[10px] font-semibold leading-tight text-center ${
        available ? 'bg-neutral-200 text-neutral-700 hover:bg-neutral-300 cursor-pointer' : 'bg-neutral-100 text-neutral-400 cursor-not-allowed'
      }`}
    >
      <span className="text-base">{available ? '📷' : '—'}</span>
      <span>{label}</span>
    </button>
  )
}

function PhotoModal({ photo, onClose }) {
  if (!photo) return null
  return (
    <div className="absolute inset-0 bg-black/50 flex items-center justify-center z-20 p-6" onClick={onClose}>
      <div className="bg-white rounded-xl p-4 w-full max-w-[240px] shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="h-32 bg-neutral-200 rounded-lg flex items-center justify-center text-4xl mb-3">📷</div>
        <p className="text-sm font-bold text-neutral-800">{photo.label}</p>
        <p className="text-xs text-neutral-500 mt-2">Uploaded by <span className="font-semibold text-neutral-700">{photo.uploader}</span></p>
        <p className="text-xs text-neutral-500">{photo.role} · {photo.time}</p>
        <button onClick={onClose} className="mt-3 w-full bg-neutral-800 text-white rounded-lg py-1.5 text-sm font-semibold">Close</button>
      </div>
    </div>
  )
}

function Stat({ label, value, tone = 'text-neutral-800' }) {
  return (
    <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-3">
      <p className="text-xs text-neutral-500">{label}</p>
      <p className={`text-xl font-black ${tone}`}>{value}</p>
    </div>
  )
}

function Sidebar() {
  const items = [
    { icon: '📊', label: 'Dashboard', active: true },
    { icon: '🚚', label: 'Deliveries' },
    { icon: '🏭', label: 'Suppliers' },
    { icon: '📄', label: 'Reports' },
  ]
  return (
    <div className="w-32 shrink-0 bg-neutral-900 text-white flex flex-col py-3">
      {items.map((it) => (
        <div key={it.label} className={`flex items-center gap-2 px-3 py-2.5 text-sm font-semibold ${it.active ? 'bg-neutral-700' : 'text-neutral-400'}`}>
          <span>{it.icon}</span>
          <span>{it.label}</span>
        </div>
      ))}
    </div>
  )
}

// ---------- Ramu Bhai (gate guard) ----------

function RamuScreen({ S, set, log }) {
  const base = 'state-fade flex-1 min-h-0 flex flex-col p-6'
  const gaps = computeGaps(S)
  const flag = flagOf(gaps.grnVsGate)

  function photograph() {
    log('Ramu Bhai', 'Photographed Delivery Challan', `OCR confidence: ${S.ocrGateConf}`)
    set((s) => ({ ...s, ramu: 'processing' }))
    setTimeout(() => {
      set((s) => {
        if (s.ramu !== 'processing') return s
        const next = s.ocrGateConf === 'failed' ? 'edit' : s.ocrGateConf === 'low' ? 'lowconf' : 'success'
        return { ...s, ramu: next }
      })
    }, 1400)
  }

  function confirm(edited) {
    log('Ramu Bhai', edited ? 'Gate entry edited & confirmed' : 'Gate entry logged', `${S.gateQty} units`)
    set((s) => ({
      ...s,
      ramu: 'confirmed',
      guardEdited: edited || s.guardEdited,
      suresh: s.suresh === 'idle' ? 'notification' : s.suresh,
      vikram: edited ? 'billing' : s.vikram,
    }))
  }

  if (S.ramu === 'idle') {
    return (
      <div key="idle" className={`${base} items-center justify-center gap-10 bg-white`}>
        <p className="text-2xl font-bold text-neutral-800 text-center">Awaiting truck arrival</p>
        <button onClick={photograph} className="min-h-[64px] w-full bg-blue-600 text-white rounded-2xl text-xl font-bold flex items-center justify-center gap-3 active:bg-blue-700">
          <span className="text-3xl">📷</span> Photograph Delivery Challan
        </button>
      </div>
    )
  }

  if (S.ramu === 'processing') {
    return (
      <div key="processing" className={`${base} items-center justify-center gap-8 bg-white`}>
        <div className="relative w-full h-64 bg-neutral-200 rounded-xl overflow-hidden border-2 border-neutral-300">
          <div className="absolute inset-x-0 top-4 h-2 bg-neutral-400 rounded mx-6" />
          <div className="absolute inset-x-0 top-10 h-2 bg-neutral-400 rounded mx-6 w-2/3" />
          <div className="absolute inset-x-0 top-16 h-2 bg-neutral-400 rounded mx-6 w-1/2" />
          <div className="absolute left-0 right-0 h-1 bg-blue-500/80 shadow-[0_0_12px_2px_rgba(59,130,246,0.8)] animate-scanline" />
        </div>
        <p className="text-xl font-bold text-neutral-700">Reading document...</p>
      </div>
    )
  }

  if (S.ramu === 'success') {
    return (
      <div key="success" className={`${base} items-center justify-center gap-6 bg-white`}>
        <div className="text-6xl">✅</div>
        <div className="text-[64px] leading-none font-black text-green-600">{S.gateQty}</div>
        <div className="w-full bg-neutral-100 rounded-xl px-4 py-3 text-lg font-semibold text-neutral-700 text-center">Truck: {S.truckNumber}</div>
        <button onClick={() => confirm(false)} className="min-h-[64px] w-full bg-green-600 text-white rounded-2xl text-xl font-bold active:bg-green-700">CONFIRM ENTRY</button>
        <button onClick={() => set((s) => ({ ...s, ramu: 'edit' }))} className="text-lg text-neutral-500 underline">Edit</button>
      </div>
    )
  }

  if (S.ramu === 'lowconf') {
    return (
      <div key="lowconf" className={`${base} items-center justify-center gap-4 bg-white overflow-y-auto`}>
        <div className="text-[64px] leading-none font-black text-amber-500">{S.gateQty}</div>
        <p className="text-lg font-bold text-amber-600 text-center">⚠ Please verify this number</p>
        <Keypad />
        <button onClick={() => confirm(false)} className="min-h-[64px] w-full bg-amber-500 text-white rounded-2xl text-xl font-bold active:bg-amber-600">CONFIRM ENTRY</button>
      </div>
    )
  }

  if (S.ramu === 'edit') {
    const failed = S.ocrGateConf === 'failed'
    return (
      <div key="edit" className={`${base} items-center justify-center gap-4 bg-white overflow-y-auto`}>
        {failed ? (
          <>
            <div className="w-full h-20 bg-neutral-200 rounded-lg flex items-center justify-center text-3xl">📷</div>
            <p className="text-lg font-bold text-red-600 text-center">Could not read document</p>
            <p className="text-lg text-neutral-500 text-center">Enter quantity manually. Photo is stored as evidence.</p>
          </>
        ) : (
          <p className="text-lg text-neutral-500">OCR read: {S.ocrGateValue}</p>
        )}
        <div className="text-[56px] leading-none font-black text-neutral-800 border-b-4 border-amber-500 px-4">{S.gateQty}</div>
        <Keypad />
        <button onClick={() => confirm(!failed)} className="min-h-[64px] w-full bg-amber-500 text-white rounded-2xl text-xl font-bold active:bg-amber-600">
          {failed ? 'CONFIRM MANUAL ENTRY' : 'CONFIRM EDITED ENTRY'}
        </button>
      </div>
    )
  }

  if (S.ramu === 'dcMismatch') {
    return (
      <div key="dcMismatch" className={`${base} items-center justify-center gap-6 bg-white`}>
        <div className="text-5xl">⚠️</div>
        <p className="text-2xl font-bold text-neutral-800 text-center">DC says {S.dcQty}. PO expects {S.poQty}.</p>
        <p className="text-lg text-amber-600 font-semibold text-center">Shortfall flagged before unloading.</p>
        <button
          onClick={() => {
            log('System', 'Shortfall flagged at gate', `DC ${S.dcQty} vs PO ${S.poQty}`)
            confirm(false)
          }}
          className="min-h-[64px] w-full bg-blue-600 text-white rounded-2xl text-xl font-bold active:bg-blue-700"
        >
          Log as per DC ({S.dcQty})
        </button>
      </div>
    )
  }

  if (S.ramu === 'dupTruck') {
    return (
      <div key="dupTruck" className={`${base} items-center justify-center gap-6 bg-white`}>
        <div className="text-5xl">⚠️</div>
        <p className="text-xl font-bold text-neutral-800 text-center">This truck was already logged today at 14:32.</p>
        <p className="text-lg text-neutral-600 text-center">Are you logging a second delivery?</p>
        <button
          onClick={() => {
            log('Ramu Bhai', 'Confirmed second delivery', S.truckNumber)
            photograph()
          }}
          className="min-h-[64px] w-full bg-blue-600 text-white rounded-2xl text-xl font-bold"
        >
          Yes, new delivery
        </button>
        <button onClick={() => set((s) => ({ ...s, ramu: 'confirmed' }))} className="min-h-[64px] w-full bg-neutral-200 text-neutral-800 rounded-2xl text-xl font-bold">
          View previous entry
        </button>
      </div>
    )
  }

  // confirmed
  const showDiscrepancy = flag === 'red' && ['red', 'over'].includes(S.suresh)
  const trucksPending = S.truckCount - S.currentTruck
  return (
    <div key="confirmed" className={`${base} items-center justify-center gap-5 bg-green-600 text-white`}>
      {S.hoursSinceGate >= SLA_HOURS && (
        <div className="bg-red-700 text-white rounded-xl px-4 py-2 text-lg font-bold">🚨 Discrepancy still open — {S.hoursSinceGate}h</div>
      )}
      <div className="text-7xl">✓</div>
      <p className="text-2xl font-bold text-center">Entry logged. {S.gateQty} rebars at 14:32.</p>
      <p className="text-xl font-semibold">Truck: {S.truckNumber}</p>
      {S.guardEdited && (
        <div className="bg-amber-400 text-amber-950 rounded-xl px-4 py-2 text-lg font-bold">✏️ Entry was edited</div>
      )}
      {trucksPending > 0 && (
        <p className="text-lg text-green-100 text-center">PO expects {S.poQty} total. {trucksPending} more truck{trucksPending > 1 ? 's' : ''} pending.</p>
      )}
      {showDiscrepancy && S.hoursSinceGate < 48 && (
        <div className="bg-white/20 rounded-xl px-4 py-2 text-lg font-semibold text-center">Discrepancy flagged on your entry — no action needed from you.</div>
      )}
      <p className="text-lg text-green-100">Suresh has been notified.</p>
    </div>
  )
}

// ---------- Suresh (store manager) ----------

function SureshScreen({ S, set, log }) {
  const [noteOpen, setNoteOpen] = useState(false)
  const base = 'state-fade flex-1 min-h-0 flex flex-col p-6'
  const gaps = computeGaps(S)
  const flag = flagOf(gaps.grnVsGate)

  function confirmGrn() {
    log('Suresh', 'GRN submitted', `${S.grnQty} units`)
    const gap = Math.abs(S.gateQty - S.grnQty)
    if (gap > 0) log('System', 'Flag raised', `Gap ${gap} — ${flagOf(gap)} flag`)
    set((s) => {
      const next = routeStates(s)
      return { ...s, suresh: next.suresh, vikram: next.vikram }
    })
  }

  if (S.suresh === 'idle') {
    return (
      <div key="idle" className={`${base} items-center justify-center gap-6 bg-white`}>
        <p className="text-2xl font-bold text-neutral-800">No pending deliveries</p>
        <div className="text-3xl text-neutral-400 animate-spin">⟳</div>
      </div>
    )
  }

  if (S.suresh === 'notification' || S.suresh === 'preflagged') {
    const pre = S.suresh === 'preflagged'
    return (
      <div key={S.suresh} className={`${base} gap-4 bg-neutral-50 overflow-y-auto`}>
        <button onClick={() => set((s) => ({ ...s, suresh: 'grn' }))} className={`text-left text-white rounded-xl p-4 text-lg font-semibold ${pre ? 'bg-amber-600' : 'bg-blue-600'}`}>
          {pre
            ? `Shortfall already flagged at gate (DC ${S.dcQty} vs PO ${S.poQty}). Confirm received quantity.`
            : `Truck ${S.truckNumber} arrived. Ramu Bhai logged ${S.gateQty} rebars at 14:32. Tap to verify on unload.`}
        </button>
        <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-sm space-y-2">
          <p className="text-lg font-bold text-neutral-800">PO-2291</p>
          <p className="text-lg text-neutral-600">BuildRight Steel Co.</p>
          <p className="text-lg text-neutral-700">Gate-logged qty: <span className="font-bold">{S.gateQty}</span></p>
          <p className="text-lg text-neutral-700">Expected (PO) qty: <span className="font-bold">{S.poQty}</span></p>
        </div>
      </div>
    )
  }

  if (S.suresh === 'grn') {
    return (
      <div key="grn" className={`${base} gap-4 bg-white overflow-y-auto`}>
        <p className="text-lg text-neutral-500">Gate logged: {S.gateQty}</p>
        <label className="text-lg font-semibold text-neutral-700">Enter received quantity</label>
        <input
          type="number"
          value={S.grnQty}
          onChange={(e) => set((s) => ({ ...s, grnQty: Number(e.target.value) || 0 }))}
          className="text-[40px] font-black text-neutral-800 border-2 border-neutral-300 rounded-xl px-4 py-2 w-full text-center"
        />
        <button
          onClick={() => {
            set((s) => ({ ...s, tallyPhoto: true }))
            log('Suresh', 'Tally sheet photographed', '')
          }}
          className={`min-h-[64px] w-full rounded-2xl text-lg font-bold flex items-center justify-center gap-2 border-2 ${
            S.tallyPhoto ? 'bg-green-50 border-green-500 text-green-700' : 'bg-white border-blue-600 text-blue-700'
          }`}
        >
          <span className="text-2xl">📷</span>
          {S.tallyPhoto ? 'Tally sheet photo attached ✓' : 'Photograph tally sheet (required)'}
        </button>
        <button onClick={() => setNoteOpen((v) => !v)} className="text-lg text-neutral-500 underline text-left">
          {noteOpen ? 'Hide note' : 'Add note (optional)'}
        </button>
        {noteOpen && <textarea placeholder="Optional note..." className="border border-neutral-300 rounded-lg p-2 text-lg" rows={2} />}
        <button
          onClick={confirmGrn}
          disabled={!S.tallyPhoto}
          className="min-h-[64px] w-full bg-blue-600 text-white rounded-2xl text-xl font-bold mt-auto active:bg-blue-700 disabled:bg-neutral-300 disabled:text-neutral-500"
        >
          CONFIRM GRN
        </button>
        {!S.tallyPhoto && <p className="text-lg text-neutral-500 text-center">Photo of tally sheet is required to confirm.</p>}
      </div>
    )
  }

  if (S.suresh === 'match') {
    const minorNoted = gaps.grnVsGate > 0 && gaps.grnVsGate < 5
    return (
      <div key="match" className={`${base} items-center justify-center gap-5 bg-green-600 text-white`}>
        <div className="text-7xl">✓</div>
        <p className="text-2xl font-bold text-center">
          {minorNoted ? 'Reconciled — minor variance noted' : `${S.gateQty} / ${S.grnQty} — Reconciled`}
        </p>
        {S.storeEdited && <div className="bg-amber-400 text-amber-950 rounded-xl px-4 py-2 text-lg font-bold">✏️ GRN was edited — flagged for billing review</div>}
        <p className="text-lg text-green-100 text-center">Delivery confirmed. Vikram has been notified.</p>
      </div>
    )
  }

  if (S.suresh === 'minor') {
    return (
      <div key="minor" className={`${base} items-center justify-center gap-5 bg-amber-500 text-white`}>
        <p className="text-2xl font-bold text-center">{S.grnQty} received vs {S.gateQty} logged.</p>
        <p className="text-xl font-bold">Gap: {gaps.grnVsGate} units — FLAGGED</p>
        <p className="text-lg text-amber-50 text-center">Minor variance logged. No action required. Auto-closes in 24 hours.</p>
      </div>
    )
  }

  if (S.suresh === 'over') {
    return (
      <div key="over" className={`${base} items-center justify-center gap-5 bg-amber-500 text-white`}>
        <p className="text-2xl font-bold text-center">{S.grnQty} received vs {S.gateQty} logged.</p>
        <p className="text-xl font-bold">Extra: {S.grnQty - S.gateQty} units</p>
        <p className="text-lg text-amber-50 text-center">Do not use unverified excess material. Flag raised.</p>
        <p className="text-lg text-amber-50 text-center">Vikram has been notified.</p>
      </div>
    )
  }

  if (S.suresh === 'grnPending') {
    const overdue = S.hoursSinceGate >= GRN_SLA_HOURS
    return (
      <div key="grnPending" className={`${base} gap-4 ${overdue ? 'bg-red-600' : 'bg-white'} overflow-y-auto`}>
        <div className={`rounded-xl p-4 text-lg font-bold text-center ${overdue ? 'bg-white text-red-700' : 'bg-amber-100 text-amber-800'}`}>
          {overdue ? `GRN OVERDUE — ${S.hoursSinceGate}h since gate entry. Site supervisor notified.` : `Delivery logged ${S.hoursSinceGate} hours ago. GRN not submitted.`}
        </div>
        <button
          onClick={() => set((s) => ({ ...s, suresh: 'grn' }))}
          className={`min-h-[64px] w-full rounded-2xl text-xl font-bold ${overdue ? 'bg-white text-red-700' : 'bg-blue-600 text-white'}`}
        >
          Tap to complete GRN
        </button>
      </div>
    )
  }

  if (S.suresh === 'noGate') {
    return (
      <div key="noGate" className={`${base} items-center justify-center gap-6 bg-white`}>
        <div className="text-5xl">⚠️</div>
        <p className="text-xl font-bold text-neutral-800 text-center">No gate entry found for this truck.</p>
        <p className="text-lg text-neutral-600 text-center">Proceed anyway?</p>
        <button
          onClick={() => {
            log('System', 'Anomaly: GRN without gate entry', S.truckNumber)
            set((s) => ({ ...s, suresh: 'grn' }))
          }}
          className="min-h-[64px] w-full bg-amber-500 text-white rounded-2xl text-xl font-bold"
        >
          Proceed with GRN
        </button>
        <button onClick={() => set((s) => ({ ...s, suresh: 'idle' }))} className="min-h-[64px] w-full bg-neutral-200 text-neutral-800 rounded-2xl text-xl font-bold">Cancel</button>
      </div>
    )
  }

  if (S.suresh === 'wrongMaterial') {
    return (
      <div key="wrongMaterial" className={`${base} items-center justify-center gap-6 bg-white`}>
        <div className="text-5xl">⚠️</div>
        <p className="text-xl font-bold text-neutral-800 text-center">PO specifies Fe500 rebars.</p>
        <p className="text-lg text-neutral-600 text-center">Delivered material appears different ({S.materialDelivered}). Flag and hold?</p>
        <button
          onClick={() => log('Suresh', 'Material mismatch flagged', S.materialDelivered)}
          className="min-h-[64px] w-full bg-red-600 text-white rounded-2xl text-xl font-bold"
        >
          Flag material mismatch
        </button>
        <button onClick={() => set((s) => ({ ...s, suresh: 'grn' }))} className="min-h-[64px] w-full bg-neutral-200 text-neutral-800 rounded-2xl text-xl font-bold">Material is correct</button>
      </div>
    )
  }

  // red
  return (
    <div key="red" className={`${base} gap-4 bg-white overflow-y-auto`}>
      <div className="bg-red-600 text-white rounded-xl p-3 text-lg font-bold text-center">Discrepancy flagged</div>
      {S.hoursSinceGate >= SLA_HOURS && (
        <div className="bg-red-100 text-red-700 rounded-xl p-2 text-lg font-bold text-center">🚨 Open {S.hoursSinceGate}h — escalated to HQ</div>
      )}
      <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4 space-y-1">
        <p className="text-lg text-neutral-700">Gate quantity: <span className="font-bold">{S.gateQty}</span></p>
        <p className="text-lg text-neutral-700">Your quantity: <span className="font-bold">{S.grnQty}</span></p>
        <p className="text-2xl font-black text-red-600">Gap: {gaps.grnVsGate} units</p>
        <p className="text-lg text-neutral-700">Material released for site use.</p>
      </div>
      <button
        onClick={() => {
          set((s) => ({ ...s, flagPhoto: true }))
          log('Suresh', 'Received material photographed', '')
        }}
        className={`min-h-[64px] w-full rounded-2xl text-lg font-bold flex items-center justify-center gap-2 border-2 ${
          S.flagPhoto ? 'bg-green-50 border-green-500 text-green-700' : 'bg-white border-red-500 text-red-600'
        }`}
      >
        <span className="text-2xl">📷</span>
        {S.flagPhoto ? 'Photo of received material attached ✓' : 'Photograph received material (required)'}
      </button>
      <div className="flex gap-3">
        <button onClick={() => setNoteOpen((v) => !v)} className="flex-1 min-h-[64px] bg-neutral-200 text-neutral-800 rounded-2xl text-lg font-bold">Add note</button>
        <button
          onClick={() => set((s) => ({ ...s, suresh: 'idle' }))}
          disabled={!S.flagPhoto}
          className="flex-1 min-h-[64px] bg-neutral-800 text-white rounded-2xl text-lg font-bold disabled:bg-neutral-300 disabled:text-neutral-500"
        >
          Done
        </button>
      </div>
      {noteOpen && <textarea placeholder="Optional note..." className="border border-neutral-300 rounded-lg p-2 text-lg" rows={2} />}
      <p className="text-lg text-neutral-500">This has been flagged automatically. You are not filing a complaint.</p>
    </div>
  )
}

// ---------- Vikram (corporate PM, desktop) ----------

function VikramScreen({ S, set, log }) {
  const base = 'state-fade flex-1 min-h-0 overflow-y-auto p-4 space-y-4 bg-neutral-50'
  const [activePhoto, setActivePhoto] = useState(null)
  const gaps = computeGaps(S)
  const flag = flagOf(gaps.grnVsGate)
  const flagged = S.vikram !== 'clear'

  const dcPhotoReady = S.ramu !== 'idle'
  const dcPhoto = { label: 'Delivery Challan', uploader: 'Ramu Bhai', role: 'Gate Guard', time: '14:32' }
  const tallyPhoto = { label: 'Tally Sheet', uploader: 'Suresh', role: 'Store Manager', time: '14:41' }
  const sitePhoto = { label: 'Received Material', uploader: 'Suresh', role: 'Store Manager', time: '14:47' }

  const photosRow = (
    <div className="flex gap-2 pt-1 flex-wrap">
      <PhotoThumb label="DC Photo" available={dcPhotoReady} onView={() => setActivePhoto(dcPhoto)} />
      <PhotoThumb label="Tally Sheet" available={S.tallyPhoto} onView={() => setActivePhoto(tallyPhoto)} />
      <PhotoThumb label="Received Material" available={S.flagPhoto} onView={() => setActivePhoto(sitePhoto)} />
    </div>
  )

  // SLA phase for red flags
  const slaRemaining = SLA_HOURS - S.hoursSinceGate
  const slaBreached = S.hoursSinceGate >= SLA_HOURS
  const slaWarning = !slaBreached && slaRemaining <= 4
  const highSeverity = gaps.grnVsGate >= 50

  let main = null

  if (S.vikram === 'clear') {
    const poMatchesGate = S.poQty === S.gateQty
    const gateMatchesGrn = S.gateQty === S.grnQty
    const poMatchesGrn = S.poQty === S.grnQty
    const allMatch = poMatchesGate && gateMatchesGrn && poMatchesGrn
    main = (
      <div key="clear" className={base}>
        <p className="text-sm font-bold text-neutral-500">Three-Way Match</p>
        <div className="grid grid-cols-2 gap-4 items-start">
          <div className={`rounded-xl p-4 border ${allMatch ? 'bg-green-50 border-green-300' : 'bg-amber-50 border-amber-300'}`}>
            <p className={`text-sm font-bold mb-3 ${allMatch ? 'text-green-700' : 'text-amber-700'}`}>
              {allMatch ? '✓ All quantities matched' : '⚠ Quantities do not fully match'}
            </p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div><p className="text-xs text-neutral-500">PO Qty</p><p className="text-xl font-black text-neutral-800">{S.poQty}</p></div>
              <div><p className="text-xs text-neutral-500">Gate Logged</p><p className="text-xl font-black text-neutral-800">{S.gateQty}</p></div>
              <div><p className="text-xs text-neutral-500">GRN Received</p><p className="text-xl font-black text-neutral-800">{S.grnQty}</p></div>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-xs text-center">
              <p className={poMatchesGate ? 'text-green-600 font-semibold' : 'text-red-600 font-semibold'}>PO {poMatchesGate ? '=' : '≠'} Gate</p>
              <p className={gateMatchesGrn ? 'text-green-600 font-semibold' : 'text-red-600 font-semibold'}>Gate {gateMatchesGrn ? '=' : '≠'} GRN</p>
              <p className={poMatchesGrn ? 'text-green-600 font-semibold' : 'text-red-600 font-semibold'}>PO {poMatchesGrn ? '=' : '≠'} GRN</p>
            </div>
          </div>
          <div className="bg-white border border-neutral-200 rounded-xl p-4">
            <p className="text-xs font-bold text-neutral-500 mb-2">Uploaded Photos</p>
            {photosRow}
            <p className="text-[10px] text-neutral-400 mt-2">Photos are mandatory at every stage of the delivery.</p>
          </div>
        </div>
        {S.stats.total > 0 && (
          <div className="grid grid-cols-4 gap-3">
            <Stat label="Deliveries today" value={S.stats.total} />
            <Stat label="Reconciled" value={S.stats.reconciled} tone="text-green-600" />
            <Stat label="Flagged" value={S.stats.flagged} />
            <Stat label="Pending GRN" value={S.stats.pending} />
          </div>
        )}
      </div>
    )
  }

  if (S.vikram === 'green') {
    const autoResolved = S.hoursSinceGate >= AUTO_CLOSE_HOURS
    main = (
      <div key="green" className={base}>
        {autoResolved ? (
          <>
            <div className="bg-green-100 border border-green-300 text-green-800 rounded-xl p-3 text-sm font-bold">
              Reconciled — minor variance noted. Auto-closed after 24 hours.
            </div>
            <div className="bg-white border border-neutral-200 rounded-xl p-4">
              <p className="text-sm text-neutral-700">Gap of {gaps.grnVsGate} unit{gaps.grnVsGate > 1 ? 's' : ''} recorded and closed without action. Moved to reconciled count.</p>
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-3">
              <Stat label="Deliveries today" value="12" />
              <Stat label="Reconciled" value="11" tone="text-green-600" />
              <Stat label="Flagged" value="1" tone="text-green-600" />
              <Stat label="Pending GRN" value="0" />
            </div>
            <div>
              <p className="text-sm font-bold text-neutral-500 mb-2">Minor Variances</p>
              <div className="bg-white border border-green-200 rounded-xl p-3 space-y-1 max-w-md">
                <p className="text-sm font-bold text-neutral-800">Site — Andheri East</p>
                <p className="text-sm text-neutral-500">BuildRight Steel Co.</p>
                <p className="text-sm text-neutral-700">Gap: {gaps.grnVsGate} units</p>
                <p className="text-sm text-green-600 font-semibold">Auto-resolving in {AUTO_CLOSE_HOURS - S.hoursSinceGate} hrs</p>
              </div>
            </div>
          </>
        )}
      </div>
    )
  }

  if (S.vikram === 'red') {
    main = (
      <div key="red" className={base}>
        <div className={`rounded-xl p-3 text-sm font-bold text-white ${slaBreached ? 'bg-red-700 animate-pulse' : slaWarning ? 'bg-amber-500 animate-pulse' : 'bg-red-600'}`}>
          {slaBreached
            ? `SLA BREACHED — ${S.hoursSinceGate}h open. Auto-escalated to you. Action required.`
            : slaWarning
              ? `SLA Warning: ${slaRemaining}h remaining. Resolve or escalate.`
              : '1 active discrepancy requires attention.'}
        </div>
        <div className={`bg-white rounded-xl p-4 space-y-1 border ${slaBreached ? 'border-red-400 animate-shake' : slaWarning ? 'border-amber-400' : 'border-red-200'}`}>
          {slaBreached && <span className="inline-block bg-red-100 text-red-700 text-xs font-bold px-2 py-1 rounded mb-1">ACTION REQUIRED</span>}
          <div className="grid grid-cols-2 gap-x-6 gap-y-1">
            <p className="text-sm text-neutral-700">Site: <span className="font-bold">Andheri East</span></p>
            <p className="text-sm text-neutral-700">Supplier: <span className="font-bold">BuildRight Steel Co.</span></p>
            <p className="text-sm text-neutral-700">PO#: <span className="font-bold">PO-2291</span></p>
            <p className="text-sm text-neutral-700">Gate Logged: <span className="font-bold">{S.gateQty}</span></p>
            <p className="text-sm text-neutral-700">GRN Received: <span className="font-bold">{S.grnQty}</span></p>
            <p className="text-sm text-neutral-700">Time open: {S.hoursSinceGate}h</p>
            <p className="text-sm text-neutral-700">SLA: 48 hours {!slaBreached && `(${slaRemaining}h remaining)`}</p>
          </div>
          <p className={`font-black text-red-600 ${highSeverity ? 'text-3xl' : 'text-lg'}`}>
            Gap: {gaps.grnVsGate} units{highSeverity && ' — HIGH SEVERITY'}
          </p>
          {photosRow}
        </div>
        <div className="flex gap-2 max-w-md">
          {slaBreached ? (
            <>
              <button onClick={() => log('Vikram', 'Invoice disputed', `Gap ${gaps.grnVsGate}`)} className="flex-1 bg-red-600 text-white rounded-lg py-2 text-sm font-bold">Dispute Invoice</button>
              <button onClick={() => log('Vikram', 'Marked as investigated', '')} className="flex-1 bg-neutral-800 text-white rounded-lg py-2 text-sm font-bold">Mark as Investigated</button>
            </>
          ) : (
            <>
              <button className="flex-1 bg-neutral-800 text-white rounded-lg py-2 text-sm font-bold">View Full Audit Trail</button>
              <button onClick={() => log('Vikram', 'Invoice disputed', `Gap ${gaps.grnVsGate}`)} className="flex-1 bg-red-600 text-white rounded-lg py-2 text-sm font-bold">Dispute Invoice</button>
            </>
          )}
        </div>
      </div>
    )
  }

  if (S.vikram === 'over') {
    main = (
      <div key="over" className={base}>
        <div className="bg-amber-500 text-white rounded-xl p-3 text-sm font-bold">Excess Material — Verify with supplier</div>
        <div className="bg-white border border-amber-300 rounded-xl p-4 space-y-1 max-w-lg">
          <div className="grid grid-cols-2 gap-x-6 gap-y-1">
            <p className="text-sm text-neutral-700">Gate Logged: <span className="font-bold">{S.gateQty}</span></p>
            <p className="text-sm text-neutral-700">GRN Received: <span className="font-bold">{S.grnQty}</span></p>
          </div>
          <p className="text-lg font-black text-amber-600">Excess: +{S.grnQty - S.gateQty} units</p>
          <p className="text-sm text-neutral-600">Over-delivery may be a billing trap — supplier could invoice for {S.grnQty} later. Verify before accepting.</p>
          {photosRow}
        </div>
      </div>
    )
  }

  if (S.vikram === 'dcMismatch') {
    main = (
      <div key="dcMismatch" className={base}>
        <div className="bg-amber-500 text-white rounded-xl p-3 text-sm font-bold">Supplier dispatched less than PO quantity</div>
        <div className="bg-white border border-amber-300 rounded-xl p-4 space-y-1 max-w-lg">
          <div className="grid grid-cols-2 gap-x-6 gap-y-1">
            <p className="text-sm text-neutral-700">PO Quantity: <span className="font-bold">{S.poQty}</span></p>
            <p className="text-sm text-neutral-700">DC Quantity: <span className="font-bold">{S.dcQty}</span></p>
            <p className="text-sm text-neutral-700">Gate Logged: <span className="font-bold">{S.gateQty}</span></p>
            <p className="text-sm text-neutral-700">GRN Received: <span className="font-bold">{S.grnQty}</span></p>
          </div>
          <p className="text-lg font-black text-amber-600">PO vs DC gap: {Math.abs(S.poQty - S.dcQty)} units</p>
          <p className="text-sm text-neutral-600">Flagged at gate before unloading — separate from any GRN gap ({gaps.grnVsGate} units).</p>
          {photosRow}
        </div>
      </div>
    )
  }

  if (S.vikram === 'billing') {
    // Invoice case derived from quantities
    let bill
    if (S.invoiceQty > S.poQty) {
      bill = { tone: 'red', badge: 'HIGH SEVERITY', title: 'Invoice exceeds PO quantity', body: `Invoice ${S.invoiceQty} units vs PO ${S.poQty}. Do not approve. Raise with supplier.`, action: 'Dispute Invoice' }
    } else if (S.invoiceQty > S.grnQty) {
      bill = { tone: 'red', title: 'Supplier invoicing above GRN', body: `Supplier invoicing for ${S.invoiceQty} units. GRN confirms only ${S.grnQty} received. Dispute ${S.invoiceQty - S.grnQty} units.`, action: 'Dispute Invoice' }
    } else if (S.invoiceQty === S.grnQty) {
      bill = { tone: 'green', title: 'Invoice matches GRN', body: `Invoice quantity (${S.invoiceQty}) matches GRN. Safe to approve payment.`, action: 'Approve Payment' }
    } else {
      bill = { tone: 'amber', title: 'Partial invoice received', body: `${S.invoiceQty}/${S.grnQty} units billed (first tranche). Approve partial payment?`, action: 'Approve Partial' }
    }
    const bothEdited = S.guardEdited && S.storeEdited
    main = (
      <div key="billing" className={base}>
        <p className="text-sm font-bold text-neutral-500">Billing Review</p>
        {bothEdited && (
          <div className="bg-red-600 text-white rounded-xl p-3 text-sm font-bold">
            🚩 Multiple manual edits on this delivery. Immediate review recommended.
          </div>
        )}
        <div className="grid grid-cols-2 gap-4 items-start">
          <div className="space-y-3">
            {S.guardEdited && (
              <div className="bg-white border border-amber-300 rounded-xl p-4 space-y-1">
                <p className="text-sm font-bold text-amber-700">✏️ Gate entry manually edited</p>
                <p className="text-sm text-neutral-700">OCR read at gate: <span className="font-bold">{S.ocrGateValue}</span></p>
                <p className="text-sm text-neutral-700">Confirmed by guard: <span className="font-bold">{S.gateQty}</span></p>
                <p className="text-sm text-neutral-700">Edited by: Ramu Bhai (ID: GG-04) at 14:29</p>
                <p className="text-sm text-amber-700 font-semibold">Review before approving payment.</p>
              </div>
            )}
            {S.storeEdited && (
              <div className="bg-white border border-amber-300 rounded-xl p-4 space-y-1">
                <p className="text-sm font-bold text-amber-700">✏️ GRN entry manually edited</p>
                <p className="text-sm text-neutral-700">OCR read at store: <span className="font-bold">{S.ocrStoreValue}</span></p>
                <p className="text-sm text-neutral-700">Confirmed by store manager: <span className="font-bold">{S.grnQty}</span></p>
                <p className="text-sm text-neutral-700">Edited by: Suresh (ID: SM-11) at 14:44</p>
                <p className="text-sm text-amber-700 font-semibold">Review before approving payment.</p>
              </div>
            )}
            {!S.guardEdited && !S.storeEdited && (
              <div className="bg-white border border-neutral-200 rounded-xl p-4">
                <p className="text-sm text-neutral-600">No manual edits on this delivery. All values OCR-confirmed.</p>
              </div>
            )}
          </div>
          <div className={`rounded-xl p-4 space-y-1 border ${bill.tone === 'green' ? 'bg-green-50 border-green-300' : bill.tone === 'amber' ? 'bg-amber-50 border-amber-300' : 'bg-red-50 border-red-300'}`}>
            {bill.badge && <span className="inline-block bg-red-600 text-white text-xs font-bold px-2 py-1 rounded">{bill.badge}</span>}
            <p className={`text-sm font-bold ${bill.tone === 'green' ? 'text-green-700' : bill.tone === 'amber' ? 'text-amber-700' : 'text-red-700'}`}>{bill.title}</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              <p className="text-sm text-neutral-700">Invoice: <span className="font-bold">{S.invoiceQty}</span></p>
              <p className="text-sm text-neutral-700">GRN: <span className="font-bold">{S.grnQty}</span></p>
              <p className="text-sm text-neutral-700">PO: <span className="font-bold">{S.poQty}</span></p>
              <p className="text-sm text-neutral-700">Gate: <span className="font-bold">{S.gateQty}</span></p>
            </div>
            <p className="text-sm text-neutral-600">{bill.body}</p>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => log('Vikram', bill.action, `Invoice ${S.invoiceQty} / GRN ${S.grnQty}`)}
                className={`flex-1 rounded-lg py-2 text-sm font-bold text-white ${bill.tone === 'green' ? 'bg-green-600' : bill.tone === 'amber' ? 'bg-amber-500' : 'bg-red-600'}`}
              >
                {bill.action}
              </button>
              <button className="flex-1 bg-neutral-800 text-white rounded-lg py-2 text-sm font-bold">Approve with note</button>
            </div>
            {photosRow}
          </div>
        </div>
      </div>
    )
  }

  if (S.vikram === 'split') {
    main = (
      <div key="split" className={base}>
        {S.splitComplete ? (
          <>
            <div className={`rounded-xl p-3 text-sm font-bold text-white ${flagOf(S.poQty - S.splitReceived) === 'red' ? 'bg-red-600' : 'bg-green-600'}`}>
              Split delivery complete — PO-level reconciliation
            </div>
            <div className="bg-white border border-green-300 rounded-xl p-4 space-y-1 max-w-lg">
              <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                <p className="text-sm text-neutral-700">Total PO: <span className="font-bold">{S.poQty}</span></p>
                <p className="text-sm text-neutral-700">Total received: <span className="font-bold">{S.splitReceived}</span></p>
                <p className="text-sm text-neutral-700">Trucks: <span className="font-bold">{S.truckCount}/{S.truckCount}</span></p>
              </div>
              <p className="text-lg font-black text-green-600">Gap: {S.poQty - S.splitReceived} units — 🟢 green flag at PO level</p>
              {photosRow}
            </div>
          </>
        ) : (
          <>
            <div className="bg-blue-600 text-white rounded-xl p-3 text-sm font-bold">Split delivery in progress</div>
            <div className="bg-white border border-blue-200 rounded-xl p-4 space-y-1 max-w-lg">
              <p className="text-2xl font-black text-neutral-800">{S.splitReceived} / {S.poQty} received</p>
              <p className="text-sm text-neutral-700">Truck {S.currentTruck} of {S.truckCount} logged. Awaiting truck {S.currentTruck + 1}.</p>
              <p className="text-sm text-neutral-500">PO not reconciled yet.</p>
              {photosRow}
            </div>
          </>
        )}
      </div>
    )
  }

  if (S.vikram === 'pendingGrn') {
    const overdue = S.hoursSinceGate >= GRN_SLA_HOURS
    main = (
      <div key="pendingGrn" className={base}>
        <div className={`rounded-xl p-3 text-sm font-bold text-white ${overdue ? 'bg-red-600' : 'bg-amber-500'}`}>
          {overdue ? 'GRN not submitted in 24 hours. Site supervisor notified.' : '1 delivery awaiting GRN'}
        </div>
        <div>
          <p className="text-sm font-bold text-neutral-500 mb-2">Pending GRN</p>
          <div className={`bg-white rounded-xl p-3 space-y-1 max-w-md border ${overdue ? 'border-red-300' : 'border-amber-200'}`}>
            <p className="text-sm font-bold text-neutral-800">Site — Andheri East · Truck {S.truckNumber}</p>
            <p className="text-sm text-neutral-700">Gate logged: {S.gateQty} units at 14:32</p>
            <p className={`text-sm font-semibold ${overdue ? 'text-red-600' : 'text-amber-600'}`}>
              Awaiting store confirmation — {S.hoursSinceGate}h
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (S.vikram === 'anomaly') {
    main = (
      <div key="anomaly" className={base}>
        <div className="bg-red-600 text-white rounded-xl p-3 text-sm font-bold">Anomaly detected</div>
        <div className="bg-white border border-red-300 rounded-xl p-4 space-y-1 max-w-lg">
          <p className="text-sm font-bold text-red-700">GRN submitted without gate entry</p>
          <p className="text-sm text-neutral-700">Truck {S.truckNumber} · GRN: {S.grnQty} units · No gate record found.</p>
          <p className="text-sm text-neutral-600">Possible process bypass. Review with site team.</p>
          {photosRow}
        </div>
      </div>
    )
  }

  if (S.vikram === 'material') {
    main = (
      <div key="material" className={base}>
        <div className="bg-red-600 text-white rounded-xl p-3 text-sm font-bold">Material mismatch flag</div>
        <div className="bg-white border border-red-300 rounded-xl p-4 space-y-1 max-w-lg">
          <p className="text-sm text-neutral-700">PO specifies: <span className="font-bold">Fe500 Rebars</span></p>
          <p className="text-sm text-neutral-700">Delivered: <span className="font-bold">{S.materialDelivered}</span></p>
          <p className="text-sm text-neutral-600">Separate from quantity reconciliation — no quantity flag raised.</p>
          {photosRow}
        </div>
      </div>
    )
  }

  if (S.vikram === 'sites') {
    const sites = [
      { name: 'Andheri East', deliveries: 6, flag: S.sitesVariant !== 'clean' },
      { name: 'Whitefield', deliveries: 5, flag: false },
      { name: 'Gurgaon Sec 62', deliveries: 7, flag: S.sitesVariant === 'pattern' },
      { name: 'Pune Hinjewadi', deliveries: 4, flag: S.sitesVariant === 'pattern' },
      { name: 'Noida Ext', deliveries: 6, flag: false },
    ]
    main = (
      <div key="sites" className={base}>
        {S.sitesVariant === 'clean' && (
          <div className="bg-green-100 border border-green-300 text-green-800 rounded-xl p-3 text-sm font-bold">All sites reconciled</div>
        )}
        {S.sitesVariant === 'flagged' && (
          <div className="bg-red-600 text-white rounded-xl p-3 text-sm font-bold">1 site has an active red flag</div>
        )}
        {S.sitesVariant === 'pattern' && (
          <div className="bg-red-600 text-white rounded-xl p-3 text-sm font-bold">
            🚩 Supplier ABC Steels showing consistent 20-unit gaps across 3 sites in last 7 days. Possible systematic short-delivery.
          </div>
        )}
        <div className="grid grid-cols-4 gap-3">
          <Stat label="Sites active" value="5" />
          <Stat label="Deliveries today" value="28" />
          <Stat label="Reconciled" value={S.sitesVariant === 'clean' ? '28' : '27'} tone="text-green-600" />
          <Stat label="Flagged" value={S.sitesVariant === 'clean' ? '0' : S.sitesVariant === 'pattern' ? '3' : '1'} tone={S.sitesVariant === 'clean' ? 'text-neutral-800' : 'text-red-600'} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {sites.map((site) => (
            <div key={site.name} className={`bg-white rounded-xl p-3 flex items-center justify-between border ${site.flag ? 'border-red-300 bg-red-50' : 'border-neutral-200'}`}>
              <div>
                <p className="text-sm font-bold text-neutral-800">{site.name}</p>
                <p className="text-xs text-neutral-500">{site.deliveries} deliveries today</p>
              </div>
              <span className={`text-xs font-bold px-2 py-1 rounded ${site.flag ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                {site.flag ? (S.sitesVariant === 'pattern' ? 'GAP PATTERN' : 'RED FLAG') : 'CLEAR'}
              </span>
            </div>
          ))}
        </div>
        {S.sitesVariant === 'pattern' && (
          <button onClick={() => log('Vikram', 'Supplier flagged', 'ABC Steels — systematic short-delivery')} className="bg-red-600 text-white rounded-lg py-2 px-6 text-sm font-bold w-fit">
            Flag Supplier
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="relative flex flex-1 min-h-0">
      <Sidebar />
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="h-11 shrink-0 bg-white border-b border-neutral-200 flex items-center justify-between px-3 gap-2">
          <p className="text-sm font-black text-neutral-800 whitespace-nowrap">ZippMat</p>
          <div className="flex items-center gap-2 min-w-0">
            <p className="text-xs font-semibold text-neutral-600 whitespace-nowrap truncate">Vikram — HQ</p>
            <span className="relative text-base shrink-0">
              🔔
              {flagged && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-red-500" />}
            </span>
          </div>
        </div>
        {main}
      </div>
      <PhotoModal photo={activePhoto} onClose={() => setActivePhoto(null)} />
    </div>
  )
}

// ---------- control panel ----------

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs uppercase tracking-wider text-neutral-500 font-mono">{label}</span>
      {children}
    </label>
  )
}

const inputCls = 'bg-white/60 backdrop-blur border border-neutral-300/80 rounded-lg px-3 py-2 font-mono text-neutral-800 focus:outline-none focus:border-[#D97757]'

function GapBadge({ label, gap, note }) {
  const level = flagOf(gap)
  const cls = level === 'none' ? 'bg-green-100/80 text-green-800 border-green-300' : level === 'green' ? 'bg-amber-100/80 text-amber-800 border-amber-300' : 'bg-red-100/80 text-red-800 border-red-300'
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs font-mono transition-colors duration-300 ${cls}`}>
      {label}: {gap}
      {note && <span className="text-[10px] opacity-80">({note})</span>}
    </span>
  )
}

function NumField({ label, value, onChange, w = 'w-24' }) {
  return (
    <Field label={label}>
      <input type="number" value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} className={`${inputCls} ${w}`} />
    </Field>
  )
}

// ---------- app ----------

function App() {
  const [S, setS] = useState(DEFAULTS)
  const [logEntries, setLogEntries] = useState([])

  const set = (fnOrObj) => setS((s) => (typeof fnOrObj === 'function' ? fnOrObj(s) : { ...s, ...fnOrObj }))
  const log = (actor, action, value) => setLogEntries((l) => [{ at: Date.now(), actor, action, value }, ...l].slice(0, 100))

  const gaps = computeGaps(S)
  const flag = flagOf(gaps.grnVsGate)
  const slaText = flag !== 'red' ? 'Not started' : S.hoursSinceGate >= SLA_HOURS ? 'BREACHED' : `${SLA_HOURS - S.hoursSinceGate}h remaining`

  function applyScenario(sc) {
    setS({ ...DEFAULTS, ...sc.set, scenario: sc.label })
    log('System', 'Scenario applied', plain(sc.label))
    if ((sc.set.hoursSinceGate || 0) >= SLA_HOURS) log('System', 'SLA breached', `${sc.set.hoursSinceGate}h open`)
  }

  function applySimulate() {
    set((s) => ({ ...s, ...routeStates(s), scenario: 'Custom (Core Variables)', tallyPhoto: true }))
    log('System', 'Apply & Simulate', `Gate ${S.gateQty} / GRN ${S.grnQty}`)
  }

  function resetAll() {
    setS(DEFAULTS)
    log('System', 'Reset to defaults', '')
  }

  const rel = (t) => {
    const m = Math.round((Date.now() - t) / 60000)
    return m < 1 ? '0m ago' : `${m}m ago`
  }

  const categories = [...new Set(SCENARIOS.map((s) => s.cat))]
  const pulseRed = flag === 'red' && ['red', 'over'].includes(S.suresh)

  return (
    <div className="relative h-screen bg-[#F0EEE6] flex overflow-hidden">
      {/* Ambient blobs for the glass effect */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-[480px] h-[480px] rounded-full bg-[#D97757]/25 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 right-0 w-[560px] h-[560px] rounded-full bg-[#E8B08C]/30 blur-3xl" />
      <div className="pointer-events-none absolute top-1/3 left-1/2 w-[400px] h-[400px] rounded-full bg-white/40 blur-3xl" />

      {/* Control panel — fixed left glass sidebar */}
      <aside className="relative z-10 w-80 shrink-0 h-full overflow-y-auto bg-white/40 backdrop-blur-xl border-r border-white/60 shadow-xl p-4 space-y-4">
        <div>
          <h1 className="text-lg font-bold text-neutral-900">ZippMat — Prototype</h1>
          <p className="text-xs text-neutral-500 mt-0.5">Simulated, no backend — design review</p>
        </div>

        {/* Business cases */}
        <div className="space-y-2">
          <label className="text-sm font-semibold text-neutral-700">Business cases</label>
          <div className="grid grid-cols-2 gap-2">
            {CASES.map((c) => {
              const sc = SCENARIOS.find((x) => x.label === c.scenario)
              const active = S.scenario === c.scenario
              return (
                <button
                  key={c.n}
                  onClick={() => sc && applyScenario(sc)}
                  className={`text-left rounded-xl px-2.5 py-2 border backdrop-blur transition-colors ${
                    active
                      ? 'bg-[#D97757] border-[#D97757] text-white shadow-md'
                      : 'bg-white/50 hover:bg-white/80 border-white/70 text-neutral-800 shadow-sm'
                  }`}
                >
                  <span className="block text-[11px] font-bold leading-tight">{c.n}. {c.label}</span>
                </button>
              )
            })}
          </div>
          <button
            onClick={resetAll}
            className="w-full text-sm font-bold text-white bg-[#D97757] hover:bg-[#c9663f] rounded-xl px-4 py-2.5 shadow-md transition-colors"
          >
            Reset
          </button>
        </div>

        {/* Live status */}
        <div className="bg-white/50 backdrop-blur border border-white/70 rounded-xl shadow-sm p-3 space-y-2 text-xs font-mono">
          <p className="text-[#c9663f] font-bold truncate">Active: <span className="text-neutral-800">{plain(S.scenario)}</span></p>
          <p className="text-neutral-500">
            PO <span className="text-neutral-900 font-bold">{S.poQty}</span> · DC <span className="text-neutral-900 font-bold">{S.dcQty}</span> · Gate <span className="text-neutral-900 font-bold">{S.gateQty}</span> · GRN <span className="text-neutral-900 font-bold">{S.grnQty}</span> · Inv <span className="text-neutral-900 font-bold">{S.invoiceQty}</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            <GapBadge label="Gate vs DC" gap={gaps.gateVsDc} />
            <GapBadge label="GRN vs Gate" gap={gaps.grnVsGate} note={gaps.grnVsGate === GREEN_THRESHOLD ? 'near threshold' : undefined} />
            <GapBadge label="GRN vs PO" gap={gaps.grnVsPo} />
            <GapBadge label="Inv vs GRN" gap={gaps.invVsGrn} />
          </div>
          <p className={`font-bold ${flag === 'none' ? 'text-green-700' : flag === 'green' ? 'text-amber-600' : 'text-red-600'}`}>
            Flag: {flag === 'none' ? 'None' : flag === 'green' ? 'Green' : 'Red'}
            <span className={`ml-3 ${slaText === 'BREACHED' ? 'text-red-600' : slaText === 'Not started' ? 'text-neutral-400' : 'text-amber-600'}`}>SLA: {slaText}</span>
          </p>
        </div>

          {/* Variables & overrides */}
          <details>
            <summary className="text-sm text-neutral-600 cursor-pointer select-none hover:text-neutral-900 font-semibold">Variables &amp; screen overrides</summary>
            <div className="mt-4 space-y-4">
              <Field label="All scenario variants">
                <select
                  value={S.scenario}
                  onChange={(e) => {
                    const sc = SCENARIOS.find((x) => x.label === e.target.value)
                    if (sc) applyScenario(sc)
                  }}
                  className={`${inputCls} w-full text-sm`}
                >
                  <option value="None" disabled>Pick a scenario…</option>
                  {categories.map((cat) => (
                    <optgroup key={cat} label={cat}>
                      {SCENARIOS.filter((sc) => sc.cat === cat).map((sc) => (
                        <option key={sc.label} value={sc.label}>{plain(sc.label)}</option>
                      ))}
                    </optgroup>
                  ))}
                  {S.scenario === 'Custom (Core Variables)' && <option value="Custom (Core Variables)">Custom (Core Variables)</option>}
                </select>
              </Field>
              <div className="flex flex-wrap items-end gap-3">
                <NumField label="PO Qty" value={S.poQty} onChange={(v) => set({ poQty: v })} />
                <NumField label="DC Qty" value={S.dcQty} onChange={(v) => set({ dcQty: v })} />
                <NumField label="Gate Logged" value={S.gateQty} onChange={(v) => set({ gateQty: v })} />
                <NumField label="GRN Qty" value={S.grnQty} onChange={(v) => set({ grnQty: v })} />
                <NumField label="Invoice Qty" value={S.invoiceQty} onChange={(v) => set({ invoiceQty: v })} />
                <NumField label="Hours since gate" value={S.hoursSinceGate} onChange={(v) => set({ hoursSinceGate: v })} w="w-20" />
                <button onClick={applySimulate} className="bg-[#D97757] hover:bg-[#c9663f] text-white font-bold rounded-xl px-5 py-2 shadow-md">
                  Apply &amp; Simulate
                </button>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <NumField label="OCR Read — Gate" value={S.ocrGateValue} onChange={(v) => set({ ocrGateValue: v })} w="w-20" />
                <NumField label="OCR Read — Store" value={S.ocrStoreValue} onChange={(v) => set({ ocrStoreValue: v })} w="w-20" />
                <Field label="OCR Conf — Gate">
                  <select value={S.ocrGateConf} onChange={(e) => set({ ocrGateConf: e.target.value })} className={inputCls}>
                    <option value="high">High</option><option value="low">Low</option><option value="failed">Failed</option>
                  </select>
                </Field>
                <Field label="Guard edited?">
                  <div className="flex items-center gap-2 py-2.5">
                    <input type="checkbox" checked={S.guardEdited} onChange={(e) => set({ guardEdited: e.target.checked })} className="w-5 h-5 accent-[#D97757]" />
                    <span className="font-mono text-neutral-700 text-sm">{S.guardEdited ? 'Yes' : 'No'}</span>
                  </div>
                </Field>
                <Field label="Store edited?">
                  <div className="flex items-center gap-2 py-2.5">
                    <input type="checkbox" checked={S.storeEdited} onChange={(e) => set({ storeEdited: e.target.checked })} className="w-5 h-5 accent-[#D97757]" />
                    <span className="font-mono text-neutral-700 text-sm">{S.storeEdited ? 'Yes' : 'No'}</span>
                  </div>
                </Field>
                <Field label="Ramu screen">
                  <select value={S.ramu} onChange={(e) => set({ ramu: e.target.value })} className={inputCls}>
                    {['idle', 'processing', 'success', 'lowconf', 'edit', 'confirmed', 'dcMismatch', 'dupTruck'].map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Suresh screen">
                  <select value={S.suresh} onChange={(e) => set({ suresh: e.target.value })} className={inputCls}>
                    {['idle', 'notification', 'preflagged', 'grn', 'match', 'minor', 'red', 'over', 'grnPending', 'noGate', 'wrongMaterial'].map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Vikram screen">
                  <select value={S.vikram} onChange={(e) => set({ vikram: e.target.value })} className={inputCls}>
                    {['clear', 'green', 'red', 'billing', 'over', 'dcMismatch', 'split', 'pendingGrn', 'anomaly', 'material', 'sites'].map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </Field>
              </div>
            </div>
          </details>

          {/* Audit log */}
          <details>
            <summary className="text-sm text-neutral-600 cursor-pointer select-none hover:text-neutral-900 font-semibold">
              Audit log ({logEntries.length})
            </summary>
            <div className="mt-3 space-y-2">
              <button onClick={() => setLogEntries([])} className="text-xs text-neutral-500 hover:text-neutral-900 border border-neutral-300 rounded-lg px-3 py-1">Clear log</button>
              {logEntries.length === 0 && <p className="text-sm text-neutral-500 font-mono py-2">No actions logged yet. Interact with the screens or apply a scenario.</p>}
              <div className="space-y-1 max-h-64 overflow-y-auto">
                {logEntries.map((e, i) => (
                  <div key={logEntries.length - i} className="log-entry text-xs font-mono bg-white/60 backdrop-blur border border-white/70 rounded-lg px-3 py-1.5">
                    <span className="text-neutral-400">{rel(e.at)}</span>
                    <span className={`ml-2 font-bold ${e.actor === 'System' ? 'text-[#c9663f]' : e.actor === 'Vikram' ? 'text-purple-700' : e.actor === 'Suresh' ? 'text-sky-700' : 'text-amber-700'}`}>{e.actor}</span>
                    <p className="text-neutral-800">{e.action} <span className="text-neutral-500">{e.value}</span></p>
                  </div>
                ))}
              </div>
            </div>
          </details>
      </aside>

      {/* Board — horizontally scrollable deck */}
      <main className="relative z-10 flex-1 overflow-x-auto overflow-y-auto">
        <div className="flex items-start gap-10 p-8 w-max min-h-full">
          <div className="shrink-0">
            <PersonaLabel emoji="🟡" title="Gate Guard — Ramu Bhai" subtext="Field | Mobile | Semi-literate" />
            <PhoneFrame pulse={pulseRed} pulseKey={`ramu-${S.scenario}`}>
              <RamuScreen S={S} set={set} log={log} />
            </PhoneFrame>
          </div>

          <div className="shrink-0">
            <PersonaLabel emoji="🔵" title="Store Manager — Suresh" subtext="Field | Mobile | Tech-comfortable" />
            <PhoneFrame pulse={pulseRed} pulseKey={`suresh-${S.scenario}`}>
              <SureshScreen S={S} set={set} log={log} />
            </PhoneFrame>
          </div>

          <div className="shrink-0">
            <PersonaLabel emoji="🟣" title="Corporate PM — Vikram" subtext="HQ | Desktop | Dashboard-first" />
            <DesktopFrame pulse={pulseRed} pulseKey={`vikram-${S.scenario}`}>
              <VikramScreen S={S} set={set} log={log} />
            </DesktopFrame>
          </div>
        </div>
      </main>
    </div>
  )
}

export default App
