import { PreviewTemplates } from '@/lib/templates/repoHealth';

/** Linear-style Kanban board templates (intent: "kanban"). */
export function buildKanbanTemplates(): PreviewTemplates {
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>Linear-Style Kanban · celasay.pro</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="board-shell">
    <header class="bar">
      <div>
        <h1>لوحة مهام المشروع (Linear Kanban)</h1>
        <p>انقر على زر النقل لتحريك المهام بين مراحل الإنجاز أو أضف مهمة جديدة</p>
      </div>
      <form id="taskForm" class="add-form">
        <input id="taskTitle" required placeholder="عنوان المهمة الجديدة..." />
        <select id="taskPrio">
          <option value="عاجل">عاجل</option>
          <option value="متوسط" selected>متوسط</option>
          <option value="تحسين">تحسين</option>
        </select>
        <button type="submit">+ إضافة</button>
      </form>
    </header>
    <main class="cols" id="colsRoot"></main>
  </div>
  <script src="app.js"></script>
</body>
</html>`;

  const css = `body{margin:0;font-family:system-ui,sans-serif;background:#090b10;color:#f1f5f9;padding:22px}.board-shell{max-width:1040px;margin:0 auto}.bar{display:flex;flex-wrap:wrap;gap:16px;justify-content:space-between;align-items:center;margin-bottom:20px;background:#121620;padding:16px 20px;border-radius:14px;border:1px solid #232a3b}h1{font-size:1.2rem;margin:0 0 4px}p{margin:0;font-size:.82rem;color:#94a3b8}.add-form{display:flex;gap:8px}.add-form input,.add-form select{background:#090b10;border:1px solid #2e364f;color:#fff;padding:8px 12px;border-radius:8px}.add-form button{background:#6366f1;color:#fff;border:0;padding:8px 14px;border-radius:8px;cursor:pointer;font-weight:600}.cols{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}@media(max-width:760px){.cols{grid-template-columns:1fr}}.col{background:#121620;border:1px solid #232a3b;border-radius:14px;padding:14px;min-height:340px}.col-head{display:flex;justify-content:space-between;margin-bottom:12px;font-weight:700;font-size:.92rem}.card{background:#191f2e;border:1px solid #2b354d;border-radius:10px;padding:12px;margin-bottom:10px}.card strong{display:block;font-size:.9rem;margin-bottom:8px}.foot{display:flex;justify-content:space-between;align-items:center}.prio{font-size:.72rem;padding:2px 8px;border-radius:99px;background:#312e81;color:#c7d2fe}.move{background:#252f45;color:#e2e8f0;border:0;padding:4px 9px;border-radius:6px;font-size:.75rem;cursor:pointer}`;

  const js = `const stages = [
  { id: 'todo', label: 'قائمة الانتظار (Backlog)' },
  { id: 'doing', label: 'قيد التنفيذ (In Progress)' },
  { id: 'done', label: 'مكتمل (Done)' }
];
let tasks = [
  { id: 1, title: 'مزامنة مستودع celasay مع GitHub', prio: 'عاجل', stage: 'done' },
  { id: 2, title: 'بناء واجهة Celasay Agent المتكاملة', prio: 'عاجل', stage: 'doing' },
  { id: 3, title: 'ربط جداول Supabase مع النشر على Vercel', prio: 'متوسط', stage: 'todo' },
  { id: 4, title: 'دعم الوضع الليلي والنهاري واللغة العربية', prio: 'تحسين', stage: 'done' }
];

function render() {
  const root = document.getElementById('colsRoot');
  root.replaceChildren();

  stages.forEach((st, idx) => {
    const items = tasks.filter(t => t.stage === st.id);
    const col = document.createElement('div');
    col.className = 'col';

    const head = document.createElement('div');
    head.className = 'col-head';
    const label = document.createElement('span');
    label.textContent = st.label;
    const count = document.createElement('span');
    count.textContent = String(items.length);
    head.append(label, count);
    col.append(head);

    items.forEach(t => {
      const card = document.createElement('div');
      card.className = 'card';
      const title = document.createElement('strong');
      title.textContent = t.title;

      const foot = document.createElement('div');
      foot.className = 'foot';
      const prio = document.createElement('span');
      prio.className = 'prio';
      prio.textContent = t.prio;
      foot.append(prio);

      if (idx < 2) {
        const move = document.createElement('button');
        move.className = 'move';
        move.type = 'button';
        move.textContent = 'نقل للمرحلة التالية ←';
        move.addEventListener('click', () => advance(t.id));
        foot.append(move);
      } else {
        const done = document.createElement('span');
        done.style.color = '#34d399';
        done.style.fontSize = '.75rem';
        done.textContent = '✓ منجز';
        foot.append(done);
      }

      card.append(title, foot);
      col.append(card);
    });

    root.append(col);
  });
}

window.advance = function(id) {
  tasks = tasks.map(t => {
    if (t.id !== id) return t;
    const next = t.stage === 'todo' ? 'doing' : 'done';
    return { ...t, stage: next };
  });
  render();
};

document.getElementById('taskForm').addEventListener('submit', e => {
  e.preventDefault();
  const inp = document.getElementById('taskTitle');
  const prio = document.getElementById('taskPrio');
  if (!inp.value.trim()) return;
  tasks.unshift({ id: Date.now(), title: inp.value.trim(), prio: prio.value, stage: 'todo' });
  inp.value = '';
  render();
});

render();`;

  return { html, css, js };
}