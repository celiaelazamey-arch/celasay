/**
 * ZoneMap — خريطة الشاشة (المناطق الثلاث) كرسم SVG أصلي + بطاقات نصية.
 *
 * الرسم **تخطيطي وصفي** مبني من صياغتنا، وليس إعادة إنتاج مرسومة للقطة
 * الشاشة المحمية: مستطيلات بأسماء وظيفية فقط، بلا شعارات ولا صور ولا نص
 * واجهة منقول. هذا القيد مقصود ومُعلَن في الصفحة نفسها.
 */
'use client';

import React from 'react';
import { Monitor, MessageSquare, PanelRight } from 'lucide-react';
import { ZONES } from '@/lib/manusDoc';

export default function ZoneMap() {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center">
      <figure className="relative overflow-hidden rounded-2xl border border-arena-border bg-arena-surface p-4">
        <svg
          viewBox="0 0 640 300"
          role="img"
          aria-label="مخطط تخطيطي: شريط جانبي، مساحة محادثة، لوحة كمبيوتر"
          className="w-full"
        >
          <defs>
            <linearGradient id="zone-screen" x1="0" x2="1" y1="0" y2="1">
              <stop offset="0%" stopColor="#13151a" />
              <stop offset="100%" stopColor="#1a1d24" />
            </linearGradient>
          </defs>
          {/* إطار الشاشة */}
          <rect x="8" y="8" width="624" height="284" rx="14" fill="url(#zone-screen)" stroke="#2b3140" />
          {/* الشريط الجانبي — يمين الشاشة العربية */}
          <rect x="556" y="8" width="76" height="284" rx="14" fill="#20242d" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <rect key={i} x="568" y={38 + i * 22} width="52" height="9" rx="4.5" fill="#39404f" />
          ))}
          <rect x="568" y="266" width="52" height="12" rx="6" fill="#4f5b71" />
          {/* مساحة المحادثة — الوسط */}
          <rect x="250" y="8" width="294" height="284" rx="14" fill="#161922" />
          <rect x="266" y="28" width="150" height="10" rx="5" fill="#4b5566" />
          <circle cx="514" cy="34" r="8" fill="#2f6b52" />
          {/* فقاعات ومؤشر عمل */}
          <rect x="356" y="64" width="172" height="34" rx="10" fill="#243247" />
          <rect x="266" y="118" width="214" height="60" rx="12" fill="#1d2733" />
          <rect x="266" y="190" width="214" height="14" rx="7" fill="#2a3546" />
          {/* حقل الرسالة */}
          <rect x="266" y="228" width="262" height="44" rx="12" fill="#10131a" stroke="#334155" />
          <rect x="282" y="244" width="120" height="10" rx="5" fill="#3a4658" />
          <circle cx="500" cy="250" r="11" fill="#6366f1" />
          {/* لوحة الكمبيوتر — يسار الشاشة العربية */}
          <rect x="8" y="8" width="226" height="284" rx="14" fill="#12161d" />
          <rect x="24" y="26" width="128" height="12" rx="6" fill="#3d4758" />
          <rect x="24" y="52" width="194" height="8" rx="4" fill="#2b3444" />
          <rect x="24" y="76" width="194" height="130" rx="10" fill="#0d1016" stroke="#2a3242" />
          <circle cx="121" cy="141" r="18" fill="#1e2633" stroke="#3b4658" />
          <path d="M115 133 L129 141 L115 149 Z" fill="#7dd3fc" />
          <rect x="24" y="222" width="150" height="8" rx="4" fill="#2f3a4b" />
          <rect x="24" y="222" width="98" height="8" rx="4" fill="#34d399" />
          <rect x="24" y="250" width="194" height="14" rx="7" fill="#11301f" stroke="#166534" />
          <circle cx="41" cy="257" r="4" fill="#34d399" />
          <rect x="52" y="253" width="86" height="8" rx="4" fill="#16533a" />
          {/* اتجاه القراءة */}
          <g opacity="0.7">
            <path d="M232 300 L232 292" stroke="#475569" strokeWidth="2" />
            <path d="M540 300 L540 292" stroke="#475569" strokeWidth="2" />
            <text x="386" y="299" textAnchor="middle" fontSize="11" fill="#64748b" direction="rtl">
              من اليمين إلى اليسار
            </text>
          </g>
        </svg>
        <figcaption className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <PanelRight size={13} aria-hidden /> الشريط الجانبي
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MessageSquare size={13} aria-hidden /> المحادثة
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Monitor size={13} aria-hidden /> لوحة الكمبيوتر
          </span>
        </figcaption>
      </figure>

      <ol className="space-y-3">
        {ZONES.map((zone) => (
          <li
            key={zone.id}
            className="rounded-xl border border-arena-border bg-arena-surface p-4"
          >
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-base font-semibold text-white">{zone.title}</h3>
              <span className="font-mono text-xs text-arena-accent-hover">{String(zone.order).padStart(2, '0')}</span>
            </div>
            <p className="mt-1 text-xs uppercase tracking-wide text-slate-500">{zone.eyebrow}</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">{zone.body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
