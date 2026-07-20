import { NextRequest, NextResponse } from 'next/server';
import { SceneImage, ConsistencyResult } from '@/lib/types';

export const config = {
  api: { bodyParser: { sizeLimit: '20mb' } },
};

const QWEN_URL = 'https://aihub.i-screammedia.com/vllm/v1/vision/completions';
const AIHUB_KEY = 'dGVzdC1jbGllbnQtMDE6dGVzdC1zZWNyZXQtMjAyNiE=';

export async function POST(req: NextRequest) {
  const {
    scenes,
    characters,
    storyContext,
    storyText,
  }: { scenes: SceneImage[]; characters: string[]; storyContext: string; storyText: string } = await req.json();

  if (scenes.length < 2) {
    return NextResponse.json({ error: '장면이 2개 이상 필요합니다.' }, { status: 400 });
  }

  const characterList = characters.length > 0
    ? `${characters.join(', ')}\n⚠ 위 캐릭터들은 사전 이미지 분석으로 확인된 실제 등장 캐릭터 목록입니다. 각 장면에서 반드시 이 캐릭터들을 모두 찾아 속성을 분석하세요. 목록에 없는 캐릭터가 발견되면 추가로 포함하세요.`
    : '자동으로 찾아주세요';

  const imageBlocks = scenes.map((scene) => ({
    type: 'image_url',
    image_url: { url: scene.imageData },
  }));

  const sceneDescLines = scenes
    .filter(s => s.sceneDesc?.trim())
    .map(s => `  ${s.label}: ${s.sceneDesc}`)
    .join('\n');

  const prompt = `당신은 동화책 삽화 일관성 검수 전문가입니다.

위 이미지들은 순서대로 스토리북의 장면입니다:
${scenes.map((s, i) => `이미지 ${i + 1} = ${s.label}`).join('\n')}

${storyText ? `=== 스토리 원문 ===\n${storyText}\n=================` : storyContext ? `스토리 맥락: ${storyContext}` : ''}
${sceneDescLines ? `장면별 내용:\n${sceneDescLines}` : ''}
추적할 캐릭터: ${characterList}

**분석 목표: 각 장면에 등장하는 모든 캐릭터를 빠짐없이 찾고, 각 캐릭터의 불변 속성이 장면 전반에서 일관되게 유지되는지 확인하세요.**

**캐릭터 탐지 규칙 (매우 중요):**
- 각 이미지를 꼼꼼히 스캔하여 전경·배경 가릴 것 없이 등장하는 모든 캐릭터(동물·사람·생물)를 찾아내세요
- 작게 그려진 캐릭터, 배경에 부분적으로 보이는 캐릭터도 반드시 포함하세요
- 한 장면에만 등장하는 캐릭터도 포함하세요
- 캐릭터를 놓치면 안 됩니다 — 눈에 보이는 모든 캐릭터를 나열하세요

불변 속성 (모든 장면에서 동일해야 함): 몸 색상, 의상 색상/디자인, 체형 비율, 얼굴 특징, 종(species) 고유 특성(귀 모양, 꼬리 등), 소품(넥타이·모자·안경 등 캐릭터 고유 아이템)

가변 속성 (장면마다 달라도 됨): 자세, 표정, 화면 내 위치, 행동, 카메라 각도

**배경 일관성 검수 (generalIssues에 포함):**
- 동일 장소가 여러 장면에 등장할 경우: 배경 구성·색상·소품 배치가 일치하는지 확인
- 전체 장면에 걸쳐 그림체/아트 스타일이 통일되어 있는지 확인
- 시간대(낮/밤/저녁)·날씨가 스토리 흐름에 맞는지 확인
- 배경에서 이질적인 AI 아티팩트(뭉개짐, 비율 왜곡, 텍스트 깨짐 등) 확인

**스토리 흐름 연속성 검수 (generalIssues에 포함):**
스토리 원문 또는 장면 설명이 주어진 경우, 다음을 반드시 확인하세요.
스토리 원문이 있다면 각 장면 이미지가 해당 스토리 내용을 올바르게 표현하고 있는지도 검수하세요 (스토리-이미지 불일치):
- 물리적 상태 연속성: 이전 장면 사건의 결과가 다음 장면에 반영되는지 (예: 비를 맞았으면 다음 장면에서 옷이 젖어야 함, 넘어졌으면 흙·상처가 있어야 함)
- 소품/오브젝트 연속성: 이전 장면에서 얻은/잃은 물건이 이후 장면에 일관되게 반영되는지
- 감정 흐름: 장면의 내용(승리·실패·슬픔·기쁨)에 맞는 표정·분위기인지
- 인과관계: 직전 장면의 사건이 현재 장면에 논리적으로 연결되는지

다음 JSON 형식으로만 응답하세요 (마크다운 없이):

{
  "characters": [
    {
      "name": "캐릭터 이름",
      "attributes": [
        {
          "attribute": "속성 이름 (예: 몸 색상, 귀 모양, 조끼 색상)",
          "values": {
            ${scenes.map(s => `"${s.label}": "관찰된 값 또는 '없음'"`).join(',\n            ')}
          },
          "consistent": true 또는 false,
          "flaggedScenes": ["불일치 장면 레이블 목록"],
          "severity": "PASS" 또는 "CHECK" 또는 "FIX",
          "detail": "구체적인 불일치 설명 (한국어)"
        }
      ]
    }
  ],
  "generalIssues": [
    {
      "severity": "CHECK" 또는 "FIX",
      "scene": "장면 레이블",
      "attribute": "문제 항목",
      "detail": "설명"
    }
  ],
  "summary": {
    "totalIssues": 숫자,
    "fixCount": 숫자,
    "checkCount": 숫자
  }
}

severity 기준:
- PASS: 완전히 일치
- CHECK: 미세하게 달라서 사람이 확인 필요
- FIX: 명확하게 달라서 수정 필요`;

  try {
    const res = await fetch(QWEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'ai-hub-key': AIHUB_KEY },
      body: JSON.stringify({
        model: 'qwen3.5',
        messages: [
          {
            role: 'user',
            content: [
              ...imageBlocks,
              { type: 'text', text: prompt },
            ],
          },
        ],
        max_tokens: 8000,
        temperature: 0.2,
        stream: false,
        chat_template_kwargs: { enable_thinking: false },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: `Qwen API 오류 (${res.status}): ${errText}` }, { status: 500 });
    }

    const data = await res.json();
    const text = (data.choices?.[0]?.message?.content ?? '').trim();

    const jsonStart = text.indexOf('{');
    const jsonEnd = text.lastIndexOf('}') + 1;
    const result: ConsistencyResult = JSON.parse(text.slice(jsonStart, jsonEnd));

    return NextResponse.json({ result });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
