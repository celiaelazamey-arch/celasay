// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AgentChatPanel from '@/components/AgentChatPanel';

afterEach(() => cleanup());
function setup(onSelectNav?: (nav: import('@/types/arena').NavSection) => void) {
  const onSend = vi.fn();
  const view = render(<AgentChatPanel lang="ar" mode="agent" onChangeMode={vi.fn()} selectedModelId="auto"
    onChangeModel={vi.fn()} messages={[]} isRunning={false} onStop={vi.fn()} onNewSession={vi.fn()} connectors={[]}
    onOpenConnectors={vi.fn()} onSendPrompt={onSend} onVoteBattle={vi.fn()} workspaceOpen={false}
    onToggleWorkspace={vi.fn()} onFocusFileInStudio={vi.fn()} onSelectNav={onSelectNav} repoName="test" branchName="main" />);
  return { onSend, input: view.container.querySelector('input[type="file"]') as HTMLInputElement };
}
function textFile(name: string, size = 5, fail = false): File {
  const file = new File(['x'.repeat(size)], name, { type: 'text/plain' });
  Object.defineProperty(file, 'text', { configurable: true, value: vi.fn(() => fail ? Promise.reject(new Error('read failed')) : Promise.resolve('hello')) });
  return file;
}

describe('attachment limits and transparent rejection', () => {
  it('shows file limits before the picker is opened', () => {
    setup();
    expect(screen.getByText('المرفقات: حتى 5 ملفات نصية، 100KB (100,000 بايت) لكل ملف.')).toBeDefined();
    expect(screen.getByLabelText('إرفاق ملفات').getAttribute('aria-describedby')).toBe('attachment-limits');
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('accepts the first five of six, names the sixth, and sends the accepted files', async () => {
    const { input, onSend } = setup();
    fireEvent.change(input, { target: { files: Array.from({ length: 6 }, (_, i) => textFile(`file${i + 1}.txt`)) } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('تعذّر إرفاق 1 ملف');
    expect(alert.textContent).toContain('file6.txt — الحد الأقصى 5 ملفات');
    for (let i = 1; i <= 5; i++) expect(screen.getByLabelText(`إزالة file${i}.txt`)).toBeDefined();
    fireEvent.change(screen.getByLabelText('صف المهمة التي تريد إنجازها'), { target: { value: 'راجع الملفات' } });
    fireEvent.click(screen.getByLabelText('إرسال المهمة'));
    expect(onSend).toHaveBeenCalledWith('راجع الملفات', expect.arrayContaining([{ name: 'file1.txt', content: 'hello' }, { name: 'file5.txt', content: 'hello' }]));
    expect(onSend.mock.calls[0][1]).toHaveLength(5);
  });
  it('names every over-limit file when prior pending files occupy capacity', async () => {
    const { input } = setup();
    fireEvent.change(input, { target: { files: [textFile('first.txt'), textFile('second.txt'), textFile('third.txt'), textFile('fourth.txt')] } });
    await waitFor(() => expect(screen.getByLabelText('إزالة fourth.txt')).toBeDefined());
    fireEvent.change(input, { target: { files: [textFile('fifth.txt'), textFile('sixth.txt'), textFile('seventh.txt')] } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('تعذّر إرفاق 2 ملف');
    expect(within(alert).getByText('sixth.txt — الحد الأقصى 5 ملفات')).toBeDefined();
    expect(within(alert).getByText('seventh.txt — الحد الأقصى 5 ملفات')).toBeDefined();
  });
  it('excludes and names a file over 100000 bytes', async () => {
    const { input } = setup();
    fireEvent.change(input, { target: { files: [textFile('large.txt', 100_001)] } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('large.txt — يتجاوز 100KB');
    expect(screen.queryByLabelText('إزالة large.txt')).toBeNull();
  });
  it('excludes and names an unreadable file instead of attaching an empty one', async () => {
    const { input } = setup();
    fireEvent.change(input, { target: { files: [textFile('broken.txt', 5, true)] } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('broken.txt — تعذّرت قراءة الملف');
    expect(screen.queryByLabelText('إزالة broken.txt')).toBeNull();
  });
  it('rejects PDF and image files by metadata and names both', async () => {
    const { input } = setup();
    const pdf = new File(['fake'], 'report.pdf', { type: 'application/pdf' });
    const image = new File(['fake'], 'image.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [pdf, image] } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('report.pdf — ليس ملفًا نصيًا');
    expect(alert.textContent).toContain('image.png — ليس ملفًا نصيًا');
    expect(alert.textContent).toContain('لم يُرفق أي ملف جديد');
  });
  it('rejects a PDF signature or scattered NUL bytes even when metadata says text', async () => {
    const { input } = setup();
    const disguised = new File(['%PDF-1.7'], 'disguised.txt', { type: 'text/plain' });
    const zeros = new File([new Uint8Array([65, 66, 67, 0, 68, 69, 70])], 'binary.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [disguised, zeros] } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('disguised.txt — ليس ملفًا نصيًا');
    expect(alert.textContent).toContain('binary.txt — ليس ملفًا نصيًا');
  });
  it('accepts UTF-8 markup, legacy bytes, generic MIME, and UTF-16/32-style NULs', async () => {
    const { input } = setup();
    const files = [
      new File(['<p>مرحبا</p>'], 'page.html', { type: 'text/html' }),
      new File([new Uint8Array([0x63, 0x61, 0x66, 0xe9])], 'legacy.dat', { type: 'application/octet-stream' }),
      new File([new Uint8Array([0xff, 0xfe, 0x41, 0, 0x42, 0])], 'utf16.txt', { type: 'text/plain' }),
      new File([new Uint8Array([0x41, 0, 0x42, 0, 0x43, 0])], 'nobom.txt', { type: 'text/plain' }),
      new File([new Uint8Array([0, 0, 0, 0x41, 0, 0, 0, 0x42])], 'utf32.txt', { type: 'text/plain' }),
    ];
    for (const file of files) Object.defineProperty(file, 'text', { value: vi.fn().mockResolvedValue('text') });
    fireEvent.change(input, { target: { files } });
    await waitFor(() => expect(screen.getByLabelText('إزالة utf32.txt')).toBeDefined());
    for (const file of files) expect(screen.getByLabelText(`إزالة ${file.name}`)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('explains the first-five rule even when an earlier file is rejected', async () => {
    const { input } = setup();
    const files = [textFile('1.txt'), textFile('2.txt'), textFile('large.txt', 100_001), textFile('4.txt'), textFile('5.txt'), textFile('6.txt')];
    fireEvent.change(input, { target: { files } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('large.txt — يتجاوز 100KB');
    expect(alert.textContent).toContain('6.txt — الحد الأقصى 5 ملفات');
    expect(alert.textContent).toContain('يُنظر في أول 5 ملفات فقط من كل اختيار');
    expect(screen.queryByLabelText('إزالة 6.txt')).toBeNull();
    expect(screen.getByLabelText('إزالة 5.txt')).toBeDefined();
  });
  it('keeps prior attachments sendable and explains when all new files are rejected', async () => {
    const { input, onSend } = setup();
    fireEvent.change(input, { target: { files: [textFile('prior.txt')] } });
    await waitFor(() => expect(screen.getByLabelText('إزالة prior.txt')).toBeDefined());
    fireEvent.change(input, { target: { files: [textFile('oversize.txt', 100_001), textFile('broken.txt', 5, true)] } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('لم يُرفق أي ملف جديد');
    expect(alert.textContent).toContain('oversize.txt — يتجاوز 100KB');
    expect(alert.textContent).toContain('broken.txt — تعذّرت قراءة الملف');
    expect(screen.getByLabelText('إزالة prior.txt')).toBeDefined();
    fireEvent.change(screen.getByLabelText('صف المهمة التي تريد إنجازها'), { target: { value: 'راجع الملف' } });
    fireEvent.click(screen.getByLabelText('إرسال المهمة'));
    expect(onSend).toHaveBeenCalledWith('راجع الملف', [{ name: 'prior.txt', content: 'hello' }]);
  });

  it('does not warn for ordinary UTF-8 text', async () => {
    const { input } = setup();
    const file = new File(['مرحبا'], 'plain.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', { value: vi.fn().mockResolvedValue('مرحبا') });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByLabelText('إزالة plain.txt')).toBeDefined());
    expect(screen.queryByText(/قد يكون الملف بترميز غير مدعوم/)).toBeNull();
  });
  it('warns for a replacement character while keeping the file sendable', async () => {
    const { input, onSend } = setup();
    const file = textFile('replacement.txt');
    Object.defineProperty(file, 'text', { value: vi.fn().mockResolvedValue('bad\uFFFDtext') });
    fireEvent.change(input, { target: { files: [file] } });
    const warning = await screen.findByText('قد يكون الملف بترميز غير مدعوم؛ قد يظهر النص مشوّهًا.');
    expect(warning.parentElement?.textContent).toContain('replacement.txt');
    fireEvent.change(screen.getByLabelText('صف المهمة التي تريد إنجازها'), { target: { value: 'راجع الملف' } });
    fireEvent.click(screen.getByLabelText('إرسال المهمة'));
    expect(onSend).toHaveBeenCalledWith('راجع الملف', [{ name: 'replacement.txt', content: 'bad\uFFFDtext' }]);
    expect(screen.queryByText(/قد يكون الملف بترميز غير مدعوم/)).toBeNull();
  });
  it('warns for a UTF-16-like byte sequence decoded as UTF-8 with regular NULs', async () => {
    const { input } = setup();
    const bytes = new Uint8Array([65, 0, 66, 0, 67, 0]);
    const file = new File([bytes], 'wide.txt', { type: 'text/plain' });
    const decoded = String.fromCharCode(...bytes); // Same UTF-8 decoding for these ASCII and NUL bytes.
    Object.defineProperty(file, 'text', { value: vi.fn().mockResolvedValue(decoded) });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText('قد يكون الملف بترميز غير مدعوم؛ قد يظهر النص مشوّهًا.')).toBeDefined();
    expect(screen.getByLabelText('إزالة wide.txt')).toBeDefined();
  });
  it('warns even for a single NUL in accepted decoded text', async () => {
    const { input } = setup();
    const file = textFile('single.txt');
    Object.defineProperty(file, 'text', { value: vi.fn().mockResolvedValue('a\u0000b') });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText('قد يكون الملف بترميز غير مدعوم؛ قد يظهر النص مشوّهًا.')).toBeDefined();
    expect(screen.getByLabelText('إزالة single.txt')).toBeDefined();
  });
  it('keeps an earlier warning across selection and removes it with its file', async () => {
    const { input } = setup();
    const file = textFile('warning.txt');
    Object.defineProperty(file, 'text', { value: vi.fn().mockResolvedValue('x\uFFFD') });
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByText('قد يكون الملف بترميز غير مدعوم؛ قد يظهر النص مشوّهًا.');
    fireEvent.change(input, { target: { files: [textFile('another.txt')] } });
    await waitFor(() => expect(screen.getByLabelText('إزالة another.txt')).toBeDefined());
    expect(screen.getByText('قد يكون الملف بترميز غير مدعوم؛ قد يظهر النص مشوّهًا.')).toBeDefined();
    fireEvent.click(screen.getByLabelText('إزالة warning.txt'));
    expect(screen.queryByText(/قد يكون الملف بترميز غير مدعوم/)).toBeNull();
  });

  it('shows an encoding warning alongside an attachment rejection', async () => {
    const { input } = setup();
    const file = textFile('warning.txt');
    Object.defineProperty(file, 'text', { value: vi.fn().mockResolvedValue('x\uFFFD') });
    fireEvent.change(input, { target: { files: [file, new File(['pdf'], 'report.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByText('قد يكون الملف بترميز غير مدعوم؛ قد يظهر النص مشوّهًا.')).toBeDefined();
    expect(screen.getByRole('alert').textContent).toContain('report.pdf — ليس ملفًا نصيًا');
    expect(screen.getByLabelText('إزالة warning.txt')).toBeDefined();
  });

  it('explains attachment reading and keeps draft and accepted files when using an example', async () => {
    const { input, onSend } = setup();
    let finish!: (value: string) => void;
    const file = textFile('later.txt');
    const readText = vi.fn(() => new Promise<string>((resolve) => { finish = resolve; }));
    Object.defineProperty(file, 'text', { value: readText });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(readText).toHaveBeenCalled());
    expect(screen.getByRole('status').textContent).toContain('جارٍ قراءة المرفقات');
    expect((screen.getAllByTestId('quick-action-card')[1] as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('إرسال المهمة') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { finish('file contents'); });
    await waitFor(() => expect(screen.getByLabelText('إزالة later.txt')).toBeDefined());
    expect(screen.queryByText(/جارٍ قراءة المرفقات/)).toBeNull();
    const composer = screen.getByLabelText('صف المهمة التي تريد إنجازها') as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: 'تفاصيل مشروعي' } });
    fireEvent.click(screen.getAllByTestId('quick-action-card')[1]);
    expect(composer.value).toContain('تفاصيل مشروعي');
    expect(composer.value).toContain('بحثاً معمقاً');
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('إرسال المهمة'));
    expect(onSend).toHaveBeenCalledWith(expect.stringContaining('تفاصيل مشروعي'), [{ name: 'later.txt', content: 'file contents' }]);
  });
  it('does not submit Enter while an input method is composing', () => {
    const { onSend } = setup();
    const composer = screen.getByLabelText('صف المهمة التي تريد إنجازها');
    fireEvent.change(composer, { target: { value: 'مهمة' } });
    fireEvent.keyDown(composer, { key: 'Enter', keyCode: 229, isComposing: true });
    fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(composer, { key: 'Enter', keyCode: 13 });
    expect(onSend).toHaveBeenCalledWith('مهمة', undefined);
  });

  it('prevents wide-research navigation while an attachment is pending', async () => {
    const navigate = vi.fn();
    const { input } = setup(navigate);
    fireEvent.change(input, { target: { files: [textFile('pending.txt')] } });
    await waitFor(() => expect(screen.getByLabelText('إزالة pending.txt')).toBeDefined());
    const research = screen.getAllByTestId('quick-action-card')[0] as HTMLButtonElement;
    expect(research.disabled).toBe(true);
    fireEvent.click(research);
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('إزالة pending.txt'));
    expect(research.disabled).toBe(false);
    fireEvent.click(research);
    expect(navigate).toHaveBeenCalledWith('research');
  });

});
