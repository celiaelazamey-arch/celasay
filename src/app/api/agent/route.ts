import { NextRequest, NextResponse } from 'next/server';
import { runBuiltinAgent, runExternalLLM } from '@/lib/agentEngine';
import { AgentMode, ApiSettings, Language, WorkspaceFile } from '@/types/arena';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const prompt: string = (body?.prompt || '').trim();
    const lang: Language = body?.lang === 'en' ? 'en' : 'ar';
    const mode: AgentMode = body?.mode || 'agent';
    const modelId: string = body?.modelId || 'auto';
    const enabledConnectors: string[] = Array.isArray(body?.enabledConnectors)
      ? body.enabledConnectors
      : [];
    const currentFiles: WorkspaceFile[] = Array.isArray(body?.files) ? body.files : [];
    const apiSettings: ApiSettings = body?.apiSettings || {
      provider: 'builtin',
      apiKey: '',
      baseUrl: '',
      customModel: '',
    };

    if (!prompt) {
      return NextResponse.json({ error: 'Prompt is required' }, { status: 400 });
    }

    if (mode !== 'battle') {
      try {
        const externalResult = await runExternalLLM(
          prompt,
          lang,
          mode,
          apiSettings,
          currentFiles
        );
        if (externalResult) {
          return NextResponse.json(externalResult);
        }
      } catch (llmErr) {
        console.warn('External LLM call failed, using builtin engine:', llmErr);
      }
    }

    const result = runBuiltinAgent(prompt, lang, mode, modelId, enabledConnectors);
    return NextResponse.json(result);
  } catch (error) {
    console.error('Agent route error:', error);
    return NextResponse.json(
      { error: 'Failed to process agent request' },
      { status: 500 }
    );
  }
}
