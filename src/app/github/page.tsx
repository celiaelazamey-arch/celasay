'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

type Repository = { full_name: string; default_branch?: string; private?: boolean; html_url?: string; description?: string | null };
type Resource = { id?: number; number?: number; title?: string; html_url?: string; state?: string; name?: string; status?: string; conclusion?: string | null; head_branch?: string; default_branch?: string };
type Tab = 'issues' | 'pulls' | 'runs';

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: 'no-store', headers: { ...(init?.headers || {}), ...(init?.body ? { 'Content-Type': 'application/json' } : {}) } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
  return result as T;
}

export default function GitHubOperationsPage() {
  const [status, setStatus] = useState<{ connected?: boolean; capabilities?: { repositories?: boolean; workflows?: boolean }; configured?: boolean } | null>(null);
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [repo, setRepo] = useState('');
  const [tab, setTab] = useState<Tab>('issues');
  const [items, setItems] = useState<Resource[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [head, setHead] = useState('');
  const [base, setBase] = useState('main');
  const [workflowId, setWorkflowId] = useState('');
  const [workflowRef, setWorkflowRef] = useState('main');
  const [newRepo, setNewRepo] = useState('');
  const [privateRepo, setPrivateRepo] = useState(true);

  const selected = useMemo(() => repositories.find((item) => item.full_name === repo), [repositories, repo]);

  const loadRepositories = useCallback(async () => {
    const result = await api<{ data: Repository[] }>('/api/connectors/github/operations?resource=repositories&per_page=100');
    const list = Array.isArray(result.data) ? result.data : [];
    setRepositories(list);
    setRepo((current) => current || list[0]?.full_name || '');
  }, []);

  const loadResource = useCallback(async () => {
    if (!repo || !status?.capabilities?.repositories) return;
    setBusy(true); setError('');
    try {
      const result = await api<{ data: Resource[] | { workflow_runs?: Resource[] } }>(`/api/connectors/github/operations?resource=${tab}&repo=${encodeURIComponent(repo)}&per_page=30`);
      const rows = Array.isArray(result.data)
        ? result.data
        : Array.isArray(result.data?.workflow_runs)
          ? result.data.workflow_runs
          : [];
      setItems(rows);
    } catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل البيانات'); }
    finally { setBusy(false); }
  }, [repo, status?.capabilities?.repositories, tab]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const value = await api<typeof status>('/api/connectors/github/status');
        if (!live) return;
        setStatus(value);
        if (value?.connected && value.capabilities?.repositories) await loadRepositories();
      } catch (e) { if (live) setError(e instanceof Error ? e.message : 'تعذر التحقق من الاتصال'); }
    })();
    return () => { live = false; };
  }, [loadRepositories]);

  useEffect(() => { void Promise.resolve().then(loadResource); }, [loadResource]);

  async function mutate(action: string, payload: Record<string, unknown>) {
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/api/connectors/github/operations', { method: 'POST', body: JSON.stringify({ action, ...payload }) });
      setNotice('تم تنفيذ العملية على GitHub.');
      setTitle(''); setBody('');
      await loadResource();
      if (action === 'create-repository') await loadRepositories();
    } catch (e) { setError(e instanceof Error ? e.message : 'فشلت العملية'); }
    finally { setBusy(false); }
  }

  if (!status?.connected || !status.capabilities?.repositories) {
    return <main dir="rtl" className="mx-auto max-w-3xl p-6 md:p-10 text-zinc-100">
      <Link href="/" className="text-sm text-zinc-400 hover:text-white">← العودة إلى Celasay</Link>
      <section className="mt-8 rounded-xl border border-zinc-700 bg-zinc-900 p-6 space-y-4">
        <h1 className="text-2xl font-bold">مركز عمليات GitHub</h1>
        <p className="text-sm leading-7 text-zinc-300">يتطلب هذا المركز ربط الحساب وتفويض نطاق المستودعات. يمنح نطاق OAuth <code>repo</code> وصولاً واسعاً للمستودعات التي يستطيع حسابك الوصول إليها؛ اقرأ صفحة الموافقة قبل القبول.</p>
        <a className="inline-flex rounded-lg bg-white px-4 py-2 font-semibold text-zinc-900" href={status?.connected ? '/api/connectors/github/connect?access=repository' : '/api/connectors/github/connect'}>{status?.connected ? 'تفعيل عمليات GitHub' : 'ربط GitHub'}</a>
        {status?.configured === false && <p className="text-sm text-amber-300">التكامل غير مهيأ على الخادم بعد؛ راجع دليل الإعداد.</p>}
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      </section>
    </main>;
  }

  return <main dir="rtl" className="mx-auto max-w-6xl p-5 md:p-8 text-zinc-100">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div><Link href="/" className="text-sm text-zinc-400 hover:text-white">← Celasay</Link><h1 className="mt-2 text-2xl font-bold">مركز عمليات GitHub</h1><p className="mt-1 text-sm text-zinc-400">إدارة المستودعات والمشكلات وطلبات السحب وGitHub Actions.</p></div>
      <a href="/api/connectors/github/connect?access=repository" className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800">تحديث صلاحيات GitHub</a>
    </div>

    {(error || notice) && <p role={error ? 'alert' : 'status'} className={`mt-4 rounded-lg border p-3 text-sm ${error ? 'border-rose-900 bg-rose-950/40 text-rose-300' : 'border-emerald-900 bg-emerald-950/40 text-emerald-300'}`}>{error || notice}</p>}

    <section className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-semibold" htmlFor="github-repo">المستودع</label>
          <select id="github-repo" className="min-w-64 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" value={repo} onChange={(event) => setRepo(event.target.value)}>
            {repositories.map((item) => <option key={item.full_name} value={item.full_name}>{item.full_name}{item.private ? ' · خاص' : ''}</option>)}
          </select>
          {selected?.html_url && <a className="text-xs text-sky-300" href={selected.html_url} target="_blank" rel="noreferrer">فتح في GitHub ↗</a>}
        </div>
        <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="GitHub resources">
          {(['issues', 'pulls', 'runs'] as const).map((key) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`rounded-lg px-3 py-2 text-sm ${tab === key ? 'bg-white text-zinc-950' : 'bg-zinc-800 text-zinc-300'}`}>{key === 'issues' ? 'المشكلات' : key === 'pulls' ? 'طلبات السحب' : 'سير العمل'}</button>)}
        </div>
        <div className="mt-4 space-y-2">
          {busy && <p className="text-sm text-zinc-400">جارٍ التحميل…</p>}
          {!busy && items.length === 0 && <p className="text-sm text-zinc-500">لا توجد عناصر لعرضها.</p>}
          {items.map((item) => <article key={item.id || item.number} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
            <div><a href={item.html_url} target="_blank" rel="noreferrer" className="font-medium hover:text-sky-300">{item.title || item.name || `Run #${item.id}`}</a><p className="mt-1 text-xs text-zinc-500">{tab === 'runs' ? `${item.status || ''}${item.conclusion ? ` · ${item.conclusion}` : ''}` : `#${item.number} · ${item.state || ''}`}</p></div>
            {tab === 'runs' && item.id && <div className="flex gap-2"><button disabled={busy} onClick={() => void mutate('rerun-workflow', { repo, runId: item.id })} className="rounded border border-zinc-700 px-2 py-1 text-xs">إعادة التشغيل</button><button disabled={busy || item.status !== 'in_progress'} onClick={() => void mutate('cancel-workflow', { repo, runId: item.id })} className="rounded border border-zinc-700 px-2 py-1 text-xs disabled:opacity-40">إيقاف</button></div>}
            {tab === 'issues' && item.number && item.state === 'open' && <button disabled={busy} onClick={() => void mutate('update-issue', { repo, issueNumber: item.number, state: 'closed' })} className="rounded border border-zinc-700 px-2 py-1 text-xs">إغلاق المشكلة</button>}
          </article>)}
        </div>
      </div>

      <aside className="space-y-4">
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
          <h2 className="font-semibold">إنشاء مستودع</h2><input value={newRepo} onChange={(e) => setNewRepo(e.target.value)} placeholder="اسم المستودع" maxLength={100} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" />
          <label className="flex items-center gap-2 text-sm text-zinc-300"><input type="checkbox" checked={privateRepo} onChange={(e) => setPrivateRepo(e.target.checked)} /> مستودع خاص</label>
          <button disabled={busy || !newRepo.trim()} onClick={() => void mutate('create-repository', { name: newRepo.trim(), private: privateRepo, autoInit: true })} className="w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-900 disabled:opacity-40">إنشاء مستودع</button>
        </section>

        {tab === 'issues' && <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3"><h2 className="font-semibold">مشكلة جديدة</h2><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="العنوان" maxLength={256} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" /><textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="الوصف" rows={4} maxLength={65000} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" /><button disabled={busy || !repo || !title.trim()} onClick={() => void mutate('create-issue', { repo, title, body })} className="w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-900 disabled:opacity-40">إنشاء المشكلة</button></section>}

        {tab === 'pulls' && <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3"><h2 className="font-semibold">طلب سحب جديد</h2><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="العنوان" maxLength={256} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" /><input value={head} onChange={(e) => setHead(e.target.value)} placeholder="فرع المصدر (head)" className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" /><input value={base} onChange={(e) => setBase(e.target.value || selected?.default_branch || 'main')} placeholder="فرع الوجهة (base)" className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" /><textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="الوصف" rows={3} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" /><button disabled={busy || !repo || !title.trim() || !head.trim() || !base.trim()} onClick={() => void mutate('create-pull-request', { repo, title, head, base, body })} className="w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-900 disabled:opacity-40">إنشاء طلب السحب</button></section>}

        {tab === 'runs' && <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3"><h2 className="font-semibold">تشغيل Workflow</h2><input value={workflowId} onChange={(e) => setWorkflowId(e.target.value)} placeholder="اسم الملف (مثال ci.yml) أو ID" className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" /><input value={workflowRef} onChange={(e) => setWorkflowRef(e.target.value)} placeholder="الفرع" className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" /><button disabled={busy || !repo || !workflowId.trim() || !workflowRef.trim() || !status.capabilities?.workflows} onClick={() => void mutate('dispatch-workflow', { repo, workflowId: /^\d+$/.test(workflowId) ? Number(workflowId) : workflowId, ref: workflowRef })} className="w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-900 disabled:opacity-40">بدء التشغيل</button>{!status.capabilities?.workflows && <p className="text-xs text-amber-300">يتطلب تشغيل Actions نطاق workflow؛ أعد الموافقة باستخدام زر تحديث الصلاحيات.</p>}</section>}
      </aside>
    </section>
    <p className="mt-5 text-xs leading-6 text-zinc-500">عمليات الكتابة تُرسل مباشرة إلى GitHub ولا يمكن التراجع عنها دائماً. راجع المستودع والفرع ومحتوى الطلب قبل التنفيذ. لا يدعم هذا المركز حذف المستودعات أو تعديل الأسرار والصلاحيات.</p>
  </main>;
}
