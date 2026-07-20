import { NextRequest, NextResponse } from 'next/server';

function toDirectUrl(url: string): string {
  // Google Drive: /file/d/ID/view  or  /open?id=ID  or  /uc?id=ID
  const fileIdMatch =
    url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) ||
    url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (fileIdMatch) {
    return `https://drive.google.com/uc?export=download&id=${fileIdMatch[1]}`;
  }
  // Google Photos shared link — not directly fetchable; return as-is
  return url;
}

export async function POST(req: NextRequest) {
  const { url } = await req.json();
  if (!url) return NextResponse.json({ error: 'URL 없음' }, { status: 400 });

  const directUrl = toDirectUrl(url.trim());

  try {
    const res = await fetch(directUrl, {
      headers: {
        // Pretend to be a browser so Google Drive doesn't redirect to a confirm page
        'User-Agent': 'Mozilla/5.0',
      },
      redirect: 'follow',
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `이미지를 가져오지 못했어요 (${res.status}). 링크가 '모든 사용자에게 공개' 상태인지 확인하세요.` },
        { status: 400 }
      );
    }

    const contentType = res.headers.get('content-type') ?? 'image/jpeg';
    if (!contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
      return NextResponse.json(
        { error: '이미지 파일이 아니거나 Google Drive 접근 권한이 없어요.' },
        { status: 400 }
      );
    }

    const buffer = await res.arrayBuffer();
    const mime = contentType.startsWith('image/') ? contentType.split(';')[0] : 'image/jpeg';
    const base64 = Buffer.from(buffer).toString('base64');
    const dataUrl = `data:${mime};base64,${base64}`;

    return NextResponse.json({ dataUrl, mime });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
