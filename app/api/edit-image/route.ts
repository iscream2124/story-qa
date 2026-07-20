import { NextRequest, NextResponse } from 'next/server';

const EDIT_URL = 'https://aihub.i-screammedia.com/image-serving-gateway/v1/edit';
const AIHUB_KEY = 'dGVzdC1jbGllbnQtMDE6dGVzdC1zZWNyZXQtMjAyNiE=';

export async function POST(req: NextRequest) {
  const { imageData, prompt } = await req.json();
  if (!imageData || !prompt) {
    return NextResponse.json({ error: '이미지와 프롬프트가 필요합니다.' }, { status: 400 });
  }

  // Strip data URL prefix → raw base64
  const base64 = imageData.replace(/^data:image\/\w+;base64,/, '');

  try {
    const res = await fetch(EDIT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'ai-hub-key': AIHUB_KEY },
      body: JSON.stringify({
        prompt,
        images: [base64],
        negative_prompt: 'blurry, distorted, low quality',
        num_inference_steps: 8,
        guidance_scale: 1,
        true_cfg_scale: 1,
        seed: -1,
        num_images_per_prompt: 1,
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      return NextResponse.json({ error: `편집 API 오류 (${res.status}): ${err}` }, { status: 500 });
    }

    const data = await res.json();
    console.log('edit response:', JSON.stringify(data).slice(0, 300));

    if (!data.success || !data.images?.length) {
      return NextResponse.json({ error: data.error_message ?? '이미지 생성 실패' }, { status: 500 });
    }

    const raw = data.images[0];
    let b64: string;
    if (typeof raw === 'string') {
      b64 = raw.replace(/^data:image\/\w+;base64,/, '');
    } else if (raw && typeof raw === 'object') {
      b64 = raw.image_base64 ?? raw.b64_json ?? raw.url ?? '';
    } else {
      return NextResponse.json({ error: `예상치 못한 응답 형식: ${typeof raw}` }, { status: 500 });
    }
    const dataUrl = `data:image/png;base64,${b64}`;

    return NextResponse.json({ dataUrl });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
