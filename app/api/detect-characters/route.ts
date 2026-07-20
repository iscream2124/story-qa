import { NextRequest, NextResponse } from 'next/server';

const QWEN_URL = 'https://aihub.i-screammedia.com/vllm/v1/vision/completions';
const AIHUB_KEY = 'dGVzdC1jbGllbnQtMDE6dGVzdC1zZWNyZXQtMjAyNiE=';

export async function POST(req: NextRequest) {
  const { sceneLabel, imageData }: { sceneLabel: string; imageData: string } = await req.json();

  const prompt = `이 이미지 한 장을 꼼꼼히 분석하세요.

보이는 모든 캐릭터(동물, 사람, 생물)를 남김없이 나열하세요.

규칙:
- 전경과 배경 모두 스캔
- 작게 그려지거나 부분적으로 보이는 캐릭터도 포함
- 각 캐릭터를 외형 특징 포함해 기술 (예: "갈색 닭", "흰 털 고양이", "분홍 돼지")
- 배경 장식(벽화, 그림 속 그림)은 제외
- 같은 캐릭터는 한 번만 나열

JSON 배열로만 응답 (마크다운 없이):
["캐릭터1", "캐릭터2", ...]`;

  try {
    const res = await fetch(QWEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'ai-hub-key': AIHUB_KEY },
      body: JSON.stringify({
        model: 'qwen3.5',
        messages: [{
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: imageData } },
            { type: 'text', text: prompt },
          ],
        }],
        max_tokens: 400,
        temperature: 0.1,
        stream: false,
        chat_template_kwargs: { enable_thinking: false },
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      return NextResponse.json({ error: `Qwen API 오류 (${res.status}): ${err}` }, { status: 500 });
    }

    const data = await res.json();
    const text = (data.choices?.[0]?.message?.content ?? '').trim();

    const arrStart = text.indexOf('[');
    const arrEnd = text.lastIndexOf(']') + 1;
    let characters: string[] = [];
    if (arrStart >= 0 && arrEnd > arrStart) {
      try {
        characters = JSON.parse(text.slice(arrStart, arrEnd));
      } catch {
        // fallback: split by comma if JSON parse fails
        characters = text.slice(arrStart + 1, arrEnd - 1)
          .split(',')
          .map((s: string) => s.trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean);
      }
    }

    return NextResponse.json({ sceneLabel, characters });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
