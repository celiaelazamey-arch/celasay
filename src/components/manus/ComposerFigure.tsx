/**
 * ComposerFigure — مخطط حقل الرسالة كما ورد في المستند (صفحة 5).
 *
 * كل عنصر مُرقَّم 1–5، والترقيم نفسه هو قائمة القراءة بجواره. لا نصوص
 * منقولة: التسميات من صياغتنا، والعناصر نفسها مستدعاة من الوصف.
 */
'use client';

import React from 'react';
import { Cloud, Mic, Paperclip, Send } from 'lucide-react';

const STEPS = [
  { n: 1, text: 'حقل إدخال واسع بنص إرشادي للتعليمات.' },
  { n: 2, text: 'زر إضافة مرفق داخل الحقل.' },
  { n: 3, text: 'اختصارات خدمات وخيار سحابي.' },
  { n: 4, text: 'ميكروفون للإدخال الصوتي.' },
  { n: 5, text: 'زر إرسال، وتنبيه مراجعة تحت الحقل.' },
] as const;

function Marker({ n, x, y }: { n: number; x: number; y: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r="11" fill="#6366f1" />
      <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">
        {n}
      </text>
    </g>
  );
}

export default function ComposerFigure() {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center">
      <figure className="relative overflow-hidden rounded-2xl border border-arena-border bg-arena-surface p-4">
        <svg
          viewBox="0 0 640 250"
          role="img"
          aria-label="مخطط حقل الرسالة: مرفق، خدمات وخيار سحابي، ميكروفون، إرسال، تنبيه مراجعة"
          className="w-full"
        >
          <rect x="8" y="8" width="624" height="234" rx="14" fill="#13151a" stroke="#2b3140" />
          {/* الحقل نفسه */}
          <rect x="40" y="78" width="560" height="104" rx="16" fill="#0f1218" stroke="#334155" />
          <rect x="404" y="102" width="176" height="12" rx="6" fill="#3a4658" />
          <rect x="404" y="126" width="120" height="10" rx="5" fill="#2c3546" />
          {/* مرفق */}
          <rect x="58" y="140" width="34" height="30" rx="9" fill="#1e2531" stroke="#3b4658" />
          <Marker n={2} x={75} y={120} />
          {/* خيارات خدمات + Cloud */}
          <rect x="104" y="140" width="104" height="30" rx="15" fill="#1e2531" stroke="#3b4658" />
          <rect x="222" y="140" width="78" height="30" rx="15" fill="#1e2531" stroke="#3b4658" />
          <Marker n={3} x={184} y={120} />
          {/* ميكروفون */}
          <circle cx="330" cy="155" r="16" fill="#1e2531" stroke="#3b4658" />
          <Marker n={4} x={330} y={120} />
          {/* إرسال */}
          <circle cx="556" cy="155" r="19" fill="#6366f1" />
          <Marker n={5} x={556} y={120} />
          {/* نص إرشادي */}
          <rect x="470" y="158" width="70" height="8" rx="4" fill="#334155" />
          {/* تنبيه المراجعة أسفل الحقل */}
          <rect x="120" y="196" width="400" height="24" rx="12" fill="#1c1410" stroke="#7c4a1e" />
          <circle cx="140" cy="208" r="4" fill="#fb923c" />
          <rect x="152" y="204" width="300" height="8" rx="4" fill="#5b3a1c" />
          <Marker n={1} x={58} y={56} />
          <text x="80" y="60" fontSize="13" fill="#94a3b8" direction="rtl">
            حقل واسع بنص إرشادي
          </text>
        </svg>
        <figcaption className="mt-3 text-xs text-slate-400">
          مخطط وصفي مرسوم من صياغتنا؛ لا نص منقول من اللقطة ولا صورة مضمّنة.
        </figcaption>
      </figure>

      <div>
        <ol className="space-y-3">
          {STEPS.map((step) => (
            <li key={step.n} className="flex items-start gap-3 rounded-xl border border-arena-border bg-arena-surface p-3">
              <span
                aria-hidden
                className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-arena-accent text-xs font-bold text-white"
              >
                {step.n}
              </span>
              <p className="text-sm leading-relaxed text-slate-300">{step.text}</p>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-arena-border bg-arena-elevated px-4 py-3 text-slate-300">
          <span className="inline-flex items-center gap-1.5 text-xs">
            <Paperclip size={14} aria-hidden /> مرفق
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs">
            <Cloud size={14} aria-hidden /> سحابي
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs">
            <Mic size={14} aria-hidden /> صوتي
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs">
            <Send size={14} aria-hidden /> إرسال
          </span>
        </div>
      </div>
    </div>
  );
}
