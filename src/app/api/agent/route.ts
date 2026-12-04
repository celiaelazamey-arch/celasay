import { NextRequest, NextResponse } from 'next/server';
import { runBuiltinAgent, runExternalLLM } from '@/lib/agentEngine';
import { clientKey, rateLimit } from '@/lib/rateLimit';
import { AgentMode, ApiSettings, Language, WorkspaceFile } from '@/types/arena';
import { languageForPath } from '@/lib/workspace';
import { requireUser } from '@/lib/requireAuth';

const MAX_PROMPT_LENGTH = 20_000;
const MAX_FILES = 50;
const MAX_FILE_CONTENT_LENGTH = 300_000;
const AGENT_RATE_LIMIT = 15; // requests
const AGENT_RATE_WINDOW_MS = 60_000;

function sanitizeApiSettings(raw: unknown): ApiSettings {
  const fallback: ApiSettings = {
    provider: 'builtin',
    apiKey: '',
    baseUrl: '',
    customModel: '',
  };
  if (typeof raw !== 'object' || raw === null) return fallback;
  const obj = raw as Record<string, unknown>;
  const providers: ApiSettings['provider'][] = [
    'builtin',
    'openrouter',
    'openai',
    'gemini',
  ];
  const provider = providers.includes(obj.provider as ApiSettings['provider'])
    ? (obj.provider as ApiSettings['provider'])
    : 'builtin';
  return {
    provider,
    apiKey: typeof obj.apiKey === 'string' ? obj.apiKey.slice(0, 500) : '',
    baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl.slice(0, 300) : '',
    customModel:
      typeof obj.customModel === 'string' ? obj.customModel.slice(0, 200) : '',
  };
}

function sanitizeFiles(raw: unknown): WorkspaceFile[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (f): f is Record<string, unknown> =>
        typeof f === 'object' && f !== null && typeof f.path === 'string'
    )
    .slice(0, MAX_FILES)
    .map((f) => {
      // The filter above guarantees a string path; String() satisfies the
      // Record<string, unknown> index signature typing.
      const path = String(f.path).slice(0, 200);
      const content =
        typeof f.content === 'string' ? f.content.slice(0, MAX_FILE_CONTENT_LENGTH) : '';
      return {
        path,
        content,
        originalContent:
          typeof f.originalContent === 'string'
            ? f.originalContent.slice(0, MAX_FILE_CONTENT_LENGTH)
            : '',
        language: languageForPath(path),
        updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : new Date().toISOString(),
      };
    });
}

export async function POST(req: NextRequest) {
  const limit = rateLimit(`agent:${clientKey(req)}`, AGENT_RATE_LIMIT, AGENT_RATE_WINDOW_MS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSec) },
      }
    );
  }

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const prompt: string = String(body?.prompt || '').trim();
    const lang: Language = body?.lang === 'en' ? 'en' : 'ar';
    const mode: AgentMode =
      body?.mode === 'battle' || body?.mode === 'direct' ? body.mode : 'agent';
    const modelId: string =
      typeof body?.modelId === 'string' ? body.modelId.slice(0, 100) : 'auto';
    const enabledConnectors: string[] = Array.isArray(body?.enabledConnectors)
      ? body.enabledConnectors
          .filter((c: unknown): c is string => typeof c === 'string')
          .map((c: string) => c.slice(0, 60))
          .slice(0, 20)
      : [];
    const currentFiles: WorkspaceFile[] = sanitizeFiles(body?.files);
    const apiSettings: ApiSettings = sanitizeApiSettings(body?.apiSettings);

    if (!prompt) {
      return NextResponse.json({ error: 'Prompt is required' }, { status: 400 });
    }
    if (prompt.length > MAX_PROMPT_LENGTH) {
      return NextResponse.json(
        { error: 'prompt-too-large', maxLength: MAX_PROMPT_LENGTH },
        { status: 413 }
      );
    }

    let fallbackReason: string | undefined;

    if (mode === 'battle') {
      try {
        const [resA, resB] = await Promise.allSettled([
          runExternalLLM(prompt, lang, 'direct', apiSettings, currentFiles),
          runExternalLLM(prompt, lang, 'direct', apiSettings, currentFiles),
        ]);

        const outA = resA.status === 'fulfilled' ? resA.value : null;
        const outB = resB.status === 'fulfilled' ? resB.value : null;

        if (outA && outB) {
          return NextResponse.json({
            content:
              lang === 'ar'
                ? 'اكتملت مواجهة النماذج الحقيقية — صوّت للأفضل أدناه.'
                : 'Real model battle complete — vote for the better response below.',
            thinking: `${outA.thinking || ''}\n---\n${outB.thinking || ''}`.trim(),
            thinkingDurationMs: Math.max(outA.thinkingDurationMs || 0, outB.thinkingDurationMs || 0),
            toolCalls: [],
            updatedFiles: outA.updatedFiles?.length ? outA.updatedFiles : outB.updatedFiles || [],
            modelLabel: 'Battle (External LLMs)',
            simulated: false,
            battleCandidates: [
              {
                id: 'A' as const,
                modelName: outA.modelLabel || 'Candidate A',
                content: outA.content,
              },
              {
                id: 'B' as const,
                modelName: outB.modelLabel || 'Candidate B',
                content: outB.content,
              },
            ],
          });
        }
        fallbackReason = 'battle-external-unavailable';
      } catch (battleErr) {
        const rawMsg = battleErr instanceof Error ? battleErr.message : String(battleErr);
        fallbackReason = rawMsg.slice(0, 160);
        console.warn('External Battle call failed, using builtin demo engine:', battleErr);
      }
    } else {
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
        fallbackReason = 'no-api-key-configured';
      } catch (llmErr) {
        // Honest fallback: the built-in demo engine answers, flagged simulated.
        const rawMsg = llmErr instanceof Error ? llmErr.message : String(llmErr);
        fallbackReason = rawMsg.slice(0, 160);
        console.warn('External LLM call failed, using builtin demo engine:', llmErr);
      }
    }

    const result = runBuiltinAgent(prompt, lang, mode, modelId, enabledConnectors);
    const finalPayload = { ...result, fallbackReason };

    if (body?.stream === true) {
      const encoder = new TextEncoder();
      const text = finalPayload.content || '';
      const words = text.split(/(\s+)/);
      const stream = new ReadableStream({
        async start(controller) {
          try {
            let buffer = '';
            for (let i = 0; i < words.length; i++) {
              buffer += words[i];
              if (buffer.length >= 18 || i === words.length - 1) {
                controller.enqueue(
                  encoder.encode(`event: chunk\ndata: ${JSON.stringify({ delta: buffer })}\n\n`)
                );
                buffer = '';
              }
            }
            controller.enqueue(
              encoder.encode(`event: done\ndata: ${JSON.stringify(finalPayload)}\n\n`)
            );
          } finally {
            controller.close();
          }
        },
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    return NextResponse.json(finalPayload);
  } catch (error) {
    console.error('Agent route error:', error);
    return NextResponse.json(
      { error: 'Failed to process agent request' },
      { status: 500 }
    );
  }
}